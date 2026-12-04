'use client';
import { useRouter } from 'next/navigation';
import { CheckCheck } from 'lucide-react';
import { Button } from '@/components/ui/primitives';
import { markNotificationsReadAction } from '@/app/actions/misc';

export function MarkAllRead() {
  const router = useRouter();
  return <Button variant="outline" onClick={async () => { await markNotificationsReadAction(); router.refresh(); }}><CheckCheck className="h-4 w-4" /> Mark all read</Button>;
}
