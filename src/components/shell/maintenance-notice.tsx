'use client';
import * as React from 'react';
import { Wrench } from 'lucide-react';
import { Button } from '@/components/ui/primitives';
import { Dialog, DialogBody, DialogContent, DialogFooter } from '@/components/ui/overlays';

/**
 * Temporary "under maintenance" pop-up.
 * Set MAINTENANCE_NOTICE to false (or delete this component from app-shell) to remove it.
 * Bump the key to show it again to everyone after changing the text.
 */
export const MAINTENANCE_NOTICE = true;
const SEEN_KEY = 'nthlift-maintenance-notice-v1';

export function MaintenanceNotice() {
  const [open, setOpen] = React.useState(false);

  React.useEffect(() => {
    if (!MAINTENANCE_NOTICE) return;
    // Once per visit (browser tab session), not on every page change
    try { if (sessionStorage.getItem(SEEN_KEY)) return; } catch { /* storage blocked — just show it */ }
    setOpen(true);
  }, []);

  function close() {
    try { sessionStorage.setItem(SEEN_KEY, '1'); } catch { /* ignore */ }
    setOpen(false);
  }

  if (!MAINTENANCE_NOTICE) return null;
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) close(); }}>
      <DialogContent title="System under maintenance" size="sm">
        <DialogBody className="space-y-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-amber-100 text-amber-700">
            <Wrench className="h-6 w-6" />
          </div>
          <p className="text-[15px] leading-relaxed text-slate-700">
            We’re currently improving NthLift. You can keep using the system as normal, but you may notice a few glitches along the way.
          </p>
          <p className="text-[15px] font-medium text-slate-900">Thank you for your understanding!</p>
        </DialogBody>
        <DialogFooter>
          <Button onClick={close} className="w-full sm:w-auto">Continue to NthLift</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
