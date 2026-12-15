'use client';
import * as React from 'react';
import { toast } from 'sonner';
import { ExternalLink, Loader2, Mic, Pause, Play, Send, Trash2 } from 'lucide-react';
import { Avatar } from '@/components/ui/primitives';
import { getFileUrlAction } from '@/app/actions/tasks';
import type { Attachment } from '@/lib/types';
import { cn } from '@/lib/utils';

/** Comment body saved with a voice note (also what notifications and WhatsApp show). */
export const VOICE_BODY = '🎤 Voice note';
export const VOICE_MAX_SECONDS = 5 * 60;
const BARS = 40;

export function isVoiceNote(a: Attachment) {
  return a.kind === 'file' && !!a.mime_type?.startsWith('audio/') && a.duration_ms != null;
}

export function fmtClock(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function driveFileId(a: Attachment) {
  const m = a.storage_path ? /^[0-9a-f-]{36}\/gdrive\/([A-Za-z0-9_-]+)\//.exec(a.storage_path) : null;
  return m?.[1] ?? null;
}

/** Recording format the browser supports, best first (AAC in MP4 plays on every phone). */
function pickMime() {
  if (typeof MediaRecorder === 'undefined') return null;
  const prefs = ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus'];
  return prefs.find((t) => MediaRecorder.isTypeSupported(t)) ?? '';
}

export interface RecordedVoice {
  file: File;
  duration_ms: number;
  waveform: number[];
}

/* ------------------------------------------------------------------ recorder */

type RecState = 'idle' | 'starting' | 'recording';

/**
 * WhatsApp-style recorder. Tap the mic to start; while recording a bar shows a red dot, the
 * timer and a live waveform, with Delete and Send. Stops by itself at 5 minutes.
 */
export function useVoiceRecorder(onRecorded: (v: RecordedVoice) => void) {
  const [state, setState] = React.useState<RecState>('idle');
  const [elapsed, setElapsed] = React.useState(0);
  const [live, setLive] = React.useState<number[]>([]);
  const r = React.useRef<{
    rec?: MediaRecorder; stream?: MediaStream; ctx?: AudioContext; chunks: Blob[]; levels: number[];
    started: number; timer?: number; send: boolean; mime: string;
  }>({ chunks: [], levels: [], started: 0, send: false, mime: '' });
  const onRecordedRef = React.useRef(onRecorded);
  onRecordedRef.current = onRecorded;

  const cleanup = React.useCallback(() => {
    const x = r.current;
    if (x.timer) window.clearInterval(x.timer);
    x.stream?.getTracks().forEach((t) => t.stop());
    x.ctx?.close().catch(() => {});
    x.rec = undefined; x.stream = undefined; x.ctx = undefined; x.timer = undefined;
  }, []);

  React.useEffect(() => () => { r.current.send = false; try { r.current.rec?.stop(); } catch {} cleanup(); }, [cleanup]);

  const start = React.useCallback(async () => {
    if (state !== 'idle') return;
    const mime = pickMime();
    if (mime === null || !navigator.mediaDevices?.getUserMedia) {
      toast.error('This browser can’t record voice notes. Try Chrome or Safari.');
      return;
    }
    setState('starting');
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch (e) {
      setState('idle');
      const name = (e as DOMException)?.name;
      toast.error(name === 'NotAllowedError' || name === 'SecurityError'
        ? 'Microphone is blocked. Allow microphone access for this site in your browser settings, then try again.'
        : name === 'NotFoundError' ? 'No microphone found on this device.' : 'Could not start the microphone.');
      return;
    }
    const x = r.current;
    x.stream = stream; x.chunks = []; x.levels = []; x.send = false;
    let rec: MediaRecorder;
    try {
      rec = mime ? new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: 48000 }) : new MediaRecorder(stream);
    } catch {
      rec = new MediaRecorder(stream);
    }
    x.rec = rec;
    x.mime = (rec.mimeType || mime || 'audio/webm').split(';')[0];
    rec.ondataavailable = (e) => { if (e.data.size) x.chunks.push(e.data); };
    rec.onstop = () => {
      const duration_ms = Math.min(Date.now() - x.started, VOICE_MAX_SECONDS * 1000);
      const blob = new Blob(x.chunks, { type: x.mime });
      const levels = x.levels.slice();
      const send = x.send;
      cleanup();
      setState('idle'); setElapsed(0); setLive([]);
      if (!send) return;
      if (duration_ms < 700 || !blob.size) { toast.message('Voice note too short — hold on a moment longer.'); return; }
      const ext = x.mime.includes('mp4') ? 'm4a' : x.mime.includes('ogg') ? 'ogg' : 'webm';
      const d = new Date(), pad = (n: number) => String(n).padStart(2, '0');
      const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}.${pad(d.getMinutes())}`;
      const file = new File([blob], `Voice note ${stamp}.${ext}`, { type: x.mime });
      onRecordedRef.current({ file, duration_ms, waveform: toWaveform(levels) });
    };

    // live level meter
    try {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AC();
      const src = ctx.createMediaStreamSource(stream);
      const an = ctx.createAnalyser();
      an.fftSize = 1024;
      src.connect(an);
      x.ctx = ctx;
      const buf = new Uint8Array(an.fftSize);
      x.timer = window.setInterval(() => {
        an.getByteTimeDomainData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i++) { const v = (buf[i] - 128) / 128; sum += v * v; }
        const level = Math.min(1, Math.sqrt(sum / buf.length) * 3.2);
        x.levels.push(level);
        setLive((l) => [...l.slice(-31), level]);
        const ms = Date.now() - x.started;
        setElapsed(ms);
        if (ms >= VOICE_MAX_SECONDS * 1000 && x.rec?.state === 'recording') { x.send = true; x.rec.stop(); }
      }, 90);
    } catch {
      x.timer = window.setInterval(() => {
        const ms = Date.now() - x.started;
        x.levels.push(0.4);
        setElapsed(ms);
        if (ms >= VOICE_MAX_SECONDS * 1000 && x.rec?.state === 'recording') { x.send = true; x.rec.stop(); }
      }, 90);
    }
    x.started = Date.now();
    rec.start(250);
    setState('recording');
    navigator.vibrate?.(30);
  }, [state, cleanup]);

  const finish = React.useCallback((send: boolean) => {
    const x = r.current;
    x.send = send;
    if (x.rec && x.rec.state !== 'inactive') x.rec.stop();
    else { cleanup(); setState('idle'); }
  }, [cleanup]);

  return { state, elapsed, live, start, send: () => finish(true), cancel: () => finish(false) };
}

function toWaveform(levels: number[]) {
  if (!levels.length) return Array.from({ length: BARS }, () => 20);
  const out: number[] = [];
  for (let i = 0; i < BARS; i++) {
    const a = Math.floor((i * levels.length) / BARS);
    const b = Math.max(a + 1, Math.floor(((i + 1) * levels.length) / BARS));
    out.push(Math.max(...levels.slice(a, b)));
  }
  const peak = Math.max(...out, 0.05);
  return out.map((v) => Math.round(8 + (v / peak) * 92));
}

export function MicButton({ onClick, disabled, busy, className }: { onClick: () => void; disabled?: boolean; busy?: boolean; className?: string }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled}
      className={cn('inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-50', className)}
      aria-label="Record a voice note" title="Record a voice note">
      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mic className="h-4 w-4" />}
    </button>
  );
}

/** The bar shown in the comment box while recording. */
export function RecordingBar({ elapsed, live, onCancel, onSend }: { elapsed: number; live: number[]; onCancel: () => void; onSend: () => void }) {
  const bars = [...Array.from({ length: Math.max(0, 32 - live.length) }, () => 0), ...live];
  return (
    <div className="flex items-center gap-2 px-2 py-1.5" role="status" aria-live="polite">
      <button type="button" onClick={onCancel} className="rounded-full p-2 text-slate-500 hover:bg-red-50 hover:text-red-600" aria-label="Delete recording" title="Delete">
        <Trash2 className="h-4 w-4" />
      </button>
      <span className="relative flex h-2.5 w-2.5 shrink-0">
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-400 opacity-75" />
        <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-red-500" />
      </span>
      <span className="w-11 shrink-0 text-sm font-medium tabular-nums text-slate-700">{fmtClock(elapsed)}</span>
      <div className="flex h-7 min-w-0 flex-1 items-center gap-[2px] overflow-hidden">
        {bars.map((v, i) => (
          <span key={i} className="w-[3px] shrink-0 rounded-full bg-emerald-500" style={{ height: `${Math.max(10, Math.round(v * 100))}%`, opacity: v ? 1 : 0.25 }} />
        ))}
      </div>
      <span className="hidden text-xs text-slate-400 sm:inline">max {VOICE_MAX_SECONDS / 60} min</span>
      <button type="button" onClick={onSend}
        className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white shadow-sm hover:bg-emerald-700"
        aria-label="Send voice note" title="Send">
        <Send className="h-4 w-4" />
      </button>
    </div>
  );
}

/* ------------------------------------------------------------------ player */

const PLAY_EVENT = 'nthlift-voice-play';
const SPEEDS = [1, 1.5, 2];

function fallbackWave(seed: string) {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return Array.from({ length: BARS }, (_, i) => { h = (h * 1103515245 + 12345) >>> 0; return 20 + ((h >>> 8) % 70) * (0.6 + 0.4 * Math.sin(i / 3)); });
}

/** WhatsApp-style voice-note bubble for a task comment attachment. */
export function VoiceNotePlayer({ a, avatar }: { a: Attachment; avatar?: { name?: string | null; src?: string | null } }) {
  const driveId = driveFileId(a);
  const resolveSrc = React.useCallback(async () => {
    if (driveId) return `/api/files/${a.id}`;
    const r = await getFileUrlAction(a.id);
    if (!r.ok) throw new Error(r.error);
    return r.data!.url;
  }, [a.id, driveId]);
  return (
    <VoiceBubble id={a.id} durationMs={a.duration_ms ?? 0} waveform={a.waveform} resolveSrc={resolveSrc}
      openUrl={driveId ? `/api/files/${a.id}/open` : null} avatar={avatar} />
  );
}

/** WhatsApp-style voice-note bubble: play/pause, waveform you can tap to seek, time and speed. */
export function VoiceBubble({ id, durationMs, waveform, resolveSrc, openUrl, avatar, className }: {
  id: string; durationMs: number; waveform?: number[] | null; resolveSrc: () => Promise<string>;
  openUrl?: string | null; avatar?: { name?: string | null; src?: string | null }; className?: string;
}) {
  const audioRef = React.useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  const [pos, setPos] = React.useState(0);
  const [speed, setSpeed] = React.useState(1);
  const [metaMs, setMetaMs] = React.useState(0);
  const total = durationMs || metaMs;
  const wave = React.useMemo(() => (waveform?.length ? waveform : fallbackWave(id)), [waveform, id]);

  React.useEffect(() => {
    const other = (e: Event) => { if ((e as CustomEvent).detail !== id) audioRef.current?.pause(); };
    window.addEventListener(PLAY_EVENT, other);
    return () => { window.removeEventListener(PLAY_EVENT, other); audioRef.current?.pause(); };
  }, [id]);

  async function ensureAudio() {
    if (audioRef.current) return audioRef.current;
    const src = await resolveSrc();
    const el = new Audio();
    el.preload = 'auto';
    el.src = src;
    el.playbackRate = speed;
    el.onloadedmetadata = () => { if (Number.isFinite(el.duration) && el.duration > 0) setMetaMs(el.duration * 1000); };
    el.ontimeupdate = () => setPos(el.currentTime * 1000);
    el.onplay = () => { setPlaying(true); window.dispatchEvent(new CustomEvent(PLAY_EVENT, { detail: id })); };
    el.onpause = () => setPlaying(false);
    el.onwaiting = () => setLoading(true);
    el.onplaying = () => setLoading(false);
    el.onended = () => { setPlaying(false); setPos(0); el.currentTime = 0; };
    el.onerror = () => {
      setLoading(false); setPlaying(false);
      if (openUrl) {
        toast.error('This phone can’t play this voice note here — opening it in Google Drive.', { duration: 4000 });
        window.open(openUrl, '_blank', 'noopener,noreferrer');
      } else toast.error('This device can’t play this voice note.');
    };
    audioRef.current = el;
    return el;
  }

  async function toggle() {
    try {
      const el = await ensureAudio();
      if (el.paused) { setLoading(true); await el.play(); setLoading(false); } else el.pause();
    } catch (e) {
      setLoading(false);
      if ((e as DOMException)?.name !== 'AbortError') toast.error((e as Error).message || 'Could not play the voice note');
    }
  }

  async function seek(e: React.MouseEvent<HTMLDivElement>) {
    if (!total) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const f = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    try {
      const el = await ensureAudio();
      el.currentTime = (f * total) / 1000;
      setPos(f * total);
      if (el.paused) { setLoading(true); await el.play(); setLoading(false); }
    } catch { setLoading(false); }
  }

  function cycleSpeed() {
    const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
    setSpeed(next);
    if (audioRef.current) audioRef.current.playbackRate = next;
  }

  const frac = total ? Math.min(1, pos / total) : 0;
  const started = playing || pos > 0;
  return (
    <div className={cn('flex w-full max-w-sm items-center gap-2.5 rounded-2xl border border-emerald-200 bg-emerald-50 px-2.5 py-2', className)}>
      <button type="button" onClick={toggle}
        className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white shadow-sm hover:bg-emerald-700"
        aria-label={playing ? 'Pause voice note' : 'Play voice note'}>
        {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : playing ? <Pause className="h-4 w-4 fill-current" /> : <Play className="ml-0.5 h-4 w-4 fill-current" />}
      </button>
      <div className="min-w-0 flex-1">
        <div className="relative flex h-8 cursor-pointer items-center gap-[2px]" onClick={seek} role="slider" aria-label="Seek"
          aria-valuemin={0} aria-valuemax={Math.round(total / 1000)} aria-valuenow={Math.round(pos / 1000)} tabIndex={-1}>
          {wave.map((v, i) => (
            <span key={i} className={cn('w-[3px] flex-1 rounded-full transition-colors', i / wave.length < frac ? 'bg-emerald-600' : 'bg-emerald-300 dark:bg-emerald-200')}
              style={{ height: `${Math.max(12, Math.min(100, v))}%` }} />
          ))}
        </div>
        <div className="mt-0.5 flex items-center justify-between text-[11px] text-emerald-800">
          <span className="tabular-nums">{started ? fmtClock(pos) : total ? fmtClock(total) : 'Voice note'}</span>
          {openUrl && (
            <a href={openUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 hover:underline" title="Open in Google Drive">
              Drive <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
      </div>
      {started ? (
        <button type="button" onClick={cycleSpeed}
          className="w-10 shrink-0 rounded-full bg-emerald-700/90 px-1.5 py-0.5 text-center text-[11px] font-semibold text-white" aria-label="Playback speed">
          {speed}×
        </button>
      ) : avatar ? (
        <span className="relative shrink-0">
          <Avatar name={avatar.name} src={avatar.src} size={34} className="ring-0" />
          <Mic className="absolute -right-1 -bottom-1 h-4 w-4 rounded-full bg-emerald-600 p-0.5 text-white" />
        </span>
      ) : null}
    </div>
  );
}
