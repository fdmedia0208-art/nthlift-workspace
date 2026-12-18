'use client';
import * as React from 'react';
import { TreePine } from 'lucide-react';

/**
 * Temporary "Merry Christmas from NthLift" opening animation 🎄
 * - Plays once each time someone opens the app (per browser tab session), on the sign-in page or inside.
 * - About 7 seconds; tap/click anywhere, press Esc or "Skip" to close it immediately. The app loads underneath.
 * - Pure CSS/SVG, removed from the page once finished — nothing keeps running afterwards.
 * - Stops by itself after SHOW_UNTIL. To remove it completely, delete this file and its two uses.
 */
export const SHOW_UNTIL = Date.parse('2027-01-02T20:00:00Z'); // Sun 3 Jan 2027, 00:00 Dubai
const SEEN_KEY = 'nthlift-xmas-2026-seen';
const REPLAY = 'nthlift-xmas-replay';
const DURATION = 7200;

const COLORS = ['#ff4d4d', '#ffd23f', '#3ee07a', '#4db8ff', '#ff7ad9', '#ffa53f'];
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

export function ChristmasIntro() {
  const [phase, setPhase] = React.useState<'off' | 'on' | 'leaving'>('off');
  const timers = React.useRef<number[]>([]);

  const close = React.useCallback(() => {
    setPhase((p) => (p === 'on' ? 'leaving' : p));
    timers.current.push(window.setTimeout(() => setPhase('off'), 650));
  }, []);

  const play = React.useCallback(() => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
    setPhase('on');
    timers.current.push(window.setTimeout(close, DURATION));
  }, [close]);

  React.useEffect(() => {
    if (Date.now() >= SHOW_UNTIL) return;
    let seen = false;
    try { seen = sessionStorage.getItem(SEEN_KEY) === '1'; sessionStorage.setItem(SEEN_KEY, '1'); } catch {}
    if (!seen) play();
    const replay = () => play();
    window.addEventListener(REPLAY, replay);
    return () => { window.removeEventListener(REPLAY, replay); timers.current.forEach(clearTimeout); };
  }, [play]);

  React.useEffect(() => {
    if (phase !== 'on') return;
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') close(); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [phase, close]);

  // decorative pieces, made once per showing
  const scene = React.useMemo(() => ({
    stars: Array.from({ length: 70 }, () => ({ x: rnd(0, 100), y: rnd(0, 62), s: rnd(1, 2.6), d: rnd(0, 3), t: rnd(1.6, 3.4) })),
    snow: Array.from({ length: 46 }, () => ({ x: rnd(0, 100), s: rnd(3, 8), d: rnd(-6, 0), t: rnd(5, 10), drift: rnd(-40, 40) })),
    bulbs: Array.from({ length: 22 }, (_, i) => ({ i, c: COLORS[i % COLORS.length] })),
    sparks: Array.from({ length: 14 }, (_, i) => ({ i, d: i * 0.06 })),
  }), [phase === 'on']); // eslint-disable-line react-hooks/exhaustive-deps

  if (phase === 'off') return null;

  const title = 'Merry Christmas';
  return (
    <div
      role="dialog"
      aria-label="Merry Christmas from NthLift"
      onClick={close}
      className={`xm-root ${phase === 'leaving' ? 'xm-leave' : ''}`}
    >
      <style>{CSS}</style>

      {/* sky */}
      <div className="xm-sky" />
      {scene.stars.map((s, i) => (
        <span key={i} className="xm-star" style={{ left: `${s.x}%`, top: `${s.y}%`, width: s.s, height: s.s, animationDelay: `${s.d}s`, animationDuration: `${s.t}s` }} />
      ))}
      <div className="xm-moon" />

      {/* string of lights along the top */}
      <div className="xm-garland">
        <svg viewBox="0 0 100 12" preserveAspectRatio="none" className="xm-wire">
          <path d={Array.from({ length: 5 }, (_, k) => `${k === 0 ? 'M0,1 ' : ''}Q${k * 20 + 10},14 ${(k + 1) * 20},1`).join(' ')} />
        </svg>
        {scene.bulbs.map((b) => {
          const x = (b.i + 0.5) * (100 / scene.bulbs.length);
          const local = (x % 20) / 20; // position inside one scallop
          const y = 4 + Math.sin(local * Math.PI) * 44; // follows the sag of the wire (px)
          return (
            <span key={b.i} className="xm-bulb" style={{ left: `${x}%`, top: y, ['--c' as string]: b.c, animationDelay: `${0.25 + b.i * 0.05}s, ${1.4 + (b.i % 4) * 0.35}s` }} />
          );
        })}
      </div>

      {/* Santa's sleigh across the moon */}
      <div className="xm-sleigh-path">
        <div className="xm-sleigh">
          {scene.sparks.map((p) => <span key={p.i} className="xm-spark" style={{ left: -10 - p.i * 13, animationDelay: `${p.d}s` }} />)}
          <Sleigh />
        </div>
      </div>

      {/* greeting */}
      <div className="xm-text">
        <div className="xm-kicker">NthLift wishes you a</div>
        <h1 className="xm-title" aria-label={title}>
          {title.split('').map((ch, i) => (
            <span key={i} style={{ animationDelay: `${1.15 + i * 0.055}s` }}>{ch === ' ' ? '\u00a0' : ch}</span>
          ))}
        </h1>
        <div className="xm-sub">&amp; a Happy New Year 2027 ✨</div>
        <div className="xm-from">
          <span className="xm-logo"><img src="/icon-192.png" alt="" /></span>
          With love, Team NthLift
        </div>
      </div>

      {/* tree, presents and snowy ground */}
      <svg className="xm-ground" viewBox="0 0 1000 120" preserveAspectRatio="none" aria-hidden="true">
        <path d="M0,60 C150,20 300,80 500,45 C700,10 850,70 1000,40 L1000,120 L0,120 Z" fill="#e8f1ff" />
        <path d="M0,85 C200,55 380,100 560,75 C760,50 880,95 1000,80 L1000,120 L0,120 Z" fill="#ffffff" />
      </svg>
      <div className="xm-tree-wrap"><Tree /></div>

      {/* falling snow */}
      {scene.snow.map((f, i) => (
        <span key={i} className="xm-flake" style={{ left: `${f.x}%`, width: f.s, height: f.s, animationDelay: `${f.d}s`, animationDuration: `${f.t}s`, ['--drift' as string]: `${f.drift}px` }} />
      ))}

      <button type="button" className="xm-skip" onClick={(e) => { e.stopPropagation(); close(); }}>Skip ›</button>
      <div className="xm-hint">Tap anywhere to continue</div>
    </div>
  );
}

/** Small 🎄 button for the top bar: plays the animation again. Hidden after the season. */
export function ChristmasReplay() {
  const [season, setSeason] = React.useState(false);
  React.useEffect(() => setSeason(Date.now() < SHOW_UNTIL), []);
  if (!season) return null;
  return (
    <button type="button" onClick={() => window.dispatchEvent(new Event(REPLAY))}
      className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-emerald-600 transition-colors hover:bg-slate-100"
      title="Merry Christmas! Play the animation again" aria-label="Play the Christmas animation again">
      <TreePine className="h-[18px] w-[18px]" />
    </button>
  );
}

function Tree() {
  const lights = [
    [150, 78], [128, 108], [172, 112], [108, 145], [150, 150], [192, 140],
    [96, 188], [130, 200], [170, 196], [208, 190], [80, 245], [118, 255], [156, 250], [196, 258], [228, 240],
    [70, 300], [104, 312], [146, 316], [186, 310], [226, 318], [252, 300], [92, 345], [140, 350], [188, 348], [236, 342],
  ];
  const balls = [[138, 128, '#e11d48'], [168, 168, '#f59e0b'], [112, 222, '#2563eb'], [190, 226, '#e11d48'], [146, 282, '#f59e0b'], [86, 330, '#e11d48'], [214, 332, '#2563eb'], [168, 330, '#a855f7']] as const;
  return (
    <svg viewBox="0 0 300 430" className="xm-tree" aria-hidden="true">
      <defs>
        <radialGradient id="xm-glow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#fff7c2" stopOpacity="0.95" />
          <stop offset="45%" stopColor="#ffd23f" stopOpacity="0.45" />
          <stop offset="100%" stopColor="#ffd23f" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="xm-leaf" x1="0" x2="1">
          <stop offset="0" stopColor="#0b6b3a" /><stop offset="0.5" stopColor="#13924f" /><stop offset="1" stopColor="#0a5c33" />
        </linearGradient>
      </defs>
      <rect x="134" y="368" width="32" height="44" rx="4" fill="#7a4520" className="xm-trunk" />
      <g className="xm-tier xm-t3"><path d="M150,192 L24,372 Q150,392 276,372 Z" fill="url(#xm-leaf)" /><path d="M24,372 Q60,360 84,374 Q120,360 150,376 Q182,360 216,374 Q244,360 276,372 Q150,392 24,372Z" fill="#eaf4ff" opacity="0.9" /></g>
      <g className="xm-tier xm-t2"><path d="M150,112 L48,268 Q150,286 252,268 Z" fill="url(#xm-leaf)" /><path d="M48,268 Q80,256 104,270 Q130,256 150,272 Q172,256 198,270 Q226,256 252,268 Q150,286 48,268Z" fill="#eaf4ff" opacity="0.9" /></g>
      <g className="xm-tier xm-t1"><path d="M150,40 L72,170 Q150,186 228,170 Z" fill="url(#xm-leaf)" /><path d="M72,170 Q98,160 118,172 Q136,160 150,174 Q166,160 184,172 Q204,160 228,170 Q150,186 72,170Z" fill="#eaf4ff" opacity="0.9" /></g>
      <path className="xm-tinsel" d="M100,140 Q150,168 200,132 M76,228 Q150,262 226,220 M54,318 Q150,356 248,312" fill="none" stroke="#ffd23f" strokeWidth="3" strokeLinecap="round" />
      {balls.map(([x, y, c], i) => (
        <g key={i} className="xm-ball" style={{ animationDelay: `${1.6 + i * 0.09}s` }}>
          <circle cx={x} cy={y} r="8.5" fill={c} /><circle cx={x - 2.8} cy={y - 3} r="2.6" fill="#fff" opacity="0.75" />
        </g>
      ))}
      {lights.map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r="4" className="xm-tlight"
          style={{ ['--c' as string]: COLORS[i % COLORS.length], animationDelay: `${1.3 + i * 0.04}s, ${1.9 + (i % 5) * 0.27}s` } as React.CSSProperties} />
      ))}
      <g className="xm-topstar">
        <circle cx="150" cy="36" r="34" fill="url(#xm-glow)" className="xm-starglow" />
        <path d="M150,10 L157.6,28.4 L177.5,29.9 L162.3,42.8 L167,62.2 L150,51.8 L133,62.2 L137.7,42.8 L122.5,29.9 L142.4,28.4 Z" fill="#ffd23f" stroke="#fff3b0" strokeWidth="2" />
      </g>
      {/* presents */}
      <g className="xm-gift" style={{ animationDelay: '2.1s' }}><rect x="62" y="378" width="52" height="40" rx="4" fill="#e11d48" /><rect x="84" y="378" width="8" height="40" fill="#ffd23f" /><rect x="62" y="394" width="52" height="8" fill="#ffd23f" /><path d="M88,378 C74,362 70,376 88,378 C106,362 110,376 88,378Z" fill="#ffd23f" /></g>
      <g className="xm-gift" style={{ animationDelay: '2.25s' }}><rect x="186" y="384" width="46" height="34" rx="4" fill="#2563eb" /><rect x="205" y="384" width="8" height="34" fill="#f8fafc" /><rect x="186" y="397" width="46" height="7" fill="#f8fafc" /><path d="M209,384 C197,370 193,382 209,384 C225,370 229,382 209,384Z" fill="#f8fafc" /></g>
      <g className="xm-gift" style={{ animationDelay: '2.4s' }}><rect x="232" y="394" width="34" height="24" rx="3" fill="#16a34a" /><rect x="245" y="394" width="7" height="24" fill="#ffd23f" /></g>
    </svg>
  );
}

function Reindeer({ x, delay }: { x: number; delay: number }) {
  return (
    <g transform={`translate(${x},6)`}>
      <g className="xm-legs" style={{ animationDelay: `${delay}s` }}>
        <path d="M16,30 l-6,14 M22,31 l-2,14 M40,30 l4,14 M46,29 l8,12" stroke="#5b3416" strokeWidth="3.4" strokeLinecap="round" />
      </g>
      <ellipse cx="31" cy="24" rx="19" ry="9" fill="#8b5a2b" />
      <ellipse cx="30" cy="27" rx="12" ry="4.5" fill="#c79a6b" opacity="0.7" />
      <path d="M44,20 L52,8 L58,11 L50,24 Z" fill="#8b5a2b" />
      <ellipse cx="57" cy="8" rx="7.5" ry="5" fill="#8b5a2b" />
      <circle cx="64" cy="9" r="2.6" fill="#3b2412" />
      <circle cx="56" cy="6" r="1.2" fill="#111" />
      <path d="M54,3 l-3,-8 m1.5,3.5 l-4,-1 M58,3 l2,-8 m-1,3.5 l4,-2" stroke="#d6b48a" strokeWidth="2" strokeLinecap="round" fill="none" />
      <path d="M12,22 q-6,-4 -4,-8" stroke="#8b5a2b" strokeWidth="3" strokeLinecap="round" fill="none" />
      <path d="M38,22 q8,1 14,-6" stroke="#e11d48" strokeWidth="2.4" fill="none" />
      <circle cx="44" cy="20" r="1.8" fill="#ffd23f" />
    </g>
  );
}

function Sleigh() {
  return (
    <svg viewBox="0 0 330 92" className="xm-sleigh-svg" aria-hidden="true">
      {/* reins */}
      <path d="M118,52 C150,40 170,44 196,50" stroke="#ffd23f" strokeWidth="1.6" fill="none" />
      <path d="M48,40 C70,34 90,36 120,40" stroke="#ffd23f" strokeWidth="1.6" fill="none" />
      <Reindeer x={50} delay={0} />
      <Reindeer x={128} delay={0.12} />
      {/* sleigh */}
      <g transform="translate(196,14)">
        {/* sack of presents */}
        <ellipse cx="96" cy="28" rx="20" ry="22" fill="#7c4a21" />
        <rect x="82" y="2" width="16" height="13" rx="2" fill="#16a34a" /><rect x="96" y="-2" width="14" height="12" rx="2" fill="#e11d48" />
        {/* Santa */}
        <circle cx="52" cy="17" r="11" fill="#f5c9a6" />
        <path d="M40,14 Q52,-12 70,6 Q74,10 68,12 Q58,4 40,14Z" fill="#dc2626" />
        <circle cx="72" cy="10" r="4" fill="#fff" />
        <rect x="39" y="11" width="26" height="6" rx="3" fill="#fff" />
        <path d="M41,20 Q52,48 64,20 Q52,26 41,20Z" fill="#fff" />
        <circle cx="48" cy="17" r="1.3" fill="#111" /><circle cx="56" cy="17" r="1.3" fill="#111" />
        <path d="M37,30 Q52,24 70,30 L72,52 L36,52Z" fill="#dc2626" />
        <path d="M37,30 Q30,26 24,22" stroke="#dc2626" strokeWidth="7" strokeLinecap="round" className="xm-wave" />
        <circle cx="23" cy="21" r="4" fill="#fff" className="xm-wave" />
        {/* body of the sleigh */}
        <path d="M6,38 L118,38 Q124,64 98,66 L22,66 Q2,64 6,38Z" fill="#b91c1c" />
        <path d="M6,38 L118,38" stroke="#ffd23f" strokeWidth="4" strokeLinecap="round" />
        <path d="M30,52 q10,-8 20,0 q10,8 20,0 q10,-8 20,0" stroke="#ffd23f" strokeWidth="2" fill="none" />
        {/* runner */}
        <path d="M0,76 L104,76 Q126,76 124,62" stroke="#ffd23f" strokeWidth="4" fill="none" strokeLinecap="round" />
        <path d="M30,66 L26,76 M88,66 L92,76" stroke="#ffd23f" strokeWidth="3" />
      </g>
    </svg>
  );
}

const CSS = `
.xm-root{position:fixed;inset:0;z-index:2147483000;overflow:hidden;cursor:pointer;color:#fff;
  font-family:var(--font-geist-sans),system-ui,sans-serif;animation:xm-in .5s ease-out both;-webkit-tap-highlight-color:transparent}
.xm-leave{animation:xm-out .6s ease-in forwards}
@keyframes xm-in{from{opacity:0}to{opacity:1}}
@keyframes xm-out{to{opacity:0;transform:scale(1.03)}}
.xm-sky{position:absolute;inset:0;background:radial-gradient(1200px 700px at 78% 8%,#25407e 0%,rgba(37,64,126,0) 60%),linear-gradient(180deg,#071433 0%,#0b1f4b 55%,#16326b 100%)}
.xm-star{position:absolute;border-radius:50%;background:#fff;opacity:.2;animation:xm-twinkle ease-in-out infinite}
@keyframes xm-twinkle{0%,100%{opacity:.15;transform:scale(.8)}50%{opacity:1;transform:scale(1.25)}}
.xm-moon{position:absolute;right:9%;top:11%;width:min(22vw,170px);aspect-ratio:1;border-radius:50%;
  background:radial-gradient(circle at 38% 36%,#fffbe8 0%,#fdf2c4 55%,#f2dd94 100%);
  box-shadow:0 0 60px 18px rgba(253,242,196,.35),0 0 160px 60px rgba(253,242,196,.12);animation:xm-moon 1.2s ease-out .2s both}
@keyframes xm-moon{from{opacity:0;transform:translateY(20px) scale(.9)}to{opacity:1;transform:none}}

.xm-garland{position:absolute;left:0;right:0;top:0;height:70px;pointer-events:none}
.xm-wire{position:absolute;left:0;top:0;width:100%;height:50px}
.xm-wire path{fill:none;stroke:#1d2a44;stroke-width:1.2;vector-effect:non-scaling-stroke}
.xm-bulb{position:absolute;width:12px;height:17px;margin-left:-6px;border-radius:50% 50% 46% 46%;background:var(--c);
  box-shadow:0 0 6px 2px var(--c),0 0 18px 6px color-mix(in srgb,var(--c) 45%,transparent);
  opacity:0;animation:xm-bulb-on .3s ease-out both,xm-bulb-tw 1.1s ease-in-out infinite alternate}
.xm-bulb::before{content:'';position:absolute;left:3px;top:-5px;width:6px;height:6px;border-radius:2px;background:#2b3955}
@keyframes xm-bulb-on{from{opacity:0;transform:translateY(-14px)}to{opacity:1;transform:none}}
@keyframes xm-bulb-tw{from{filter:brightness(1)}to{filter:brightness(.55)}}

.xm-sleigh-path{position:absolute;left:0;right:0;top:9%;height:110px;pointer-events:none}
.xm-sleigh{position:absolute;left:0;top:0;width:min(62vw,380px);animation:xm-fly 5.2s cubic-bezier(.45,.1,.4,1) .55s both}
.xm-sleigh-svg{width:100%;height:auto;display:block;filter:drop-shadow(0 4px 10px rgba(0,0,0,.35))}
@keyframes xm-fly{0%{transform:translate(-110%,60px) rotate(-6deg)}45%{transform:translate(calc(50vw - 50%),-6px) rotate(-2deg)}
  100%{transform:translate(calc(100vw + 10%),-40px) rotate(-8deg)}}
.xm-legs{transform-origin:31px 28px;animation:xm-gallop .32s ease-in-out infinite alternate}
@keyframes xm-gallop{from{transform:rotate(-10deg)}to{transform:rotate(12deg)}}
.xm-wave{transform-origin:37px 30px;animation:xm-waveA .45s ease-in-out infinite alternate}
@keyframes xm-waveA{from{transform:rotate(-12deg)}to{transform:rotate(18deg)}}
.xm-spark{position:absolute;top:58%;width:6px;height:6px;border-radius:50%;background:#ffe27a;box-shadow:0 0 8px 3px rgba(255,214,80,.8);
  animation:xm-spark .7s ease-out infinite}
@keyframes xm-spark{from{opacity:1;transform:scale(1)}to{opacity:0;transform:translateY(14px) scale(.2)}}

.xm-text{position:absolute;left:50%;top:clamp(150px,23vh,240px);transform:translateX(-50%);width:min(92vw,900px);text-align:center;pointer-events:none}
.xm-kicker{font-size:clamp(13px,1.6vw,18px);letter-spacing:.32em;text-transform:uppercase;color:#bcd0f5;animation:xm-rise .7s ease-out .9s both}
.xm-title{margin:.15em 0 .1em;font-size:clamp(44px,9.2vw,112px);line-height:1.02;font-weight:800;letter-spacing:-.02em;white-space:nowrap}
.xm-title span{display:inline-block;background:linear-gradient(100deg,#fff1b8 0%,#ffd23f 30%,#ff9f1c 50%,#ffd23f 70%,#fff1b8 100%);
  background-size:300% 100%;-webkit-background-clip:text;background-clip:text;color:transparent;
  filter:drop-shadow(0 4px 18px rgba(255,190,40,.35));animation:xm-letter .6s cubic-bezier(.2,1.4,.4,1) both,xm-shine 3.2s linear 2.2s infinite}
@keyframes xm-letter{from{opacity:0;transform:translateY(40px) scale(.6) rotate(-8deg)}to{opacity:1;transform:none}}
@keyframes xm-shine{from{background-position:100% 0}to{background-position:-200% 0}}
.xm-sub{font-size:clamp(16px,2.6vw,28px);font-weight:600;color:#e8efff;animation:xm-rise .7s ease-out 2.1s both}
.xm-from{margin-top:clamp(10px,2vh,18px);display:inline-flex;align-items:center;gap:10px;padding:7px 16px 7px 7px;border-radius:999px;
  background:rgba(255,255,255,.1);border:1px solid rgba(255,255,255,.2);font-size:clamp(13px,1.5vw,16px);font-weight:600;
  backdrop-filter:blur(4px);animation:xm-rise .7s ease-out 2.5s both}
.xm-logo{width:30px;height:30px;border-radius:9px;background:#fff;display:inline-flex;align-items:center;justify-content:center;overflow:hidden}
.xm-logo img{width:100%;height:100%;object-fit:cover}
@keyframes xm-rise{from{opacity:0;transform:translateY(18px)}to{opacity:1;transform:none}}

.xm-ground{position:absolute;left:0;right:0;bottom:0;width:100%;height:16vh;animation:xm-rise .8s ease-out .3s both}
.xm-tree-wrap{position:absolute;left:50%;bottom:4vh;transform:translateX(-50%);height:min(36vh,360px);pointer-events:none}
.xm-tree{height:100%;width:auto;overflow:visible;filter:drop-shadow(0 10px 22px rgba(0,0,0,.35))}
.xm-trunk{animation:xm-rise .4s ease-out .5s both}
.xm-tier{transform-box:fill-box;transform-origin:50% 100%;animation:xm-grow .55s cubic-bezier(.2,1.5,.45,1) both}
.xm-t3{animation-delay:.6s}.xm-t2{animation-delay:.8s}.xm-t1{animation-delay:1s}
@keyframes xm-grow{from{opacity:0;transform:scale(.2,.05)}to{opacity:1;transform:none}}
.xm-tinsel{stroke-dasharray:420;stroke-dashoffset:420;animation:xm-draw 1.2s ease-out 1.4s forwards}
@keyframes xm-draw{to{stroke-dashoffset:0}}
.xm-tlight{fill:var(--c);opacity:0;animation:xm-pop .25s ease-out both,xm-tl 0.9s ease-in-out infinite alternate}
@keyframes xm-tl{from{opacity:1;filter:drop-shadow(0 0 4px var(--c))}to{opacity:.35;filter:none}}
.xm-ball{transform-box:fill-box;transform-origin:center;animation:xm-pop .35s cubic-bezier(.2,1.8,.4,1) both}
@keyframes xm-pop{from{opacity:0;transform:scale(0)}to{opacity:1;transform:scale(1)}}
.xm-topstar{transform-box:fill-box;transform-origin:center;animation:xm-starin .7s cubic-bezier(.2,1.6,.4,1) 1.25s both}
@keyframes xm-starin{from{opacity:0;transform:scale(0) rotate(-180deg)}to{opacity:1;transform:none}}
.xm-starglow{transform-box:fill-box;transform-origin:center;animation:xm-pulse 1.4s ease-in-out 2s infinite alternate}
@keyframes xm-pulse{from{transform:scale(.9);opacity:.7}to{transform:scale(1.25);opacity:1}}
.xm-gift{transform-box:fill-box;transform-origin:50% 100%;animation:xm-gift .5s cubic-bezier(.2,1.7,.4,1) both}
@keyframes xm-gift{from{opacity:0;transform:translateY(-60px) scale(.6)}to{opacity:1;transform:none}}

.xm-flake{position:absolute;top:-12px;border-radius:50%;background:#fff;opacity:.85;box-shadow:0 0 6px rgba(255,255,255,.7);
  animation:xm-fall linear infinite;pointer-events:none}
@keyframes xm-fall{to{transform:translate(var(--drift),110vh)}}

.xm-skip{position:absolute;right:max(16px,env(safe-area-inset-right));bottom:max(16px,env(safe-area-inset-bottom));padding:9px 18px;border-radius:999px;
  font-size:14px;font-weight:600;color:#0b1f4b;background:#fff;box-shadow:0 6px 20px rgba(0,0,0,.3);cursor:pointer;animation:xm-rise .5s ease-out .8s both}
.xm-skip:hover{background:#ffe9a8}
.xm-hint{position:absolute;left:0;right:0;bottom:max(22px,env(safe-area-inset-bottom));text-align:center;font-size:12px;color:#5b6f97;animation:xm-rise .5s ease-out 3s both;pointer-events:none}
@media (max-width:640px){.xm-hint{display:none}.xm-text{top:clamp(130px,20vh,190px)}.xm-sleigh-path{top:8%}.xm-moon{top:6.5%;right:6%;width:19vw}.xm-tree-wrap{height:min(40vh,360px)}}
@media (prefers-reduced-motion:reduce){.xm-root *,.xm-root{animation-duration:.01s!important;animation-iteration-count:1!important;animation-delay:0s!important}
  .xm-sleigh{transform:translate(calc(50vw - 50%),0)!important}.xm-flake{display:none}}
`;
