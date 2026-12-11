import { cn } from '@/lib/utils';
import { MARK_PATH, MARK_VIEWBOX } from './brand-mark';

export function Logo({ name = 'NthLift', logoUrl, className, light }: { name?: string; logoUrl?: string | null; className?: string; light?: boolean }) {
  return (
    <div className={cn('flex items-center gap-2.5', className)}>
      {logoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={logoUrl} alt={name} className="h-8 w-8 rounded-lg object-contain" />
      ) : (
        <span className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#fff]', !light && 'ring-1 ring-slate-200')}>
          <svg viewBox={MARK_VIEWBOX} className="h-[22px] w-[22px]" aria-hidden>
            <path d={MARK_PATH} fill="#000" />
          </svg>
        </span>
      )}
      <div className="leading-tight">
        <div className={cn('text-[15px] font-semibold tracking-tight', light ? 'text-white' : 'text-navy-900')}>{name}</div>
        <div className={cn('text-[11px] font-medium', light ? 'text-navy-200' : 'text-slate-500')}>Workspace</div>
      </div>
    </div>
  );
}
