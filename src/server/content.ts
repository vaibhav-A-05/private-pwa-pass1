import 'server-only';
import { z } from 'zod';
import { moods, type Content, type Dashboard, type Mood } from '@/lib/model';
import { checked, HttpError, type Database } from './core';
import { signedUrls } from './media';

const configured = 'nickname,start_date,welcome_text';
export const uuid = z.uuid('Choose a valid item.');

async function allRows<T>(page: (first: number, last: number) => PromiseLike<{ data: T[] | null; error: unknown }>) {
  const rows: T[] = [];
  const size = 200;
  for (let first = 0; ; first += size) {
    const result = checked(await page(first, first + size - 1));
    rows.push(...result);
    if (result.length < size) return rows;
  }
}

export async function content(client: Database): Promise<Content> {
  const [settings, photos, stations] = await Promise.all([
    client.from('settings').select(configured).single(),
    allRows((first, last) => client.from('polaroids').select('id,front_caption,back_note,sort_order,photo_path')
      .order('sort_order').order('id').range(first, last)),
    allRows((first, last) => client.from('stations').select('id,frequency,title,companion_note,audio_revision,audio_path')
      .order('created_at').order('id').range(first, last)),
  ]);
  const paths = [...photos.map(item => item.photo_path), ...stations.map(item => item.audio_path)];
  const batches = [];
  for (let index = 0; index < paths.length; index += 100) {
    batches.push(signedUrls(client, paths.slice(index, index + 100)));
  }
  const urls = new Map((await Promise.all(batches)).flatMap(batch => [...batch]));
  return {
    settings: checked(settings),
    polaroids: photos.map(({ photo_path, ...item }) => ({ ...item, photo_url: urls.get(photo_path) ?? null })),
    stations: stations.map(({ audio_path, ...item }) => ({ ...item, audio_url: urls.get(audio_path) ?? null })),
  };
}

export async function pingFeed(client: Database, before?: string | null) {
  const pageSize = 30;
  let query = client.from('pings').select('id,seq,created_at,mood,note_id').order('seq', { ascending: false }).limit(pageSize + 1);
  if (before) {
    if (!/^\d{1,15}$/.test(before)) throw new HttpError(400, 'Invalid pings cursor.');
    query = query.lt('seq', before);
  }
  const rows = checked(await query);
  const page = rows.slice(0, pageSize);
  return { pings: page.map(({ seq: _seq, mood, ...ping }) => ({ ...ping, mood: mood as Mood })),
    nextBefore: rows.length > pageSize ? page.at(-1)!.seq as number : null };
}

export async function dashboard(client: Database): Promise<Dashboard> {
  const [data, notes, feed] = await Promise.all([
    content(client),
    allRows((first, last) => client.from('love_notes').select('id,message,active')
      .order('created_at', { ascending: false }).order('id').range(first, last)),
    pingFeed(client),
  ]);
  return { ...data, ...feed, notes };
}

export const pingInput = z.object({ id: uuid, mood: z.enum(moods) });
export const passcode = z.string().min(8, 'Use at least 8 characters for each passcode.').max(128);
const date = z.iso.date().refine(value => !value.startsWith('0000-'), 'Choose a valid date.');
export const settingsInput = z.object({
  nickname: z.string().trim().min(1).max(60), start_date: date, welcome_text: z.string().trim().max(1000),
  herPasscode: passcode.optional(), adminPasscode: passcode.optional(),
});
const noteFields = { message: z.string().trim().min(1).max(2000), active: z.boolean() };
export const noteInput = z.discriminatedUnion('op', [
  z.object({ op: z.literal('create'), ...noteFields }),
  z.object({ op: z.literal('edit'), id: uuid, ...noteFields }),
  z.object({ op: z.literal('delete'), id: uuid }),
]);
const path = z.string().regex(/^(photo|audio)\/[0-9a-f-]{36}\.(webp|jpg|mp3|m4a|wav)$/);
const photoFields = { front_caption: z.string().trim().max(160), back_note: z.string().trim().max(2000) };
const stationFields = {
  frequency: z.string().trim().min(1).max(20),
  title: z.string().trim().min(1).max(120),
  companion_note: z.string().trim().max(2000),
};
export const photoInput = z.discriminatedUnion('op', [
  z.object({ op: z.literal('create'), path, ...photoFields }),
  z.object({ op: z.literal('edit'), id: uuid, ...photoFields }),
  z.object({ op: z.enum(['delete', 'up', 'down']), id: uuid }),
]);
export const stationInput = z.discriminatedUnion('op', [
  z.object({ op: z.literal('create'), path, ...stationFields }),
  z.object({ op: z.literal('edit'), id: uuid, path: path.optional(), ...stationFields }),
  z.object({ op: z.literal('delete'), id: uuid }),
]);
