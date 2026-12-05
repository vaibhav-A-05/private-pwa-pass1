import type { Role } from '@/lib/model';

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export function errorText(error: unknown) {
  return error instanceof Error ? error.message : 'Something went wrong. Try again.';
}

export async function api<T>(role: Role, action: string, data?: unknown, signal?: AbortSignal): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api/${role}/${action}`, {
      cache: 'no-store', signal: signal ?? AbortSignal.timeout(35000),
      method: data === undefined ? 'GET' : 'POST',
      ...(data !== undefined ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) } : {}),
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new Error('Could not reach the app. Check your connection and try again.');
  }
  const result = await response.json().catch(() => null);
  if (!response.ok || result == null) {
    if (response.status === 401 && action !== 'login' && action !== 'session') {
      window.dispatchEvent(new Event(`session-expired-${role}`));
    }
    throw new ApiError(response.status, result?.error || 'The request could not finish. Try again.');
  }
  return result as T;
}
