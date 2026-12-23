'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { AuthGuard } from '@/modules/auth/auth-guard';
import { SessionProvider, useSessionStore } from '@/store/session-store';
import { apiEventStream, ApiError, DATA_CHANGED_EVENT, type DataChangeDetail } from '@/services/api';

const dashboardQueries = [['dashboard-overview'], ['analytics'], ['analytics-command-centre'], ['reports'], ['clients-analytics']];
const leadQueries = [['leads'], ['master-leads'], ['lead-profile'], ['lead-timeline'], ['lead-duplicates'], ['ad-leads-summary'], ['sales-pipeline']];
const appointmentQueries = [['appointments'], ['waitlist'], ['schedule-appointments']];
const patientQueries = [['patients'], ['clients-patients'], ['patient-360'], ['patient-edit-details'], ['patient-notes'], ['patient-sessions'], ['patient-visits'], ['active-treatments']];
const patientFileQueries = [['patient-files'], ['patient-gallery'], ['secure-patient-files'], ['patient-form-submissions'], ['patient-consents']];
// Saving a lead's next follow-up date or booking an appointment creates/closes follow-ups, so the reminder bell and inbox must refresh too.
const reminderQueries = [['follow-ups'], ['patient-follow-ups'], ['notification-follow-ups'], ['follow-up-worklist'], ['header-reminders']];

function relatedQueries(path: string) {
  const resource = path.split('?')[0];

  if (resource === '/billing/treatments') return [['billing-treatments']];
  if (resource.startsWith('/billing')) return [...patientQueries, ...dashboardQueries];
  if (resource === '/clinical/prescription-suggestions') return [['prescription-suggestions'], ['treatment-catalogue']];
  if (resource.startsWith('/records/')) return [['patient-follow-ups'], ...leadQueries, ...appointmentQueries, ...patientQueries, ...patientFileQueries, ...dashboardQueries, ['follow-ups'], ['tasks'], ['notification-follow-ups'], ['notification-tasks'], ['follow-up-worklist'], ['header-reminders']];
  if (resource.startsWith('/leads') || resource.startsWith('/ad-leads')) return [...leadQueries, ...dashboardQueries, ...reminderQueries];
  if (resource === '/front-desk/services') return [...appointmentQueries, ...leadQueries, ...dashboardQueries, ...reminderQueries, ['treatment-catalogue'], ['patient-treatment-services']];
  if (resource.startsWith('/appointments') || resource.startsWith('/waitlist') || resource.startsWith('/front-desk/')) return [...appointmentQueries, ...leadQueries, ...dashboardQueries, ...reminderQueries];
  if (resource.startsWith('/consents/')) return [...patientFileQueries, ['patient-360'], ['active-treatments']];
  if (resource.startsWith('/files') || resource.startsWith('/forms/')) return [...patientFileQueries, ['patient-360']];
  if (resource.startsWith('/patients') || resource.startsWith('/clinical/')) return [...patientQueries, ...patientFileQueries, ...appointmentQueries, ...dashboardQueries];
  if (resource.startsWith('/follow-ups') || resource.startsWith('/tasks')) return [['follow-ups'], ['patient-follow-ups'], ['tasks'], ['notification-follow-ups'], ['notification-tasks'], ['follow-up-worklist'], ['header-reminders'], ['lead-profile'], ['lead-timeline'], ['dashboard-overview']];
  if (resource.startsWith('/settings')) return [['settings'], ['dashboard-overview'], ['analytics'], ['analytics-command-centre'], ['reports']];
  if (resource.startsWith('/branches') || resource.startsWith('/users')) return [['branches'], ['appointment-staff'], ['clinical-staff'], ['schedule-staff'], ['task-assignees']];
  if (resource.startsWith('/automations')) return [['automations'], ['dashboard-overview'], ['analytics']];
  if (resource.startsWith('/lead-scoring')) return [['lead-scoring-rules'], ['leads'], ['master-leads'], ['lead-profile'], ['dashboard-overview'], ['analytics']];
  if (resource.startsWith('/public')) return [...leadQueries, ...patientQueries, ...appointmentQueries, ...dashboardQueries];

  return [];
}

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: (query) => {
              const root = String(query.queryKey[0] ?? '');
              if (['appointments', 'schedule-appointments'].includes(root)) return 10_000;
              if (['branches', 'settings', 'appointment-services', 'appointment-resources', 'patient-form-templates', 'patient-consent-templates'].includes(root)) return 10 * 60_000;
              return 30_000;
            },
            gcTime: 15 * 60_000,
            refetchOnWindowFocus: false,
            retry: (failureCount, error) =>
              error instanceof ApiError
                ? error.status >= 500 && failureCount < 2
                : failureCount < 1,
          },
          mutations: { retry: false },
        },
      }),
  );

  useEffect(() => {
    const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('revive-crm-data-sync');
    const synchronizeConnectedViews = (event: Event) => {
      const { path } = (event as CustomEvent<DataChangeDetail>).detail;
      refreshRelatedQueries(queryClient, path);
      channel?.postMessage({ path });
    };
    const synchronizeOtherTab = (event: MessageEvent<{ path?: string }>) => {
      if (event.data.path) refreshRelatedQueries(queryClient, event.data.path);
    };

    window.addEventListener(DATA_CHANGED_EVENT, synchronizeConnectedViews);
    channel?.addEventListener('message', synchronizeOtherTab);
    return () => {
      window.removeEventListener(DATA_CHANGED_EVENT, synchronizeConnectedViews);
      channel?.removeEventListener('message', synchronizeOtherTab);
      channel?.close();
    };
  }, [queryClient]);

  return (
    <QueryClientProvider client={queryClient}>
      <SessionProvider>
        <RealtimeSync queryClient={queryClient} />
        <AuthGuard>{children}</AuthGuard>
      </SessionProvider>
    </QueryClientProvider>
  );
}

function refreshRelatedQueries(queryClient: QueryClient, path: string) {
  for (const queryKey of relatedQueries(path)) {
    void queryClient.invalidateQueries({ queryKey });
  }
}

// Cross-device / cross-user live sync: pushes an SSE event for every mutating API
// call so other connected staff screens refresh instantly (e.g. a QR self-registration
// or a booking made on another device) without a manual page reload.
function RealtimeSync({ queryClient }: { queryClient: QueryClient }) {
  const { session } = useSessionStore();

  useEffect(() => {
    if (!session) return undefined;
    let active = true;
    let controller = new AbortController();
    const reconnectDelayMs = 2_000;

    const connect = async () => {
      while (active) {
        controller = new AbortController();
        try {
          await apiEventStream('/realtime/events', (message) => {
            try {
              const data = JSON.parse(message) as { path?: string };
              if (data.path) refreshRelatedQueries(queryClient, data.path);
            } catch {
              // Ignore malformed frames.
            }
          }, controller.signal);
        } catch {
          // A short retry handles transient network failures and token refreshes.
        }
        if (active) await new Promise((resolve) => window.setTimeout(resolve, reconnectDelayMs));
      }
    };
    void connect();

    return () => {
      active = false;
      controller.abort();
    };
  }, [queryClient, session]);

  return null;
}
