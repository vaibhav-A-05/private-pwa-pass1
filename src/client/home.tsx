'use client';

import { useEffect, useRef, useState } from 'react';
import { elapsedSince, greeting } from '@/lib/calendar';
import { moods, tabs, type Content, type Mood, type Note, type Polaroid, type Tab } from '@/lib/model';
import { api, errorText } from './api';
import { Gate, Problem, Status, useResource } from './ui';
import { Radio } from './radio';

const units = ['Years', 'Months', 'Days', 'Hours', 'Minutes', 'Seconds'];

function Counter({ start, now }: { start: string; now: Date }) {
  return <dl className="counter">
    {elapsedSince(start, now).map((value, index) => <div key={units[index]}><dt>{units[index]}</dt>
      <dd>{String(value).padStart(2, '0')}</dd></div>)}
  </dl>;
}

function PhotoCard({ item }: { item: Polaroid }) {
  const [flipped, setFlipped] = useState(false);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [override, setOverride] = useState('');
  const [error, setError] = useState('');
  useEffect(() => { setFailed(false); setOverride(''); setError(''); }, [item.photo_url]);
  const photo = override || item.photo_url;
  async function reload() {
    setBusy(true); setError('');
    try {
      const { url } = await api<{ url: string }>('her', `photo?id=${item.id}`);
      setOverride(url); setFailed(false);
    } catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  }
  return <div className="panel flow">
    <button type="button" className="photo-card" aria-pressed={flipped} onClick={() => setFlipped(value => !value)}>
      {flipped ? <span className="photo-back multiline">{item.back_note || 'No story was added to this memory.'}</span> : <>
        {photo && !failed
          // Signed Supabase URLs are loaded directly and never sent through an image optimizer.
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={photo} alt="" loading="lazy" onError={() => setFailed(true)} />
          : <span className="photo-back">Photo unavailable</span>}
        {item.front_caption && <span>{item.front_caption}</span>}
      </>}
      <span className="muted">{flipped ? 'Show photo' : 'Read the story'}</span>
    </button>
    {!flipped && (failed || !photo) && <button type="button" onClick={() => void reload()} disabled={busy}>
      {busy ? 'Reloading photo…' : 'Reload photo'}</button>}
    <Problem message={error} />
  </div>;
}

function HomeContent() {
  const { data, error, loading, refresh } = useResource<Content>('her', 'content');
  const [tab, setTab] = useState<Tab>('miss-you');
  const [now, setNow] = useState<Date>();
  const [mood, setMood] = useState<Mood>('Need a hug');
  const [note, setNote] = useState<Pick<Note, 'id' | 'message'> | null>();
  const [pingError, setPingError] = useState('');
  const [sending, setSending] = useState(false);
  const pendingPing = useRef<{ id: string; mood: Mood } | null>(null);

  useEffect(() => {
    const sync = () => {
      const next = tabs.find(item => `#${item.id}` === location.hash);
      setTab(next?.id ?? 'miss-you');
    };
    sync();
    window.addEventListener('hashchange', sync);
    setNow(new Date());
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => { clearInterval(timer); window.removeEventListener('hashchange', sync); };
  }, []);

  async function sendPing() {
    if (sending) return;
    pendingPing.current ??= { mood, id: crypto.randomUUID() };
    setSending(true); setPingError('');
    try {
      const response = await api<{ note: Pick<Note, 'id' | 'message'> | null }>('her', 'ping', pendingPing.current);
      pendingPing.current = null;
      setNote(response.note);
    } catch (failure) { setPingError(errorText(failure)); }
    finally { setSending(false); }
  }

  return <>
    <div className="flow with-nav">
      <div className="heading-row"><h2>{tabs.find(item => item.id === tab)?.label}</h2>
        <button type="button" onClick={() => void refresh()} disabled={loading}>{loading ? 'Refreshing…' : 'Refresh'}</button></div>
      <Problem message={error} retry={() => void refresh()} />
      {!data && loading && <Status>Loading your space…</Status>}
      {data && <>
        {tab === 'miss-you' && <div className="flow">
          <section className="panel flow">
            <h3>{now ? `${greeting(now.getHours())}, ${data.settings.nickname}` : data.settings.nickname}</h3>
            {data.settings.welcome_text && <p className="multiline">{data.settings.welcome_text}</p>}
            <h4>Together for</h4>
            {now ? <Counter start={data.settings.start_date} now={now} /> : <Status>Starting the counter…</Status>}
          </section>
          <section className="panel flow" aria-label="Send an I Miss You ping">
            <fieldset disabled={sending || !!pingError}>
              <legend>How are you feeling?</legend>
              <div className="moods">{moods.map(item => <label key={item} className="pill">
                <input type="radio" name="mood" checked={item === mood} onChange={() => setMood(item)} />
                <span>{item}</span></label>)}</div>
            </fieldset>
            <button className="primary" type="button" onClick={() => void sendPing()} disabled={sending}>
              {sending ? 'Sending…' : pingError ? 'Retry I Miss You' : 'I Miss You'}</button>
            <Problem message={pingError} />
            <div aria-live="polite">
              {note && <blockquote className="note multiline">{note.message}</blockquote>}
              {note === null && <p className="muted">Ping sent. There are no love notes available yet.</p>}
            </div>
          </section>
          <section className="flow"><h3>Polaroids</h3>
            {data.polaroids.length ? <div className="photo-grid">
              {data.polaroids.map(item => <PhotoCard key={item.id} item={item} />)}
            </div> : <Status>No polaroids have been added yet.</Status>}
          </section>
        </div>}
        <Radio role="her" stations={data.stations} visible={tab === 'love-fm'} />
      </>}
    </div>
    <nav className="bottom-nav" aria-label="Main navigation">
      {tabs.map(item => <a key={item.id} href={`#${item.id}`} aria-current={item.id === tab ? 'page' : undefined}
        onClick={() => { setTab(item.id); window.scrollTo(0, 0); }}>{item.label}</a>)}
    </nav>
  </>;
}

export default function Home() {
  return <Gate role="her"><HomeContent /></Gate>;
}
