'use client';

import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { project, type Role } from '@/lib/model';
import { api, ApiError, errorText } from './api';

export function Problem({ message, retry }: { message?: string; retry?: () => void }) {
  if (!message) return null;
  return <div className="problem" role="alert"><p>{message}</p>{retry && <button type="button" onClick={retry}>Try again</button>}</div>;
}

export function Status({ children }: { children: ReactNode }) {
  return <p role="status" className="muted">{children}</p>;
}

export function Gate({ role, children }: { role: Role; children: ReactNode }) {
  const [state, setState] = useState<'checking' | 'locked' | 'open' | 'error'>('checking');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const check = useCallback(async (signal?: AbortSignal) => {
    setState('checking'); setError('');
    try { await api(role, 'session', undefined, signal); if (!signal?.aborted) setState('open'); }
    catch (failure) {
      if (signal?.aborted) return;
      if (failure instanceof ApiError && failure.status === 401) setState('locked');
      else { setError(errorText(failure)); setState('error'); }
    }
  }, [role]);

  useEffect(() => {
    const controller = new AbortController();
    void check(controller.signal);
    const expire = () => { setError('Your session ended. Enter your passcode again.'); setState('locked'); };
    window.addEventListener(`session-expired-${role}`, expire);
    return () => { controller.abort(); window.removeEventListener(`session-expired-${role}`, expire); };
  }, [check, role]);

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const code = new FormData(event.currentTarget).get('code');
    setBusy(true); setError('');
    try { await api(role, 'login', { code }); setState('open'); }
    catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }

  async function logout() {
    setBusy(true); setError('');
    try { await api(role, 'logout', {}); setState('locked'); }
    catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }

  const admin = role === 'admin';
  if (state === 'open') return <main className="frame">
    <header className="app-header">
      <div><p className="muted">{admin ? project.appName : `For ${project.herName}`}</p>
        <h1>{admin ? `${project.adminName}’s dashboard` : project.appName}</h1></div>
      <button type="button" onClick={logout} disabled={busy}>{busy ? 'Signing out…' : 'Sign out'}</button>
    </header>
    <Problem message={error} />
    {children}
  </main>;

  return <main className="frame gate">
    <div className="panel flow">
      <h1>{admin ? 'Admin sign-in' : project.appName}</h1>
      {state === 'checking' && <Status>Checking your session…</Status>}
      <Problem message={error} retry={state === 'error' ? () => void check() : undefined} />
      {state === 'locked' && <form className="flow" onSubmit={login}>
        <label>Passcode<input name="code" type="password" autoComplete="current-password" required
          minLength={8} maxLength={128} disabled={busy} /></label>
        <button className="primary" disabled={busy}>{busy ? 'Checking passcode…' : 'Enter'}</button>
      </form>}
    </div>
  </main>;
}

export function useResource<T>(role: Role, action: string) {
  const [data, setData] = useState<T>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const refresh = useCallback(async (signal?: AbortSignal) => {
    setLoading(true); setError('');
    try {
      const result = await api<T>(role, action, undefined, signal);
      if (!signal?.aborted) setData(result);
      return result;
    } catch (failure) {
      if (!signal?.aborted) setError(errorText(failure));
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [role, action]);

  useEffect(() => {
    const controller = new AbortController();
    void refresh(controller.signal);
    return () => controller.abort();
  }, [refresh]);

  return { data, setData, loading, error, refresh };
}
