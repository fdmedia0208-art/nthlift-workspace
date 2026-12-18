'use client';
import * as React from 'react';
import { Snowflake } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * Temporary Christmas snowfall 🎄
 * - Purely decorative: a see-through layer that never catches clicks, taps, scrolling or typing.
 * - Light on the device: ~30 fps, a few dozen flakes, pauses when the tab is hidden,
 *   off for people who ask their device to reduce motion.
 * - Anyone can switch it off with the ❄ button in the top bar (remembered on that device).
 * - Switches itself off after SHOW_UNTIL. To remove it completely, delete this file and its two uses.
 */
export const SHOW_UNTIL = Date.parse('2027-01-02T20:00:00Z'); // Sun 3 Jan 2027, 00:00 Dubai
const KEY = 'nthlift-snow-off';
const EVENT = 'nthlift-snow-toggle';

function seasonOn() { return Date.now() < SHOW_UNTIL; }
function userOff() { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } }

export function ChristmasSnow() {
  const ref = React.useRef<HTMLCanvasElement>(null);
  const [on, setOn] = React.useState(false);

  React.useEffect(() => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setOn(seasonOn() && !userOff() && !reduce.matches);
    update();
    window.addEventListener(EVENT, update);
    reduce.addEventListener?.('change', update);
    return () => { window.removeEventListener(EVENT, update); reduce.removeEventListener?.('change', update); };
  }, []);

  React.useEffect(() => {
    if (!on) return;
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    let w = 0, h = 0;
    type Flake = { x: number; y: number; r: number; vy: number; drift: number; phase: number; a: number };
    let flakes: Flake[] = [];
    const make = (top = false): Flake => ({
      x: Math.random() * w, y: top ? -10 : Math.random() * h, r: 1 + Math.random() * 2.4,
      vy: 0.35 + Math.random() * 0.8, drift: 0.3 + Math.random() * 0.8, phase: Math.random() * Math.PI * 2, a: 0.45 + Math.random() * 0.45,
    });
    const resize = () => {
      w = window.innerWidth; h = window.innerHeight;
      canvas.width = w * dpr; canvas.height = h * dpr;
      canvas.style.width = `${w}px`; canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const n = Math.round(Math.min(70, Math.max(25, w / 22)));
      flakes = Array.from({ length: n }, () => make());
    };
    resize();
    window.addEventListener('resize', resize);

    let raf = 0, last = 0, t = 0;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      if (now - last < 33) return; // ~30 fps is plenty for snow
      const dt = Math.min(3, (now - last) / 16.7);
      last = now; t += 0.01 * dt;
      const dark = document.documentElement.classList.contains('dark');
      ctx.clearRect(0, 0, w, h);
      // white flakes; on light screens they get a soft icy-blue edge so they show on white and navy alike
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#8DB9EC';
      ctx.lineWidth = 1;
      for (const f of flakes) {
        f.y += f.vy * dt;
        f.x += Math.sin(t * f.drift * 3 + f.phase) * 0.35 * dt;
        if (f.y > h + 5) Object.assign(f, make(true));
        if (f.x > w + 5) f.x = -5; else if (f.x < -5) f.x = w + 5;
        ctx.globalAlpha = dark ? f.a : Math.min(1, f.a + 0.15);
        ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2); ctx.fill();
        if (!dark) ctx.stroke();
      }
      ctx.globalAlpha = 1;
    };
    const vis = () => {
      cancelAnimationFrame(raf);
      if (!document.hidden) { last = performance.now(); raf = requestAnimationFrame(frame); }
    };
    document.addEventListener('visibilitychange', vis);
    raf = requestAnimationFrame(frame);
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', resize); document.removeEventListener('visibilitychange', vis); };
  }, [on]);

  if (!on) return null;
  return <canvas ref={ref} aria-hidden="true" className="pointer-events-none fixed inset-0 z-[60] select-none" />;
}

/** ❄ in the top bar: switch the snow off/on on this device. */
export function SnowToggle({ className }: { className?: string }) {
  const [off, setOff] = React.useState(false);
  const [season, setSeason] = React.useState(false);
  React.useEffect(() => { setSeason(seasonOn()); setOff(userOff()); }, []);
  if (!season) return null;
  const toggle = () => {
    const next = !off;
    try { localStorage.setItem(KEY, next ? '1' : '0'); } catch {}
    setOff(next);
    window.dispatchEvent(new Event(EVENT));
  };
  return (
    <button type="button" onClick={toggle} title={off ? 'Turn the Christmas snow on' : 'Turn the Christmas snow off'}
      aria-label={off ? 'Turn the Christmas snow on' : 'Turn the Christmas snow off'} aria-pressed={!off}
      className={cn('inline-flex h-9 w-9 items-center justify-center rounded-lg transition-colors hover:bg-slate-100', off ? 'text-slate-400' : 'text-sky-500', className)}>
      <Snowflake className="h-[18px] w-[18px]" />
    </button>
  );
}
