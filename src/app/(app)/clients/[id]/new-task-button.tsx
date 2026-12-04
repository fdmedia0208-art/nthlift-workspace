'use client';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/primitives';
import { useApp } from '@/components/shell/app-context';

export function NewTaskForClient({ clientId }: { clientId: string }) {
  const { openQuickAssign } = useApp();
  return <Button onClick={() => openQuickAssign({ client_id: clientId })}><Plus className="h-4 w-4" /> New task</Button>;
}
