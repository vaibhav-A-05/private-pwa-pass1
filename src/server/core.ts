import 'server-only';
import { createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import type { Role } from '@/lib/model';

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export function env(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable ${name}`);
  return value;
}

export function origin() {
  const value = process.env.APP_ORIGIN || (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : 'http://localhost:3000');
  return new URL(value).origin;
}

function mac(value: string) {
  const secret = env('SESSION_SECRET');
  if (Buffer.byteLength(secret) < 32) throw new Error('SESSION_SECRET must be at least 32 bytes');
  return createHmac('sha256', secret).update(value).digest('base64url');
}

function equal(first: string, second: string) {
  const a = Buffer.from(first);
  const b = Buffer.from(second);
  return a.length === b.length && timingSafeEqual(a, b);
}

const passcodeParams = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
function derive(code: string, salt: string) {
  return new Promise<string>((resolve, reject) => {
    scrypt(code, salt, 64, passcodeParams, (error, key) => error ? reject(error) : resolve(key.toString('hex')));
  });
}

export async function hashPasscode(code: string) {
  const salt = randomBytes(16).toString('hex');
  return `scrypt:${salt}:${await derive(code, salt)}`;
}

function initial(role: Role) {
  const value = env(role === 'her' ? 'INITIAL_HER_PASSCODE' : 'INITIAL_ADMIN_PASSCODE');
  if (value.length < 8 || value.length > 128) throw new Error('Initial passcodes must have 8 to 128 characters');
  return value;
}

export async function verifyPasscode(role: Role, code: string, hash: string | null) {
  if (!hash) return equal(mac(`passcode:${code}`), mac(`passcode:${initial(role)}`));
  const [, salt, key] = hash.split(':');
  if (!salt || !key) throw new Error('Invalid stored passcode hash');
  return equal(await derive(code, salt), key);
}

export function db() {
  return createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: (input, init) => fetch(input, { ...init, cache: 'no-store',
      signal: init?.signal ?? AbortSignal.timeout(12000) }) },
  });
}
export type Database = ReturnType<typeof db>;

export function checked<T>(result: { data: T; error: unknown; count?: number | null }): NonNullable<T> {
  if (result.error || result.data == null) throw result.error || new Error('Database response is empty');
  return result.data as NonNullable<T>;
}

export async function credentials(client: Database) {
  return checked(await client.from('settings').select('her_passcode_hash,admin_passcode_hash,revision').single());
}

const lifetime = { her: 30 * 86400, admin: 12 * 3600 };
const cookieName = (role: Role) => `${role}_session`;
const version = (role: Role, hash: string | null) => mac(`credential:${role}:${hash ?? initial(role)}`);

function cookieOptions(seconds: number) {
  return { httpOnly: true, sameSite: 'lax' as const, secure: origin().startsWith('https:'), path: '/', maxAge: seconds };
}

export function setSession(response: NextResponse, role: Role, hash: string | null) {
  const payload = `${Math.floor(Date.now() / 1000) + lifetime[role]}.${version(role, hash)}`;
  response.cookies.set(cookieName(role), `${payload}.${mac(`session:${role}:${payload}`)}`, cookieOptions(lifetime[role]));
  return response;
}

export function clearSession(response: NextResponse, role: Role) {
  response.cookies.set(cookieName(role), '', cookieOptions(0));
  return response;
}

export async function requireSession(request: NextRequest, role: Role, client: Database) {
  const cookie = request.cookies.get(cookieName(role))?.value;
  const invalid = new HttpError(401, 'Enter your passcode to continue.');
  if (!cookie || cookie.length > 200) throw invalid;
  const [expires, tag, signature, extra] = cookie.split('.');
  if (extra !== undefined || !/^\d{10}$/.test(expires) || !tag || !signature ||
      Number(expires) <= Math.floor(Date.now() / 1000) ||
      !equal(mac(`session:${role}:${expires}.${tag}`), signature)) throw invalid;
  const row = await credentials(client);
  if (!equal(tag, version(role, row[`${role}_passcode_hash`]))) throw invalid;
  return row;
}

export function fingerprint(request: NextRequest) {
  // Vercel supplies this header at the platform edge. The role-wide limit also applies to every IP.
  const ip = process.env.VERCEL ? request.headers.get('x-vercel-forwarded-for')?.split(',')[0]?.trim() : undefined;
  return mac(`client:${ip || 'local'}`);
}

export async function body<T>(request: NextRequest, schema: z.ZodType<T>) {
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') {
    throw new HttpError(415, 'Send an application/json request.');
  }
  const stream = request.body?.getReader();
  if (!stream) throw new HttpError(400, 'Request body is missing.');
  const decoder = new TextDecoder();
  let bytes = 0;
  let json = '';
  for (;;) {
    const chunk = await stream.read();
    if (chunk.done) break;
    bytes += chunk.value.byteLength;
    if (bytes > 20_000) {
      await stream.cancel();
      throw new HttpError(413, 'Request body is too large.');
    }
    json += decoder.decode(chunk.value, { stream: true });
  }
  let raw: unknown;
  try { raw = JSON.parse(json + decoder.decode()); }
  catch { throw new HttpError(400, 'Invalid JSON request.'); }
  const validated = schema.safeParse(raw);
  if (!validated.success) throw new HttpError(400, validated.error.issues[0]?.message || 'Invalid request.');
  return validated.data;
}

export function reply(value: unknown, status = 200) {
  return NextResponse.json(value, { status, headers: { 'Cache-Control': 'private, no-store' } });
}
