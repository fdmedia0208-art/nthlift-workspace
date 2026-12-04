import { isSupabaseConfigured } from '@/lib/supabase/env';
import { Logo } from '@/components/shell/logo';
import { redirect } from 'next/navigation';

export const metadata = { title: 'Setup required' };

export default function SetupPage() {
  if (isSupabaseConfigured) redirect('/login');
  return (
    <div className="flex min-h-dvh items-center justify-center p-6">
      <div className="card w-full max-w-xl p-8">
        <Logo className="mb-6" />
        <h1 className="text-xl font-semibold">Connect the database to finish setup</h1>
        <p className="mt-2 text-sm text-slate-600">
          This deployment is not connected to Supabase yet, so nothing can be stored. Add these environment variables and redeploy:
        </p>
        <pre className="mt-4 overflow-x-auto rounded-lg bg-slate-900 p-4 text-xs leading-relaxed text-slate-100">{`NEXT_PUBLIC_SUPABASE_URL=https://YOUR-PROJECT.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=...
SUPABASE_SERVICE_ROLE_KEY=...      # server only
CRON_SECRET=...                    # any long random string`}</pre>
        <p className="mt-4 text-sm text-slate-600">Then run the SQL migrations in <code className="rounded bg-slate-100 px-1">supabase/migrations</code>. The README has step-by-step instructions.</p>
      </div>
    </div>
  );
}
export const dynamic = "force-dynamic";
