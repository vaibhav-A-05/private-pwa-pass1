import { randomUUID } from 'node:crypto';
import { NextRequest } from 'next/server';
import { z } from 'zod';
import { MAX_AUDIO, type Role } from '@/lib/model';
import { body, checked, clearSession, credentials, db, fingerprint, hashPasscode, HttpError, origin,
  reply, requireSession, setSession, verifyPasscode } from '@/server/core';
import { content, dashboard, noteInput, passcode, photoInput, pingFeed, pingInput,
  settingsInput, stationInput, uuid } from '@/server/content';
import { beginUpload, claimUpload, cleanMedia, releaseClaim, signedUrl, ticketExtensions } from '@/server/media';

export const runtime = 'nodejs';
type Context = { params: Promise<{ role: string; action: string }> };

function checkRole(role: string): Role {
  if (role === 'her' || role === 'admin') return role;
  throw new HttpError(404, 'This page does not exist.');
}

function failure(error: unknown) {
  if (error instanceof HttpError) return reply({ error: error.message }, error.status);
  console.error('Private PWA request failed', error instanceof Error ? error.name : 'database/storage');
  return reply({ error: 'The service is temporarily unavailable. Try again.' }, 503);
}

export async function GET(request: NextRequest, context: Context) {
  try {
    const { role: raw, action } = await context.params;
    const role = checkRole(raw);
    // An unauthenticated gate can still render if the backend is not yet configured.
    if (!request.cookies.has(`${role}_session`)) throw new HttpError(401, 'Enter your passcode to continue.');
    const client = db();
    await requireSession(request, role, client);
    if (action === 'session') return reply({ ok: true });
    if (action === 'audio' || action === 'photo') {
      const id = uuid.safeParse(request.nextUrl.searchParams.get('id'));
      if (!id.success) throw new HttpError(400, 'Choose a valid media item.');
      const photo = action === 'photo';
      const result = await client.from(photo ? 'polaroids' : 'stations')
        .select('path:' + (photo ? 'photo_path' : 'audio_path')).eq('id', id.data).maybeSingle();
      if (result.error) throw result.error;
      const row = result.data as { path: string } | null;
      if (!row) throw new HttpError(404, 'This media item was removed. Refresh to see current items.');
      return reply({ url: await signedUrl(client, row.path) });
    }
    if (role === 'her' && action === 'content') return reply(await content(client));
    if (role === 'admin' && action === 'dashboard') {
      const [data, cleanupPending] = await Promise.all([dashboard(client), cleanMedia(client)]);
      return reply({ ...data, cleanupPending });
    }
    if (role === 'admin' && action === 'pings') return reply(await pingFeed(client, request.nextUrl.searchParams.get('before')));
    throw new HttpError(404, 'This page does not exist.');
  } catch (error) { return failure(error); }
}

export async function POST(request: NextRequest, context: Context) {
  try {
    if (request.headers.get('origin') !== origin()) throw new HttpError(403, 'Open the app from its configured URL.');
    const { role: raw, action } = await context.params;
    const role = checkRole(raw);
    const client = db();
    if (action === 'login') {
      const { code } = await body(request, z.object({ code: passcode }));
      const allowed = checked(await client.rpc('take_login_attempt', { p_role: role, p_client: fingerprint(request) }));
      if (!allowed) throw new HttpError(429, 'Too many attempts. Try again in up to 15 minutes.');
      const row = await credentials(client);
      const hash = row[`${role}_passcode_hash`];
      if (!await verifyPasscode(role, code, hash)) throw new HttpError(401, 'That passcode did not match.');
      const other = role === 'her' ? 'admin' : 'her';
      if (await verifyPasscode(other, code, row[`${other}_passcode_hash`])) {
        throw new HttpError(503, 'The two gates must use distinct passcodes.');
      }
      return setSession(reply({ ok: true }), role, hash);
    }
    if (action === 'logout') return clearSession(reply({ ok: true }), role);
    const row = await requireSession(request, role, client);
    if (role === 'her') {
      if (action !== 'ping') throw new HttpError(404, 'This page does not exist.');
      const { id, mood } = await body(request, pingInput);
      const result = await client.rpc('record_ping', { p_id: id, p_mood: mood });
      if (result.error) throw result.error;
      return reply({ note: result.data });
    }
    if (action === 'upload') {
      const { extension, size } = await body(request, z.object({
        extension: z.enum(ticketExtensions), size: z.number().int().min(1).max(MAX_AUDIO),
      }));
      return reply(await beginUpload(client, extension, size));
    }
    if (action === 'settings') {
      const { herPasscode, adminPasscode, ...fields } = await body(request, settingsInput);
      if ((herPasscode && adminPasscode && herPasscode === adminPasscode) ||
          (herPasscode && !adminPasscode && await verifyPasscode('admin', herPasscode, row.admin_passcode_hash)) ||
          (adminPasscode && !herPasscode && await verifyPasscode('her', adminPasscode, row.her_passcode_hash))) {
        throw new HttpError(400, 'Use different passcodes for the two gates.');
      }
      const changes: Record<string, string> = { ...fields, revision: randomUUID() };
      if (herPasscode) changes.her_passcode_hash = await hashPasscode(herPasscode);
      if (adminPasscode) changes.admin_passcode_hash = await hashPasscode(adminPasscode);
      const updated = await client.from('settings').update(changes).eq('revision', row.revision).select('revision').maybeSingle();
      if (updated.error) throw updated.error;
      if (!updated.data) throw new HttpError(409, 'Settings changed in another session. Refresh and try again.');
      const response = reply({ ok: true });
      return adminPasscode ? setSession(response, 'admin', changes.admin_passcode_hash) : response;
    }
    if (action === 'notes') {
      const input = await body(request, noteInput);
      const table = client.from('love_notes');
      if (input.op === 'create') {
        checked(await table.insert({ message: input.message, active: input.active }).select('id').single());
      } else {
        const result = input.op === 'delete' ? table.delete().eq('id', input.id)
          : table.update({ message: input.message, active: input.active }).eq('id', input.id);
        const changed = await result.select('id').maybeSingle();
        if (changed.error) throw changed.error;
        if (!changed.data) throw new HttpError(404, 'This note was removed. Refresh the dashboard.');
      }
      return reply({ ok: true });
    }
    if (action === 'polaroids' || action === 'stations') {
      const kind = action === 'polaroids' ? 'photo' : 'audio';
      const input = kind === 'photo' ? await body(request, photoInput) : await body(request, stationInput);
      const { op, ...fields } = input;
      const id = 'id' in input ? input.id : randomUUID();
      const path = 'path' in input ? input.path : undefined;
      const claim = path ? await claimUpload(client, path, kind) : undefined;
      try {
        const changed = checked(await client.rpc('edit_media', {
          p_kind: kind, p_op: op, p_id: id, p_fields: fields, p_path: path ?? null, p_claim: claim ?? null,
        }));
        if (!changed) throw new HttpError(409, 'The item or upload changed. Refresh and try again.');
      } finally {
        if (path && claim) await releaseClaim(client, path, claim);
      }
      return reply({ ok: true, cleanupPending: await cleanMedia(client) });
    }
    throw new HttpError(404, 'This page does not exist.');
  } catch (error) { return failure(error); }
}
