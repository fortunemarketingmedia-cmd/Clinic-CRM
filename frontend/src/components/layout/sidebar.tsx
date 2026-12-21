'use client';

import {
  BarChart3,
  CalendarDays,
  ClipboardCheck,
  ClipboardList,
  Columns3,
  LayoutDashboard,
  ListTodo,
  Settings,
  Users,
  Stethoscope,
  BellRing,
  Pill,
  Wallet,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { Role } from '@/constants/roles';
import { cn } from '@/lib/utils';
import { useReminderNotifications } from '@/modules/notifications/use-reminder-notifications';

const allOperational: Role[] = ['ADMIN', 'RECEPTIONIST'];
const crmRoles: Role[] = ['ADMIN', 'RECEPTIONIST'];
const doctorReviveRoles: Role[] = ['ADMIN'];

export const navigationSections = [
  {
    label: '',
    items: [
      { label: 'Dashboard', icon: LayoutDashboard, href: '/dashboard', roles: allOperational },
    ],
  },
  {
    label: 'CRM',
    items: [
      { label: 'Leads', icon: Users, href: '/leads', roles: crmRoles },
      { label: 'Lead Journey', icon: Columns3, href: '/follow-ups', roles: crmRoles },
      { label: 'Notifications', icon: BellRing, href: '/notifications', roles: allOperational },
      { label: 'Tasks', icon: ListTodo, href: '/tasks', roles: allOperational },
    ],
  },
  {
    label: 'Front Desk',
    items: [
      { label: 'Appointments', icon: CalendarDays, href: '/appointments', roles: allOperational },
      { label: 'Treatments', icon: ClipboardList, href: '/treatments', roles: allOperational },
      { label: 'Schedules & Rooms', icon: Stethoscope, href: '/schedules', roles: allOperational },
    ],
  },
  {
    label: 'Reports',
    items: [
      {
        label: 'Analytics',
        icon: BarChart3,
        href: '/reports',
        roles: allOperational,
      },
      { label: 'Finance', icon: Wallet, href: '/finance', roles: doctorReviveRoles },
    ],
  },
  {
    label: 'Administration',
    items: [
      { label: 'Master Records', icon: ClipboardCheck, href: '/clients', roles: allOperational },
      { label: 'Medicines', icon: Pill, href: '/medicines', roles: allOperational },
      { label: 'Settings', icon: Settings, href: '/settings', roles: allOperational },
    ],
  },
] satisfies Array<{
  label: string;
  items: Array<{ label: string; icon: React.ElementType; href: string; roles: Role[] }>;
}>;

export function isActivePath(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`) || (href === '/clients' && (pathname === '/patients' || pathname.startsWith('/patients/')));
}

export function NavList({ role, collapsed = false, onNavigate }: { role: Role; collapsed?: boolean; onNavigate?: () => void }) {
  const pathname = usePathname();
  const reminderQuery = useReminderNotifications();
  const reminderCount = reminderQuery.data?.count ?? 0;
  return (
    <nav aria-label="Primary" className="space-y-6">
      {navigationSections.map((section) => {
        const items = section.items.filter((item) => item.roles.includes(role));
        if (!items.length) return null;
        return (
          <div key={section.label || 'main'}>
            {section.label && !collapsed ? (
              <div className="mb-2 px-3 text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">{section.label}</div>
            ) : null}
            <div className="space-y-0.5">
              {items.map((item) => {
                const active = isActivePath(pathname, item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={onNavigate}
                    title={collapsed ? item.label : undefined}
                    aria-current={active ? 'page' : undefined}
                    className={cn(
                      'relative flex min-h-10 items-center gap-3 rounded-control px-3 text-[13.5px] font-medium text-muted-foreground transition-colors duration-150 hover:bg-muted hover:text-foreground',
                      collapsed && 'justify-center px-0',
                      active && 'bg-event-blue font-semibold text-foreground hover:bg-event-blue hover:text-foreground [&>svg]:text-primary',
                    )}
                  >
                    <item.icon className="size-[18px] shrink-0" strokeWidth={1.75} aria-hidden />
                    <span className={cn(collapsed && 'sr-only')}>{item.label}</span>
                    {item.href === '/notifications' && reminderCount > 0 ? (
                      <span className={cn('grid min-w-5 place-items-center rounded-full bg-danger px-1 text-[10px] font-semibold leading-5 text-white', collapsed ? 'absolute -right-0.5 -top-0.5' : 'ml-auto')}>
                        {Math.min(reminderCount, 99)}
                        <span className="sr-only"> new reminders</span>
                      </span>
                    ) : null}
                  </Link>
                );
              })}
            </div>
          </div>
        );
      })}
    </nav>
  );
}
