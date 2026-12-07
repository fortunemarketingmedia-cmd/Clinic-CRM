'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowLeft, Building2, CalendarCheck2, CalendarClock, CircleDollarSign, Download, HeartPulse, Plus, Printer, ReceiptText, Search, ShieldAlert, ShieldCheck, Stethoscope, Trash2 } from 'lucide-react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useMemo, useState, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ClientPagination, usePagedList } from '@/components/ui/client-pagination';
import { EmptyState } from '@/components/ui/empty-state';
import { StatusBadge } from '@/components/ui/status-badge';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { DeleteRecordButton, EditButton, LockedBadge } from '@/components/ui/record-actions';
import { PageSkeleton } from '@/components/ui/skeleton';
import { apiBlob, apiRequest } from '@/services/api';
import { useSessionStore } from '@/store/session-store';
import { cn } from '@/lib/utils';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import type { Appointment, ClinicResource } from '@/types/appointment';
import type { Branch } from '@/types/branch';
import { treatmentAreaLabels, type ClinicalEncounter, type Patient360 } from '@/types/clinical';
import type { StaffMember } from '@/types/front-desk';
import type { PatientSession, TreatmentPackage } from '@/types/patient';
import { AppointmentRecordActions } from '../appointments/appointment-record-actions';
import { ConsultationBookingDialog } from '../appointments/consultation-booking-dialog';
const RoomBookingDialog = dynamic(() => import('../front-desk/schedules-view').then((module) => module.RoomBookingDialog), { loading: () => <PageSkeleton /> });
import { PatientNotesPanel } from './patient-notes-panel';
import { PatientFollowUpsPanel } from './patient-follow-ups-panel';
const PatientDocumentsPanel = dynamic(() => import('./patient-forms-files-panel').then((module) => module.PatientDocumentsPanel), { loading: () => <PageSkeleton /> });
const PatientGalleryPanel = dynamic(() => import('./patient-forms-files-panel').then((module) => module.PatientGalleryPanel), { loading: () => <PageSkeleton /> });
import { EncounterEditDialog, InvoiceEditDialog, PackageEditDialog, PatientEditDialog, TreatmentRecordEditDialog } from './patient-record-actions';
const SittingPreviewButton = dynamic(() => import('./patient-stages-panel').then((module) => module.SittingPreviewButton));
const PatientTreatmentPanel = dynamic(() => import('./patient-treatment-panel').then((module) => module.PatientTreatmentPanel), { loading: () => <PageSkeleton /> });
import { TreatmentConsentsCard } from './signed-consents';
import { PatientDetail as Detail, PatientMetric as Metric, PatientSectionHeader, PatientValue, patientActionAccent, patientSectionHeading } from './patient-overview-ui';

const tabs = ['Overview', 'Appointments', 'Care History', 'Billing', 'Prescriptions', 'Medical Profile', 'Treatment', 'Documents', 'Follow-ups'] as const;
type Tab = typeof tabs[number];
type MedicineOption = { id: string; name: string; genericName?: string | null; strength?: string | null; form?: string | null };
type PackageMasterOption = { id: string; branchId?: string | null; name: string; totalSessions: number; validityDays: number; price: string; taxPercent: string; active: boolean };
const clinicalRoles = ['ADMIN', 'RECEPTIONIST'];
const prescriberRoles = ['ADMIN', 'RECEPTIONIST'];
const billingRoles = ['ADMIN', 'RECEPTIONIST'];
const operationalRoles = ['ADMIN', 'RECEPTIONIST'];
const format = (value?: string | null) => value ? new Date(value).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '-';
const label = (value: string) => value.replaceAll('_', ' ').toLowerCase().replace(/^./, (letter) => letter.toUpperCase());
const nowLocal = () => { const date = new Date(); date.setMinutes(date.getMinutes() - date.getTimezoneOffset()); return date.toISOString().slice(0, 16); };
const addMinutes = (value: Date, minutes: number) => new Date(value.getTime() + minutes * 60_000);
const overlaps = (first: { start: Date; end: Date }, second: { start: Date; end: Date }) => first.start < second.end && second.start < first.end;
function usePdfActions(path: (id: string) => string, filename: (id: string) => string) {
  const preview = useMutation({ mutationFn: (id: string) => apiBlob(path(id)), onSuccess: (blob) => { const url = URL.createObjectURL(blob); window.open(url, '_blank', 'noopener,noreferrer'); window.setTimeout(() => URL.revokeObjectURL(url), 60_000); } });
  const download = useMutation({ mutationFn: (id: string) => apiBlob(path(id)), onSuccess: (blob, id) => { const url = URL.createObjectURL(blob); const link = document.createElement('a'); link.href = url; link.download = filename(id); link.click(); window.setTimeout(() => URL.revokeObjectURL(url), 1_000); } });
  const print = useMutation({ mutationFn: (id: string) => apiBlob(path(id)), onSuccess: (blob) => { const url = URL.createObjectURL(blob); const frame = document.createElement('iframe'); frame.style.display = 'none'; frame.src = url; frame.onload = () => { frame.contentWindow?.focus(); frame.contentWindow?.print(); window.setTimeout(() => { frame.remove(); URL.revokeObjectURL(url); }, 60_000); }; document.body.appendChild(frame); } });
  return { preview, download, print };
}
function dayRange(value: Date) {
  const start = new Date(value); start.setHours(0, 0, 0, 0);
  const end = new Date(value); end.setHours(23, 59, 59, 999);
  return { start, end };
}

export function Patient360View({ patientId, embedded = false }: { patientId: string; embedded?: boolean }) {
  const queryClient = useQueryClient();
  const { session } = useSessionStore();
  const [tab, setTab] = useState<Tab>('Overview');
  const tabSetId = useId();
  const [composer, setComposer] = useState<'encounter' | 'prescription' | null>(null);
  const [editingPatient, setEditingPatient] = useState(false);
  const [addingNote, setAddingNote] = useState(false);
  const router = useRouter();
  const patientQuery = useQuery({ queryKey: ['patient-360', patientId], queryFn: () => apiRequest<{ data: Patient360 }>(`/clinical/patients/${patientId}/360`) });
  const patient = patientQuery.data?.data;
  const canClinical = Boolean(session && clinicalRoles.includes(session.user.role));
  const canStartConsultation = Boolean(session && clinicalRoles.includes(session.user.role));
  const canPrescribe = Boolean(session && prescriberRoles.includes(session.user.role));
  const canBill = Boolean(session && billingRoles.includes(session.user.role));
  const canOperate = Boolean(session && operationalRoles.includes(session.user.role));
  const staffQuery = useQuery({ queryKey: ['clinical-staff', patient?.branchId], queryFn: () => apiRequest<{ data: StaffMember[] }>(`/front-desk/staff?branchId=${patient?.branchId}`), enabled: Boolean(patient?.branchId && canClinical) });
  const resourcesQuery = useQuery({ queryKey: ['clinical-resources', patient?.branchId], queryFn: () => apiRequest<{ data: ClinicResource[] }>(`/front-desk/resources?branchId=${patient?.branchId}`), enabled: Boolean(patient?.branchId && canClinical) });
  const staff = staffQuery.data?.data ?? [];
  const doctors = staff.filter((member) => member.role === 'ADMIN');
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['patient-360', patientId] });
  const activeConsultation = patient?.appointments.find((appointment) => appointment.resourceType === 'CONSULTATION' && ['WAITING', 'IN_CONSULTATION'].includes(appointment.status));
  const startConsultation = useMutation({
    mutationFn: () => activeConsultation && activeConsultation.status !== 'IN_CONSULTATION'
      ? apiRequest(`/appointments/${activeConsultation.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'IN_CONSULTATION' }) })
      : Promise.resolve(),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['patient-360', patientId] }),
        queryClient.invalidateQueries({ queryKey: ['appointments'] }),
      ]);
      setComposer('encounter');
    },
  });

  if (patientQuery.isLoading) return <PageSkeleton />;
  if (patientQuery.isError || !patient) return <Card className="border-red-200 text-sm text-red-700">{patientQuery.error?.message ?? 'Patient record could not be loaded.'}</Card>;

  const visibleTabs = tabs.filter((item) => canBill || item !== 'Billing');
  const openTreatment = () => {
    setTab('Treatment');
    document.getElementById(`${tabSetId}-tab-${visibleTabs.indexOf('Treatment')}`)?.focus();
  };
  const allergy = significantAllergies(patient);
  const initials = patient.fullName.split(' ').filter(Boolean).map((part) => part[0]).slice(0, 2).join('').toUpperCase();
  return <section className="space-y-5">
    {!embedded ? <Link href="/clients" className="inline-flex items-center gap-1 text-[13px] text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" />Master records</Link> : null}
    <Card className="flex flex-wrap items-center justify-between gap-x-8 gap-y-5 border-border/80 sm:p-6">
      <div className="flex min-w-0 items-center gap-3.5 sm:gap-4">
        <span aria-hidden className="grid size-12 shrink-0 place-items-center rounded-2xl bg-primary-soft text-lg font-semibold text-primary sm:size-14">{initials}</span>
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold leading-tight tracking-tight [overflow-wrap:anywhere] sm:text-3xl">{patient.fullName}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-muted-foreground">
            <span className="rounded-md bg-muted px-2 py-0.5 text-xs font-medium tabular-nums text-foreground">{patient.patientNo}</span>
            {tab !== 'Overview' ? <span className="tabular-nums">{patient.mobile}</span> : null}
            {patient.branch?.name ? <span className="inline-flex items-center gap-1.5"><Building2 className="size-3.5 shrink-0" aria-hidden />{patient.branch.name}</span> : null}
          </div>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {canOperate ? <EditButton label="Edit Patient Details" className={cn("h-10 px-3 text-sm", patientActionAccent.details)} onClick={() => setEditingPatient(true)} /> : null}
        {canOperate && tab === 'Overview' ? <Button type="button" variant="secondary" className={patientActionAccent.notes} onClick={() => setAddingNote(true)}><Plus className="size-4" />Add Notes</Button> : null}
        <DeleteRecordButton kind="patient" id={patient.id} what="patient" name={`${patient.fullName} · ${patient.patientNo}`} className="h-10 px-3 text-sm" warning="Their open follow-ups, tasks, waitlist entries and upcoming appointments are removed as well. Bills, signed consents and prescriptions stay in the audit records." onDeleted={() => router.push('/clients')} />
        {canStartConsultation && activeConsultation ? <Button type="button" disabled={startConsultation.isPending} onClick={() => startConsultation.mutate()}><Stethoscope className="size-4" />{startConsultation.isPending ? 'Starting...' : activeConsultation.status === 'IN_CONSULTATION' ? 'Continue consultancy' : 'Start consultancy'}</Button> : null}
      </div>
    </Card>

    {patient.medicalProfile?.criticalAlert ? <Card className="border-rose-200 bg-rose-50 text-rose-950" role="alert"><div className="flex gap-3"><span className="grid size-9 shrink-0 place-items-center rounded-xl bg-rose-100 text-rose-800"><AlertTriangle className="size-5" aria-hidden /></span><div><div className="font-semibold">Critical medical alert</div><div className="text-sm">{patient.medicalProfile.clinicalAlerts || allergy || 'Review the medical profile before treatment.'}</div></div></div></Card> : null}

    <div
      role="tablist"
      aria-label="Patient record sections"
      className="flex flex-wrap gap-1 rounded-2xl border border-border bg-surface p-1.5 shadow-card"
    >
      {visibleTabs.map((item, index) => (
        <button
          key={item}
          type="button"
          role="tab"
          id={`${tabSetId}-tab-${index}`}
          aria-controls={`${tabSetId}-panel`}
          aria-selected={tab === item}
          tabIndex={tab === item ? 0 : -1}
          className={`rounded-xl px-3 py-2.5 text-sm font-medium leading-5 transition-colors sm:px-4 ${tab === item ? 'bg-deep text-white' : 'text-muted-foreground hover:bg-muted hover:text-foreground'}`}
          onClick={() => setTab(item)}
          onKeyDown={(event) => {
            const last = visibleTabs.length - 1;
            const next = {
              ArrowLeft: index === 0 ? last : index - 1,
              ArrowRight: index === last ? 0 : index + 1,
              Home: 0,
              End: last,
            }[event.key];
            if (next === undefined) return;
            event.preventDefault();
            setTab(visibleTabs[next]);
            document.getElementById(`${tabSetId}-tab-${next}`)?.focus();
          }}
        >{item}</button>
      ))}
    </div>

    <div role="tabpanel" id={`${tabSetId}-panel`} aria-labelledby={`${tabSetId}-tab-${visibleTabs.indexOf(tab)}`} tabIndex={0} className="space-y-5">
      {tab !== 'Overview' ? <PatientSummary patient={patient} /> : null}
      {tab === 'Overview' ? <Overview patient={patient} notes={canOperate ? <PatientNotesPanel patientId={patient.id} adding={addingNote} onCloseAdd={() => setAddingNote(false)} /> : null} canSeeFinance={canBill} onChooseTreatment={openTreatment} /> : null}
      {tab === 'Appointments' ? <AppointmentsPanel patient={patient} canEdit={canOperate} invalidate={invalidate} /> : null}
      {tab === 'Care History' ? <CareHistoryPanel patient={patient} canEditRecords={canOperate} canEditNotes={canClinical} canEditPackages={canBill} canSeeFinance={canBill} invalidate={invalidate} onChooseTreatment={openTreatment} /> : null}
      {tab === 'Billing' ? <BillingPanel patient={patient} canBill={canBill} invalidate={invalidate} /> : null}
      {tab === 'Prescriptions' ? <Prescriptions patient={patient} canCreate={canPrescribe} onCreate={() => setComposer('prescription')} /> : null}
      {tab === 'Medical Profile' ? <MedicalProfile patient={patient} canEdit={canClinical} invalidate={invalidate} /> : null}
      {tab === 'Treatment' ? <PatientTreatmentPanel patient={patient} canRecord={canClinical} /> : null}
      {tab === 'Documents' ? <div className="space-y-6"><PatientGalleryPanel patient={patient} /><PatientDocumentsPanel patient={patient} /></div> : null}
      {tab === 'Follow-ups' ? <PatientFollowUpsPanel patient={patient} /> : null}
    </div>

    {editingPatient ? <PatientEditDialog patient={patient} onClose={() => setEditingPatient(false)} onSaved={invalidate} /> : null}
    {composer ? <ClinicalComposer kind={composer} patient={patient} resources={resourcesQuery.data?.data ?? []} defaultDoctorId={doctors[0]?.id ?? staff[0]?.id} onClose={() => setComposer(null)} onSaved={() => { setComposer(null); invalidate(); }} /> : null}
  </section>;
}

function ListState({ items, empty, action }: { items: React.ReactNode[]; empty: string; action?: React.ReactNode }) { const paged = usePagedList(items, 5); return <Card><PatientSectionHeader title="Prescription history" action={action} /><div className="mt-4">{items.length ? <><div className="space-y-3">{paged.visible}</div><ClientPagination page={paged.page} totalPages={paged.totalPages} total={paged.total} pageSize={paged.pageSize} onPageChange={paged.setPage} /></> : <EmptyState title={empty.replace(/\.$/, '')} description="Records you add will be listed here." />}</div></Card>; }

function AppointmentsPanel({ patient, canEdit, invalidate }: { patient: Patient360; canEdit: boolean; invalidate: () => void }) {
  const [roomEdit, setRoomEdit] = useState<Appointment | null>(null);
  const [showConsultationBooking, setShowConsultationBooking] = useState(false);
  const [showRoomBooking, setShowRoomBooking] = useState(false);
  const branchesQuery = useQuery({ queryKey: ['branches'], queryFn: () => apiRequest<{ data: Branch[] }>('/branches'), enabled: canEdit });
  const branches = branchesQuery.data?.data ?? [];
  const bookingResourcesQuery = useQuery({ queryKey: ['clinical-resources', patient.branchId], queryFn: () => apiRequest<{ data: ClinicResource[] }>(`/front-desk/resources?branchId=${patient.branchId}`), enabled: Boolean(canEdit && showRoomBooking) });
  const appointments = patient.appointments ?? [];
  const now = Date.now();
  const finished = (appointment: Appointment) => ['COMPLETED', 'CANCELLED', 'NO_SHOW'].includes(appointment.status);
  const upcoming = appointments.filter((appointment) => !finished(appointment) && new Date(appointment.appointmentAt).getTime() >= now).sort((a, b) => +new Date(a.appointmentAt) - +new Date(b.appointmentAt));
  const overdue = appointments.filter((appointment) => !finished(appointment) && new Date(appointment.appointmentAt).getTime() < now).sort((a, b) => +new Date(b.appointmentAt) - +new Date(a.appointmentAt));
  const completed = appointments.filter((appointment) => appointment.status === 'COMPLETED').sort((a, b) => +new Date(b.appointmentAt) - +new Date(a.appointmentAt));
  const cancelled = appointments.filter((appointment) => ['CANCELLED', 'NO_SHOW'].includes(appointment.status)).sort((a, b) => +new Date(b.appointmentAt) - +new Date(a.appointmentAt));
  const renderAppointment = (appointment: Appointment) => <div key={appointment.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3">
    <div><div className="flex flex-wrap items-center gap-2"><span className="font-medium">{appointment.service?.name ?? label(appointment.appointmentType)}</span><StatusBadge tone={appointment.status === 'COMPLETED' ? 'success' : appointment.status === 'CANCELLED' || appointment.status === 'NO_SHOW' ? 'neutral' : 'info'}>{label(appointment.status)}</StatusBadge></div><div className="mt-1 text-xs text-muted-foreground">{format(appointment.appointmentAt)}{appointment.doctor?.name ? ` · ${appointment.doctor.name}` : ''}{appointment.resourceType === 'TREATMENT_ROOM' ? ` · Room ${appointment.roomNumber ?? 'not assigned'}` : ''}</div>{appointment.notes ? <p className="mt-1 text-sm text-muted-foreground [overflow-wrap:anywhere]">{appointment.notes}</p> : null}</div>
    <div className="flex flex-wrap items-center gap-1.5">
      {canEdit && appointment.resourceType === 'TREATMENT_ROOM' && !finished(appointment) ? <Button type="button" variant="secondary" className="h-8 px-2.5 text-xs" onClick={() => setRoomEdit(appointment)}>Change room</Button> : null}
      <AppointmentRecordActions appointment={appointment} canEdit={canEdit} name={patient.fullName} onChanged={invalidate} />
    </div>
  </div>;
  return <div className="space-y-4">
    {canEdit ? <div className="flex flex-wrap justify-end gap-2">
      <Button type="button" variant="secondary" onClick={() => setShowConsultationBooking(true)}><Plus className="size-4" />Book appointment</Button>
      <Button type="button" variant="secondary" onClick={() => setShowRoomBooking(true)}><Plus className="size-4" />Book room / schedule appointment</Button>
    </div> : null}
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><Metric title="Upcoming" value={String(upcoming.length)} /><Metric title="Overdue" value={String(overdue.length)} warning={overdue.length > 0} /><Metric title="Completed" value={String(completed.length)} /><Metric title="Cancelled / no-show" value={String(cancelled.length)} /></div>
    <div className="grid gap-4 xl:grid-cols-2"><AppointmentGroup title="Upcoming appointments" empty="No upcoming appointments." items={upcoming.map(renderAppointment)} /><AppointmentGroup title="Overdue appointments" empty="No overdue appointments." items={overdue.map(renderAppointment)} warning /></div>
    <AppointmentGroup title="Completed appointments" empty="No completed appointments." items={completed.map(renderAppointment)} />
    {cancelled.length ? <AppointmentGroup title="Cancelled and no-show" empty="" items={cancelled.map(renderAppointment)} /> : null}
    {roomEdit ? <ChangeAppointmentRoomModal appointment={roomEdit} onClose={() => setRoomEdit(null)} onSaved={() => { setRoomEdit(null); invalidate(); }} /> : null}
    {showConsultationBooking ? (
      <ConsultationBookingDialog
        branches={branches}
        initialBranchId={patient.branchId}
        initialName={patient.fullName}
        initialMobile={patient.mobile}
        initialAddress={patient.address ?? ''}
        onClose={() => setShowConsultationBooking(false)}
        onBooked={() => { setShowConsultationBooking(false); invalidate(); }}
      />
    ) : null}
    {showRoomBooking ? (
      <RoomBookingDialog
        branches={branches}
        resources={bookingResourcesQuery.data?.data ?? []}
        initialBranchId={patient.branchId}
        initialDate={new Date()}
        initialName={patient.fullName}
        initialMobile={patient.mobile}
        onClose={() => setShowRoomBooking(false)}
        onBooked={() => { setShowRoomBooking(false); invalidate(); }}
      />
    ) : null}
  </div>;
}

function AppointmentGroup({ title, empty, items, warning = false }: { title: string; empty: string; items: React.ReactNode[]; warning?: boolean }) { const paged = usePagedList(items, 4); return <Card className={warning && items.length ? 'border-red-200' : ''}><h2 className={patientSectionHeading}>{title}</h2>{items.length ? <><div className="mt-3 space-y-2">{paged.visible}</div><ClientPagination page={paged.page} totalPages={paged.totalPages} total={paged.total} pageSize={paged.pageSize} onPageChange={paged.setPage} /></> : <div className="py-7 text-center text-sm text-muted-foreground">{empty}</div>}</Card>; }

function CareHistoryPanel({ patient, canEditRecords, canEditNotes, canEditPackages, canSeeFinance, invalidate, onChooseTreatment }: { patient: Patient360; canSeeFinance: boolean; canEditRecords: boolean; canEditNotes: boolean; canEditPackages: boolean; invalidate: () => void; onChooseTreatment: () => void }) {
  const [editingRecord, setEditingRecord] = useState<PatientSession | null>(null);
  const [editingEncounter, setEditingEncounter] = useState<ClinicalEncounter | null>(null);
  const [editingPackage, setEditingPackage] = useState<TreatmentPackage | null>(null);
  const encounterLocked = (encounter: ClinicalEncounter) => ['SIGNED', 'LOCKED', 'ADDENDUM_ADDED'].includes(encounter.status);
  const packages = patient.packages ?? [];
  const invoices = patient.invoices ?? [];
  const paid = invoices.reduce((sum, invoice) => sum + Number(invoice.paidAmount ?? invoice.payments.reduce((total, payment) => total + Number(payment.amount), 0)), 0);
  const completedCare = (patient.sessions?.length ?? 0) + (patient.clinicalEncounters?.filter((item) => ['COMPLETED', 'SIGNED', 'LOCKED'].includes(item.status)).length ?? 0) + (patient.procedureSessions?.filter((item) => item.status === 'COMPLETED').length ?? 0);
  return <div className="space-y-4">
    <div><p className="text-xs font-semibold uppercase tracking-wider text-primary">Complete patient journey</p><h2 className="text-xl font-semibold">Treatments & consultations</h2><p className="text-sm text-muted-foreground">Care taken, package progress, amounts paid, and the next scheduled visit in one place.</p></div>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><Metric title="Care visits recorded" value={String(completedCare)} />{canSeeFinance ? <Metric title="Money paid" value={`Rs ${paid.toLocaleString('en-IN')}`} /> : null}<Metric title="Sessions remaining" value={String(patient.summary.sessionsRemaining)} /><Metric title="Next session / visit" value={patient.summary.nextAppointment ? format(patient.summary.nextAppointment.appointmentAt) : undefined} /></div>
    <TreatmentConsentsCard patient={patient} title="Treatments chosen & consents" description="Treatments the patient has opted for, each with its signed consent form." onOpenTreatmentTab={onChooseTreatment} />
    <Card><div className="flex items-center gap-2"><CalendarCheck2 className="size-5 text-primary" /><h3 className={patientSectionHeading}>Packages & session progress</h3></div>{packages.length ? <div className="mt-3 grid gap-3 lg:grid-cols-2">{packages.map((item) => { const remaining = Math.max(0, item.totalSessions - item.completedSessions); return <div key={item.id} className="rounded-xl border p-4"><div className="flex items-start justify-between gap-3"><div><div className="font-semibold">{item.name}</div><div className="mt-1 text-xs text-muted-foreground">Purchased {format(item.purchaseDate)} · {label(item.status ?? 'ACTIVE')}</div></div><div className="flex flex-col items-end gap-2"><span className="rounded-full bg-primary/10 px-2 py-1 text-xs font-semibold text-primary">{remaining} remaining</span><div className="flex gap-1.5">{canEditPackages ? <EditButton onClick={() => setEditingPackage(item)} /> : null}<DeleteRecordButton kind="package" id={item.id} what="package" name={item.name} warning="Sittings already recorded against this package are not changed." onDeleted={invalidate} /></div></div></div><div className="mt-4 h-2 overflow-hidden rounded-full bg-muted"><div className="h-full bg-primary" style={{ width: `${item.totalSessions ? Math.min(100, item.completedSessions / item.totalSessions * 100) : 0}%` }} /></div><div className="mt-2 flex justify-between text-xs text-muted-foreground"><span>{item.completedSessions}/{item.totalSessions} completed</span><span>Paid Rs {Number(item.paidAmount).toLocaleString('en-IN')}</span></div>{item.expiryDate ? <p className="mt-2 text-xs text-muted-foreground">Valid until {format(item.expiryDate)}</p> : null}</div>; })}</div> : <div className="py-8 text-center text-sm text-muted-foreground">No packages purchased.</div>}</Card>
    <div className="grid gap-4 xl:grid-cols-2"><Card><div className="flex items-center gap-2"><Stethoscope className="size-5 text-primary" /><h3 className={patientSectionHeading}>Consultations & treatment records</h3></div><div className="mt-3 space-y-2">{(patient.sessions ?? []).map((session) => <div key={session.id} className="rounded-lg border p-3"><div className="flex flex-wrap items-start justify-between gap-2"><div className="font-medium">{label(session.treatmentType)}</div><div className="flex gap-1.5">{canEditRecords ? <EditButton onClick={() => setEditingRecord(session)} /> : null}<DeleteRecordButton kind="treatment-record" id={session.id} what="treatment record" name={`${label(session.treatmentType)} · ${format(session.visitDate)}`} onDeleted={invalidate} /></div></div><div className="mt-1 text-xs text-muted-foreground">{format(session.visitDate)} · {session.doctorConsulted || 'Provider not recorded'}</div><dl className="mt-3 grid gap-3 sm:grid-cols-2"><Detail title="Treatment taken" value={session.treatmentTaken || session.treatmentSuggested} /><Detail title="Diagnosis" value={session.diagnosis} /></dl></div>)}{(patient.clinicalEncounters ?? []).map((encounter) => <div key={encounter.id} className="rounded-lg border p-3"><div className="flex flex-wrap items-start justify-between gap-2"><div className="font-medium">{label(encounter.type)}</div>{encounterLocked(encounter) ? <LockedBadge /> : <div className="flex gap-1.5">{canEditNotes ? <EditButton onClick={() => setEditingEncounter(encounter)} /> : null}<DeleteRecordButton kind="encounter" id={encounter.id} what="consultation note" name={`${label(encounter.type)} · ${format(encounter.visitDate)}`} onDeleted={invalidate} /></div>}</div><div className="mt-1 text-xs text-muted-foreground">{format(encounter.visitDate)} · Dr. {encounter.doctor.name}</div><dl className="mt-3 grid gap-3 sm:grid-cols-2"><Detail title="Treatment advised" value={encounter.treatmentAdvised} /><Detail title="Diagnosis" value={encounter.diagnosis} /></dl></div>)}{!(patient.sessions?.length || patient.clinicalEncounters?.length) ? <div className="py-8 text-center text-sm text-muted-foreground">No consultation or treatment records.</div> : null}</div></Card>
    {canSeeFinance ? <Card><div className="flex items-center gap-2"><CircleDollarSign className="size-5 text-primary" /><h3 className={patientSectionHeading}>Charges & payments</h3></div><div className="mt-3 space-y-2">{invoices.map((invoice) => { const invoicePaid = Number(invoice.paidAmount ?? invoice.payments.reduce((sum, payment) => sum + Number(payment.amount), 0)); return <div key={invoice.id} className="rounded-lg border p-3"><div className="flex items-start justify-between gap-3"><div><div className="font-medium">{invoice.items?.map((item) => item.description).join(', ') || invoice.invoiceNo}</div><div className="mt-1 text-xs text-muted-foreground">{invoice.invoiceNo} · {format(invoice.invoiceDate)}</div></div><span className="text-sm font-semibold">Rs {Number(invoice.totalAmount).toLocaleString('en-IN')}</span></div><div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground"><span>Paid: Rs {invoicePaid.toLocaleString('en-IN')}</span><span>Method: {invoice.payments[0]?.mode ? label(invoice.payments[0].mode) : 'Not recorded'}</span><span>Status: {label(invoice.status)}</span></div></div>; })}{!invoices.length ? <div className="py-8 text-center text-sm text-muted-foreground">No charges or payments recorded.</div> : null}</div></Card> : null}</div>
    {patient.procedureSessions?.some((record) => record.status !== 'CANCELLED') ? <Card>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className={patientSectionHeading}>Treatment sittings</h3>
        <Button type="button" variant="secondary" className={patientActionAccent.treatment} onClick={onChooseTreatment}>Open treatment records</Button>
      </div>
      <ul className="mt-3 divide-y divide-border">
        {patient.procedureSessions.filter((record) => record.status !== 'CANCELLED').map((record) => <li key={record.id} className="flex flex-wrap justify-between gap-3 py-4 text-sm">
          <div><div className="flex flex-wrap items-center gap-2"><strong className="font-semibold">{record.procedureName}{record.sittingName ? ` · ${record.sittingName}` : ''}</strong><StatusBadge tone={record.status === 'COMPLETED' ? 'success' : record.status === 'PLANNED' ? 'warning' : 'info'}>{label(record.status)}</StatusBadge></div>
          <div className="text-xs text-muted-foreground">{format(record.performedAt ?? record.createdAt)} · {record.practitioner.name}</div>
          <div>{[record.treatmentAreas?.map((area) => treatmentAreaLabels[area]).join(', '), record.treatmentArea].filter(Boolean).join(' · ')}</div></div>
          {canEditRecords ? <SittingPreviewButton session={record} /> : null}
        </li>)}
      </ul>
    </Card> : null}
    {editingRecord ? <TreatmentRecordEditDialog patientId={patient.id} session={editingRecord} onClose={() => setEditingRecord(null)} onSaved={invalidate} /> : null}
    {editingEncounter ? <EncounterEditDialog encounter={editingEncounter} onClose={() => setEditingEncounter(null)} onSaved={invalidate} /> : null}
    {editingPackage ? <PackageEditDialog item={editingPackage} onClose={() => setEditingPackage(null)} onSaved={invalidate} /> : null}
  </div>;
}

function ChangeAppointmentRoomModal({ appointment, onClose, onSaved }: { appointment: Appointment; onClose: () => void; onSaved: () => void }) {
  const [roomNumber, setRoomNumber] = useState(String(appointment.roomNumber ?? ''));
  const appointmentAt = useMemo(() => new Date(appointment.appointmentAt), [appointment.appointmentAt]);
  const range = useMemo(() => dayRange(appointmentAt), [appointmentAt]);
  const appointmentsQuery = useQuery({
    queryKey: ['client-room-change-availability', appointment.branchId, range.start.toISOString(), range.end.toISOString()],
    queryFn: () => {
      const params = new URLSearchParams({
        branchId: appointment.branchId,
        dateFrom: range.start.toISOString(),
        dateTo: range.end.toISOString(),
      });
      return apiRequest<{ data: Appointment[] }>(`/appointments?${params.toString()}`);
    },
  });
  const availableRooms = useMemo(() => {
    const requested = {
      start: appointmentAt,
      end: addMinutes(
        appointmentAt,
        (appointment.durationMinutes ?? 30) + (appointment.bufferMinutes ?? 0),
      ),
    };
    return [1, 2, 3, 4].filter((room) => {
      return !(appointmentsQuery.data?.data ?? []).some((item) => {
        if (item.id === appointment.id) return false;
        if (item.branchId !== appointment.branchId) return false;
        if (item.resourceType !== 'TREATMENT_ROOM' || item.roomNumber !== room) return false;
        if (item.status === 'CANCELLED' || item.status === 'NO_SHOW') return false;
        const existingStart = new Date(item.appointmentAt);
        const existingEnd = addMinutes(
          item.endAt ? new Date(item.endAt) : addMinutes(existingStart, item.durationMinutes ?? 30),
          item.bufferMinutes ?? 0,
        );
        return overlaps(requested, { start: existingStart, end: existingEnd });
      });
    });
  }, [appointment, appointmentAt, appointmentsQuery.data]);
  const mutation = useMutation({
    mutationFn: () => apiRequest(`/appointments/${appointment.id}`, { method: 'PATCH', body: JSON.stringify({ resourceType: 'TREATMENT_ROOM', roomNumber: Number(roomNumber) }) }),
    onSuccess: onSaved,
  });
  return <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-black/40 p-4">
    <Card className="w-full max-w-md">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Change appointment room</h2>
          <p className="mt-1 text-sm text-muted-foreground">{format(appointment.appointmentAt)} - Current room {appointment.roomNumber ?? '-'}</p>
        </div>
        <Button type="button" variant="ghost" onClick={onClose}>Close</Button>
      </div>
      <div className="mt-5 grid gap-2">
        <Field label="Available treatment room">
          <Select value={roomNumber} onChange={(event) => setRoomNumber(event.target.value)} disabled={appointmentsQuery.isLoading}>
            <option value="">{appointmentsQuery.isLoading ? 'Checking availability...' : availableRooms.length ? 'Select available room' : 'No rooms available'}</option>
            {availableRooms.map((room) => <option key={room} value={room}>Room {room}</option>)}
          </Select>
        </Field>
        {mutation.isError ? <p className="text-sm text-red-700">{mutation.error.message}</p> : null}
      </div>
      <div className="mt-5 flex justify-end gap-2">
        <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
        <Button type="button" disabled={!roomNumber || mutation.isPending || Number(roomNumber) === appointment.roomNumber} onClick={() => mutation.mutate()}>
          {mutation.isPending ? 'Saving...' : 'Save room'}
        </Button>
      </div>
    </Card>
  </div>;
}

function significantAllergies(patient: Patient360) {
  const profile = patient.medicalProfile;
  return [profile?.allergyToDrugs, profile?.productAllergies, profile?.foodAllergies]
    .filter((value) => value && !/^no$/i.test(value.trim())).join(' · ');
}

function PatientSummary({ patient }: { patient: Patient360 }) {
  const allergy = significantAllergies(patient);
  const confirmedNo = /^no$/i.test(patient.medicalProfile?.allergyToDrugs?.trim() ?? '');
  return <section aria-label="Patient summary" className="grid grid-cols-2 gap-3 xl:grid-cols-4">
    <Metric title="Allergies" value={allergy || (confirmedNo ? 'No drug allergies reported' : undefined)} icon={ShieldAlert} warning={Boolean(allergy)} />
    <Metric title="Last visit" value={patient.summary.lastVisit ? format(patient.summary.lastVisit.appointmentAt) : undefined} icon={CalendarCheck2} />
    <Metric title="Next appointment" value={patient.summary.nextAppointment ? format(patient.summary.nextAppointment.appointmentAt) : undefined} icon={CalendarClock} />
    <Metric title="Sessions remaining" value={String(patient.summary.sessionsRemaining)} icon={Stethoscope} />
  </section>;
}

function Overview({ patient, canSeeFinance, notes, onChooseTreatment }: {
  patient: Patient360; canSeeFinance: boolean; notes: React.ReactNode; onChooseTreatment: () => void;
}) {
  const profile = patient.medicalProfile;
  const consent = (allowed?: boolean) => allowed ? <StatusBadge tone="success">Allowed</StatusBadge> : undefined;
  const concerns = [...new Set([profile?.skinConcern, profile?.hairConcern].flatMap((value) => value?.split('\n').filter(Boolean) ?? []))];
  const registered = new Date(patient.registeredAt ?? patient.createdAt)
    .toLocaleDateString('en-IN', { dateStyle: 'medium', timeZone: 'Asia/Kolkata' });
  const attestation = patient.intakeAttestation;

  return <div className="space-y-5">
    <Card className="divide-y divide-border border-border/80 sm:p-6">
      <IntakeSection title="Personal Details" fields={[
        ['Referred By', profile?.referredBy], ['Name', patient.fullName],
        ['Age', patient.age == null ? undefined : String(patient.age)], ['Sex', patient.sex ? label(patient.sex) : undefined],
        ['Contact Number', patient.mobile], ['Address', patient.address],
        ['Marital Status', patient.maritalStatus], ['Occupation', patient.occupation],
      ]} />
      <IntakeSection title="Medical and Clinical Details" fields={[
        ['Skin or Hair Concern', concerns.join(', ')], ['Medical History', profile?.medicalHistory?.replaceAll('\n', ', ')],
        ['Medications', profile?.currentMedications], ['Allergy to Drugs', profile?.allergyToDrugs],
        ['Keloid or Hypertrophic Scar', profile?.keloidOrHypertrophicScar], ['Products Used', profile?.productsCurrentlyUsed],
      ]} />
      {patient.sex === 'FEMALE' ? <IntakeSection title="Women’s Medical Details" fields={[
        ['Menstrual History', profile?.menstrualHistory], ['Pregnancy', profile?.pregnancyStatus],
      ]} /> : null}
      <IntakeSection title="Registration Details" fields={[
        ['Patient Declaration', attestation?.declaration ?? (patient.legacyDeclaration ? 'Confirmed on earlier registration form' : undefined)],
        ['Registration Date', registered],
        ['Signature', attestation ? <img src={attestation.signature} alt="Patient signature" className="h-16 max-w-full rounded-md border bg-white object-contain" /> : undefined],
      ]} />
    </Card>
    <PatientSummary patient={patient} />
    {notes}
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
      <div className="min-w-0">
        <TreatmentConsentsCard patient={patient} description="What the patient is going for, with the signed consent beside each treatment." onOpenTreatmentTab={onChooseTreatment} />
      </div>
      <aside className="min-w-0 space-y-5">
        <Card>
          <PatientSectionHeader title="Clinic status" icon={Building2} accent="clinic" />
          <dl className="mt-3 divide-y divide-border">
            <Row title="Client status" value={patient.status ? <StatusBadge tone={patient.status === 'ACTIVE' ? 'success' : 'neutral'}>{label(patient.status)}</StatusBadge> : undefined} />
            <Row title="Active treatment" value={patient.summary.activeTreatmentPlan?.concern} />
            {canSeeFinance ? <Row title="Outstanding" value={`Rs ${patient.summary.outstandingAmount.toLocaleString('en-IN')}`} /> : null}
          </dl>
        </Card>
        <Card>
          <PatientSectionHeader title="Consent and communication" icon={ShieldCheck} accent="consent" />
          <dl className="mt-3 divide-y divide-border">
            <Row title="Transactional messages" value={consent(patient.person?.transactionalConsent)} />
            <Row title="Appointment notifications" value={consent(patient.person?.appointmentNotificationConsent)} />
            <Row title="Marketing messages" value={consent(patient.person?.marketingConsent)} />
            <Row title="Data processing" value={consent(patient.person?.dataProcessingConsent)} />
          </dl>
        </Card>
      </aside>
    </div>
  </div>;
}

function IntakeSection({ title, fields }: { title: string; fields: Array<[string, React.ReactNode]> }) {
  return (
    <section className="py-5 first:pt-0 last:pb-0 sm:py-6">
      <h2 className={patientSectionHeading}>{title}</h2>
      <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-4 sm:gap-x-6 xl:grid-cols-4">
        {fields.map(([name, value]) => <Detail key={name} title={name} value={value} />)}
      </dl>
    </section>
  );
}

function Row({ title, value }: { title: string; value?: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-baseline gap-3 py-3 last:pb-0">
      <dt className="text-xs font-medium leading-5 text-muted-foreground">{title}</dt>
      <dd className="text-right text-sm font-medium leading-5 [overflow-wrap:anywhere]"><PatientValue value={value} /></dd>
    </div>
  );
}

function BillingPanel({ patient, canBill, invalidate }: { patient: Patient360; canBill: boolean; invalidate: () => void }) {
  const [payingInvoice, setPayingInvoice] = useState<Patient360['invoices'][number] | null>(null);
  const [showInvoice, setShowInvoice] = useState(false);
  const [editingInvoice, setEditingInvoice] = useState<Patient360['invoices'][number] | null>(null);
  const invoicePdf = usePdfActions((id) => `/billing/invoices/${id}/pdf`, (id) => `invoice-${id}.pdf`);
  const pagedInvoices = usePagedList(patient.invoices ?? [], 4);
  const invoices = patient.invoices ?? [];
  return <div className="space-y-4">
    <div className="grid gap-3 sm:grid-cols-3">
      <Metric title="Total billed" value={`Rs ${invoices.reduce((sum, invoice) => sum + Number(invoice.totalAmount ?? 0), 0).toLocaleString('en-IN')}`} icon={ReceiptText} />
      <Metric title="Collected" value={`Rs ${invoices.reduce((sum, invoice) => sum + Number(invoice.paidAmount ?? invoice.payments.reduce((paid, payment) => paid + Number(payment.amount), 0)), 0).toLocaleString('en-IN')}`} icon={CircleDollarSign} />
      <Metric title="Outstanding" value={`Rs ${patient.summary.outstandingAmount.toLocaleString('en-IN')}`} icon={CircleDollarSign} />
    </div>

    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className={patientSectionHeading}>Invoices and payments</h2><p className="mt-1 text-xs text-muted-foreground">Create GST or non-GST bills, collect payments, and print professional invoices.</p></div>{canBill ? <Button onClick={() => setShowInvoice(true)}><ReceiptText className="size-4" />Generate invoice</Button> : null}</div>
      <div className="mt-3 space-y-3">
        {invoices.length ? pagedInvoices.visible.map((invoice) => {
          const paid = Number(invoice.paidAmount ?? invoice.payments.reduce((sum, payment) => sum + Number(payment.amount), 0));
          const outstanding = Number(invoice.outstandingAmount ?? Math.max(0, Number(invoice.totalAmount) - paid));
          return <div key={invoice.id} className="rounded-md border p-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2"><span className="font-semibold">{invoice.invoiceNo}</span><StatusBadge tone={invoice.status === 'PAID' ? 'success' : outstanding > 0 ? 'warning' : 'neutral'}>{label(invoice.status)}</StatusBadge></div>
                <div className="text-xs text-muted-foreground">{format(invoice.invoiceDate)}</div>
                {invoice.items?.length ? <div className="mt-2 space-y-1 text-sm">{invoice.items.map((item) => <div key={item.id}>{item.description} · {Number(item.quantity)} × Rs {Number(item.unitPrice).toLocaleString('en-IN')} · Rs {Number(item.totalAmount).toLocaleString('en-IN')}</div>)}</div> : null}
              </div>
              <div className="text-left sm:text-right">
                <div className="text-sm font-semibold">Rs {Number(invoice.totalAmount).toLocaleString('en-IN')}</div>
                <div className={outstanding > 0 ? 'text-xs text-red-700' : 'text-xs text-emerald-700'}>{outstanding > 0 ? `Outstanding Rs ${outstanding.toLocaleString('en-IN')}` : 'Paid'}</div>
                <div className="mt-3 flex flex-wrap items-center gap-1.5 sm:justify-end"><Button className="h-8 px-2 text-xs" variant="secondary" disabled={invoicePdf.preview.isPending} onClick={() => invoicePdf.preview.mutate(invoice.id)}>Preview</Button><Button className="h-8 px-2 text-xs" variant="secondary" disabled={invoicePdf.download.isPending} onClick={() => invoicePdf.download.mutate(invoice.id)}><Download className="size-3.5" />Download</Button><Button className="h-8 px-2 text-xs" variant="secondary" disabled={invoicePdf.print.isPending} onClick={() => invoicePdf.print.mutate(invoice.id)}><Printer className="size-3.5" />Print</Button>{canBill && outstanding > 0 && ['ISSUED', 'PARTIAL', 'OVERDUE'].includes(invoice.status) ? <Button className="h-8 px-3 text-xs" variant="primary" onClick={() => setPayingInvoice(invoice)}>Record payment</Button> : null}{canBill ? <EditButton onClick={() => setEditingInvoice(invoice)} /> : null}<DeleteRecordButton kind="invoice" id={invoice.id} what="invoice" name={`${invoice.invoiceNo} · Rs ${Number(invoice.totalAmount).toLocaleString('en-IN')}`} warning="Payments recorded only against this invoice are removed from collections too." onDeleted={invalidate} /></div>
              </div>
            </div>
          </div>;
        }) : <EmptyState icon={ReceiptText} title="No invoices yet" description="Generated invoices and payments for this patient will appear here." />}
      </div>
      <ClientPagination page={pagedInvoices.page} totalPages={pagedInvoices.totalPages} total={pagedInvoices.total} pageSize={pagedInvoices.pageSize} onPageChange={pagedInvoices.setPage} />
    </Card>
    {payingInvoice ? <PaymentModal patient={patient} invoice={payingInvoice} onClose={() => setPayingInvoice(null)} onSaved={() => { setPayingInvoice(null); invalidate(); }} /> : null}
    {editingInvoice ? <InvoiceEditDialog invoice={editingInvoice} onClose={() => setEditingInvoice(null)} onSaved={invalidate} /> : null}
    {showInvoice ? <InvoiceModal patient={patient} onClose={() => setShowInvoice(false)} onSaved={() => { setShowInvoice(false); invalidate(); }} /> : null}
  </div>;
}

type InvoiceDraftItem = { category: 'CONSULTATION' | 'TREATMENT' | 'CUSTOM'; description: string; quantity: string; unitPrice: string; discount: string };
function InvoiceModal({ patient, onClose, onSaved }: { patient: Patient360; onClose: () => void; onSaved: () => void }) {
  const writeKey = useRef(crypto.randomUUID());
  const [invoiceFor, setInvoiceFor] = useState<'SERVICES' | 'PACKAGE'>('SERVICES');
  const [gst, setGst] = useState(true);
  const [gstPercent, setGstPercent] = useState('18');
  const [packageMasterId, setPackageMasterId] = useState('');
  const [packageDiscountPercent, setPackageDiscountPercent] = useState('0');
  const [paymentMode, setPaymentMode] = useState('UPI');
  const [paidAt, setPaidAt] = useState(nowLocal());
  const [notes, setNotes] = useState('');
  const [terms, setTerms] = useState('Payment is due on receipt. Services once provided are subject to the clinic cancellation and refund policy.');
  const [items, setItems] = useState<InvoiceDraftItem[]>([{ category: 'CONSULTATION', description: '', quantity: '1', unitPrice: '', discount: '0' }]);
  const packagesQuery = useQuery({ queryKey: ['invoice-package-masters', patient.branchId], queryFn: () => apiRequest<{ data: PackageMasterOption[] }>(`/billing/package-masters?branchId=${patient.branchId}`) });
  const availablePackages = (packagesQuery.data?.data ?? []).filter((item) => item.active && (!item.branchId || item.branchId === patient.branchId));
  const packageMaster = availablePackages.find((item) => item.id === packageMasterId);
  const updateItem = (index: number, key: keyof InvoiceDraftItem, value: string) => setItems((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, [key]: value } : item));
  const packageDiscount = packageMaster ? Number(packageMaster.price) * Math.min(100, Math.max(0, Number(packageDiscountPercent || 0))) / 100 : 0;
  const billingItems = invoiceFor === 'PACKAGE' && packageMaster ? [{ category: 'PACKAGE' as const, description: packageMaster.name, quantity: '1', unitPrice: String(packageMaster.price), discount: String(packageDiscount) }] : items;
  const subtotal = billingItems.reduce((sum, item) => sum + Number(item.quantity || 0) * Number(item.unitPrice || 0), 0);
  const discount = billingItems.reduce((sum, item) => sum + Number(item.discount || 0), 0);
  const taxable = Math.max(0, subtotal - discount);
  const activeTaxPercent = gst ? Number(invoiceFor === 'PACKAGE' && packageMaster ? packageMaster.taxPercent : gstPercent) : 0;
  const tax = taxable * activeTaxPercent / 100;
  const total = taxable + tax;
  const paymentAmount = total;
  const valid = invoiceFor === 'PACKAGE' ? Boolean(packageMaster) : items.length > 0 && items.every((item) => item.description.trim().length >= 2 && Number(item.quantity) > 0 && Number(item.unitPrice) >= 0);
  const mutation = useMutation({
    mutationFn: async () => {
      let patientPackageId: string | undefined;
      if (invoiceFor === 'PACKAGE' && packageMaster) {
        const purchased = await apiRequest<{ data: { id: string } }>('/billing/patient-packages', { method: 'POST', body: JSON.stringify({ patientId: patient.id, branchId: patient.branchId, packageMasterId: packageMaster.id, discount, taxPercent: activeTaxPercent, paidAmount: paymentAmount, notes: notes || undefined }) });
        patientPackageId = purchased.data.id;
      }
      const created = await apiRequest<{ data: { id: string } }>('/billing/invoices', { method: 'POST', headers: { 'Idempotency-Key': writeKey.current }, body: JSON.stringify({ patientId: patient.id, branchId: patient.branchId, notes: notes || undefined, terms: terms || undefined, discountReason: discount > 0 ? invoiceFor === 'PACKAGE' ? `Package discount ${packageDiscountPercent}%` : 'Invoice discount' : undefined, items: billingItems.map((item, index) => ({ type: item.category === 'PACKAGE' ? 'PACKAGE' : item.category === 'CUSTOM' ? 'CUSTOM' : 'SERVICE', description: item.description.trim(), packageMasterId: item.category === 'PACKAGE' ? packageMaster?.id : undefined, patientPackageId: item.category === 'PACKAGE' ? patientPackageId : undefined, quantity: Number(item.quantity), unitPrice: Number(item.unitPrice), discount: Number(item.discount), taxPercent: activeTaxPercent, sortOrder: (index + 1) * 10 })) }) });
      await apiRequest(`/billing/invoices/${created.data.id}/issue`, { method: 'POST', body: JSON.stringify({ terms: terms || undefined }) });
      if (paymentAmount > 0) await apiRequest(`/billing/invoices/${created.data.id}/payments`, { method: 'POST', headers: { 'Idempotency-Key': `${writeKey.current}-payment` }, body: JSON.stringify({ patientId: patient.id, amount: paymentAmount, mode: paymentMode, paidAt, allocations: [{ invoiceId: created.data.id, amount: paymentAmount }] }) });
      return created;
    },
    onSuccess: onSaved,
  });
  return <div className="fixed inset-0 z-50 overflow-y-auto bg-black/40 p-4" role="dialog" aria-modal="true"><Card className="mx-auto w-full max-w-4xl"><div className="flex items-start justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-wider text-primary">Billing</p><h2 className="text-xl font-semibold">Generate invoice</h2><p className="mt-1 text-sm text-muted-foreground">{patient.fullName} · {patient.patientNo} · {format(paidAt)}</p></div><Button variant="ghost" onClick={onClose}>Close</Button></div>
    <div className="mt-5 grid gap-4 rounded-xl border bg-muted/20 p-4 sm:grid-cols-2 lg:grid-cols-3"><Field label="Invoice for"><Select value={invoiceFor} onChange={(event) => { setInvoiceFor(event.target.value as 'SERVICES' | 'PACKAGE'); setPackageMasterId(''); }}><option value="SERVICES">Consultation / treatment</option><option value="PACKAGE">Package</option></Select></Field><Field label="Tax type"><Select value={gst ? 'GST' : 'NON_GST'} onChange={(event) => setGst(event.target.value === 'GST')}><option value="GST">GST invoice</option><option value="NON_GST">Non-GST invoice</option></Select></Field>{gst && invoiceFor === 'SERVICES' ? <Field label="GST rate"><Select value={gstPercent} onChange={(event) => setGstPercent(event.target.value)}>{['5', '12', '18', '28'].map((rate) => <option key={rate} value={rate}>{rate}%</option>)}</Select></Field> : <div className="rounded-md border border-dashed p-3 text-sm text-muted-foreground">{gst && packageMaster ? `Package GST: ${packageMaster.taxPercent}%` : 'No tax will be added.'}</div>}</div>
    {invoiceFor === 'PACKAGE' ? <div className="mt-5 grid gap-3 sm:grid-cols-[1fr_180px]"><Field label="Package"><Select value={packageMasterId} onChange={(event) => setPackageMasterId(event.target.value)} disabled={packagesQuery.isLoading}><option value="">{packagesQuery.isLoading ? 'Loading packages...' : 'Select package'}</option>{availablePackages.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.totalSessions} sessions · Rs {Number(item.price).toLocaleString('en-IN')}</option>)}</Select></Field><Field label="Discount (%)"><Input type="number" min="0" max="100" step="0.01" value={packageDiscountPercent} onChange={(event) => setPackageDiscountPercent(event.target.value)} placeholder="0%" /></Field></div> : <div className="mt-5 space-y-3"><div className="flex items-center justify-between"><div><h3 className="font-semibold">Invoice items</h3><p className="text-xs text-muted-foreground">Record each consultation, treatment, product, or custom charge.</p></div><Button type="button" variant="secondary" onClick={() => setItems((current) => [...current, { category: 'TREATMENT', description: '', quantity: '1', unitPrice: '', discount: '0' }])}><Plus className="size-4" />Add item</Button></div>{items.map((item, index) => <div key={index} className="grid gap-3 rounded-xl border p-3 md:grid-cols-[145px_minmax(190px,1fr)_80px_120px_110px_auto]"><Select aria-label="Charge type" value={item.category} onChange={(event) => updateItem(index, 'category', event.target.value)}><option value="CONSULTATION">Consultation</option><option value="TREATMENT">Treatment</option><option value="CUSTOM">Other</option></Select><Input aria-label={`Item ${index + 1} description`} placeholder="Service or treatment taken" value={item.description} onChange={(event) => updateItem(index, 'description', event.target.value)} /><Input aria-label="Quantity" type="number" min="0.01" step="0.01" placeholder="Qty" value={item.quantity} onChange={(event) => updateItem(index, 'quantity', event.target.value)} /><Input aria-label="Unit price" type="number" min="0" step="0.01" placeholder="Rate" value={item.unitPrice} onChange={(event) => updateItem(index, 'unitPrice', event.target.value)} /><Input aria-label="Discount" type="number" min="0" step="0.01" placeholder="Discount" value={item.discount} onChange={(event) => updateItem(index, 'discount', event.target.value)} /><Button type="button" variant="ghost" className="w-10 px-0" disabled={items.length === 1} onClick={() => setItems((current) => current.filter((_, itemIndex) => itemIndex !== index))} aria-label="Remove invoice item"><Trash2 className="size-4" /></Button></div>)}</div>}
    <div className="mt-5 grid gap-4 lg:grid-cols-[1fr_320px]"><div className="space-y-4"><div className="grid gap-3 rounded-xl border p-4 sm:grid-cols-2"><div className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800"><div className="font-semibold">Paid in full</div><div className="mt-1 text-xs">The complete invoice total is collected when this invoice is generated.</div></div><Field label="Payment method"><Select value={paymentMode} onChange={(event) => setPaymentMode(event.target.value)}>{['UPI', 'CASH', 'CARD', 'BANK_TRANSFER', 'OTHER'].map((mode) => <option key={mode} value={mode}>{label(mode)}</option>)}</Select></Field><Field label="Payment date & time"><Input type="datetime-local" value={paidAt} onChange={(event) => setPaidAt(event.target.value)} /></Field></div><Area label="Invoice notes" name="notes" values={{ notes }} set={(_, value) => setNotes(value)} /><Area label="Terms" name="terms" values={{ terms }} set={(_, value) => setTerms(value)} /></div><div className="h-fit rounded-xl border bg-muted/20 p-4 text-sm"><h3 className="mb-3 font-semibold">Invoice summary</h3><div className="flex justify-between"><span>Subtotal</span><span>Rs {subtotal.toLocaleString('en-IN')}</span></div><div className="mt-2 flex justify-between"><span>Discount{invoiceFor === 'PACKAGE' ? ` (${Math.min(100, Math.max(0, Number(packageDiscountPercent || 0)))}%)` : ''}</span><span>- Rs {discount.toLocaleString('en-IN')}</span></div><div className="mt-2 flex justify-between"><span>{gst ? `GST (${activeTaxPercent}%)` : 'Tax'}</span><span>Rs {tax.toLocaleString('en-IN', { maximumFractionDigits: 2 })}</span></div><div className="mt-3 flex justify-between border-t pt-3 text-base font-semibold"><span>Total paid</span><span>Rs {paymentAmount.toLocaleString('en-IN', { maximumFractionDigits: 2 })}</span></div><div className="mt-2 flex justify-between text-emerald-700"><span>Balance</span><span>Rs 0</span></div></div></div>{mutation.isError ? <p className="mt-3 text-sm text-red-700">{mutation.error.message}</p> : null}<div className="mt-5 flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button disabled={!valid || mutation.isPending || paymentAmount <= 0 || Number(packageDiscountPercent) > 100} onClick={() => mutation.mutate()}>{mutation.isPending ? 'Generating...' : 'Generate invoice'}</Button></div></Card></div>;
}

function PaymentModal({ patient, invoice, onClose, onSaved }: { patient: Patient360; invoice: Patient360['invoices'][number]; onClose: () => void; onSaved: () => void }) {
  const paymentKey = useRef(crypto.randomUUID());
  const outstanding = Number(invoice.outstandingAmount ?? Math.max(0, Number(invoice.totalAmount) - Number(invoice.paidAmount ?? 0)));
  const [amount, setAmount] = useState(String(outstanding));
  const [mode, setMode] = useState('UPI');
  const mutation = useMutation({
    mutationFn: () => apiRequest(`/billing/invoices/${invoice.id}/payments`, { method: 'POST', headers: { 'Idempotency-Key': paymentKey.current }, body: JSON.stringify({ patientId: patient.id, amount: Number(amount), mode, allocations: [{ invoiceId: invoice.id, amount: Number(amount) }] }) }),
    onSuccess: onSaved,
  });
  return <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-black/40 p-4">
    <Card className="w-full max-w-md">
      <div className="flex items-start justify-between gap-3">
        <div><h2 className="text-lg font-semibold">Record payment</h2><p className="mt-1 text-sm text-muted-foreground">{invoice.invoiceNo} - Outstanding Rs {outstanding.toLocaleString('en-IN')}</p></div>
        <Button variant="ghost" onClick={onClose}>Close</Button>
      </div>
      <div className="mt-5 grid gap-3">
        <Field label="Amount"><Input type="number" min="1" max={outstanding} value={amount} onChange={(event) => setAmount(event.target.value)} /></Field>
        <Field label="Payment mode"><Select value={mode} onChange={(event) => setMode(event.target.value)}><option value="UPI">UPI</option><option value="CASH">Cash</option><option value="CARD">Card</option><option value="BANK_TRANSFER">Bank transfer</option><option value="OTHER">Other</option></Select></Field>
        {mutation.isError ? <p className="text-sm text-red-700">{mutation.error.message}</p> : null}
      </div>
      <div className="mt-5 flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button disabled={mutation.isPending || Number(amount) <= 0 || Number(amount) > outstanding} onClick={() => mutation.mutate()}>{mutation.isPending ? 'Saving...' : 'Mark paid'}</Button></div>
    </Card>
  </div>;
}
function MedicalProfile({ patient, canEdit, invalidate }: { patient: Patient360; canEdit: boolean; invalidate: () => void }) {
  const profile = patient.medicalProfile; const [editing, setEditing] = useState(false);
  const [values, setValues] = useState({ skinConcern: profile?.skinConcern ?? '', hairConcern: profile?.hairConcern ?? '', medicalHistory: profile?.medicalHistory ?? '', surgicalHistory: profile?.surgicalHistory ?? '', currentMedications: profile?.currentMedications ?? '', allergyToDrugs: profile?.allergyToDrugs ?? '', productAllergies: profile?.productAllergies ?? '', foodAllergies: profile?.foodAllergies ?? '', familyHistory: profile?.familyHistory ?? '', smokingStatus: profile?.smokingStatus ?? '', alcoholHistory: profile?.alcoholHistory ?? '', pregnancyStatus: profile?.pregnancyStatus ?? '', breastfeedingStatus: profile?.breastfeedingStatus ?? '', previousAestheticProcedures: profile?.previousAestheticProcedures ?? '', clinicalAlerts: profile?.clinicalAlerts ?? '', criticalAlert: Boolean(profile?.criticalAlert), reasonForChange: '' });
  const mutation = useMutation({ mutationFn: () => apiRequest(`/patients/${patient.id}/medical-profile`, { method: 'PUT', body: JSON.stringify(values) }), onSuccess: () => { setEditing(false); invalidate(); } });
  if (!profile) return <Card><EmptyState title="Medical profile unavailable" description="It may be restricted to another role or have no recorded details." icon={HeartPulse} /></Card>;
  const setProfileValue = (name: string, value: string) => setValues((current) => ({ ...current, [name]: value }));
  if (editing) return <Card><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-wider text-primary">Clinical record</p><h2 className="text-xl font-semibold">Update medical profile</h2><p className="text-sm text-muted-foreground">Keep safety-critical history current before consultation or treatment.</p></div><Button variant="secondary" onClick={() => setEditing(false)}>Cancel edit</Button></div><div className="mt-5 grid gap-5 lg:grid-cols-2"><ProfileEditor title="Concerns & history"><TextField label="Skin concern" name="skinConcern" values={values} set={setProfileValue} /><TextField label="Hair concern" name="hairConcern" values={values} set={setProfileValue} /><Area label="Medical history" name="medicalHistory" values={values} set={setProfileValue} /><Area label="Surgical history" name="surgicalHistory" values={values} set={setProfileValue} /><Area label="Previous aesthetic procedures" name="previousAestheticProcedures" values={values} set={setProfileValue} /></ProfileEditor><ProfileEditor title="Medicines & allergies"><YesNoOtherField wide label="Current medicines" name="currentMedications" values={values} set={setProfileValue} /><YesNoOtherField wide label="Drug allergies" name="allergyToDrugs" values={values} set={setProfileValue} /><YesNoOtherField wide label="Product allergies" name="productAllergies" values={values} set={setProfileValue} /><YesNoOtherField wide label="Food allergies" name="foodAllergies" values={values} set={setProfileValue} /></ProfileEditor><ProfileEditor title="Lifestyle & family"><TextField label="Family history" name="familyHistory" values={values} set={setProfileValue} /><YesNoOtherField label="Smoking status" name="smokingStatus" values={values} set={setProfileValue} /><YesNoOtherField label="Alcohol history" name="alcoholHistory" values={values} set={setProfileValue} /><YesNoOtherField label="Pregnancy status" name="pregnancyStatus" values={values} set={setProfileValue} /><YesNoOtherField label="Breastfeeding status" name="breastfeedingStatus" values={values} set={setProfileValue} /></ProfileEditor><ProfileEditor title="Safety alerts" alert><Area label="Clinical alerts" name="clinicalAlerts" values={values} set={setProfileValue} /><label className="flex items-center gap-2 rounded-md border border-red-200 bg-red-50 p-3 text-sm font-medium text-red-900"><input type="checkbox" checked={values.criticalAlert} onChange={(event) => setValues((current) => ({ ...current, criticalAlert: event.target.checked }))} />Show critical alert throughout the patient record</label><TextField label="Reason for change" name="reasonForChange" values={values} set={setProfileValue} /></ProfileEditor></div>{mutation.isError ? <p className="mt-3 text-sm text-red-700">{mutation.error.message}</p> : null}<div className="mt-5 flex justify-end"><Button disabled={mutation.isPending} onClick={() => mutation.mutate()}>{mutation.isPending ? 'Saving...' : 'Save medical profile'}</Button></div></Card>;
  return <div className="space-y-4"><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-wider text-primary">Clinical record</p><h2 className="text-xl font-semibold">Medical profile</h2><p className="text-sm text-muted-foreground">A structured view of concerns, history, medicines, allergies, and safety alerts.</p></div>{canEdit ? <Button variant="secondary" onClick={() => setEditing(true)}>Update profile</Button> : null}</div>{profile.criticalAlert || profile.clinicalAlerts ? <Card className="border-red-200 bg-red-50"><div className="flex gap-3 text-red-900"><ShieldAlert className="mt-0.5 size-5 shrink-0" /><div><div className="font-semibold">Clinical safety alert</div><p className="mt-1 text-sm">{profile.clinicalAlerts || 'Critical alert is enabled for this patient.'}</p></div></div></Card> : null}<div className="grid gap-4 xl:grid-cols-2"><ProfileCard icon={<HeartPulse className="size-5" />} title="Primary concerns & history" fields={[["Skin concern", profile.skinConcern], ["Hair concern", profile.hairConcern], ["Medical history", profile.medicalHistory], ["Surgical history", profile.surgicalHistory], ["Previous aesthetic procedures", profile.previousAestheticProcedures]]} /><ProfileCard icon={<ShieldAlert className="size-5" />} title="Medicines & allergies" fields={[["Current medicines", profile.currentMedications], ["Drug allergies", profile.allergyToDrugs], ["Product allergies", profile.productAllergies], ["Food allergies", profile.foodAllergies]]} /><ProfileCard title="Lifestyle & family" fields={[["Family history", profile.familyHistory], ["Smoking", profile.smokingStatus], ["Alcohol", profile.alcoholHistory]]} /><ProfileCard title="Reproductive health" fields={[["Pregnancy status", profile.pregnancyStatus], ["Breastfeeding status", profile.breastfeedingStatus], ["Menstrual history", profile.menstrualHistory]]} /></div></div>;
}
function ProfileEditor({ title, alert = false, children }: { title: string; alert?: boolean; children: React.ReactNode }) { return <section className={`space-y-3 rounded-xl border p-4 ${alert ? 'border-red-200 bg-red-50/40' : ''}`}><h3 className={patientSectionHeading}>{title}</h3>{children}</section>; }
function ProfileCard({ title, icon, fields }: { title: string; icon?: React.ReactNode; fields: Array<[string, string | null | undefined]> }) { return <Card><div className="flex items-center gap-2 text-primary">{icon}<h3 className={patientSectionHeading}>{title}</h3></div><dl className="mt-4 grid gap-4 sm:grid-cols-2">{fields.map(([field, value]) => <Detail key={field} title={field} value={value} />)}</dl></Card>; }

function Prescriptions({ patient, canCreate, onCreate }: { patient: Patient360; canCreate: boolean; onCreate: () => void }) {
  const pdf = usePdfActions((id) => `/clinical/prescriptions/${id}/pdf`, (id) => `prescription-${id}.pdf`);
  const prescriptions = patient.prescriptions ?? [];
  const sessionPrescriptions = (patient.sessions ?? []).filter((session) => session.prescription?.length);
  const items = [
    ...prescriptions.map((prescription) => <Card key={prescription.id} className="overflow-hidden p-0"><div className="border-b bg-muted/30 p-4"><div className="flex flex-wrap justify-between gap-3"><div><div className="flex items-center gap-2"><span className="text-lg font-semibold text-primary">Rx</span><span className="font-semibold">{prescription.prescriptionNo}</span>{prescription.status === 'SIGNED' ? <LockedBadge /> : null}</div><div className="mt-1 text-xs text-muted-foreground">{format(prescription.prescribedAt)} · Dr. {prescription.doctor.name}</div></div><div className="flex flex-wrap gap-2"><Button variant="secondary" disabled={pdf.preview.isPending} onClick={() => pdf.preview.mutate(prescription.id)}>Preview</Button><Button variant="secondary" disabled={pdf.download.isPending} onClick={() => pdf.download.mutate(prescription.id)}><Download className="size-4" />Download</Button><Button variant="secondary" disabled={pdf.print.isPending} onClick={() => pdf.print.mutate(prescription.id)}><Printer className="size-4" />Print</Button></div></div>{prescription.consultationSummary || prescription.diagnosisSummary ? <dl className="mt-3 grid gap-3 sm:grid-cols-2"><Detail title="Consulted / treated for" value={prescription.consultationSummary} /><Detail title="Diagnosis" value={prescription.diagnosisSummary} /></dl> : null}</div><ol className="divide-y">{prescription.items.map((item, index) => <li key={item.id} className="grid gap-2 p-4 text-sm sm:grid-cols-[28px_1fr]"><span className="font-semibold text-primary">{index + 1}.</span><div><strong>{item.medicineName} {item.strength}</strong><div className="mt-1">{item.dosage} · {item.frequency} · {item.duration}{item.route ? ` · ${item.route}` : ''}{item.timing ? ` · ${item.timing}` : ''}</div>{item.instructions ? <div className="mt-1 text-muted-foreground">{item.instructions}</div> : null}</div></li>)}</ol></Card>),
    ...sessionPrescriptions.map((session) => <Card key={`session-rx-${session.id}`} className="p-4"><div className="font-semibold">Prescription from {label(session.treatmentType)}</div><div className="text-xs text-muted-foreground">{format(session.visitDate)} - {session.doctorConsulted || 'Provider not recorded'}</div><div className="mt-3 space-y-2">{session.prescription?.map((item, index) => <div key={`${session.id}-${index}`} className="rounded bg-muted p-3 text-sm"><strong>{item.medicine}</strong><div>{item.dosage} - {item.frequency} - {item.duration}</div>{item.instructions ? <div className="text-muted-foreground">{item.instructions}</div> : null}</div>)}</div></Card>),
  ];
  return <ListState empty="No prescriptions issued." action={canCreate ? <Button onClick={onCreate}><Plus className="size-4" />New prescription</Button> : undefined} items={items} />;
}

type PrescriptionDraftItem = { medicineId?: string; medicineName: string; strength: string; dosage: string; frequency: string; duration: string; route: string; timing: string; instructions: string };
const emptyPrescriptionItem = (name = ''): PrescriptionDraftItem => ({ medicineName: name, strength: '', dosage: '', frequency: '', duration: '', route: '', timing: '', instructions: '' });
function ClinicalComposer({ kind, patient, defaultDoctorId, onClose, onSaved }: { kind: 'encounter' | 'prescription'; patient: Patient360; resources: ClinicResource[]; defaultDoctorId?: string; onClose: () => void; onSaved: () => void }) {
  const [values, setValues] = useState<Record<string, string | boolean>>({ doctorId: defaultDoctorId ?? '', visitDate: nowLocal(), type: 'CONSULTATION', prescribedAt: nowLocal(), followUpDays: '30' });
  const [medicineSearch, setMedicineSearch] = useState('');
  const debouncedMedicineSearch = useDebouncedValue(medicineSearch.trim(), 180);
  const [manualMedicineName, setManualMedicineName] = useState('');
  const [prescriptionItems, setPrescriptionItems] = useState<PrescriptionDraftItem[]>([]);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [customSuggestion, setCustomSuggestion] = useState('');
  const set = (key: string, value: string | boolean) => setValues((current) => ({ ...current, [key]: value }));
  const medicineQuery = useQuery({ queryKey: ['clinical-medicines', debouncedMedicineSearch], enabled: kind === 'prescription' && debouncedMedicineSearch.length > 0, queryFn: () => apiRequest<{ data: MedicineOption[] }>(`/clinical/medicines?search=${encodeURIComponent(debouncedMedicineSearch)}`) });
  const treatmentsQuery = useQuery({ queryKey: ['clinical-treatment-options', patient.branchId], enabled: kind === 'prescription', queryFn: () => apiRequest<{ data: Array<{ id: string; name: string }> }>(`/front-desk/services?branchId=${patient.branchId}`) });
  const medicines = medicineQuery.data?.data ?? [];
  const updateItem = (index: number, key: keyof PrescriptionDraftItem, value: string) => setPrescriptionItems((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, [key]: value } : item));
  const removeItem = (index: number) => setPrescriptionItems((current) => current.filter((_, itemIndex) => itemIndex !== index));
  const createMedicine = useMutation({ mutationFn: (name: string) => apiRequest<{ data: MedicineOption }>('/medicines', { method: 'POST', body: JSON.stringify({ name, status: 'ACTIVE' }) }) });
  const selectMedicine = (medicineId: string) => {
    const selected = medicines.find((medicine) => medicine.id === medicineId);
    if (!selected) return;
    const topical = /cream|gel|lotion|ointment|solution|serum|wash|shampoo|spray|oil/i.test(selected.form ?? selected.name ?? '');
    setPrescriptionItems((current) => [...current, { medicineId: selected.id, medicineName: selected.name, strength: selected.strength ?? '', dosage: topical ? 'Apply a thin layer' : '', frequency: '', duration: '', route: topical ? 'Topical' : '', timing: '', instructions: '' }]);
    setMedicineSearch('');
  };
  const addManualMedicine = async () => {
    if (!manualMedicineName.trim()) return;
    const name = manualMedicineName.trim();
    let medicineId: string | undefined;
    try { medicineId = (await createMedicine.mutateAsync(name)).data.id; } catch { /* The prescription can still contain a one-off medicine if catalogue creation is unavailable. */ }
    setPrescriptionItems((current) => [...current, { ...emptyPrescriptionItem(name), medicineId }]);
    setManualMedicineName('');
  };
  const mutation = useMutation({ mutationFn: async () => {
    if (kind === 'encounter') return apiRequest(`/clinical/patients/${patient.id}/encounters`, { method: 'POST', body: JSON.stringify({ branchId: patient.branchId, doctorId: values.doctorId, type: values.type, visitDate: values.visitDate, chiefComplaint: values.chiefComplaint, diagnosis: values.diagnosis, assessment: values.assessment, treatmentAdvised: values.treatmentAdvised, clinicalNotes: values.clinicalNotes, status: 'DRAFT' }) });
    if (!prescriptionItems.length) throw new Error('Add at least one medicine to the prescription');
    const incomplete = prescriptionItems.find((item) => !item.dosage || !item.frequency || !item.duration);
    if (incomplete) throw new Error(`Complete dose, frequency, and duration for ${incomplete.medicineName || 'the medicine'} before saving`);
    const patientContext = [`Age: ${values.age || patient.age || '-'}${values.sex ? ` · Sex: ${values.sex}` : ''}`, values.height ? `Height: ${values.height} cm` : '', values.weight ? `Weight: ${values.weight} kg` : ''].filter(Boolean).join(' · ');
    const followUpDays = Number(values.followUpDays === 'custom' ? values.customFollowUpDays : values.followUpDays);
    const prescribedAt = new Date(String(values.prescribedAt));
    const followUpDate = followUpDays > 0 && !Number.isNaN(prescribedAt.getTime()) ? new Date(prescribedAt.getTime() + followUpDays * 86_400_000) : undefined;
    const selectedSuggestions = [...suggestions, customSuggestion.trim()].filter(Boolean);
    return apiRequest(`/clinical/patients/${patient.id}/prescriptions`, { method: 'POST', body: JSON.stringify({ doctorId: values.doctorId, prescribedAt: values.prescribedAt, consultationSummary: values.consultationType, diagnosisSummary: values.diagnosis, instructions: [patientContext, values.treatmentSuggested ? `Treatment suggested: ${values.treatmentSuggested}` : '', values.consultationNotes ? `Consultation notes: ${values.consultationNotes}` : '', selectedSuggestions.length ? `General suggestions: ${selectedSuggestions.join('; ')}` : '', values.instructions, followUpDate ? `Follow-up: after ${followUpDays} days on ${followUpDate.toLocaleDateString('en-IN')}` : ''].filter(Boolean).join('\n'), precautions: values.precautions, followUpDate: followUpDate?.toISOString(), items: prescriptionItems }) });
  }, onSuccess: onSaved });
  return <div className="fixed inset-0 z-50 overflow-y-auto bg-black/40 p-4"><Card className={`mx-auto w-full ${kind === 'prescription' ? 'max-w-4xl' : 'max-w-2xl'}`}><div className="flex justify-between"><div><p className="text-xs font-semibold uppercase tracking-wider text-primary">{kind === 'prescription' ? 'Clinical prescription' : 'Clinical encounter'}</p><h2 className="text-xl font-semibold">New {kind}</h2><p className="text-sm text-muted-foreground">{patient.fullName} · {patient.patientNo}</p></div><Button variant="ghost" onClick={onClose}>Close</Button></div><div className="mt-5 grid gap-3 sm:grid-cols-2">
    {kind === 'encounter' ? <><Field label="Encounter type"><Select value={String(values.type)} onChange={(event) => set('type', event.target.value)}>{['CONSULTATION', 'VIDEO_CONSULTATION', 'FOLLOW_UP_CONSULTATION', 'PROCEDURE', 'TREATMENT_SESSION', 'REVIEW', 'EMERGENCY_REVIEW', 'OTHER'].map((item) => <option key={item}>{label(item)}</option>)}</Select></Field><Field label="Visit date"><Input type="datetime-local" value={String(values.visitDate)} onChange={(event) => set('visitDate', event.target.value)} /></Field><TextField label="Chief complaint" name="chiefComplaint" values={values} set={set} /><TextField label="Diagnosis" name="diagnosis" values={values} set={set} /><TextField label="Assessment" name="assessment" values={values} set={set} /><TextField label="Treatment advised" name="treatmentAdvised" values={values} set={set} /><Area label="Clinical notes" name="clinicalNotes" values={values} set={set} /></> : null}
    {kind === 'prescription' ? <><Field label="Consultation type"><Select value={String(values.consultationType ?? '')} onChange={(event) => set('consultationType', event.target.value)}><option value="">Choose consultation type</option><option>Consultation</option><option>Video consultation</option></Select></Field><Field label="Diagnosis"><Input value={String(values.diagnosis ?? '')} onChange={(event) => set('diagnosis', event.target.value)} placeholder="Diagnosis or clinical impression" /></Field><Field label="Consultation notes"><Input value={String(values.consultationNotes ?? '')} onChange={(event) => set('consultationNotes', event.target.value)} placeholder="Notes from this consultation" /></Field><Field label="Treatment suggested"><Input list="treatment-options" value={String(values.treatmentSuggested ?? '')} onChange={(event) => set('treatmentSuggested', event.target.value)} placeholder="Search or type a treatment" /><datalist id="treatment-options">{(treatmentsQuery.data?.data ?? []).map((treatment) => <option key={treatment.id} value={treatment.name} />)}</datalist></Field><Field label="Follow up"><Select value={String(values.followUpDays)} onChange={(event) => set('followUpDays', event.target.value)}><option value="30">After 30 days</option><option value="40">After 40 days</option><option value="60">After 60 days</option><option value="90">After 90 days</option><option value="custom">Custom number of days</option></Select></Field>{values.followUpDays === 'custom' ? <Field label="Custom follow-up days"><Input type="number" min="1" value={String(values.customFollowUpDays ?? '')} onChange={(event) => set('customFollowUpDays', event.target.value)} /></Field> : null}<Field label="Height"><Input type="number" min="0" value={String(values.height ?? '')} onChange={(event) => set('height', event.target.value)} placeholder="cm" /></Field><Field label="Weight"><Input type="number" min="0" value={String(values.weight ?? '')} onChange={(event) => set('weight', event.target.value)} placeholder="kg" /></Field><Field label="Age"><Input type="number" min="0" value={String(values.age ?? '')} onChange={(event) => set('age', event.target.value)} /></Field><Field label="Sex"><Select value={String(values.sex ?? '')} onChange={(event) => set('sex', event.target.value)}><option value="">Choose sex</option><option>Male</option><option>Female</option><option>Other</option></Select></Field><div className="sm:col-span-2 rounded-xl border p-4"><div><h3 className="font-semibold">Add medicines</h3><p className="text-sm text-muted-foreground">Search the catalogue and click a result to add it straight to the list, then complete its directions below. You can keep searching and adding more medicines right away.</p></div><div className="relative mt-4"><Field label="Search medicine"><div className="relative"><Search className="absolute left-3 top-2.5 size-4 text-muted-foreground" /><Input className="pl-9" value={medicineSearch} onChange={(event) => setMedicineSearch(event.target.value)} placeholder="Type medicine, cream, lotion, tablet..." /></div></Field>{medicineSearch.trim() ? <div className="mt-1 max-h-52 overflow-y-auto rounded-md border bg-surface p-1 shadow-sm">{medicineSearch.trim() !== debouncedMedicineSearch || medicineQuery.isLoading || medicineQuery.isFetching ? <p className="p-3 text-sm text-muted-foreground">Searching medicines...</p> : medicines.length ? medicines.map((medicine) => <button key={medicine.id} type="button" className="flex w-full items-center justify-between rounded px-3 py-2 text-left text-sm hover:bg-muted" onClick={() => selectMedicine(medicine.id)}><span className="font-medium">{medicine.name}{medicine.strength ? ` · ${medicine.strength}` : ''}</span><span className="text-xs text-muted-foreground">{medicine.form || medicine.genericName || 'Medicine'}</span></button>) : <p className="p-3 text-sm text-muted-foreground">No catalogue medicine found. Use the manual medicine field below.</p>}</div> : null}</div><div className="my-4 flex items-center gap-3 text-xs text-muted-foreground"><span className="h-px flex-1 bg-border" />OR ENTER MANUALLY<span className="h-px flex-1 bg-border" /></div><div className="flex flex-wrap items-end gap-3"><div className="min-w-[220px] flex-1"><Field label="Medicine not in catalogue"><Input value={manualMedicineName} onChange={(event) => setManualMedicineName(event.target.value)} placeholder="Write medicine name exactly as it should print" /></Field></div><Button type="button" variant="secondary" disabled={!manualMedicineName.trim()} onClick={addManualMedicine}><Plus className="size-4" />Add medicine</Button></div>{prescriptionItems.length ? <div className="mt-5 space-y-3"><h4 className="text-sm font-semibold">Medicines on prescription ({prescriptionItems.length})</h4>{prescriptionItems.map((item, index) => <div key={`${item.medicineId ?? item.medicineName}-${index}`} className="rounded-lg border bg-muted/20 p-3"><div className="flex items-start justify-between gap-3"><div className="font-semibold text-primary">{index + 1}. {item.medicineName || 'Unnamed medicine'}</div><Button type="button" variant="ghost" className="h-8 w-8 px-0" onClick={() => removeItem(index)}><Trash2 className="size-4" /></Button></div><div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3"><PrescriptionSelect label="Strength" value={item.strength} placeholder="Select strength" options={['10', '20', '100', '200']} onChange={(value) => updateItem(index, 'strength', value)} /><PrescriptionSelect label="Dose / application" value={item.dosage} placeholder="Select dose" options={['1 tablet', '1/2 tablet', '1 capsule', '5 ml', '10 ml', 'Apply a thin layer', 'Apply 2-3 drops', 'One fingertip unit', 'Use as face wash', 'Use as shampoo', 'As directed']} onChange={(value) => updateItem(index, 'dosage', value)} /><PrescriptionSelect label="Frequency" value={item.frequency} placeholder="Select frequency" options={['Once daily', 'Twice daily', 'Three times daily', 'Every morning', 'Every night', 'Morning and evening', 'Alternate days', 'Once weekly', 'As needed', 'As directed']} onChange={(value) => updateItem(index, 'frequency', value)} /><PrescriptionSelect label="Duration" value={item.duration} placeholder="Select duration" options={['3 days', '5 days', '7 days', '10 days', '14 days', '3 weeks', '1 month', '2 months', '3 months', 'Until next review', 'As directed']} onChange={(value) => updateItem(index, 'duration', value)} /><PrescriptionSelect label="Route" value={item.route} placeholder="Select route" options={['Oral', 'Topical', 'Scalp', 'Face', 'Body', 'Nail', 'Intralesional', 'As directed']} onChange={(value) => updateItem(index, 'route', value)} /><PrescriptionSelect label="Food / time instruction" value={item.timing} placeholder="Select timing" options={['Morning', 'Afternoon', 'Evening', 'Every 3 hours', 'Every 5-6 hours', 'Twice a week', 'As directed']} onChange={(value) => updateItem(index, 'timing', value)} /><label className="grid gap-1 text-sm sm:col-span-2 lg:col-span-3"><span className="font-semibold text-foreground">Special instructions</span><textarea className="min-h-16 rounded-md border border-border bg-surface px-3 py-2" value={item.instructions} onChange={(event) => updateItem(index, 'instructions', event.target.value)} placeholder="Application area, precautions, quantity, or tapering instructions" /></label></div></div>)}</div> : null}</div><fieldset className="grid gap-2 sm:col-span-2"><legend className="text-sm font-semibold">General suggestions</legend>{['Use sunscreen daily', 'Keep the treatment area moisturised', 'Avoid picking or scratching', 'Follow the medicine schedule exactly'].map((suggestion) => <label key={suggestion} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={suggestions.includes(suggestion)} onChange={(event) => setSuggestions((current) => event.target.checked ? [...current, suggestion] : current.filter((item) => item !== suggestion))} />{suggestion}</label>)}<Input value={customSuggestion} onChange={(event) => setCustomSuggestion(event.target.value)} placeholder="Custom suggestion" /></fieldset><Area label="Additional notes" name="instructions" values={values} set={set} /><Area label="Precautions" name="precautions" values={values} set={set} /></> : null}
  </div>{mutation.isError ? <p className="mt-3 text-sm text-red-700">{mutation.error.message}</p> : null}<div className="mt-5 flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button disabled={mutation.isPending || (kind === 'prescription' && (!values.doctorId || !prescriptionItems.length))} onClick={() => mutation.mutate()}>{mutation.isPending ? 'Saving...' : kind === 'prescription' ? 'Create prescription' : 'Save'}</Button></div></Card></div>;
}
function PrescriptionSelect({ label: title, value, placeholder, options, onChange }: { label: string; value: string; placeholder: string; options: string[]; onChange: (value: string) => void }) { return <Field label={title}><Select value={value} onChange={(event) => onChange(event.target.value)}><option value="">{placeholder}</option><option value="None">None</option>{options.filter((option) => option !== 'None').map((option) => <option key={option}>{option}</option>)}</Select></Field>; }
function Field({ label: title, children }: { label: string; children: React.ReactNode }) { return <label className="grid gap-1 text-sm"><span className="font-semibold text-foreground">{title}</span>{children}</label>; }
function TextField({ label: title, name, values, set, type = 'text' }: { label: string; name: string; values: Record<string, string | boolean>; set: (name: string, value: string) => void; type?: string }) { return <Field label={title}><Input type={type} value={String(values[name] ?? '')} onChange={(event) => set(name, event.target.value)} /></Field>; }
function Area({ label: title, name, values, set }: { label: string; name: string; values: Record<string, string | boolean>; set: (name: string, value: string) => void }) { return <label className="grid gap-1 text-sm sm:col-span-2"><span className="font-medium">{title}</span><textarea className="min-h-24 rounded-md border border-border bg-surface px-3 py-2" value={String(values[name] ?? '')} onChange={(event) => set(name, event.target.value)} /></label>; }
function YesNoOtherField({ label: title, name, values, set, wide = false }: { label: string; name: string; values: Record<string, string | boolean>; set: (name: string, value: string) => void; wide?: boolean }) {
  const currentValue = String(values[name] ?? '');
  const initialMode = currentValue === '' ? '' : currentValue === 'Yes' || currentValue === 'No' ? currentValue : 'Other';
  const [mode, setMode] = useState(initialMode);
  const [otherText, setOtherText] = useState(initialMode === 'Other' ? currentValue : '');
  useEffect(() => {
    if (currentValue && currentValue !== 'Yes' && currentValue !== 'No') {
      setMode('Other');
      setOtherText(currentValue);
    }
  }, [currentValue]);
  return <div className={`grid gap-1 text-sm ${wide ? 'sm:col-span-2' : ''}`}>
    <span className="font-semibold text-foreground">{title}</span>
    <Select
      value={mode}
      onChange={(event) => {
        const next = event.target.value;
        setMode(next);
        if (next === 'Other') {
          set(name, otherText);
        } else {
          set(name, next);
        }
      }}
    >
      <option value="">Select</option>
      <option value="Yes">Yes</option>
      <option value="No">No</option>
      <option value="Other">Other (type below)</option>
    </Select>
    {mode === 'Other' ? (
      <Input
        className="mt-1"
        value={otherText}
        placeholder="Please specify"
        onChange={(event) => {
          setOtherText(event.target.value);
          set(name, event.target.value);
        }}
      />
    ) : null}
  </div>;
}
