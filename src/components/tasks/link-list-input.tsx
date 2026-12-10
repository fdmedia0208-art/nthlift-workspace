'use client';
import * as React from 'react';
import { Plus, X } from 'lucide-react';
import { Button, Input } from '@/components/ui/primitives';

/** One or more link boxes ("+ Add another link"), e.g. Drive folders of photos and videos. */
export function LinkListInput({ value, onChange, placeholder, icon, label, max = 5 }: {
  value: string[]; onChange: (v: string[]) => void; placeholder: string; icon: React.ReactNode; label: string; max?: number;
}) {
  const links = value.length ? value : [''];
  return (
    <div className="space-y-1.5">
      {links.map((l, i) => (
        <div key={i} className="flex items-center gap-1">
          <div className="relative flex-1">
            <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-slate-400">{icon}</span>
            <Input
              value={l} inputMode="url" placeholder={placeholder} className="pl-8" aria-label={`${label} ${i + 1}`}
              onChange={(e) => onChange(links.map((x, j) => (j === i ? e.target.value : x)))}
            />
          </div>
          {links.length > 1 && (
            <Button variant="ghost" size="icon" aria-label={`Remove ${label.toLowerCase()} ${i + 1}`} onClick={() => onChange(links.filter((_, j) => j !== i))}><X className="h-4 w-4" /></Button>
          )}
        </div>
      ))}
      {links.length < max && links[links.length - 1]?.trim() && (
        <button type="button" onClick={() => onChange([...links, ''])} className="inline-flex items-center gap-1 text-xs font-medium text-navy-700 hover:underline">
          <Plus className="h-3.5 w-3.5" /> Add another link
        </button>
      )}
    </div>
  );
}

/** Trims, drops empties and adds https:// to "drive.google.com/…" style links. */
export function cleanLinkList(links: string[]) {
  return links.map((l) => l.trim()).filter(Boolean).map((l) => (/^https?:\/\//i.test(l) ? l : `https://${l}`));
}
export const looksLikeUrl = (l: string) => /^https?:\/\/[^\s/]+\.[^\s]+$/i.test(l);
