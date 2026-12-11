'use client';
import * as React from 'react';
// Light / dark appearance, chosen per person and saved on this device.
export type ThemeChoice = 'light' | 'dark' | 'system';
export const THEME_KEY = 'nthlift-theme';

/** Runs in <head> before the page paints, so there is no flash of the wrong theme. */
export const THEME_BOOT_SCRIPT = `(function(){try{var t=localStorage.getItem('${THEME_KEY}')||'light';var d=t==='dark'||(t==='system'&&matchMedia('(prefers-color-scheme: dark)').matches);var r=document.documentElement;r.classList.toggle('dark',d);r.style.colorScheme=d?'dark':'light';}catch(e){}})();`;

export function getThemeChoice(): ThemeChoice {
  try {
    const t = localStorage.getItem(THEME_KEY);
    return t === 'dark' || t === 'system' ? t : 'light';
  } catch { return 'light'; }
}

function resolve(t: ThemeChoice) {
  return t === 'dark' || (t === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
}

export function applyTheme(t: ThemeChoice) {
  const dark = resolve(t);
  const root = document.documentElement;
  root.classList.toggle('dark', dark);
  root.style.colorScheme = dark ? 'dark' : 'light';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#0B111D' : '#0B1F4B');
  window.dispatchEvent(new CustomEvent('nthlift:theme', { detail: { dark, choice: t } }));
}

export function setThemeChoice(t: ThemeChoice) {
  try { localStorage.setItem(THEME_KEY, t); } catch { /* private mode: still apply for this visit */ }
  applyTheme(t);
}

/** Current appearance, kept in sync across the app (and with the device setting for "system"). */
export function useTheme() {
  const [choice, setChoice] = React.useState<ThemeChoice>('light');
  const [dark, setDark] = React.useState(false);
  React.useEffect(() => {
    setChoice(getThemeChoice());
    setDark(document.documentElement.classList.contains('dark'));
    const onTheme = (e: Event) => { const d = (e as CustomEvent).detail; setDark(d.dark); setChoice(d.choice); };
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onSystem = () => { if (getThemeChoice() === 'system') applyTheme('system'); };
    const onStorage = (e: StorageEvent) => { if (e.key === THEME_KEY) applyTheme(getThemeChoice()); };
    window.addEventListener('nthlift:theme', onTheme);
    window.addEventListener('storage', onStorage);
    mq.addEventListener('change', onSystem);
    return () => { window.removeEventListener('nthlift:theme', onTheme); window.removeEventListener('storage', onStorage); mq.removeEventListener('change', onSystem); };
  }, []);
  return { choice, dark, set: setThemeChoice };
}
