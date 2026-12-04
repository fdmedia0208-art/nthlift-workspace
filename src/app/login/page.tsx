import { Suspense } from 'react';
import { AuthLayout } from '@/components/auth/auth-layout';
import { LoginForm } from './login-form';

export const metadata = { title: 'Sign in' };

export default function LoginPage() {
  return (
    <AuthLayout title="Sign in" subtitle="Use the account your admin created for you.">
      <Suspense><LoginForm /></Suspense>
    </AuthLayout>
  );
}
