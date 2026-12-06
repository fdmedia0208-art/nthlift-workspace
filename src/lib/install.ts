'use client';
import * as React from 'react';

/**
 * App-install helpers (Option 1: install the web app on phones — free).
 * Android/desktop Chrome fire `beforeinstallprompt` once, early; we capture it
 * globally so the Install button can use it later from any page.
 */
interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let deferred: BeforeInstallPromptEvent | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as BeforeInstallPromptEvent;
    emit();
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    try { localStorage.setItem('nthlift-installed', '1'); } catch { /* ignore */ }
    emit();
  });
}

export type Platform = 'ios' | 'android' | 'desktop';

export function detectPlatform(): Platform {
  if (typeof navigator === 'undefined') return 'desktop';
  const ua = navigator.userAgent;
  if (/iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  return 'desktop';
}

export function isStandalone() {
  if (typeof window === 'undefined') return false;
  return window.matchMedia('(display-mode: standalone)').matches
    || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

export function isIosNonSafari() {
  if (typeof navigator === 'undefined') return false;
  return /CriOS|FxiOS|EdgiOS|OPiOS|GSA\//.test(navigator.userAgent);
}

export function useInstall() {
  const [state, setState] = React.useState({
    ready: false, platform: 'desktop' as Platform, installed: false, canPrompt: false, iosNonSafari: false,
  });
  React.useEffect(() => {
    const update = () => setState({
      ready: true,
      platform: detectPlatform(),
      installed: isStandalone(),
      canPrompt: !!deferred,
      iosNonSafari: isIosNonSafari(),
    });
    update();
    listeners.add(update);
    return () => { listeners.delete(update); };
  }, []);

  const promptInstall = React.useCallback(async () => {
    if (!deferred) return 'unavailable' as const;
    await deferred.prompt();
    const { outcome } = await deferred.userChoice;
    deferred = null;
    emit();
    return outcome;
  }, []);

  return { ...state, promptInstall };
}
