import { cn } from '@/lib/utils';

export function Logo({ name = 'NthLift', logoUrl, className, light }: { name?: string; logoUrl?: string | null; className?: string; light?: boolean }) {
  return (
    <div className={cn('flex items-center gap-2.5', className)}>
      {logoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={logoUrl} alt={name} className="h-8 w-8 rounded-lg object-contain" />
      ) : (
        <svg viewBox="0 0 64 64" className="h-8 w-8 shrink-0" aria-hidden>
          <rect width="64" height="64" rx="14" fill={light ? '#FFFFFF' : '#0B1F4B'} />
          <path d="M18 46V18h6l16 18V18h6v28h-6L24 28v18z" fill={light ? '#0B1F4B' : '#FFFFFF'} />
        </svg>
      )}
      <div className="leading-tight">
        <div className={cn('text-[15px] font-semibold tracking-tight', light ? 'text-white' : 'text-navy-900')}>{name}</div>
        <div className={cn('text-[11px] font-medium', light ? 'text-navy-200' : 'text-slate-500')}>Workspace</div>
      </div>
    </div>
  );
}
