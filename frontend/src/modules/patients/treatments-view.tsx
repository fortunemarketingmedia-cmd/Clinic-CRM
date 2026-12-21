'use client';

import { useQuery } from '@tanstack/react-query';
import { ArrowRight, ClipboardList, Plus } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ClientPagination, usePagedList } from '@/components/ui/client-pagination';
import { Dialog } from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { PaginationControls, type PaginationMeta } from '@/components/ui/pagination-controls';
import { PageSkeleton } from '@/components/ui/skeleton';
import { Select } from '@/components/ui/select';
import { StatusBadge } from '@/components/ui/status-badge';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { formatClinicDateTime } from '@/lib/clinic-time';
import { filterAndRankSearch } from '@/lib/search';
import { cn } from '@/lib/utils';
import { PatientDirectorySearch } from '@/modules/front-desk/patient-directory-search';
import { apiRequest } from '@/services/api';
import { useSessionStore } from '@/store/session-store';
import type { CatalogueTreatment } from '@/types/appointment';
import type { Branch } from '@/types/branch';
import type { Patient360 } from '@/types/clinical';
import { PatientTreatmentPanel } from './patient-treatment-panel';

type TreatmentCourse = {
  treatmentName: string;
  consentStatus: 'SIGNED' | 'PENDING' | 'REQUIRED';
  sittings: number;
  completedSittings: number;
  cancelledSittings: number;
  archived: boolean;
};

type PatientTreatments = {
  patientId: string;
  patientName: string;
  patientNo: string;
  mobile: string;
  branchName: string;
  lastActivity: string;
  treatments: TreatmentCourse[];
};

const treatmentViews = [
  { value: 'ongoing', label: 'Ongoing', href: '/treatments' },
  { value: 'history', label: 'History', href: '/treatments?view=history' },
  { value: 'catalogue', label: 'Catalogue', href: '/treatments?view=catalogue' },
] as const;
type TreatmentView = (typeof treatmentViews)[number]['value'];

const consentStatus = {
  SIGNED: { tone: 'success', label: 'Consent signed' },
  PENDING: { tone: 'warning', label: 'Doctor signature pending' },
  REQUIRED: { tone: 'neutral', label: 'Consent required' },
} as const;
const actionLink = 'inline-flex min-h-10 items-center justify-center gap-2 rounded-control border border-border bg-surface px-4 text-sm font-semibold text-foreground hover:border-primary/30 hover:bg-muted';
const addedInPrescriptions = 'added-in-prescriptions';
const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 0, maximumFractionDigits: 2 });

export function TreatmentsView({ view }: { view: TreatmentView }) {
  const { selectedBranchId } = useSessionStore();
  const router = useRouter();
  const [choosingPatient, setChoosingPatient] = useState(false);
  const branchId = selectedBranchId ?? undefined;

  return <section className="space-y-4">
    <PageHeader title="Treatments" description="Follow patients through consent and sittings, and look up the clinic’s treatments." actions={<Button className="whitespace-nowrap" onClick={() => setChoosingPatient(true)}><Plus className="size-4" aria-hidden />Start treatment</Button>} />
    <nav aria-label="Treatment views" className="flex w-fit max-w-full flex-wrap gap-1 rounded-card border border-border bg-surface p-1.5">
      {treatmentViews.map((tab) => <Link key={tab.value} href={tab.href} scroll={false}
        aria-current={tab.value === view ? 'page' : undefined}
        className={cn('inline-flex min-h-10 items-center rounded-control px-4 text-sm font-semibold', tab.value === view
          ? 'bg-event-blue text-foreground'
          : 'text-muted-foreground hover:bg-muted hover:text-foreground')}>{tab.label}</Link>)}
    </nav>
    {view === 'catalogue' ? <TreatmentCatalogue key={branchId} branchId={branchId} /> :
      <TreatmentList key={`${view}-${branchId ?? ''}`} branchId={branchId} view={view} />}
    {choosingPatient ? <Dialog open title="Choose a patient" onClose={() => setChoosingPatient(false)}>
      <PatientDirectorySearch branchId={branchId ?? ''} onSelectPatient={(id) => {
        setChoosingPatient(false);
        router.push(`/treatments/${encodeURIComponent(id)}?start=1`);
      }} />
    </Dialog> : null}
  </section>;
}

function TreatmentCatalogue({ branchId }: { branchId?: string }) {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const catalogue = useQuery({
    queryKey: ['treatment-catalogue', branchId],
    queryFn: ({ signal }) => apiRequest<{ data: CatalogueTreatment[] }>(`/clinical/treatment-catalogue${branchId ? `?branchId=${encodeURIComponent(branchId)}` : ''}`, { signal }),
  });
  const branches = useQuery({ queryKey: ['branches'], queryFn: () => apiRequest<{ data: Branch[] }>('/branches') });
  const branchNames = new Map((branches.data?.data ?? []).map((branch) => [branch.id, branch.name]));
  const services = catalogue.data?.data ?? [];
  const categories = [...new Set(services.flatMap((service) => service.category ? [service.category] : []))].sort((a, b) => a.localeCompare(b));
  const matching = filterAndRankSearch(
    services.filter((service) => !category || (category === addedInPrescriptions ? service.source === 'PRESCRIPTION' : service.category === category)),
    search.trim(),
    (service) => [service.name],
    (service) => [service.category, service.branchId ? branchNames.get(service.branchId) : undefined],
  );
  const { visible, setPage, ...pagination } = usePagedList(matching, 24);

  return <Card className="p-0">
    <div className="grid items-start gap-3 p-4 sm:grid-cols-[minmax(0,24rem)_minmax(0,16rem)]">
      <FormField label="Search catalogue">
        <Input value={search} placeholder="Treatment or category" onChange={(event) => { setSearch(event.target.value); setPage(1); }} />
      </FormField>
      <FormField label="Category">
        <Select aria-label="Category" value={category} onChange={(event) => { setCategory(event.target.value); setPage(1); }}>
          <option value="">All categories</option>
          {services.some((service) => service.source === 'PRESCRIPTION') ? <option value={addedInPrescriptions}>Added from prescriptions</option> : null}
          {categories.map((name) => <option key={name} value={name}>{name}</option>)}
        </Select>
      </FormField>
    </div>
    {catalogue.isPending ? <div className="border-t border-border p-4"><PageSkeleton /></div> : catalogue.isError ? (
      <div className="border-t border-border p-4"><p role="alert" className="text-sm text-danger">{catalogue.error.message}</p>
        <Button className="mt-3" variant="secondary" onClick={() => void catalogue.refetch()}>Retry</Button></div>
    ) : visible.length ? <>
      <p className="border-t border-border bg-surface-raised px-4 py-2 text-sm text-muted-foreground" aria-live="polite">{pagination.total} {pagination.total === 1 ? 'treatment' : 'treatments'}</p>
      <ul aria-label="Treatment catalogue" className="divide-y divide-border border-t border-border">
        {visible.map((service) => <li key={service.id} className="grid gap-x-6 gap-y-1 px-4 py-3 sm:grid-cols-[minmax(0,1fr)_8rem_8rem] sm:items-center">
          <div className="min-w-0 [overflow-wrap:anywhere]">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <h2 className="min-w-0 text-sm font-semibold">{service.name}</h2>
              {service.source === 'PRESCRIPTION' ? <StatusBadge tone="info">Added from prescription</StatusBadge> : null}
              {!service.active ? <StatusBadge tone="neutral">Inactive</StatusBadge> : null}
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground">{[service.category, service.branchId ? branchNames.get(service.branchId) : 'All branches'].filter(Boolean).join(' · ')}</p>
          </div>
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 sm:contents">
            <span className="text-sm tabular-nums text-muted-foreground sm:text-right">{service.durationMinutes ? `${service.durationMinutes} min` : 'Duration not set'}</span>
            <span className={cn('text-sm tabular-nums sm:text-right', service.basePrice != null ? 'font-semibold' : 'text-muted-foreground')}>{service.basePrice != null ? currency.format(Number(service.basePrice)) : 'Price not set'}</span>
          </div>
        </li>)}
      </ul>
      <ClientPagination {...pagination} onPageChange={setPage} className="mt-0 border-t border-border px-4 py-3" />
    </> : <div className="border-t border-border p-4"><EmptyState icon={ClipboardList} title={search || category ? 'No matching treatments' : 'No treatments in the catalogue'} /></div>}
  </Card>;
}

function TreatmentList({ branchId, view }: { branchId?: string; view: 'ongoing' | 'history' }) {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const history = view === 'history';
  const searchTerm = useDebouncedValue(search.trim(), 200);
  const treatments = useQuery({
    queryKey: ['active-treatments', view, branchId, searchTerm, page],
    queryFn: ({ signal }) => {
      const params = new URLSearchParams({ page: String(page), view });
      if (branchId) params.set('branchId', branchId);
      if (searchTerm) params.set('search', searchTerm);
      return apiRequest<{ data: PatientTreatments[]; meta: PaginationMeta }>(`/clinical/treatments?${params}`, { signal });
    },
  });
  const result = treatments.data;

  useEffect(() => {
    if (result && page > Math.max(1, result.meta.totalPages)) setPage(Math.max(1, result.meta.totalPages));
  }, [result, page]);

  return <div className="space-y-4">
    <Card>
      <FormField label="Search treatments" className="max-w-md">
        <Input value={search} maxLength={200} placeholder="Patient or treatment" onChange={(event) => {
          setSearch(event.target.value);
          setPage(1);
        }} />
      </FormField>
    </Card>
    {treatments.isPending ? <PageSkeleton /> : treatments.isError ? (
      <Card>
        <p role="alert" className="text-sm text-danger">{treatments.error.message}</p>
        <Button className="mt-3" variant="secondary" onClick={() => void treatments.refetch()}>Retry</Button>
      </Card>
    ) : result?.data.length ? (
      <>
        <p className="text-sm text-muted-foreground" aria-live="polite">{result.meta.total} {result.meta.total === 1 ? 'patient' : 'patients'} {history ? 'with treatment history' : 'with ongoing treatments'}</p>
        <ul aria-label={history ? 'Patients with treatment history' : 'Patients with ongoing treatments'} className="space-y-3">
          {result.data.map((patient) => <li key={patient.patientId} className="min-w-0"><PatientTreatmentCard patient={patient} history={history} /></li>)}
        </ul>
        <PaginationControls meta={result.meta} onPageChange={setPage} />
      </>
    ) : <EmptyState icon={ClipboardList} title={searchTerm ? 'No matching treatments' : history ? 'No treatment history recorded' : 'No ongoing treatments'} />}
  </div>;
}

function PatientTreatmentCard({ patient, history }: { patient: PatientTreatments; history: boolean }) {
  const href = `/treatments/${encodeURIComponent(patient.patientId)}`;
  const initials = patient.patientName.split(' ').filter(Boolean).map((part) => part[0]).slice(0, 2).join('').toUpperCase();

  return <Card className="grid p-0 lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]">
    <Link href={history ? `${href}?view=history` : href} aria-label={`Open ${history ? 'treatment history' : 'treatments'} for ${patient.patientName}`}
      className="group flex items-start gap-3 rounded-t-card p-4 hover:bg-muted lg:rounded-l-card lg:rounded-tr-none">
      <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-full bg-primary-soft text-sm font-semibold text-primary">{initials}</span>
      <div className="min-w-0 space-y-1 [overflow-wrap:anywhere]">
        <h2 className="text-base font-semibold leading-5 group-hover:text-primary">{patient.patientName}</h2>
        <p className="text-sm tabular-nums text-muted-foreground">{patient.mobile} · {patient.branchName}</p>
        <p className="text-xs text-muted-foreground">{patient.patientNo}</p>
        <p className="text-xs text-muted-foreground">Last activity {formatClinicDateTime(patient.lastActivity)}</p>
      </div>
    </Link>
    <ul aria-label={`${history ? 'Treatment history' : 'Ongoing treatments'} for ${patient.patientName}`} className="grid min-w-0 divide-y divide-border border-t border-border lg:content-center lg:border-l lg:border-t-0">
      {patient.treatments.map((treatment) => {
        const status = consentStatus[treatment.consentStatus];
        const query = new URLSearchParams({ course: treatment.treatmentName });
        if (history) query.set('view', 'history');
        const historySummary = [
          treatment.completedSittings ? `${treatment.completedSittings} completed` : null,
          treatment.cancelledSittings ? `${treatment.cancelledSittings} cancelled` : null,
        ].filter(Boolean).join(' · ');
        return <li key={treatment.treatmentName}>
          <Link href={`${href}?${query}`}
            aria-label={`Open ${treatment.treatmentName} for ${patient.patientName}`}
            className="group flex items-center gap-4 rounded-card p-4 hover:bg-muted">
            <span className="grid min-w-0 flex-1 gap-x-6 gap-y-2 sm:grid-cols-[minmax(0,1fr)_12rem] sm:items-center">
              <span className="min-w-0 space-y-1.5">
                <span className="block text-sm font-semibold [overflow-wrap:anywhere] group-hover:text-primary">{treatment.treatmentName}</span>
                {history && treatment.archived ? <StatusBadge tone="neutral">Archived</StatusBadge> : <StatusBadge tone={status.tone}>{status.label}</StatusBadge>}
              </span>
              <span className="min-w-0 space-y-1.5 text-xs text-muted-foreground">
                <span className="block">{history ? (historySummary || `${treatment.sittings} sittings recorded`) : (treatment.sittings ? `${treatment.completedSittings} of ${treatment.sittings} sittings completed` : 'No sittings yet')}</span>
                {!history && treatment.sittings ? <span aria-hidden className="block h-1.5 overflow-hidden rounded-full bg-muted">
                  <span className="block h-full rounded-full bg-primary" style={{ width: `${(treatment.completedSittings / treatment.sittings) * 100}%` }} />
                </span> : null}
              </span>
            </span>
            <ArrowRight className="size-4 shrink-0 text-primary" aria-hidden />
          </Link>
        </li>;
      })}
    </ul>
  </Card>;
}

export function TreatmentWorkspace({ patientId, course, startTreatment, history }: { patientId: string; course?: string; startTreatment: boolean; history: boolean }) {
  const patient = useQuery({
    queryKey: ['patient-360', patientId],
    queryFn: ({ signal }) => apiRequest<{ data: Patient360 }>(`/clinical/patients/${encodeURIComponent(patientId)}/360`, { signal }),
  });
  const record = patient.data?.data;

  return <section className="min-w-0 space-y-4">
    <Link href={history ? '/treatments?view=history' : '/treatments'} className="inline-flex min-h-10 items-center text-sm font-semibold text-primary hover:underline">Back to {history ? 'treatment history' : 'ongoing treatments'}</Link>
    {record ? <>
      <PageHeader title={record.fullName} description={`${record.patientNo} · ${record.mobile}${record.branch?.name ? ` · ${record.branch.name}` : ''}`}
        actions={<Link className={actionLink} href={`/patients/${encodeURIComponent(patientId)}`}>Open patient record</Link>} />
      <PatientTreatmentPanel key={JSON.stringify([patientId, course, startTreatment, history])} patient={record} canRecord={!history} initialCourse={course} startTreatment={startTreatment} history={history} />
    </> : patient.isError ? (
      <Card><h1 className="font-semibold">Treatment workspace</h1><p role="alert" className="mt-2 text-sm text-danger">{patient.error.message}</p></Card>
    ) : <PageSkeleton />}
  </section>;
}
