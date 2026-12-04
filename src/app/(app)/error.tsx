'use client';
import { AlertTriangle } from 'lucide-react';
import { Button, EmptyState } from '@/components/ui/primitives';

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="card">
      <EmptyState
        icon={<AlertTriangle className="h-5 w-5" />}
        title="Something went wrong loading this page"
        description={error.message || 'Please try again. If it keeps happening, contact your workspace admin.'}
        action={<Button onClick={reset}>Try again</Button>}
      />
    </div>
  );
}
