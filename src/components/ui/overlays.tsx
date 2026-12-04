'use client';
import * as React from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import * as PopoverPrimitive from '@radix-ui/react-popover';
import * as DropdownPrimitive from '@radix-ui/react-dropdown-menu';
import * as TabsPrimitive from '@radix-ui/react-tabs';
import { Command } from 'cmdk';
import { Check, ChevronsUpDown, X } from 'lucide-react';
import { cn } from '@/lib/utils';

/* ---------------------------------------------------------------- Dialog */
export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;

export function DialogContent({ className, children, title, description, size = 'md', hideClose, ...props }:
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & {
    title: React.ReactNode; description?: React.ReactNode; size?: 'sm' | 'md' | 'lg' | 'xl'; hideClose?: boolean;
  }) {
  const width = { sm: 'max-w-md', md: 'max-w-lg', lg: 'max-w-2xl', xl: 'max-w-4xl' }[size];
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-slate-950/40 backdrop-blur-[1px] data-[state=open]:animate-in data-[state=open]:fade-in-0" />
      <DialogPrimitive.Content
        className={cn(
          'fixed z-50 flex max-h-[92dvh] w-full flex-col overflow-hidden bg-white shadow-2xl focus:outline-none',
          'inset-x-0 bottom-0 rounded-t-2xl sm:inset-auto sm:top-[6vh] sm:left-1/2 sm:-translate-x-1/2 sm:rounded-2xl',
          width, className,
        )}
        {...props}
      >
        <div className="flex items-start justify-between gap-4 border-b border-border px-5 py-4">
          <div className="min-w-0">
            <DialogPrimitive.Title className="text-base font-semibold text-slate-900">{title}</DialogPrimitive.Title>
            {description ? (
              <DialogPrimitive.Description className="mt-0.5 text-sm text-slate-500">{description}</DialogPrimitive.Description>
            ) : (
              <DialogPrimitive.Description className="sr-only">{typeof title === 'string' ? title : 'Dialog'}</DialogPrimitive.Description>
            )}
          </div>
          {!hideClose && (
            <DialogPrimitive.Close className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Close">
              <X className="h-5 w-5" />
            </DialogPrimitive.Close>
          )}
        </div>
        {children}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

export function DialogBody({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('flex-1 overflow-y-auto px-5 py-4', className)} {...props} />;
}

export function DialogFooter({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('flex flex-wrap items-center justify-end gap-2 border-t border-border bg-slate-50/70 px-5 py-3', className)} {...props} />;
}

/* ---------------------------------------------------------------- Popover */
export const Popover = PopoverPrimitive.Root;
export const PopoverTrigger = PopoverPrimitive.Trigger;
export function PopoverContent({ className, align = 'start', sideOffset = 6, ...props }: React.ComponentPropsWithoutRef<typeof PopoverPrimitive.Content>) {
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Content
        align={align}
        sideOffset={sideOffset}
        className={cn('z-[60] rounded-xl border border-border bg-white p-1 shadow-lg outline-none', className)}
        {...props}
      />
    </PopoverPrimitive.Portal>
  );
}

/* ---------------------------------------------------------------- Dropdown */
export const DropdownMenu = DropdownPrimitive.Root;
export const DropdownMenuTrigger = DropdownPrimitive.Trigger;
export function DropdownMenuContent({ className, align = 'end', sideOffset = 6, ...props }: React.ComponentPropsWithoutRef<typeof DropdownPrimitive.Content>) {
  return (
    <DropdownPrimitive.Portal>
      <DropdownPrimitive.Content
        align={align}
        sideOffset={sideOffset}
        className={cn('z-[60] min-w-[11rem] rounded-xl border border-border bg-white p-1 shadow-lg', className)}
        {...props}
      />
    </DropdownPrimitive.Portal>
  );
}
export function DropdownMenuItem({ className, danger, ...props }: React.ComponentPropsWithoutRef<typeof DropdownPrimitive.Item> & { danger?: boolean }) {
  return (
    <DropdownPrimitive.Item
      className={cn(
        'flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm outline-none select-none',
        'data-[disabled]:pointer-events-none data-[disabled]:opacity-40',
        danger ? 'text-red-600 data-[highlighted]:bg-red-50' : 'text-slate-700 data-[highlighted]:bg-slate-100',
        className,
      )}
      {...props}
    />
  );
}
export function DropdownMenuLabel({ className, ...props }: React.ComponentPropsWithoutRef<typeof DropdownPrimitive.Label>) {
  return <DropdownPrimitive.Label className={cn('px-2.5 pt-1.5 pb-1 text-xs font-medium text-slate-500', className)} {...props} />;
}
export function DropdownMenuSeparator() {
  return <DropdownPrimitive.Separator className="my-1 h-px bg-border" />;
}

/* ---------------------------------------------------------------- Tabs */
export const Tabs = TabsPrimitive.Root;
export function TabsList({ className, ...props }: React.ComponentPropsWithoutRef<typeof TabsPrimitive.List>) {
  return <TabsPrimitive.List className={cn('flex gap-1 overflow-x-auto border-b border-border scroll-thin', className)} {...props} />;
}
export function TabsTrigger({ className, ...props }: React.ComponentPropsWithoutRef<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      className={cn(
        '-mb-px inline-flex items-center gap-1.5 border-b-2 border-transparent px-3 py-2 text-sm font-medium whitespace-nowrap text-slate-500',
        'hover:text-slate-800 data-[state=active]:border-navy-900 data-[state=active]:text-navy-900',
        className,
      )}
      {...props}
    />
  );
}
export const TabsContent = TabsPrimitive.Content;

/* ---------------------------------------------------------------- Combobox (searchable) */
export interface ComboOption {
  value: string;
  label: string;
  hint?: string;
  group?: string;
  icon?: React.ReactNode;
}

export function Combobox({
  options, value, onChange, placeholder = 'Select…', searchPlaceholder = 'Search…', emptyText = 'No results',
  className, id, allowClear, footer, autoFocus, invalid,
}: {
  options: ComboOption[]; value: string | null; onChange: (v: string | null) => void; placeholder?: string;
  searchPlaceholder?: string; emptyText?: string; className?: string; id?: string; allowClear?: boolean;
  footer?: React.ReactNode; autoFocus?: boolean; invalid?: boolean;
}) {
  const [open, setOpen] = React.useState(false);
  const selected = options.find((o) => o.value === value);
  const groups = React.useMemo(() => {
    const map = new Map<string, ComboOption[]>();
    for (const o of options) {
      const g = o.group ?? '';
      if (!map.has(g)) map.set(g, []);
      map.get(g)!.push(o);
    }
    return [...map.entries()];
  }, [options]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          id={id}
          type="button"
          autoFocus={autoFocus}
          role="combobox"
          aria-expanded={open}
          className={cn('input-base flex items-center justify-between gap-2 text-left', invalid && 'border-red-400', className)}
          onKeyDown={(e) => {
            if (e.key.length === 1 && /\S/.test(e.key) && !e.metaKey && !e.ctrlKey) setOpen(true);
          }}
        >
          <span className={cn('flex min-w-0 items-center gap-2 truncate', !selected && 'text-slate-400')}>
            {selected?.icon}
            <span className="truncate">{selected ? selected.label : placeholder}</span>
          </span>
          <span className="flex items-center gap-1">
            {allowClear && selected && (
              <span
                role="button"
                tabIndex={-1}
                aria-label="Clear"
                onClick={(e) => { e.stopPropagation(); onChange(null); }}
                className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-3.5 w-3.5" />
              </span>
            )}
            <ChevronsUpDown className="h-4 w-4 shrink-0 text-slate-400" />
          </span>
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-[var(--radix-popover-trigger-width)] min-w-[240px] p-0">
        <Command loop>
          <Command.Input
            autoFocus
            placeholder={searchPlaceholder}
            className="h-10 w-full border-b border-border px-3 text-sm outline-none placeholder:text-slate-400"
          />
          <Command.List className="max-h-64 overflow-y-auto p-1 scroll-thin">
            <Command.Empty className="px-3 py-6 text-center text-sm text-slate-500">{emptyText}</Command.Empty>
            {groups.map(([group, opts]) => (
              <Command.Group
                key={group || 'all'}
                heading={group || undefined}
                className="[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:tracking-wide [&_[cmdk-group-heading]]:text-slate-400 [&_[cmdk-group-heading]]:uppercase"
              >
                {opts.map((o) => (
                  <Command.Item
                    key={`${group}-${o.value}`}
                    value={`${o.label} ${o.hint ?? ''} ${o.value}`}
                    onSelect={() => { onChange(o.value); setOpen(false); }}
                    className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm text-slate-700 data-[selected=true]:bg-navy-50 data-[selected=true]:text-navy-900"
                  >
                    {o.icon}
                    <span className="min-w-0 flex-1 truncate">{o.label}</span>
                    {o.hint && <span className="truncate text-xs text-slate-400">{o.hint}</span>}
                    {value === o.value && <Check className="h-4 w-4 text-navy-700" />}
                  </Command.Item>
                ))}
              </Command.Group>
            ))}
          </Command.List>
          {footer && <div className="border-t border-border p-1">{footer}</div>}
        </Command>
      </PopoverContent>
    </Popover>
  );
}

export function MultiCombobox({
  options, values, onChange, placeholder = 'Select…', searchPlaceholder = 'Search…', className, invalid,
}: {
  options: ComboOption[]; values: string[]; onChange: (v: string[]) => void; placeholder?: string;
  searchPlaceholder?: string; className?: string; invalid?: boolean;
}) {
  const [open, setOpen] = React.useState(false);
  const selected = options.filter((o) => values.includes(o.value));
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn('input-base flex h-auto min-h-9 flex-wrap items-center gap-1 py-1 text-left', invalid && 'border-red-400', className)}
        >
          {selected.length === 0 && <span className="px-0.5 text-slate-400">{placeholder}</span>}
          {selected.map((o) => (
            <span key={o.value} className="inline-flex items-center gap-1 rounded-md bg-navy-50 px-1.5 py-0.5 text-xs font-medium text-navy-900">
              {o.label}
              <span
                role="button"
                tabIndex={-1}
                onClick={(e) => { e.stopPropagation(); onChange(values.filter((v) => v !== o.value)); }}
                className="rounded text-navy-400 hover:text-navy-900"
                aria-label={`Remove ${o.label}`}
              >
                <X className="h-3 w-3" />
              </span>
            </span>
          ))}
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-[var(--radix-popover-trigger-width)] min-w-[240px] p-0">
        <Command loop>
          <Command.Input autoFocus placeholder={searchPlaceholder} className="h-10 w-full border-b border-border px-3 text-sm outline-none" />
          <Command.List className="max-h-64 overflow-y-auto p-1 scroll-thin">
            <Command.Empty className="px-3 py-6 text-center text-sm text-slate-500">No results</Command.Empty>
            {options.map((o) => {
              const on = values.includes(o.value);
              return (
                <Command.Item
                  key={o.value}
                  value={`${o.label} ${o.hint ?? ''} ${o.value}`}
                  onSelect={() => onChange(on ? values.filter((v) => v !== o.value) : [...values, o.value])}
                  className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm text-slate-700 data-[selected=true]:bg-navy-50"
                >
                  <span className={cn('flex h-4 w-4 items-center justify-center rounded border', on ? 'border-navy-900 bg-navy-900 text-white' : 'border-slate-300')}>
                    {on && <Check className="h-3 w-3" />}
                  </span>
                  {o.icon}
                  <span className="min-w-0 flex-1 truncate">{o.label}</span>
                  {o.hint && <span className="truncate text-xs text-slate-400">{o.hint}</span>}
                </Command.Item>
              );
            })}
          </Command.List>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

/* ---------------------------------------------------------------- Confirm */
export function ConfirmDialog({ open, onOpenChange, title, description, confirmLabel = 'Confirm', danger, onConfirm, loading }: {
  open: boolean; onOpenChange: (o: boolean) => void; title: string; description?: React.ReactNode;
  confirmLabel?: string; danger?: boolean; onConfirm: () => void; loading?: boolean;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={title} size="sm">
        {description && <DialogBody><p className="text-sm text-slate-600">{description}</p></DialogBody>}
        <DialogFooter>
          <button type="button" onClick={() => onOpenChange(false)} className="h-9 rounded-lg px-4 text-sm font-medium text-slate-700 hover:bg-slate-100">Cancel</button>
          <button
            type="button"
            disabled={loading}
            onClick={onConfirm}
            className={cn('h-9 rounded-lg px-4 text-sm font-medium text-white disabled:opacity-50', danger ? 'bg-red-600 hover:bg-red-700' : 'bg-navy-900 hover:bg-navy-800')}
          >
            {loading ? 'Working…' : confirmLabel}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
