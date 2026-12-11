'use client';
import * as React from 'react';
import { Toaster } from 'sonner';
import { Monitor, Moon, Sun } from 'lucide-react';
import { useTheme, type ThemeChoice } from '@/lib/theme';
import { cn } from '@/lib/utils';

/** One-tap switch in the top bar. */
export function ThemeToggle({ className }: { className?: string }) {
  const { dark, set } = useTheme();
  return (
    <button
      type="button"
      onClick={() => set(dark ? 'light' : 'dark')}
      title={dark ? 'Switch to light mode' : 'Switch to dark mode'}
      aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
      className={cn('inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900', className)}
    >
      {dark ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
    </button>
  );
}

/** Light / Dark / Match device — for the profile page. */
export function AppearancePicker() {
  const { choice, set } = useTheme();
  const items: { value: ThemeChoice; label: string; icon: React.ReactNode }[] = [
    { value: 'light', label: 'Light', icon: <Sun className="h-4 w-4" /> },
    { value: 'dark', label: 'Dark', icon: <Moon className="h-4 w-4" /> },
    { value: 'system', label: 'Match device', icon: <Monitor className="h-4 w-4" /> },
  ];
  return (
    <div className="inline-flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1" role="radiogroup" aria-label="Appearance">
      {items.map((i) => (
        <button
          key={i.value} type="button" role="radio" aria-checked={choice === i.value} onClick={() => set(i.value)}
          className={cn('inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium',
            choice === i.value ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900')}
        >
          {i.icon}{i.label}
        </button>
      ))}
    </div>
  );
}

/** Toast pop-ups follow the chosen appearance. */
export function ThemedToaster() {
  const { dark } = useTheme();
  return <Toaster position="top-right" richColors closeButton theme={dark ? 'dark' : 'light'} toastOptions={{ className: 'font-sans' }} />;
}
