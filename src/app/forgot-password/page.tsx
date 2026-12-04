'use client';
import * as React from 'react';
import Link from 'next/link';
import { AuthLayout } from '@/components/auth/auth-layout';
import { Button, Field, Input } from '@/components/ui/primitives';
import { createClient } from '@/lib/supabase/client';

export default function ForgotPasswordPage() {
  const [email, setEmail] = React.useState('');
  const [sent, setSent] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    const supabase = createClient();
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/auth/callback?next=/auth/reset`,
    });
    setLoading(false);
    if (error) setError(error.message);
    else setSent(true);
  }

  return (
    <AuthLayout title="Reset password" subtitle="We’ll email you a secure link to set a new password.">
      {sent ? (
        <div className="space-y-4">
          <p className="rounded-lg bg-emerald-50 px-3 py-3 text-sm text-emerald-800">If an account exists for {email}, a reset link is on its way.</p>
          <Link href="/login" className="text-sm font-medium text-navy-700 hover:underline">Back to sign in</Link>
        </div>
      ) : (
        <form onSubmit={onSubmit} className="space-y-4">
          <Field label="Work email" htmlFor="email">
            <Input id="email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="h-10" />
          </Field>
          {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
          <Button type="submit" size="lg" className="w-full" loading={loading}>Send reset link</Button>
          <p className="text-center text-sm"><Link href="/login" className="font-medium text-navy-700 hover:underline">Back to sign in</Link></p>
        </form>
      )}
    </AuthLayout>
  );
}
