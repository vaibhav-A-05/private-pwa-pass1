'use client';

import { useState, type FormEvent, type ReactNode } from 'react';
import type { Dashboard, Note, Ping, Polaroid, Settings, Station } from '@/lib/model';
import { api, errorText } from './api';
import { Gate, Problem, Status, useResource } from './ui';
import { Radio } from './radio';
import { upload } from './upload';

type Action = { ok: boolean; cleanupPending?: boolean };
type Run = (operation: (status: (message: string) => void) => Promise<Action>, success?: () => void) => Promise<void>;
const sections = ['Live Pings', 'Love Notes', 'Polaroids', 'Love FM Stations', 'Settings'] as const;
const value = (form: FormData, name: string) => String(form.get(name) ?? '');
function fileFrom(form: FormData) {
  const file = form.get('file');
  return file instanceof File && file.size ? file : undefined;
}

function submit(handler: (data: FormData, form: HTMLFormElement) => void) {
  return (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    handler(new FormData(event.currentTarget), event.currentTarget);
  };
}

function DeleteButton({ label, remove }: { label: string; remove: () => void }) {
  const [confirm, setConfirm] = useState(false);
  return confirm ? <div className="actions" role="group" aria-label={`Confirm deleting ${label}`}>
    <button type="button" className="danger" onClick={() => { remove(); setConfirm(false); }}>Confirm delete</button>
    <button type="button" onClick={() => setConfirm(false)}>Cancel</button>
  </div> : <button type="button" className="danger" onClick={() => setConfirm(true)}>Delete {label}</button>;
}

function Pings({ initial }: { initial: Pick<Dashboard, 'pings' | 'nextBefore'> }) {
  const [feed, setFeed] = useState(initial);
  const [busy, setBusy] = useState<'refresh' | 'older'>();
  const [error, setError] = useState('');
  async function get(older: boolean) {
    setBusy(older ? 'older' : 'refresh'); setError('');
    try {
      const result = await api<{ pings: Ping[]; nextBefore: number | null }>('admin',
        older ? `pings?before=${feed.nextBefore}` : 'pings');
      setFeed(older ? { ...result, pings: [...feed.pings, ...result.pings] } : result);
    } catch (failure) { setError(errorText(failure)); }
    finally { setBusy(undefined); }
  }
  return <section className="flow">
    <div className="heading-row"><h2>Live Pings</h2>
      <button type="button" disabled={!!busy} onClick={() => void get(false)}>{busy === 'refresh' ? 'Refreshing…' : 'Refresh pings'}</button></div>
    <Problem message={error} />
    {!feed.pings.length ? <Status>No pings have arrived yet.</Status> :
      <ul className="flow">{feed.pings.map(ping => <li key={ping.id} className="panel heading-row">
        <time dateTime={ping.created_at}>{new Date(ping.created_at).toLocaleString()}</time>
        <span className="tag">{ping.mood}</span></li>)}</ul>}
    {feed.nextBefore !== null && <button type="button" disabled={!!busy} onClick={() => void get(true)}>
      {busy === 'older' ? 'Loading older pings…' : 'Load older pings'}</button>}
  </section>;
}

function NoteForm({ item, run }: { item?: Note; run: Run }) {
  const [active, setActive] = useState(item?.active ?? true);
  return <div className="panel flow">
    <h3>{item ? 'Edit love note' : 'New love note'}</h3>
    <form className="flow" onSubmit={submit((data, form) => void run(
      () => api('admin', 'notes', { op: item ? 'edit' : 'create', id: item?.id, message: value(data, 'message'), active }),
      () => { if (!item) { form.reset(); setActive(true); } },
    ))}>
      <label>Message<textarea name="message" defaultValue={item?.message} maxLength={2000} required /></label>
      <label className="checkbox"><input name="active" type="checkbox" checked={active}
        onChange={event => setActive(event.target.checked)} /> {active ? 'Active' : 'Inactive'}</label>
      <button className="primary">{item ? 'Save note' : 'Add note'}</button>
    </form>
    {item && <DeleteButton label="note" remove={() => void run(() => api('admin', 'notes', { op: 'delete', id: item.id }))} />}
  </div>;
}

function PhotoForm({ item, run, first, last }: { item?: Polaroid; run: Run; first?: boolean; last?: boolean }) {
  const [failed, setFailed] = useState(false);
  return <div className="panel flow">
    <h3>{item ? 'Edit polaroid' : 'New polaroid'}</h3>
    {item && (item.photo_url && !failed
      // eslint-disable-next-line @next/next/no-img-element
      ? <img className="admin-photo" src={item.photo_url} alt="" loading="lazy" onError={() => setFailed(true)} />
      : <Status>Photo unavailable. Refresh the dashboard to retry.</Status>)}
    <form className="flow" onSubmit={submit((data, form) => void run(async status => {
      const file = fileFrom(data);
      const path = file ? await upload(file, 'photo', status) : undefined;
      status('Saving polaroid…');
      return api('admin', 'polaroids', { op: item ? 'edit' : 'create', id: item?.id, path,
        front_caption: value(data, 'caption'), back_note: value(data, 'story') });
    }, () => { if (!item) form.reset(); }))}>
      {!item && <label>Photo<input type="file" name="file" accept="image/*" required /></label>}
      <label>Front caption<input name="caption" defaultValue={item?.front_caption} maxLength={160} /></label>
      <label>Back story<textarea name="story" defaultValue={item?.back_note} maxLength={2000} /></label>
      <button className="primary">{item ? 'Save polaroid' : 'Add polaroid'}</button>
    </form>
    {item && <div className="actions">
      <button type="button" disabled={first} onClick={() => void run(() => api('admin', 'polaroids', { op: 'up', id: item.id }))}>Move Up</button>
      <button type="button" disabled={last} onClick={() => void run(() => api('admin', 'polaroids', { op: 'down', id: item.id }))}>Move Down</button>
      <DeleteButton label="polaroid" remove={() => void run(() => api('admin', 'polaroids', { op: 'delete', id: item.id }))} />
    </div>}
  </div>;
}

function StationForm({ item, run }: { item?: Station; run: Run }) {
  return <div className="panel flow">
    <h3>{item ? `Edit ${item.title}` : 'New station'}</h3>
    <form className="flow" onSubmit={submit((data, form) => void run(async status => {
      const file = fileFrom(data);
      const path = file ? await upload(file, 'audio', status) : undefined;
      status('Saving station…');
      return api('admin', 'stations', { op: item ? 'edit' : 'create', id: item?.id, path,
        frequency: value(data, 'frequency'), title: value(data, 'title'), companion_note: value(data, 'companion') });
    }, () => {
      if (!item) form.reset();
      else if (form.elements.namedItem('file') instanceof HTMLInputElement) {
        (form.elements.namedItem('file') as HTMLInputElement).value = '';
      }
    }))}>
      <div className="two-columns">
        <label>Frequency<input name="frequency" defaultValue={item?.frequency} required maxLength={20} /></label>
        <label>Title<input name="title" defaultValue={item?.title} required maxLength={120} /></label>
      </div>
      <label>Companion note<textarea name="companion" defaultValue={item?.companion_note} maxLength={2000} /></label>
      <label>{item ? 'Replace audio (optional)' : 'Audio file'}
        <input type="file" name="file" accept=".mp3,.m4a,.wav,audio/mpeg,audio/mp4,audio/wav,audio/x-m4a,audio/x-wav" required={!item} />
      </label>
      <p className="muted">MP3, M4A or WAV · up to 15 MB</p>
      <button className="primary">{item ? 'Save station' : 'Add station'}</button>
    </form>
    {item && <DeleteButton label="station" remove={() => void run(() => api('admin', 'stations', { op: 'delete', id: item.id }))} />}
  </div>;
}

function SettingsForm({ settings, run }: { settings: Settings; run: Run }) {
  return <form className="panel flow" onSubmit={submit((data, form) => void run(
    () => api('admin', 'settings', { nickname: value(data, 'nickname'), welcome_text: value(data, 'welcome'),
      start_date: value(data, 'start'), herPasscode: value(data, 'her') || undefined,
      adminPasscode: value(data, 'admin') || undefined }),
    () => {
      for (const name of ['her', 'admin']) {
        const field = form.elements.namedItem(name);
        if (field instanceof HTMLInputElement) field.value = '';
      }
    },
  ))}>
    <label>Nickname<input name="nickname" defaultValue={settings.nickname} maxLength={60} required /></label>
    <label>Relationship start date<input name="start" type="date" defaultValue={settings.start_date}
      min="0001-01-01" max="9999-12-31" required /></label>
    <label>Welcome text<textarea name="welcome" defaultValue={settings.welcome_text} maxLength={1000} /></label>
    <div className="flow">
      <h3>Rotate passcodes</h3>
      <p className="muted">Fill in either field to change that passcode. Use 8 to 128 characters.</p>
      <label>New her passcode<input name="her" type="password" autoComplete="new-password" minLength={8} maxLength={128} /></label>
      <label>New admin passcode<input name="admin" type="password" autoComplete="new-password" minLength={8} maxLength={128} /></label>
    </div>
    <button className="primary">Save settings</button>
  </form>;
}

function AdminContent() {
  const { data, loading, error, refresh } = useResource<Dashboard & { cleanupPending: boolean }>('admin', 'dashboard');
  const [section, setSection] = useState<typeof sections[number]>('Live Pings');
  const [message, setMessage] = useState('');
  const [actionError, setActionError] = useState('');
  const [busy, setBusy] = useState(false);

  const run: Run = async (operation, success) => {
    setBusy(true); setActionError(''); setMessage('Saving…');
    try {
      const result = await operation(setMessage);
      success?.();
      setMessage(result.cleanupPending ? 'Saved. Storage cleanup will retry when you refresh.' : 'Saved.');
      await refresh();
    } catch (failure) {
      setMessage(''); setActionError(errorText(failure));
      // Inline forms may be near the bottom of a long list.
      document.getElementById('admin-feedback')?.scrollIntoView({ block: 'nearest' });
    } finally { setBusy(false); }
  };

  let panel: ReactNode;
  if (data) {
    switch (section) {
      case 'Live Pings': panel = <Pings initial={data} key={data.pings[0]?.id ?? 'empty'} />; break;
      case 'Love Notes': panel = <>
        <h2>Love Notes</h2><NoteForm run={run} />
        {data.notes.length ? data.notes.map(item => <NoteForm key={JSON.stringify(item)} item={item} run={run} />)
          : <Status>No love notes have been added yet.</Status>}
      </>; break;
      case 'Polaroids': panel = <>
        <h2>Polaroids</h2><PhotoForm run={run} />
        {data.polaroids.length ? data.polaroids.map((item, index) =>
          <PhotoForm key={JSON.stringify([item.id, item.front_caption, item.back_note, item.photo_url])} item={item}
            run={run} first={index === 0} last={index === data.polaroids.length - 1} />)
          : <Status>No polaroids have been added yet.</Status>}
      </>; break;
      case 'Love FM Stations': panel = <>
        <h2>Love FM Stations</h2><StationForm run={run} />
        {!!data.stations.length && <h3>Audio preview</h3>}
        <Radio stations={data.stations} role="admin" />
        {data.stations.map(item => <StationForm key={JSON.stringify([item.id, item.title, item.frequency, item.companion_note])}
          item={item} run={run} />)}
      </>; break;
      case 'Settings': panel = <>
        <h2>Settings</h2><SettingsForm settings={data.settings} key={JSON.stringify(data.settings)} run={run} />
      </>; break;
    }
  }

  return <div className="flow">
    <div className="heading-row">
      <nav className="admin-nav" aria-label="Dashboard sections">
        {sections.map(name => <button type="button" key={name} aria-pressed={section === name} disabled={busy}
          onClick={() => { setSection(name); setMessage(''); setActionError(''); }}>{name}</button>)}
      </nav>
      <button type="button" disabled={loading || busy} onClick={() => void refresh()}>{loading ? 'Refreshing…' : 'Refresh dashboard'}</button>
    </div>
    <div id="admin-feedback" className={message || actionError ? 'flow' : undefined}>
      {message && <Status>{message}</Status>}<Problem message={actionError} />
    </div>
    <Problem message={error} retry={() => void refresh()} />
    {data?.cleanupPending && <Status>Some media cleanup is pending. Refresh the dashboard to retry.</Status>}
    {loading && !data && <Status>Loading dashboard…</Status>}
    {data && <fieldset disabled={busy} className="flow" aria-label={section}>{panel}</fieldset>}
  </div>;
}

export default function Admin() {
  return <Gate role="admin"><AdminContent /></Gate>;
}
