import 'server-only';
import { randomUUID } from 'node:crypto';
import { checked, type Database, HttpError } from './core';
import { MAX_AUDIO, MAX_PHOTO } from '@/lib/model';

const bucket = 'private-media';
const urlLifetime = 1800;
const photoMime = { webp: 'image/webp', jpg: 'image/jpeg' } as const;
const audioMime = { mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav' } as const;
export type Kind = 'photo' | 'audio';
export const ticketExtensions = ['webp', 'jpg', 'mp3', 'm4a', 'wav'] as const;
type Extension = typeof ticketExtensions[number];

export async function beginUpload(client: Database, extension: Extension, size: number) {
  const isPhoto = extension === 'jpg' || extension === 'webp';
  const kind = isPhoto ? 'photo' : 'audio';
  const mime = isPhoto ? photoMime[extension] : audioMime[extension];
  if (size > (isPhoto ? MAX_PHOTO : MAX_AUDIO)) throw new HttpError(400, 'The file exceeds the upload limit.');
  const path = `${kind}/${randomUUID()}.${extension}`;
  checked(await client.from('media_jobs').insert({ kind, path, mime, size_bytes: size,
    due_at: new Date(Date.now() + 135 * 60_000).toISOString() }).select('path').single());
  const signed = await client.storage.from(bucket).createSignedUploadUrl(path, { upsert: false });
  if (signed.error || !signed.data) throw new HttpError(502, 'Could not prepare the upload. Try again.');
  return { path, mime, url: signed.data.signedUrl };
}

export async function signedUrls(client: Database, paths: string[]) {
  if (!paths.length) return new Map<string, string>();
  const signed = checked(await client.storage.from(bucket).createSignedUrls(paths, urlLifetime));
  return new Map(signed.flatMap(item => item.path && item.signedUrl ? [[item.path, item.signedUrl]] : []));
}

export async function signedUrl(client: Database, path: string) {
  const signed = await client.storage.from(bucket).createSignedUrl(path, urlLifetime);
  if (signed.error || !signed.data) throw new HttpError(502, 'Could not load this file. Try again.');
  return signed.data.signedUrl;
}

function hasSignature(bytes: Buffer, mime: string) {
  const text = (offset: number, end: number) => bytes.toString('ascii', offset, end);
  switch (mime) {
    case 'image/jpeg': return bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
    case 'image/webp': return text(0, 4) === 'RIFF' && text(8, 12) === 'WEBP';
    case 'audio/wav': return ['RIFF', 'RF64'].includes(text(0, 4)) && text(8, 12) === 'WAVE';
    case 'audio/mp4': return text(4, 8) === 'ftyp';
    case 'audio/mpeg': return text(0, 3) === 'ID3' || (bytes[0] === 255 && (bytes[1] & 224) === 224);
    default: return false;
  }
}

export async function claimUpload(client: Database, path: string, kind: Kind) {
  const now = new Date().toISOString();
  const claimUntil = new Date(Date.now() + 60_000).toISOString();
  const claim = await client.from('media_jobs').update({ claim_until: claimUntil })
    .eq('path', path).eq('kind', kind).gt('due_at', now)
    .or(`claim_until.is.null,claim_until.lt.${now}`).select('mime,size_bytes').maybeSingle();
  if (claim.error) throw claim.error;
  if (!claim.data) throw new HttpError(409, 'This upload ticket is unavailable. Select the file and try again.');
  try {
    const info = await client.storage.from(bucket).info(path);
    if (!info.data || info.error) throw new HttpError(422, 'Upload did not complete. Select the file and try again.');
    if (info.data.size !== claim.data.size_bytes || info.data.contentType !== claim.data.mime) {
      throw new HttpError(422, 'Uploaded file size or type did not match.');
    }
    const response = await fetch(await signedUrl(client, path), {
      headers: { Range: 'bytes=0-15' }, cache: 'no-store', signal: AbortSignal.timeout(8000),
    });
    const reader = response.body?.getReader();
    if (!response.ok || !reader) {
      await reader?.cancel();
      throw new HttpError(502, 'Could not check the uploaded file. Try again.');
    }
    const header = Buffer.alloc(16);
    let read = 0;
    try {
      while (read < header.length) {
        const part = await reader.read();
        if (part.done) break;
        const length = Math.min(part.value.length, header.length - read);
        header.set(part.value.subarray(0, length), read);
        read += length;
      }
    } finally { await reader.cancel(); }
    if (!hasSignature(header.subarray(0, read), claim.data.mime)) {
      throw new HttpError(422, 'The file contents do not match a supported format.');
    }
    return claimUntil;
  } catch (error) {
    await releaseClaim(client, path, claimUntil);
    throw error;
  }
}

export async function releaseClaim(client: Database, path: string, claimUntil: string) {
  await client.from('media_jobs').update({ claim_until: null }).eq('path', path).eq('claim_until', claimUntil);
}

export async function cleanMedia(client: Database) {
  try {
    const now = new Date().toISOString();
    const jobs = checked(await client.from('media_jobs').select('path, final_at').lte('due_at', now)
      .or(`claim_until.is.null,claim_until.lt.${now}`).order('due_at').limit(12));
    if (!jobs.length) return false;
    const until = new Date(Date.now() + 5 * 60_000).toISOString();
    const claimed = checked(await client.from('media_jobs').update({ claim_until: until })
      .in('path', jobs.map(job => job.path)).lte('due_at', now)
      .or(`claim_until.is.null,claim_until.lt.${now}`).select('path,final_at'));
    if (!claimed.length) return false;
    const paths = claimed.map(job => job.path);
    const result = await client.storage.from(bucket).remove(paths);
    if (result.error) throw result.error;
    const replay = claimed.filter(job => job.final_at && job.final_at > now);
    const done = claimed.filter(job => !replay.includes(job)).map(job => job.path);
    await Promise.all([
      done.length ? client.from('media_jobs').delete().eq('claim_until', until).in('path', done).throwOnError() : null,
      ...replay.map(job => client.from('media_jobs').update({ due_at: job.final_at, claim_until: null, final_at: null })
        .eq('claim_until', until).eq('path', job.path).throwOnError()),
    ]);
    return false;
  } catch {
    console.error('Private media cleanup will retry on a later admin request.');
    return true;
  }
}
