'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Role, Station } from '@/lib/model';
import { api, errorText } from './api';
import { Problem, Status } from './ui';

function time(seconds: number) {
  const total = Number.isFinite(seconds) ? Math.floor(seconds) : 0;
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

export function Radio({ role, stations, visible = true }: { role: Role; stations: Station[]; visible?: boolean }) {
  const [selected, setSelected] = useState('');
  const active = stations.find(item => item.id === selected) ?? stations[0];
  const currentId = active?.id;
  const source = active?.audio_url;
  const revision = active?.audio_revision;
  const latestSource = useRef(source);
  const audio = useRef<HTMLAudioElement>(null);
  const generation = useRef(0);
  const [duration, setDuration] = useState(0);
  const [position, setPosition] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [error, setError] = useState('');
  const [ready, setReady] = useState(false);

  useEffect(() => { latestSource.current = source; }, [source]);

  const load = useCallback((url?: string | null) => {
    const player = audio.current!;
    generation.current++;
    player.pause();
    player.removeAttribute('src');
    if (url) player.src = url;
    player.load();
    setReady(Boolean(url));
    setDuration(0); setPosition(0); setPlaying(false); setBuffering(false); setRetrying(false);
    setError(url ? '' : 'Audio is unavailable. Reload the track to try again.');
  }, []);

  useEffect(() => {
    if (visible && currentId) load(latestSource.current);
    else if (audio.current) {
      generation.current++;
      audio.current.pause();
      audio.current.removeAttribute('src');
      audio.current.load();
      setPlaying(false); setBuffering(false); setReady(false);
    }
  }, [currentId, revision, load, visible]);

  useEffect(() => {
    const player = audio.current;
    return () => { generation.current++; player?.pause(); };
  }, []);

  function select(station: Station) {
    if (station.id === currentId) return;
    audio.current?.pause();
    setSelected(station.id);
  }

  async function toggle() {
    const player = audio.current!;
    if (!player.paused) { player.pause(); return; }
    const attempt = generation.current;
    setBuffering(true); setError('');
    try { await player.play(); }
    catch (failure) {
      if (attempt !== generation.current || (failure instanceof DOMException && failure.name === 'AbortError')) return;
      setBuffering(false);
      setError(failure instanceof DOMException && failure.name === 'NotAllowedError'
        ? 'Tap Play to allow audio on this device.' : 'Playback failed. Reload the track or choose another station.');
    }
  }

  async function retry() {
    if (!currentId) return;
    const attempt = ++generation.current;
    setRetrying(true); setError('');
    try {
      const { url } = await api<{ url: string }>(role, `audio?id=${encodeURIComponent(currentId)}`);
      if (generation.current === attempt) load(url);
    } catch (failure) {
      if (generation.current === attempt) setError(errorText(failure));
    } finally {
      if (generation.current === attempt) setRetrying(false);
    }
  }

  const updateDuration = () => {
    const value = audio.current?.duration ?? 0;
    setDuration(Number.isFinite(value) ? value : 0);
  };

  return <section hidden={!visible} className="flow">
    {active ? <>
      <div className="stations" role="group" aria-label="Choose a station">
        {stations.map(station => <button key={station.id} type="button" aria-pressed={station.id === currentId}
          onClick={() => select(station)}>{station.frequency} · {station.title}</button>)}
      </div>
      <div className="panel flow">
        <div><p className="muted">{active.frequency}</p><h3>{active.title}</h3></div>
        {active.companion_note && <p className="multiline">{active.companion_note}</p>}
        <label>Playback position
          <input type="range" min={0} max={duration || 1} step={0.1} value={Math.min(position, duration)}
            disabled={!duration || retrying} onChange={event => {
              if (!audio.current) return;
              const next = Number(event.target.value);
              try { audio.current.currentTime = next; setPosition(next); }
              catch { setError('Seeking is unavailable until the audio loads.'); }
            }} />
        </label>
        <p className="time"><span>{time(position)}</span><span>{duration ? time(duration) : '—'}</span></p>
        <div className="actions">
          <button type="button" className="primary" disabled={retrying || !ready}
            onClick={() => void toggle()}>{playing ? 'Pause' : 'Play'}</button>
          <button type="button" disabled={retrying} onClick={() => void retry()}>{retrying ? 'Reloading…' : 'Reload track'}</button>
        </div>
        {buffering && <Status>Buffering audio…</Status>}
        <Problem message={error} />
      </div>
    </> : <Status>No stations have been added yet.</Status>}
    <audio ref={audio} preload="metadata"
      onLoadedMetadata={updateDuration} onDurationChange={updateDuration}
      onTimeUpdate={event => setPosition(event.currentTarget.currentTime)}
      onPlay={() => setPlaying(true)}
      onPlaying={() => { setPlaying(true); setBuffering(false); }}
      onCanPlay={() => setBuffering(false)}
      onWaiting={event => { if (!event.currentTarget.paused) setBuffering(true); }}
      onStalled={event => { if (!event.currentTarget.paused) setBuffering(true); }}
      onPause={() => { setPlaying(false); setBuffering(false); }}
      onEnded={() => { setPlaying(false); setBuffering(false); }}
      onError={event => {
        if (!event.currentTarget.getAttribute('src') || !event.currentTarget.error) return;
        setPlaying(false); setBuffering(false); setError('Audio could not load. Reload the track or choose another station.');
      }} />
  </section>;
}
