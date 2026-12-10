'use client';
import * as React from 'react';
import { usePathname, useSearchParams } from 'next/navigation';

/** Fire before any programmatic navigation (router.push) so the progress bar shows instantly. */
export function startNavigationProgress() {
  window.dispatchEvent(new CustomEvent('nthlift:nav-start'));
}

/**
 * Thin bar at the top of the screen that appears the moment a link is tapped and
 * finishes when the new page is on screen — so every tap feels answered immediately.
 */
export function NavigationProgress() {
  const pathname = usePathname();
  const search = useSearchParams();
  const [state, setState] = React.useState<'idle' | 'loading' | 'done'>('idle');
  const timer = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // New page rendered → finish the bar
  React.useEffect(() => {
    setState((s) => (s === 'loading' ? 'done' : s));
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setState('idle'), 250);
  }, [pathname, search]);

  React.useEffect(() => {
    const start = () => { clearTimeout(timer.current); setState('loading'); timer.current = setTimeout(() => setState('idle'), 15000); };
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as HTMLElement | null)?.closest?.('a');
      if (!a || a.target === '_blank' || a.hasAttribute('download')) return;
      const href = a.getAttribute('href');
      if (!href || href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('tel:')) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin) return;
      if (url.pathname === location.pathname && url.search === location.search) return;
      start();
    };
    document.addEventListener('click', onClick, true);
    window.addEventListener('nthlift:nav-start', start);
    return () => { document.removeEventListener('click', onClick, true); window.removeEventListener('nthlift:nav-start', start); };
  }, []);

  if (state === 'idle') return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 top-0 z-[100] h-[3px]" aria-hidden>
      <div
        className="h-full bg-blue-500 shadow-[0_0_8px_rgba(59,130,246,0.7)]"
        style={{
          width: state === 'loading' ? '85%' : '100%',
          opacity: state === 'done' ? 0 : 1,
          transition: state === 'loading' ? 'width 8s cubic-bezier(0.1, 0.9, 0.2, 1)' : 'width 150ms ease-out, opacity 250ms ease 100ms',
        }}
        ref={(el) => {
          // restart the grow animation from 0 each time loading begins
          if (el && state === 'loading' && !el.dataset.started) { el.style.width = '0%'; void el.offsetWidth; el.style.width = '85%'; el.dataset.started = '1'; }
          if (el && state !== 'loading') delete el.dataset.started;
        }}
      />
    </div>
  );
}
