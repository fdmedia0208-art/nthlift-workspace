import Link from 'next/link';
import { SearchX } from 'lucide-react';
import { Button, EmptyState } from '@/components/ui/primitives';

export default function NotFound() {
  return (
    <div className="card">
      <EmptyState icon={<SearchX className="h-5 w-5" />} title="Not found" description="This item doesn’t exist or you don’t have access to it."
        action={<Link href="/dashboard"><Button>Back to dashboard</Button></Link>} />
    </div>
  );
}
