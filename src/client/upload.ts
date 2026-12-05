import { audioTypes, MAX_AUDIO, MAX_PHOTO } from '@/lib/model';
import { api } from './api';

function encode(canvas: HTMLCanvasElement, mime: string, quality: number) {
  return new Promise<Blob | null>(resolve => canvas.toBlob(resolve, mime, quality));
}

async function compress(file: File) {
  const url = URL.createObjectURL(file);
  const image = new Image();
  image.src = url;
  try {
    await image.decode();
    if (!image.naturalWidth || !image.naturalHeight) throw new Error('The photo is empty.');
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 1400 / Math.max(image.naturalWidth, image.naturalHeight));
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Photo compression is unavailable in this browser.');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.85, 0.7, 0.5, 0.3]) {
      const webp = await encode(canvas, 'image/webp', quality);
      if (webp?.type === 'image/webp' && webp.size <= MAX_PHOTO) return { blob: webp, extension: 'webp' };
      const jpeg = await encode(canvas, 'image/jpeg', quality);
      if (jpeg?.type === 'image/jpeg' && jpeg.size <= MAX_PHOTO) return { blob: jpeg, extension: 'jpg' };
    }
    throw new Error('The compressed photo exceeds 2 MB. Choose a smaller photo.');
  } catch (failure) {
    if (failure instanceof DOMException) throw new Error('This photo could not be decoded. Try a JPEG, PNG or WebP.');
    throw failure;
  } finally { URL.revokeObjectURL(url); }
}

function prepareAudio(file: File) {
  const extension = file.name.split('.').pop()?.toLowerCase();
  if (extension !== 'mp3' && extension !== 'm4a' && extension !== 'wav') {
    throw new Error('Choose an MP3, M4A or WAV file.');
  }
  if (!file.size || file.size > MAX_AUDIO) throw new Error('Choose an audio file of up to 15 MB.');
  const types: readonly string[] = audioTypes[extension];
  if (file.type && file.type !== 'application/octet-stream' && !types.includes(file.type)) {
    throw new Error('The file type does not match the audio extension.');
  }
  return { blob: file.slice(0, file.size, types[0]), extension };
}

export async function upload(file: File, kind: 'photo' | 'audio', status: (text: string) => void) {
  status(kind === 'photo' ? 'Compressing photo…' : 'Checking audio file…');
  const { blob, extension } = kind === 'photo' ? await compress(file) : prepareAudio(file);
  status('Preparing private upload…');
  const ticket = await api<{ path: string; url: string; mime: string }>('admin', 'upload', { extension, size: blob.size });
  const form = new FormData();
  form.append('cacheControl', '0');
  form.append('', blob.slice(0, blob.size, ticket.mime), `media.${extension}`);
  status('Uploading directly to storage…');
  let result: Response;
  try {
    result = await fetch(ticket.url, { method: 'PUT', body: form, headers: { 'x-upsert': 'false' },
      referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(180000) });
  } catch { throw new Error('The upload timed out or lost connection. Try again.'); }
  if (!result.ok) throw new Error('Storage rejected the upload. Check the file and try again.');
  return ticket.path;
}
