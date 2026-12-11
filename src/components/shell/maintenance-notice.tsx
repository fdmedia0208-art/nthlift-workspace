'use client';
import * as React from 'react';
import { PartyPopper } from 'lucide-react';
import { Button } from '@/components/ui/primitives';
import { Dialog, DialogBody, DialogContent, DialogFooter } from '@/components/ui/overlays';

/**
 * "Maintenance complete" thank-you pop-up.
 * Shown once per device when the app is opened, and only until SHOW_UNTIL (24 hours) — then it disappears by itself.
 */
const SHOW_UNTIL = Date.parse('2026-12-12T18:16:00Z'); // Sat 12 Dec 2026, 22:16 Dubai time
const SEEN_KEY = 'nthlift-maintenance-done-v1';

export function MaintenanceNotice() {
  const [open, setOpen] = React.useState(false);

  React.useEffect(() => {
    if (Date.now() > SHOW_UNTIL) return;
    try { if (localStorage.getItem(SEEN_KEY)) return; } catch { /* storage blocked — just show it */ }
    setOpen(true);
  }, []);

  function close() {
    try { localStorage.setItem(SEEN_KEY, '1'); } catch { /* ignore */ }
    setOpen(false);
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) close(); }}>
      <DialogContent title="Maintenance complete" size="sm">
        <DialogBody className="space-y-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
            <PartyPopper className="h-6 w-6" />
          </div>
          <p className="text-[15px] leading-relaxed text-slate-700">
            Our maintenance is done and NthLift is running smoothly again — faster screens, Google Drive file storage, dark mode and more.
          </p>
          <p className="text-[15px] font-medium text-slate-900">Thank you for your cooperation!</p>
        </DialogBody>
        <DialogFooter>
          <Button onClick={close} className="w-full sm:w-auto">Continue to NthLift</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
