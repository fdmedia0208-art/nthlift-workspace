'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';

export function SettingsNav({ items }: { items: { href: string; label: string }[] }) {
  const pathname = usePathname();
  return (
    <nav className="-mx-1 flex gap-1 overflow-x-auto pb-1 scroll-thin lg:mx-0 lg:flex-col lg:overflow-visible">
      {items.map((i) => (
        <Link key={i.href} href={i.href}
          className={cn('rounded-lg px-3 py-2 text-sm font-medium whitespace-nowrap', pathname === i.href ? 'bg-white text-navy-900 shadow-xs ring-1 ring-border' : 'text-slate-600 hover:bg-white/60 hover:text-slate-900')}>
          {i.label}
        </Link>
      ))}
    </nav>
  );
}
