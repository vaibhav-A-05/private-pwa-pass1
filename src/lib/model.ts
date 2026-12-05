export const project = {
  appName: 'For You',
  herName: 'Maya',
  nickname: 'Love',
  adminName: 'Vaibhav',
  startDate: '2024-02-14',
} as const;

export const moods = ['Need a hug', 'Thinking of you', 'Long day', 'Just because'] as const;
export type Mood = typeof moods[number];
export type Role = 'her' | 'admin';
export type Settings = { nickname: string; start_date: string; welcome_text: string };
export type Note = { id: string; message: string; active: boolean };
export type Polaroid = { id: string; front_caption: string; back_note: string; sort_order: number; photo_url: string | null };
export type Station = { id: string; frequency: string; title: string; companion_note: string; audio_revision: string; audio_url: string | null };
export type Ping = { id: string; created_at: string; mood: Mood; note_id: string | null };
export type Content = { settings: Settings; polaroids: Polaroid[]; stations: Station[] };
export type Dashboard = Content & { notes: Note[]; pings: Ping[]; nextBefore: number | null };

export const tabs = [{ id: 'miss-you', label: 'Miss You' }, { id: 'love-fm', label: 'Love FM' }] as const;
export type Tab = typeof tabs[number]['id'];
// Tab 3 type when enabled:
// export type DateQuest = { id: string; title: string; prompt: string; sort_order: number };
export const MAX_AUDIO = 15 * 1024 * 1024;
export const MAX_PHOTO = 2 * 1024 * 1024;
export const audioTypes = {
  mp3: ['audio/mpeg', 'audio/mp3'],
  m4a: ['audio/mp4', 'audio/x-m4a', 'audio/m4a', 'video/mp4'],
  wav: ['audio/wav', 'audio/x-wav', 'audio/wave', 'audio/vnd.wave'],
} as const;
