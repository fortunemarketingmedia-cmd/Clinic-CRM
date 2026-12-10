'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { LoginForm } from '@/modules/auth/login-form';
import { useSessionStore } from '@/store/session-store';

export default function LoginPage() {
  const router = useRouter();
  const { session, hasHydrated } = useSessionStore();

  useEffect(() => {
    if (hasHydrated && session) {
      router.replace('/dashboard');
    }
  }, [hasHydrated, router, session]);

  if (!hasHydrated || session) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-workspace-outer px-4">
        <div className="w-full max-w-sm rounded-control border border-border bg-surface p-5 shadow-sm">
          <div className="h-5 w-36 rounded bg-muted" />
          <div className="mt-4 h-10 rounded bg-muted" />
          <div className="mt-3 h-10 rounded bg-muted" />
          <div className="mt-4 h-10 rounded bg-muted" />
        </div>
      </main>
    );
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-workspace-outer p-4 sm:p-8">
      <div className="flex w-full max-w-[960px] items-center justify-center rounded-workspace bg-background px-4 py-14 shadow-popover sm:px-10 sm:py-20"><LoginForm /></div>
    </main>
  );
}
