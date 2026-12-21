import type { ReactNode } from 'react';
import { AppShell } from '@/components/layout/app-shell';
import { AuthGate } from '@/components/layout/auth-gate';
import { RoleGate } from '@/components/layout/role-gate';

export default function TreatmentsLayout({ children }: { children: ReactNode }) {
  return <AuthGate><RoleGate allowed={['ADMIN', 'RECEPTIONIST']}><AppShell>{children}</AppShell></RoleGate></AuthGate>;
}
