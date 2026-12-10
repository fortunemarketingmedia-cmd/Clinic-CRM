'use client';

import { Breadcrumbs } from '@/components/layout/breadcrumbs';
import { Header } from '@/components/layout/header';
import { BrandMark } from '@/components/layout/brand-mark';
import { BranchToggle } from '@/modules/dashboard/branch-toggle';
import { QuickActionProvider } from '@/components/layout/quick-actions';
import { NavList } from '@/components/layout/sidebar';
import { useModalFocus } from '@/components/layout/use-modal-focus';
import { cn } from '@/lib/utils';
import { useSessionStore } from '@/store/session-store';
import { PanelLeftClose, PanelLeftOpen, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { createContext, useContext, useEffect, useState } from 'react';

const AppShellContext = createContext(false);
const SIDEBAR_COLLAPSED_KEY = 'revive-sidebar-collapsed';

export function AppShell({ children }: { children: React.ReactNode }) {
  const alreadyInsideShell = useContext(AppShellContext);
  const { session } = useSessionStore();
  const pathname = usePathname();
  const role = session?.user.role ?? 'RECEPTIONIST';
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  useEffect(() => {
    try {
      setSidebarCollapsed(window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === 'true');
    } catch { /* The sidebar remains usable when storage is unavailable. */ }
  }, []);

  const toggleSidebar = () => {
    const next = !sidebarCollapsed;
    setSidebarCollapsed(next);
    try { window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(next)); } catch { /* Keep this session's choice. */ }
  };

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [pathname]);

  useModalFocus();

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onEscape);
    return () => window.removeEventListener('keydown', onEscape);
  }, [mobileMenuOpen]);

  if (alreadyInsideShell) return children;

  return (
    <AppShellContext.Provider value>
      <QuickActionProvider>
      <div className="app-canvas flex min-h-dvh w-full bg-background">
        <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-control focus:bg-primary focus:px-3 focus:py-2 focus:text-sm focus:text-white">Skip to content</a>
        <aside className={cn('sticky top-0 hidden h-dvh shrink-0 overflow-y-auto border-r border-border/60 bg-background py-6 transition-[width,padding] duration-200 ease-out lg:block', sidebarCollapsed ? 'w-[76px] px-3' : 'w-[244px] px-4 xl:w-[260px]')}>
          <div className={cn('sticky top-0 z-10 mb-6 flex items-center gap-2 bg-background pb-3', sidebarCollapsed ? 'flex-col' : 'justify-between')}>
            <Link href="/dashboard" className="flex min-w-0 items-center" aria-label="Revive Clinic home" title={sidebarCollapsed ? 'Revive Clinic home' : undefined}>
              <BrandMark compact={sidebarCollapsed} />
            </Link>
            <button type="button" onClick={toggleSidebar} aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'} aria-pressed={sidebarCollapsed} title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'} className="grid size-9 shrink-0 place-items-center rounded-control text-muted-foreground transition-colors hover:bg-surface hover:text-primary focus-visible:bg-surface">
              {sidebarCollapsed ? <PanelLeftOpen className="size-[18px]" aria-hidden /> : <PanelLeftClose className="size-[18px]" aria-hidden />}
            </button>
          </div>
          <NavList role={role} collapsed={sidebarCollapsed} />
        </aside>
        <div className="min-w-0 flex-1">
          <Header onOpenMenu={() => setMobileMenuOpen(true)} />
          <main id="main-content" className="min-w-0">
            <div className="w-full px-4 pb-12 pt-5 sm:px-6 lg:px-8 lg:pt-6">
              <Breadcrumbs />
              {children}
            </div>
          </main>
        </div>
        {mobileMenuOpen ? (
          <div className="fixed inset-0 z-40 lg:hidden" role="presentation">
            <button type="button" aria-label="Close navigation" className="absolute inset-0 w-full bg-foreground/40" onClick={() => setMobileMenuOpen(false)} />
            <aside role="dialog" aria-modal="true" aria-label="Navigation" className="absolute inset-y-0 left-0 flex w-[min(85vw,320px)] flex-col bg-surface shadow-popover">
              <div className="flex items-center justify-between border-b border-border px-5 py-4">
                <div><div className="font-semibold text-foreground">Revive Clinic</div><div className="text-xs text-muted-foreground">Workspace</div></div>
                <button type="button" aria-label="Close navigation" onClick={() => setMobileMenuOpen(false)} className="grid size-11 place-items-center rounded-control text-muted-foreground hover:bg-muted"><X className="size-5" /></button>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto px-3 py-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]"><div className="mb-5 px-2"><BranchToggle className="w-full" /></div><NavList role={role} onNavigate={() => setMobileMenuOpen(false)} /></div>
            </aside>
          </div>
        ) : null}
      </div>
      </QuickActionProvider>
    </AppShellContext.Provider>
  );
}
