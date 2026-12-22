'use client';

import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowLeft, Building2, CalendarCheck2, CalendarClock, ChevronDown, CircleDollarSign, Copy, Download, Eye, HeartPulse, Pencil, Plus, Printer, ReceiptText, ShieldAlert, ShieldCheck, Stethoscope, X } from 'lucide-react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ClientPagination, usePagedList } from '@/components/ui/client-pagination';
import { EmptyState } from '@/components/ui/empty-state';
import { StatusBadge } from '@/components/ui/status-badge';
import { Dialog } from '@/components/ui/dialog';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { DeleteRecordButton, EditButton, LockedBadge, RecordDialog } from '@/components/ui/record-actions';
import { PageSkeleton } from '@/components/ui/skeleton';
import { ApiError, apiBlob, apiRequest } from '@/services/api';
import { useSessionStore } from '@/store/session-store';
import { visitTypeLabel } from '@/lib/appointment-visit';
import { CLINIC_TIME_ZONE, clinicDateKey, clinicDateRange, clinicDateTimeInput, formatClinicDateTime } from '@/lib/clinic-time';
import { cn } from '@/lib/utils';
import { englishDirection, marathiDirection } from '@/lib/prescription-directions';
import type { Appointment, ClinicResource } from '@/types/appointment';
import type { Branch } from '@/types/branch';
import { treatmentAreaLabels, type ClinicalEncounter, type ClinicalPrescription, type Patient360 } from '@/types/clinical';
import type { StaffMember } from '@/types/front-desk';
import type { PatientSession, TreatmentPackage } from '@/types/patient';
import { AppointmentRecordActions } from '../appointments/appointment-record-actions';
import { ConsultationBookingDialog } from '../appointments/consultation-booking-dialog';
const RoomBookingDialog = dynamic(() => import('../front-desk/schedules-view').then((module) => module.RoomBookingDialog), { loading: () => <PageSkeleton /> });
import { PrescriptionMedicines, type PrescriptionDraftItem } from './prescription-medicines';
import { DocumentSendActions } from './document-send-actions';
import { PrescriptionPreviewDialog } from './prescription-preview-dialog';
import { PrescriptionOptionPicker } from './prescription-option-picker';
import { PatientNotesPanel } from './patient-notes-panel';
import { PatientInvoiceDialog } from './patient-invoice-dialog';
import { billingPaymentMethods } from './billing-payment-methods';
import { PatientFollowUpsPanel } from './patient-follow-ups-panel';
const PatientDocumentsPanel = dynamic(() => import('./patient-forms-files-panel').then((module) => module.PatientDocumentsPanel), { loading: () => <PageSkeleton /> });
const PatientGalleryPanel = dynamic(() => import('./patient-forms-files-panel').then((module) => module.PatientGalleryPanel), { loading: () => <PageSkeleton /> });
import { EncounterEditDialog, PackageEditDialog, PatientEditDialog, TreatmentRecordEditDialog } from './patient-record-actions';
const SittingPreviewButton = dynamic(() => import('./patient-stages-panel').then((module) => module.SittingPreviewButton));
const PatientTreatmentPanel = dynamic(() => import('./patient-treatment-panel').then((module) => module.PatientTreatmentPanel), { loading: () => <PageSkeleton /> });
import { TreatmentConsentsCard } from './signed-consents';
import { PatientDetail as Detail, PatientMetric as Metric, PatientSectionHeader, PatientValue, patientActionAccent, patientSectionHeading } from './patient-overview-ui';

const tabs = ['Overview', 'Appointments', 'Care History', 'Billing', 'Prescriptions', 'Medical Profile', 'Treatment', 'Documents', 'Follow-ups'] as const;
type Tab = typeof tabs[number];
const clinicalRoles = ['ADMIN', 'RECEPTIONIST'];
const prescriberRoles = ['ADMIN', 'RECEPTIONIST'];
const billingRoles = ['ADMIN', 'RECEPTIONIST'];
const operationalRoles = ['ADMIN', 'RECEPTIONIST'];
const format = (value?: string | null) => value ? new Date(value).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '-';
const billDate = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: CLINIC_TIME_ZONE });
const label = (value: string) => value.replaceAll('_', ' ').toLowerCase().replace(/^./, (letter) => letter.toUpperCase());
const nowLocal = () => clinicDateTimeInput(new Date());
const addMinutes = (value: Date, minutes: number) => new Date(value.getTime() + minutes * 60_000);
const overlaps = (first: { start: Date; end: Date }, second: { start: Date; end: Date }) => first.start < second.end && second.start < first.end;
function usePdfActions(path: (id: string) => string, filename: (id: string) => string) {
  const preview = useMutation({ mutationFn: (id: string) => apiBlob(path(id)), onSuccess: (blob) => { const url = URL.createObjectURL(blob); window.open(url, '_blank', 'noopener,noreferrer'); window.setTimeout(() => URL.revokeObjectURL(url), 60_000); } });
  const download = useMutation({ mutationFn: (id: string) => apiBlob(path(id)), onSuccess: (blob, id) => { const url = URL.createObjectURL(blob); const link = document.createElement('a'); link.href = url; link.download = filename(id); link.click(); window.setTimeout(() => URL.revokeObjectURL(url), 1_000); } });
  const print = useMutation({ mutationFn: (id: string) => apiBlob(path(id)), onSuccess: (blob) => { const url = URL.createObjectURL(blob); const frame = document.createElement('iframe'); frame.style.display = 'none'; frame.src = url; frame.onload = () => { frame.contentWindow?.focus(); frame.contentWindow?.print(); window.setTimeout(() => { frame.remove(); URL.revokeObjectURL(url); }, 60_000); }; document.body.appendChild(frame); } });
  return { preview, download, print };
}
export function Patient360View({ patientId, embedded = false }: { patientId: string; embedded?: boolean }) {
  const queryClient = useQueryClient();
  const { session } = useSessionStore();
  const [tab, setTab] = useState<Tab>('Overview');
  const [documentView, setDocumentView] = useState<'documents' | 'photos'>('documents');
  const tabSetId = useId();
  const [composer, setComposer] = useState<'encounter' | 'prescription' | null>(null);
  const [repeatPrescription, setRepeatPrescription] = useState<ClinicalPrescription | null>(null);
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
  if (patientQuery.isError || !patient) return <Card className="border-danger/30 text-sm text-danger">{patientQuery.error?.message ?? 'Patient record could not be loaded.'}</Card>;

  const visibleTabs = tabs.filter((item) => canBill || item !== 'Billing');
  const openTreatment = () => {
    setTab('Treatment');
    document.getElementById(`${tabSetId}-tab-${visibleTabs.indexOf('Treatment')}`)?.focus();
  };
  const allergy = significantAllergies(patient);
  const initials = patient.fullName.split(' ').filter(Boolean).map((part) => part[0]).slice(0, 2).join('').toUpperCase();
  return <section className="space-y-5">
    {!embedded ? <Link href="/clients" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" />Master records</Link> : null}
    <Card className="flex flex-wrap items-center justify-between gap-x-8 gap-y-5 border-border/80 sm:p-6">
      <div className="flex min-w-0 items-center gap-3.5 sm:gap-4">
        <span aria-hidden className="grid size-12 shrink-0 place-items-center rounded-dialog bg-primary-soft text-lg font-semibold text-primary sm:size-14">{initials}</span>
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold leading-tight tracking-tight [overflow-wrap:anywhere] sm:text-3xl">{patient.fullName}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-muted-foreground">
            <span className="rounded-control bg-muted px-2 py-0.5 text-xs font-medium tabular-nums text-foreground">{patient.patientNo}</span>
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

    {patient.medicalProfile?.criticalAlert ? <Card className="border-rose-200 bg-rose-50 text-rose-950" role="alert"><div className="flex gap-3"><span className="grid size-9 shrink-0 place-items-center rounded-card bg-rose-100 text-rose-800"><AlertTriangle className="size-5" aria-hidden /></span><div><div className="font-semibold">Critical medical alert</div><div className="text-sm">{patient.medicalProfile.clinicalAlerts || allergy || 'Review the medical profile before treatment.'}</div></div></div></Card> : null}

    <div
      role="tablist"
      aria-label="Patient record sections"
      className="flex flex-wrap gap-1 rounded-dialog border border-border bg-surface p-1.5 shadow-card"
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
          className={`rounded-control px-3 py-2.5 text-sm font-medium leading-5 transition-colors sm:px-4 ${tab === item ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground'}`}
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
      {tab === 'Overview' ? <Overview patient={patient} notes={canOperate ? <PatientNotesPanel patientId={patient.id} adding={addingNote} onCloseAdd={() => setAddingNote(false)} /> : null} canSeeFinance={canBill} onChooseTreatment={openTreatment} /> : null}
      {tab === 'Appointments' ? <AppointmentsPanel patient={patient} canEdit={canOperate} invalidate={invalidate} /> : null}
      {tab === 'Care History' ? <CareHistoryPanel patient={patient} canEditRecords={canOperate} canEditNotes={canClinical} canEditPackages={canBill} canSeeFinance={canBill} invalidate={invalidate} onChooseTreatment={openTreatment} /> : null}
      {tab === 'Billing' ? <BillingPanel patient={patient} canBill={canBill} invalidate={invalidate} /> : null}
      {tab === 'Prescriptions' ? <Prescriptions patient={patient} canCreate={canPrescribe} onCreate={() => { setRepeatPrescription(null); setComposer('prescription'); }} onRepeat={(prescription) => { setRepeatPrescription(prescription); setComposer('prescription'); }} /> : null}
      {tab === 'Medical Profile' ? <MedicalProfile patient={patient} canEdit={canClinical} invalidate={invalidate} /> : null}
      {tab === 'Treatment' ? <PatientTreatmentPanel patient={patient} canRecord={canClinical} /> : null}
      {tab === 'Documents' ? <div className="space-y-5">
        <div className="inline-flex rounded-card border border-border bg-surface p-1" role="tablist" aria-label="Patient files">
          <button type="button" role="tab" aria-selected={documentView === 'documents'} className={cn('rounded-control px-5 py-2 text-sm font-semibold', documentView === 'documents' ? 'bg-primary text-white' : 'text-muted-foreground hover:bg-muted')} onClick={() => setDocumentView('documents')}>Documents</button>
          <button type="button" role="tab" aria-selected={documentView === 'photos'} className={cn('rounded-control px-5 py-2 text-sm font-semibold', documentView === 'photos' ? 'bg-primary text-white' : 'text-muted-foreground hover:bg-muted')} onClick={() => setDocumentView('photos')}>Photos</button>
        </div>
        {documentView === 'documents' ? <PatientDocumentsPanel patient={patient} /> : <PatientGalleryPanel patient={patient} />}
      </div> : null}
      {tab === 'Follow-ups' ? <PatientFollowUpsPanel patient={patient} /> : null}
    </div>

    {editingPatient ? <PatientEditDialog patient={patient} onClose={() => setEditingPatient(false)} onSaved={invalidate} /> : null}
    {composer ? <ClinicalComposer kind={composer} patient={patient} resources={resourcesQuery.data?.data ?? []} authorizedDoctors={doctors} defaultDoctorId={composer === 'prescription' ? doctors[0]?.id : doctors[0]?.id ?? staff[0]?.id} initialPrescription={repeatPrescription ?? undefined} onClose={() => { setComposer(null); setRepeatPrescription(null); }} onSaved={() => { setComposer(null); setRepeatPrescription(null); invalidate(); }} /> : null}
  </section>;
}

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
  const renderAppointment = (appointment: Appointment) => <div key={appointment.id} className="flex flex-wrap items-center justify-between gap-3 rounded-control border p-3">
    <div className="min-w-0 flex-1">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{visitTypeLabel(appointment)}{appointment.service?.name ? ` · ${appointment.service.name}` : ''}</span>
        <StatusBadge tone={appointment.status === 'COMPLETED' ? 'success' : appointment.status === 'CANCELLED' || appointment.status === 'NO_SHOW' ? 'neutral' : 'info'}>{label(appointment.status)}</StatusBadge>
      </div>
      <div className="mt-1 text-xs text-muted-foreground">{formatClinicDateTime(appointment.appointmentAt)}{appointment.doctor?.name ? ` · ${appointment.doctor.name}` : ''}{appointment.resourceType === 'TREATMENT_ROOM' ? ` · Room ${appointment.roomNumber ?? 'not assigned'}` : ''}</div>
      {appointment.notes ? <p className="mt-1 text-sm text-muted-foreground [overflow-wrap:anywhere]" title={appointment.notes}>{appointment.notes}</p> : null}
    </div>
    <div className="flex flex-wrap items-center gap-1.5">
      {canEdit && appointment.resourceType === 'TREATMENT_ROOM' && !finished(appointment) ? <Button type="button" variant="secondary" className="h-8 px-2.5 text-xs" onClick={() => setRoomEdit(appointment)}>Change room</Button> : null}
      <AppointmentRecordActions appointment={appointment} branches={branches} canEdit={canEdit} name={patient.fullName} onChanged={invalidate} />
    </div>
  </div>;
  return <div className="space-y-4">
    {canEdit ? <div className="flex flex-wrap justify-end gap-2">
      <Button type="button" variant="secondary" onClick={() => setShowConsultationBooking(true)}><Plus className="size-4" />Book appointment</Button>
      <Button type="button" variant="secondary" onClick={() => setShowRoomBooking(true)}><Plus className="size-4" />Book room / schedule appointment</Button>
    </div> : null}
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><Metric title="Upcoming" value={String(upcoming.length)} /><Metric title="Overdue" value={String(overdue.length)} warning={overdue.length > 0} /><Metric title="Completed" value={String(completed.length)} /><Metric title="Cancelled / no-show" value={String(cancelled.length)} /></div>
    <div className="grid items-start gap-4 xl:grid-cols-2">
      <div className="contents xl:flex xl:min-w-0 xl:flex-col xl:gap-4">
        <div className="order-1 min-w-0"><AppointmentGroup title="Upcoming appointments" empty="No upcoming appointments." items={upcoming.map(renderAppointment)} /></div>
        <div className="order-3 min-w-0"><AppointmentGroup title="Completed appointments" empty="No completed appointments." items={completed.map(renderAppointment)} /></div>
      </div>
      <div className="contents xl:flex xl:min-w-0 xl:flex-col xl:gap-4">
        <div className="order-2 min-w-0"><AppointmentGroup title="Overdue appointments" empty="No overdue appointments." items={overdue.map(renderAppointment)} warning /></div>
        {cancelled.length ? <div className="order-4 min-w-0"><AppointmentGroup title="Cancelled and no-show" empty="" items={cancelled.map(renderAppointment)} /></div> : null}
      </div>
    </div>
    {roomEdit ? <ChangeAppointmentRoomModal appointment={roomEdit} onClose={() => setRoomEdit(null)} onSaved={() => { setRoomEdit(null); invalidate(); }} /> : null}
    {showConsultationBooking ? (
      <ConsultationBookingDialog
        branches={branches}
        initialBranchId={patient.branchId}
        initialName={patient.fullName}
        initialMobile={patient.mobile}
        initialAddress={patient.address ?? ''}
        onClose={() => setShowConsultationBooking(false)}
        onSaved={() => { setShowConsultationBooking(false); invalidate(); }}
      />
    ) : null}
    {showRoomBooking ? (
      <RoomBookingDialog
        branches={branches}
        resources={bookingResourcesQuery.data?.data ?? []}
        initialBranchId={patient.branchId}
        initialDay={clinicDateKey()}
        initialName={patient.fullName}
        initialMobile={patient.mobile}
        onClose={() => setShowRoomBooking(false)}
        onBooked={() => { setShowRoomBooking(false); invalidate(); }}
      />
    ) : null}
  </div>;
}

function AppointmentGroup({ title, empty, items, warning = false }: { title: string; empty: string; items: React.ReactNode[]; warning?: boolean }) { const paged = usePagedList(items, 3); return <Card className={warning && items.length ? 'border-danger/30' : ''}><h2 className={patientSectionHeading}>{title}</h2>{items.length ? <><div className="mt-3 max-h-80 space-y-2 overflow-y-auto pr-1">{paged.visible}</div><ClientPagination page={paged.page} totalPages={paged.totalPages} total={paged.total} pageSize={paged.pageSize} onPageChange={paged.setPage} /></> : <div className="py-7 text-center text-sm text-muted-foreground">{empty}</div>}</Card>; }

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
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><Metric title="Care visits recorded" value={String(completedCare)} />{canSeeFinance ? <Metric title="Money paid" value={`Rs ${paid.toLocaleString('en-IN')}`} /> : null}<Metric title="Sessions remaining" value={String(patient.summary.sessionsRemaining)} /><Metric title="Next session / visit" value={patient.summary.nextAppointment ? formatClinicDateTime(patient.summary.nextAppointment.appointmentAt) : undefined} /></div>
    <TreatmentConsentsCard patient={patient} title="Treatments chosen & consents" description="Treatments the patient has opted for, each with its signed consent form." onOpenTreatmentTab={onChooseTreatment} />
    <Card><div className="flex items-center gap-2"><CalendarCheck2 className="size-5 text-primary" /><h3 className={patientSectionHeading}>Packages & session progress</h3></div>{packages.length ? <div className="mt-3 grid gap-3 lg:grid-cols-2">{packages.map((item) => { const remaining = Math.max(0, item.totalSessions - item.completedSessions); return <div key={item.id} className="rounded-card border p-4"><div className="flex items-start justify-between gap-3"><div><div className="font-semibold">{item.name}</div><div className="mt-1 text-xs text-muted-foreground">Purchased {format(item.purchaseDate)} · {label(item.status ?? 'ACTIVE')}</div></div><div className="flex flex-col items-end gap-2"><span className="rounded-full bg-primary/10 px-2 py-1 text-xs font-semibold text-primary">{remaining} remaining</span><div className="flex gap-1.5">{canEditPackages ? <EditButton onClick={() => setEditingPackage(item)} /> : null}<DeleteRecordButton kind="package" id={item.id} what="package" name={item.name} warning="Sittings already recorded against this package are not changed." onDeleted={invalidate} /></div></div></div><div className="mt-4 h-2 overflow-hidden rounded-full bg-muted"><div className="h-full bg-primary" style={{ width: `${item.totalSessions ? Math.min(100, item.completedSessions / item.totalSessions * 100) : 0}%` }} /></div><div className="mt-2 flex justify-between text-xs text-muted-foreground"><span>{item.completedSessions}/{item.totalSessions} completed</span><span>Paid Rs {Number(item.paidAmount).toLocaleString('en-IN')}</span></div>{item.expiryDate ? <p className="mt-2 text-xs text-muted-foreground">Valid until {format(item.expiryDate)}</p> : null}</div>; })}</div> : <div className="py-8 text-center text-sm text-muted-foreground">No packages purchased.</div>}</Card>
    <div className="grid gap-4 xl:grid-cols-2"><Card><div className="flex items-center gap-2"><Stethoscope className="size-5 text-primary" /><h3 className={patientSectionHeading}>Consultations & treatment records</h3></div><div className="mt-3 space-y-2">{(patient.sessions ?? []).map((session) => <div key={session.id} className="rounded-control border p-3"><div className="flex flex-wrap items-start justify-between gap-2"><div className="font-medium">{label(session.treatmentType)}</div><div className="flex gap-1.5">{canEditRecords ? <EditButton onClick={() => setEditingRecord(session)} /> : null}<DeleteRecordButton kind="treatment-record" id={session.id} what="treatment record" name={`${label(session.treatmentType)} · ${format(session.visitDate)}`} onDeleted={invalidate} /></div></div><div className="mt-1 text-xs text-muted-foreground">{format(session.visitDate)} · {session.doctorConsulted || 'Provider not recorded'}</div><dl className="mt-3 grid gap-3 sm:grid-cols-2"><Detail title="Treatment taken" value={session.treatmentTaken || session.treatmentSuggested} /><Detail title="Diagnosis" value={session.diagnosis} /></dl></div>)}{(patient.clinicalEncounters ?? []).map((encounter) => <div key={encounter.id} className="rounded-control border p-3"><div className="flex flex-wrap items-start justify-between gap-2"><div className="font-medium">{label(encounter.type)}</div>{encounterLocked(encounter) ? <LockedBadge /> : <div className="flex gap-1.5">{canEditNotes ? <EditButton onClick={() => setEditingEncounter(encounter)} /> : null}<DeleteRecordButton kind="encounter" id={encounter.id} what="consultation note" name={`${label(encounter.type)} · ${format(encounter.visitDate)}`} onDeleted={invalidate} /></div>}</div><div className="mt-1 text-xs text-muted-foreground">{format(encounter.visitDate)} · Dr. {encounter.doctor.name}</div><dl className="mt-3 grid gap-3 sm:grid-cols-2"><Detail title="Treatment advised" value={encounter.treatmentAdvised} /><Detail title="Diagnosis" value={encounter.diagnosis} /></dl></div>)}{!(patient.sessions?.length || patient.clinicalEncounters?.length) ? <div className="py-8 text-center text-sm text-muted-foreground">No consultation or treatment records.</div> : null}</div></Card>
    {canSeeFinance ? <Card><div className="flex items-center gap-2"><CircleDollarSign className="size-5 text-primary" /><h3 className={patientSectionHeading}>Charges & payments</h3></div><div className="mt-3 space-y-2">{invoices.map((invoice) => { const invoicePaid = Number(invoice.paidAmount ?? invoice.payments.reduce((sum, payment) => sum + Number(payment.amount), 0)); return <div key={invoice.id} className="rounded-control border p-3"><div className="flex items-start justify-between gap-3"><div><div className="font-medium">{invoice.items?.map((item) => item.description).join(', ') || invoice.invoiceNo}</div><div className="mt-1 text-xs text-muted-foreground">{invoice.invoiceNo} · {billDate.format(new Date(invoice.invoiceDate))}</div></div><span className="text-sm font-semibold">Rs {Number(invoice.totalAmount).toLocaleString('en-IN')}</span></div><div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground"><span>Paid: Rs {invoicePaid.toLocaleString('en-IN')}</span><span>Method: {invoice.payments[0]?.mode ? label(invoice.payments[0].mode) : 'Not recorded'}</span><span>Status: {label(invoice.status)}</span></div></div>; })}{!invoices.length ? <div className="py-8 text-center text-sm text-muted-foreground">No charges or payments recorded.</div> : null}</div></Card> : null}</div>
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
  const range = useMemo(() => clinicDateRange(clinicDateKey(appointmentAt)), [appointmentAt]);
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
          <p className="mt-1 text-sm text-muted-foreground">{formatClinicDateTime(appointment.appointmentAt)} - Current room {appointment.roomNumber ?? '-'}</p>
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
        {mutation.isError ? <p className="text-sm text-danger">{mutation.error.message}</p> : null}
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
    <Metric title="Last visit" value={patient.summary.lastVisit ? formatClinicDateTime(patient.summary.lastVisit.appointmentAt) : undefined} icon={CalendarCheck2} />
    <Metric title="Next appointment" value={patient.summary.nextAppointment ? formatClinicDateTime(patient.summary.nextAppointment.appointmentAt) : undefined} icon={CalendarClock} />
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
        ['Signature', attestation ? <img src={attestation.signature} alt="Patient signature" className="h-16 max-w-full rounded-control border bg-surface object-contain" /> : undefined],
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
      <dl className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {fields.map(([name, value]) => <Detail key={name} title={name} value={value} />)}
      </dl>
    </section>
  );
}

function Row({ title, value }: { title: string; value?: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-baseline gap-3 py-3 last:pb-0">
      <dt className="text-xs font-semibold leading-5 text-primary-hover">{title}</dt>
      <dd className="text-right text-sm font-medium leading-5 [overflow-wrap:anywhere]"><PatientValue value={value} /></dd>
    </div>
  );
}

type BillType = 'consultation' | 'video' | 'followup' | 'advance' | 'treatment' | 'mixed' | 'other';

function getBillType(invoice: Patient360['invoices'][number]): BillType {
  const kinds = new Set<BillType>();
  for (const item of invoice.items ?? []) {
    // A treatment typed on the bill has no catalogue service; the bill itself is marked as a treatment bill.
    if (item.type === 'CUSTOM' && invoice.treatmentNonRefundable) kinds.add('treatment');
    else if (/\bvideo[\s-]*consult/i.test(item.description)) kinds.add('video');
    else if (item.service?.resourceType === 'TREATMENT_ROOM') kinds.add('treatment');
    else if (/^advance\b/i.test(item.description)) kinds.add('advance');
    else if (/^follow-?up\b/i.test(item.description)) kinds.add('followup');
    else if (item.service?.resourceType === 'CONSULTATION' || /\bconsult(?:ation|ancy|ing)\b/i.test(item.description)) kinds.add('consultation');
    else kinds.add('other');
  }
  return kinds.size > 1 ? 'mixed' : kinds.values().next().value ?? 'other';
}

const billTypeLabels: Record<BillType, string> = {
  consultation: 'Consultation', video: 'Video consultation', followup: 'Follow-up', advance: 'Advance', treatment: 'Treatment', mixed: 'Mixed services', other: 'Other service',
};

const billTypeAccent: Record<BillType, { edge: string; fill: string; marker: string }> = {
  consultation: { edge: 'border-l-chart-1', fill: 'bg-event-blue', marker: 'bg-chart-1' },
  video: { edge: 'border-l-chart-2', fill: 'bg-event-cyan', marker: 'bg-chart-2' },
  followup: { edge: 'border-l-chart-2', fill: 'bg-event-cyan', marker: 'bg-chart-2' },
  advance: { edge: 'border-l-chart-5', fill: 'bg-event-lime', marker: 'bg-chart-5' },
  treatment: { edge: 'border-l-chart-3', fill: 'bg-event-green', marker: 'bg-chart-3' },
  mixed: { edge: 'border-l-chart-4', fill: 'bg-event-violet', marker: 'bg-chart-4' },
  other: { edge: 'border-l-chart-5', fill: 'bg-event-lime', marker: 'bg-chart-5' },
};

const paymentStageAccent = [
  'border-l-chart-1 bg-event-blue',
  'border-l-chart-2 bg-event-cyan',
  'border-l-chart-5 bg-event-lime',
  'border-l-chart-4 bg-event-violet',
] as const;

function BillingPanel({ patient, canBill, invalidate }: { patient: Patient360; canBill: boolean; invalidate: () => void }) {
  const [showInvoice, setShowInvoice] = useState(false);
  const [payingInvoice, setPayingInvoice] = useState<Patient360['invoices'][number] | null>(null);
  const [billNotice, setBillNotice] = useState<string | null>(null);
  const [billView, setBillView] = useState<'all' | 'outstanding' | 'paid'>('all');
  const [billType, setBillType] = useState<'all' | BillType>('all');
  const invoicePdf = usePdfActions((key) => { const [id, version] = key.split('::'); return `/billing/invoices/${id}/pdf${version ? `?version=${encodeURIComponent(version)}` : ''}`; }, (key) => { const [id, version] = key.split('::'); return `bill-${id}${version ? `-${version}` : ''}.pdf`; });
  const invoices = patient.invoices ?? [];
  const issuedInvoices = invoices.filter((invoice) => !['DRAFT', 'CANCELLED', 'REFUNDED'].includes(invoice.status));
  const amountPaid = (invoice: Patient360['invoices'][number]) => Number(invoice.paidAmount ?? Math.max(0, Number(invoice.totalAmount) - Number(invoice.outstandingAmount ?? invoice.totalAmount)));
  const amountRemaining = (invoice: Patient360['invoices'][number]) => Number(invoice.outstandingAmount ?? Math.max(0, Number(invoice.totalAmount) - amountPaid(invoice)));
  const totalBilled = issuedInvoices.reduce((sum, invoice) => sum + Number(invoice.totalAmount), 0);
  const totalPaid = issuedInvoices.reduce((sum, invoice) => sum + amountPaid(invoice), 0);
  const totalRemaining = issuedInvoices.reduce((sum, invoice) => sum + amountRemaining(invoice), 0);
  const totalAdjusted = Math.max(0, totalBilled - totalPaid - totalRemaining);
  const typeInvoices = billType === 'all' ? invoices : invoices.filter((invoice) => getBillType(invoice) === billType);
  const typeOutstanding = typeInvoices.filter((invoice) => !['DRAFT', 'CANCELLED', 'REFUNDED'].includes(invoice.status) && amountRemaining(invoice) > 0);
  const typePaid = typeInvoices.filter((invoice) => !['DRAFT', 'CANCELLED', 'REFUNDED'].includes(invoice.status) && amountRemaining(invoice) <= 0 && amountPaid(invoice) >= Number(invoice.totalAmount) - 0.005);
  const views = [
    { id: 'all', title: 'All bills', count: typeInvoices.length },
    { id: 'outstanding', title: 'Outstanding', count: typeOutstanding.length },
    { id: 'paid', title: 'Paid', count: typePaid.length },
  ] as const;
  const visibleInvoices = billView === 'outstanding' ? typeOutstanding : billView === 'paid' ? typePaid : typeInvoices;
  const pagedInvoices = usePagedList(visibleInvoices, 4);
  const rupees = (value: number) => `Rs ${value.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const issueInvoice = useMutation({ mutationFn: (id: string) => apiRequest(`/billing/invoices/${id}/issue`, { method: 'POST', body: JSON.stringify({}) }), onSuccess: invalidate });
  return <div className="space-y-4">
    <div className={cn('grid gap-3', totalAdjusted > 0 ? 'sm:grid-cols-2 xl:grid-cols-4' : 'sm:grid-cols-3')}>
      <Metric title="Total billed" value={rupees(totalBilled)} icon={ReceiptText} accent="blue" hint="Issued bills" />
      <Metric title="Paid" value={rupees(totalPaid)} icon={CircleDollarSign} accent="green" hint="Received against bills" />
      <Metric title="Remaining" value={rupees(totalRemaining)} icon={CircleDollarSign} warning={totalRemaining > 0} hint="Still to collect" />
      {totalAdjusted > 0 ? <Metric title="Adjusted" value={rupees(totalAdjusted)} icon={ReceiptText} accent="teal" hint="Settled without payment" /> : null}
    </div>

    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className={patientSectionHeading}>Bills</h2><p className="mt-1 text-xs text-muted-foreground">Review bill totals, payments, and balances.</p></div>{canBill ? <Button onClick={() => setShowInvoice(true)}><ReceiptText className="size-4" />Generate bill</Button> : null}</div>
      {billNotice ? <p role="status" className="mt-3 rounded-control bg-success-soft px-3 py-2 text-sm text-success">{billNotice}</p> : null}
      {issueInvoice.isError ? <p role="alert" className="mt-3 text-sm text-danger">{issueInvoice.error.message}</p> : null}
      <div className="mt-5 flex gap-1 overflow-x-auto rounded-card border border-border bg-muted/40 p-1" role="group" aria-label="Bill categories">
        {(['all', 'treatment', 'consultation', 'video', 'followup', 'advance', 'mixed', 'other'] as const).filter((type) => type === 'all' || ['treatment', 'consultation', 'video'].includes(type) || invoices.some((invoice) => getBillType(invoice) === type)).map((type) => <button key={type} type="button" aria-pressed={billType === type} onClick={() => { setBillType(type); setBillView('all'); pagedInvoices.setPage(1); }} className={cn('shrink-0 rounded-control px-4 py-2 text-sm font-medium transition-colors', billType === type ? cn('text-foreground shadow-card', type === 'all' ? 'bg-surface' : billTypeAccent[type].fill) : 'text-muted-foreground hover:text-foreground')}>{type === 'all' ? 'All types' : billTypeLabels[type]}</button>)}
      </div>
      <div className="mt-3 flex gap-2 overflow-x-auto" role="group" aria-label="Filter bills by payment status">
        {views.map((view) => <button key={view.id} type="button" aria-pressed={billView === view.id} className={cn('flex shrink-0 items-center gap-2 rounded-control border px-3 py-1.5 text-xs font-medium transition-colors', billView === view.id ? view.id === 'paid' ? 'border-success/30 bg-success-soft text-success' : view.id === 'outstanding' ? 'border-warning/30 bg-warning-soft text-warning' : 'border-primary bg-primary-soft text-primary' : 'border-border bg-surface text-muted-foreground hover:text-foreground')} onClick={() => { setBillView(view.id); pagedInvoices.setPage(1); }}>
          {view.title}<span className="tabular-nums">{view.count}</span>
        </button>)}
      </div>
      <div className="mt-3 space-y-3">
        {visibleInvoices.length ? pagedInvoices.visible.map((invoice) => {
          const type = getBillType(invoice);
          const inactive = ['CANCELLED', 'REFUNDED'].includes(invoice.status);
          const paidAmount = amountPaid(invoice);
          const remainingAmount = amountRemaining(invoice);
          const status = invoice.status === 'DRAFT' ? 'Draft' : inactive ? label(invoice.status) : remainingAmount <= 0 ? paidAmount >= Number(invoice.totalAmount) - 0.005 ? 'Paid' : 'Adjusted' : paidAmount > 0 ? 'Partially paid' : invoice.status === 'OVERDUE' ? 'Overdue' : 'Unpaid';
          const statusTone = invoice.status === 'DRAFT' || inactive ? 'neutral' : remainingAmount <= 0 ? status === 'Paid' ? 'success' : 'info' : 'warning';
          const paymentVersions = [...(invoice.paymentAllocations ?? [])].filter((allocation) => allocation.payment.status === 'COMPLETED').sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime() || a.paymentId.localeCompare(b.paymentId));
          const paymentStages = (type === 'treatment' || type === 'mixed') ? paymentVersions : [];
          const latestPayment = paymentVersions.at(-1);
          return <div key={invoice.id} className={cn('rounded-card border border-l-4 border-border bg-surface p-4', billTypeAccent[type].edge)}>
            <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-start">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2"><span className={cn('size-2 rounded-sm', billTypeAccent[type].marker)} aria-hidden /><h3 className="text-base font-semibold text-foreground">{billTypeLabels[type]} bill</h3><StatusBadge tone={statusTone}>{status}</StatusBadge></div>
                <div className="mt-1 text-xs text-muted-foreground">{invoice.invoiceNo} <span aria-hidden>·</span> {billDate.format(new Date(invoice.invoiceDate))}</div>
                {invoice.validUntil ? <div className="mt-1 text-xs font-medium text-foreground">Valid till {billDate.format(new Date(invoice.validUntil))}</div> : null}
                {invoice.treatmentNonRefundable ? <div className="mt-1 text-xs text-muted-foreground">Treatment payments are non-refundable.</div> : null}
                {(type === 'treatment' || type === 'mixed') && latestPayment ? <div className="mt-1 text-xs font-medium text-primary">Current bill · after payment {paymentVersions.length} <span className="text-muted-foreground">({rupees(Number(latestPayment.amount))} by {label(latestPayment.payment.mode)} on {format(latestPayment.payment.paidAt)})</span></div> : null}
                {invoice.items?.length ? <div className="mt-3 space-y-1 text-sm text-foreground">{invoice.items.map((item) => <div key={item.id}>{item.description} · {Number(item.quantity)} × {rupees(Number(item.unitPrice))}</div>)}</div> : null}
              </div>
              <div className="grid w-full grid-cols-[1fr_auto] gap-x-5 gap-y-1 text-sm tabular-nums lg:w-auto lg:min-w-[190px] lg:text-right">
                <span className="text-muted-foreground">Bill total</span><span className="font-semibold">{rupees(Number(invoice.totalAmount))}</span>
                {!inactive && invoice.status !== 'DRAFT' ? <><span className="text-muted-foreground">Paid</span><span className="text-success">{rupees(paidAmount)}</span><span className="text-muted-foreground">Remaining</span><span className={cn('font-semibold', remainingAmount > 0 && 'text-warning')}>{rupees(remainingAmount)}</span>{Number(invoice.totalAmount) - paidAmount - remainingAmount > 0.005 ? <><span className="text-muted-foreground">Adjusted</span><span>{rupees(Number(invoice.totalAmount) - paidAmount - remainingAmount)}</span></> : null}</> : null}
              </div>
            </div>
            <div className="mt-4 flex flex-wrap gap-1.5 border-t border-border pt-3">
              <Button className="h-8 px-2 text-xs" variant="secondary" disabled={invoicePdf.preview.isPending} onClick={() => invoicePdf.preview.mutate(invoice.id)}>Preview</Button>
              <Button className="h-8 px-2 text-xs" variant="secondary" disabled={invoicePdf.download.isPending} onClick={() => invoicePdf.download.mutate(invoice.id)}><Download className="size-3.5" />Download</Button>
              <Button className="h-8 px-2 text-xs" variant="secondary" disabled={invoicePdf.print.isPending} onClick={() => invoicePdf.print.mutate(invoice.id)}><Printer className="size-3.5" />Print</Button>
              {canBill && !inactive && invoice.status !== 'DRAFT' ? <DocumentSendActions sharePath={`/billing/invoices/${invoice.id}/share`} document={`bill ${invoice.invoiceNo}`} patient={patient} buttonClassName="h-8 px-2 text-xs" /> : null}
              {canBill && invoice.status === 'DRAFT' ? <Button className="h-8 px-3 text-xs" disabled={issueInvoice.isPending} onClick={() => issueInvoice.mutate(invoice.id)}>Issue bill</Button> : null}
              {canBill && !inactive && invoice.status !== 'DRAFT' && remainingAmount > 0 ? <Button className="h-8 px-3 text-xs" onClick={() => setPayingInvoice(invoice)}>Collect payment</Button> : null}
              <DeleteRecordButton kind="invoice" id={invoice.id} what="bill" name={invoice.invoiceNo} buttonLabel="Delete bill"
                warning="Payments recorded solely against this bill will also be removed from billing totals."
                onDeleted={() => { setBillNotice('Bill deleted.'); invalidate(); }} />
            </div>
            {!inactive && invoice.status !== 'DRAFT' && remainingAmount <= 0 && paidAmount >= Number(invoice.totalAmount) - 0.005 ? <p className="mt-2 text-xs font-medium text-success">Paid in full · no balance left to collect</p> : null}
            {paymentStages.length > 0 ? <section className="mt-3 border-t border-border pt-3" aria-label="Payment stages">
              <h4 className="text-xs font-semibold text-muted-foreground">Payment stages <span className="font-normal">· the last card is the current bill</span></h4>
              <div className="mt-2 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                {paymentStages.map((allocation, index) => {
                  const isCurrent = index === paymentStages.length - 1;
                  const pdfKey = isCurrent ? invoice.id : `${invoice.id}::${allocation.paymentId}`;
                  return <div key={allocation.paymentId} className={cn('flex min-w-0 flex-col justify-between gap-3 rounded-control border border-l-4 p-3', isCurrent ? 'border-primary border-l-chart-3 bg-event-green' : cn('border-border', paymentStageAccent[index % paymentStageAccent.length]))}>
                    <div><p className="text-sm font-semibold text-foreground">After payment {index + 1} <span className={cn('font-normal', isCurrent ? 'text-primary' : 'text-muted-foreground')}>· {isCurrent ? 'current bill' : 'earlier snapshot'}</span></p><p className="mt-1 text-xs text-muted-foreground">{format(allocation.payment.paidAt)}</p><p className="mt-2 text-xs text-foreground">{rupees(Number(allocation.amount))} <span className="text-muted-foreground">· {label(allocation.payment.mode)}</span></p><p className="mt-1 text-xs text-muted-foreground">Payments recorded by then: {rupees(paymentStages.slice(0, index + 1).reduce((sum, payment) => sum + Number(payment.amount), 0))}</p></div>
                    <div className="flex flex-wrap gap-1.5"><Button className="h-7 px-2 text-xs" variant="secondary" disabled={invoicePdf.preview.isPending} onClick={() => invoicePdf.preview.mutate(pdfKey)}>Preview</Button><Button className="h-7 px-2 text-xs" variant="secondary" disabled={invoicePdf.download.isPending} onClick={() => invoicePdf.download.mutate(pdfKey)}>Download</Button></div>
                  </div>;
                })}
              </div>
            </section> : null}
          </div>;
        }) : <EmptyState icon={ReceiptText} title={billType !== 'all' ? `No ${billTypeLabels[billType].toLowerCase()} bills` : billView === 'all' ? 'No bills yet' : `No ${billView} bills`} description="Bills matching these filters will appear here." />}
      </div>
      <ClientPagination page={pagedInvoices.page} totalPages={pagedInvoices.totalPages} total={pagedInvoices.total} pageSize={pagedInvoices.pageSize} onPageChange={pagedInvoices.setPage} />
    </Card>
    {showInvoice ? <PatientInvoiceDialog patient={patient} onClose={() => setShowInvoice(false)} onSaved={() => { setShowInvoice(false); invalidate(); }} /> : null}
    {payingInvoice ? <CollectBillPaymentDialog patient={patient} invoice={payingInvoice} onClose={() => setPayingInvoice(null)} onSaved={() => { setPayingInvoice(null); setBillNotice('Payment saved. The updated bill is ready to preview or download.'); invalidate(); }} /> : null}
  </div>;
}

function CollectBillPaymentDialog({ patient, invoice, onClose, onSaved }: {
  patient: Patient360;
  invoice: Patient360['invoices'][number];
  onClose: () => void;
  onSaved: () => void;
}) {
  const formId = useId();
  const [requestKey] = useState(() => crypto.randomUUID());
  const remainingPaise = Math.round(Number(invoice.outstandingAmount ?? invoice.totalAmount) * 100);
  const paidPaise = Math.round(Number(invoice.paidAmount ?? 0) * 100);
  const [amount, setAmount] = useState((remainingPaise / 100).toFixed(2));
  const [method, setMethod] = useState('');
  const amountPaise = Math.round(Number(amount) * 100);
  const valid = /^\d+(?:\.\d{1,2})?$|^\.\d{1,2}$/.test(amount) && Number.isSafeInteger(amountPaise) && amountPaise > 0 && amountPaise <= remainingPaise && billingPaymentMethods.some(([value]) => value === method);
  const rupees = (paise: number) => `Rs ${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const mutation = useMutation({
    mutationFn: () => apiRequest(`/billing/invoices/${invoice.id}/payments`, {
      method: 'POST',
      headers: { 'Idempotency-Key': requestKey },
      body: JSON.stringify({
        patientId: patient.id,
        branchId: patient.branchId,
        amount: amountPaise / 100,
        mode: method,
        allocations: [{ invoiceId: invoice.id, amount: amountPaise / 100 }],
      }),
    }),
    onSuccess: onSaved,
  });
  const close = () => { if (!mutation.isPending) onClose(); };
  return <RecordDialog title="Collect payment" subtitle={`${invoice.invoiceNo} · ${patient.fullName}`} onClose={close}
    footer={<><Button type="button" variant="secondary" disabled={mutation.isPending} onClick={close}>Cancel</Button><Button form={formId} type="submit" disabled={!valid} loading={mutation.isPending}>Save payment</Button></>}>
    <form id={formId} className="space-y-4" onSubmit={(event) => { event.preventDefault(); if (valid && !mutation.isPending) mutation.mutate(); }}>
      <div className="grid grid-cols-2 gap-3 rounded-card border border-border bg-muted/30 p-4 text-sm tabular-nums">
        <span className="text-muted-foreground">Bill total</span><span className="text-right font-semibold">{rupees(Math.round(Number(invoice.totalAmount) * 100))}</span>
        <span className="text-muted-foreground">Already paid</span><span className="text-right">{rupees(paidPaise)}</span>
        <span className="text-muted-foreground">Remaining</span><span className="text-right font-semibold text-warning">{rupees(remainingPaise)}</span>
      </div>
      <label className="grid gap-1.5 text-sm font-medium text-foreground">Amount to receive (₹)<Input type="number" min="0.01" max={remainingPaise / 100} step="0.01" required autoFocus value={amount} onChange={(event) => setAmount(event.target.value)} /></label>
      <label className="grid gap-1.5 text-sm font-medium text-foreground">Payment method<Select required value={method} onChange={(event) => setMethod(event.target.value)}><option value="">Select payment method</option>{billingPaymentMethods.map(([value, name]) => <option key={value} value={value}>{name}</option>)}</Select></label>
      <div className="flex justify-between rounded-card bg-primary-soft px-4 py-3 text-sm font-semibold tabular-nums text-primary"><span>Balance after payment</span><span>{rupees(Math.max(0, remainingPaise - (Number.isFinite(amountPaise) ? amountPaise : 0)))}</span></div>
      {amountPaise > remainingPaise ? <p role="alert" className="text-sm text-danger">Amount cannot exceed the remaining balance.</p> : null}
      {mutation.isError ? <p role="alert" className="rounded-control bg-danger-soft p-3 text-sm text-danger">{mutation.error.message}</p> : null}
    </form>
  </RecordDialog>;
}
function MedicalProfile({ patient, canEdit, invalidate }: { patient: Patient360; canEdit: boolean; invalidate: () => void }) {
  const profile = patient.medicalProfile; const [editing, setEditing] = useState(false);
  const [values, setValues] = useState({ skinConcern: profile?.skinConcern ?? '', hairConcern: profile?.hairConcern ?? '', medicalHistory: profile?.medicalHistory ?? '', surgicalHistory: profile?.surgicalHistory ?? '', currentMedications: profile?.currentMedications ?? '', allergyToDrugs: profile?.allergyToDrugs ?? '', productAllergies: profile?.productAllergies ?? '', foodAllergies: profile?.foodAllergies ?? '', familyHistory: profile?.familyHistory ?? '', smokingStatus: profile?.smokingStatus ?? '', alcoholHistory: profile?.alcoholHistory ?? '', pregnancyStatus: profile?.pregnancyStatus ?? '', breastfeedingStatus: profile?.breastfeedingStatus ?? '', previousAestheticProcedures: profile?.previousAestheticProcedures ?? '', clinicalAlerts: profile?.clinicalAlerts ?? '', criticalAlert: Boolean(profile?.criticalAlert), reasonForChange: '' });
  const mutation = useMutation({ mutationFn: () => apiRequest(`/patients/${patient.id}/medical-profile`, { method: 'PUT', body: JSON.stringify({ ...values, reasonForChange: values.reasonForChange.trim() || undefined }) }), onSuccess: () => { setEditing(false); invalidate(); } });
  if (!profile) return <Card><EmptyState title="Medical profile unavailable" description="It may be restricted to another role or have no recorded details." icon={HeartPulse} /></Card>;
  const setProfileValue = (name: string, value: string) => setValues((current) => ({ ...current, [name]: value }));
  if (editing) return <Card><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-wider text-primary">Clinical record</p><h2 className="text-xl font-semibold">Update medical profile</h2><p className="text-sm text-muted-foreground">Keep safety-critical history current before consultation or treatment.</p></div><Button variant="secondary" onClick={() => setEditing(false)}>Cancel edit</Button></div><div className="mt-5 grid gap-5 lg:grid-cols-2"><ProfileEditor title="Concerns & history"><TextField label="Skin concern" name="skinConcern" values={values} set={setProfileValue} /><TextField label="Hair concern" name="hairConcern" values={values} set={setProfileValue} /><Area label="Medical history" name="medicalHistory" values={values} set={setProfileValue} /><Area label="Surgical history" name="surgicalHistory" values={values} set={setProfileValue} /><Area label="Previous aesthetic procedures" name="previousAestheticProcedures" values={values} set={setProfileValue} /></ProfileEditor><ProfileEditor title="Medicines & allergies"><YesNoOtherField wide label="Current medicines" name="currentMedications" values={values} set={setProfileValue} /><YesNoOtherField wide label="Drug allergies" name="allergyToDrugs" values={values} set={setProfileValue} /><YesNoOtherField wide label="Product allergies" name="productAllergies" values={values} set={setProfileValue} /><YesNoOtherField wide label="Food allergies" name="foodAllergies" values={values} set={setProfileValue} /></ProfileEditor><ProfileEditor title="Lifestyle & family"><TextField label="Family history" name="familyHistory" values={values} set={setProfileValue} /><YesNoOtherField label="Smoking status" name="smokingStatus" values={values} set={setProfileValue} /><YesNoOtherField label="Alcohol history" name="alcoholHistory" values={values} set={setProfileValue} /><YesNoOtherField label="Pregnancy status" name="pregnancyStatus" values={values} set={setProfileValue} /><YesNoOtherField label="Breastfeeding status" name="breastfeedingStatus" values={values} set={setProfileValue} /></ProfileEditor><ProfileEditor title="Safety alerts" alert><Area label="Clinical alerts" name="clinicalAlerts" values={values} set={setProfileValue} /><label className="flex items-center gap-2 rounded-control border border-danger/30 bg-danger-soft p-3 text-sm font-medium text-danger"><input type="checkbox" checked={values.criticalAlert} onChange={(event) => setValues((current) => ({ ...current, criticalAlert: event.target.checked }))} />Show critical alert throughout the patient record</label><TextField label="Reason for change" name="reasonForChange" values={values} set={setProfileValue} /></ProfileEditor></div>{mutation.isError ? <p className="mt-3 text-sm text-danger">{mutation.error.message}</p> : null}<div className="mt-5 flex justify-end"><Button disabled={mutation.isPending} onClick={() => mutation.mutate()}>{mutation.isPending ? 'Saving...' : 'Save medical profile'}</Button></div></Card>;
  return <div className="space-y-4"><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-wider text-primary">Clinical record</p><h2 className="text-xl font-semibold">Medical profile</h2><p className="text-sm text-muted-foreground">A structured view of concerns, history, medicines, allergies, and safety alerts.</p></div>{canEdit ? <Button variant="secondary" onClick={() => setEditing(true)}>Update profile</Button> : null}</div>{profile.criticalAlert || profile.clinicalAlerts ? <Card className="border-danger/30 bg-danger-soft"><div className="flex gap-3 text-danger"><ShieldAlert className="mt-0.5 size-5 shrink-0" /><div><div className="font-semibold">Clinical safety alert</div><p className="mt-1 text-sm">{profile.clinicalAlerts || 'Critical alert is enabled for this patient.'}</p></div></div></Card> : null}<div className="grid gap-4 xl:grid-cols-2"><ProfileCard icon={<HeartPulse className="size-5" />} title="Primary concerns & history" fields={[["Skin concern", profile.skinConcern], ["Hair concern", profile.hairConcern], ["Medical history", profile.medicalHistory], ["Surgical history", profile.surgicalHistory], ["Previous aesthetic procedures", profile.previousAestheticProcedures]]} /><ProfileCard icon={<ShieldAlert className="size-5" />} title="Medicines & allergies" fields={[["Current medicines", profile.currentMedications], ["Drug allergies", profile.allergyToDrugs], ["Product allergies", profile.productAllergies], ["Food allergies", profile.foodAllergies]]} /><ProfileCard title="Lifestyle & family" fields={[["Family history", profile.familyHistory], ["Smoking", profile.smokingStatus], ["Alcohol", profile.alcoholHistory]]} /><ProfileCard title="Reproductive health" fields={[["Pregnancy status", profile.pregnancyStatus], ["Breastfeeding status", profile.breastfeedingStatus], ["Menstrual history", profile.menstrualHistory]]} /></div></div>;
}
function ProfileEditor({ title, alert = false, children }: { title: string; alert?: boolean; children: React.ReactNode }) { return <section className={`space-y-3 rounded-card border p-4 ${alert ? 'border-danger/30 bg-danger-soft/40' : ''}`}><h3 className={patientSectionHeading}>{title}</h3>{children}</section>; }
function ProfileCard({ title, icon, fields }: { title: string; icon?: React.ReactNode; fields: Array<[string, string | null | undefined]> }) { return <Card><div className="flex items-center gap-2 text-primary">{icon}<h3 className={patientSectionHeading}>{title}</h3></div><dl className="mt-4 grid gap-4 sm:grid-cols-2">{fields.map(([field, value]) => <Detail key={field} title={field} value={value} />)}</dl></Card>; }

function Prescriptions({ patient, canCreate, onCreate, onRepeat }: { patient: Patient360; canCreate: boolean; onCreate: () => void; onRepeat: (prescription: ClinicalPrescription) => void }) {
  const [offsetX, setOffsetX] = useState('0');
  const [offsetY, setOffsetY] = useState('0');
  useEffect(() => { setOffsetX(localStorage.getItem('prescription-offset-x') ?? '0'); setOffsetY(localStorage.getItem('prescription-offset-y') ?? '0'); }, []);
  const params = `x=${encodeURIComponent(offsetX)}&y=${encodeURIComponent(offsetY)}`;
  const printPath = (id: string) => `/clinical/prescriptions/${id}/pdf?${params}`;
  const pdf = usePdfActions(printPath, (id) => `prescription-${id}.pdf`);
  const [preview, setPreview] = useState<ClinicalPrescription | null>(null);
  const [copied, setCopied] = useState(false);
  const copyPhone = async () => {
    await navigator.clipboard?.writeText(patient.mobile);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const entries = [
    ...(patient.prescriptions ?? []).map((record) => ({ kind: 'prescription' as const, record, date: record.prescribedAt, createdAt: record.createdAt })),
    ...(patient.sessions ?? []).filter((record) => record.prescription?.length)
      .map((record) => ({ kind: 'session' as const, record, date: record.visitDate, createdAt: record.visitDate })),
  ].sort((a, b) => +new Date(b.date) - +new Date(a.date) || +new Date(b.createdAt) - +new Date(a.createdAt) || a.record.id.localeCompare(b.record.id));
  const { visible, setPage, ...pagination } = usePagedList(entries);

  return <Card className="p-0">
    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-5">
      <div className="min-w-0">
        <h2 className="text-lg font-semibold">Prescription history</h2>
        <p className="mt-1 text-sm text-muted-foreground [overflow-wrap:anywhere]">
          {patient.fullName} · {pagination.total} {pagination.total === 1 ? 'prescription' : 'prescriptions'}{pagination.total > 1 ? ' · Newest first' : ''}
        </p>
        {pagination.total > 0 ? <p className="mt-1 text-xs text-muted-foreground">Preprinted A4 letterhead · Portrait · Actual size (100%)</p> : null}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="ghost" onClick={copyPhone}><Copy className="size-4" aria-hidden />{copied ? 'Copied' : 'Copy phone'}</Button>
        {canCreate ? <Button type="button" onClick={onCreate}><Plus className="size-4" aria-hidden />New prescription</Button> : null}
      </div>
    </div>
    {visible.length ? <ol aria-label="Prescriptions, newest first" className="divide-y divide-border border-t border-border">
      {visible.map((entry) => {
        if (entry.kind === 'session') {
          const session = entry.record;
          const medicines = (session.prescription ?? []).map((item, index) => ({
            id: String(index), name: item.medicine, directions: [item.dosage, item.frequency, item.duration].filter(Boolean).join(' · '), instructions: item.instructions,
          }));
          return <PrescriptionHistoryRow key={`session-${session.id}`}
            title={`Prescription from ${label(session.treatmentType)}`} date={session.visitDate}
            provider={session.doctorConsulted} diagnosis={session.diagnosis} medicines={medicines} />;
        }

        const prescription = entry.record;
        const consultation = prescription.consultationType || prescription.consultationSummary;
        const diagnosis = prescription.diagnoses?.join(', ') || prescription.diagnosisSummary;
        const followUp = prescription.followUpDate ? billDate.format(new Date(prescription.followUpDate)) : undefined;
        const details = [
          { title: 'Consultation', value: consultation },
          { title: 'Treatment provided', value: prescription.treatments?.join(', ') },
          { title: 'Suggested treatments', value: prescription.suggestedTreatments?.join(', ') },
          { title: 'Follow-up interval', value: prescription.followUpDays != null ? `${prescription.followUpDays} days` : undefined },
        ].filter(({ value }) => value?.trim());
        const direction = prescription.printLanguage === 'mr' ? marathiDirection : englishDirection;
        const medicines = prescription.items.map((item) => ({
          id: item.id,
          name: item.medicineName,
          directions: [item.dosage, item.route, item.frequency, item.duration].filter(Boolean).join('\n').split('\n').map(direction).join(' · '),
          instructions: item.instructions?.split('\n').map(direction).join('\n'),
        }));

        return <PrescriptionHistoryRow key={`prescription-${prescription.id}`}
          title={prescription.prescriptionNo} date={prescription.prescribedAt} provider={prescription.doctor.name}
          status={prescription.status === 'SIGNED' ? <LockedBadge /> : <StatusBadge tone="neutral">{label(prescription.status)}</StatusBadge>}
          diagnosis={diagnosis} followUp={followUp} medicines={medicines} details={details}
          printFailed={pdf.print.isError && pdf.print.variables === prescription.id}
          documentActions={<>
            <Button type="button" variant="secondary" className="border-primary/30 text-primary"
              disabled={pdf.print.isPending && pdf.print.variables !== prescription.id}
              loading={pdf.print.isPending && pdf.print.variables === prescription.id}
              onClick={() => pdf.print.mutate(prescription.id)}>
              <Printer className="size-4" aria-hidden />Print
            </Button>
            <Button type="button" variant="secondary" onClick={() => setPreview(prescription)}><Eye className="size-4" aria-hidden />Preview</Button>
          </>}
          sendActions={prescription.status === 'SIGNED' ? <DocumentSendActions sharePath={`/clinical/prescriptions/${prescription.id}/share`} document={`prescription ${prescription.prescriptionNo}`} patient={patient} /> : null}
          actions={<>
            <Button type="button" variant="secondary" disabled={pdf.download.isPending} onClick={() => pdf.download.mutate(prescription.id)}><Download className="size-4" aria-hidden />Download PDF</Button>
            {canCreate ? <Button type="button" variant="secondary" onClick={() => onRepeat(prescription)}><Copy className="size-4" aria-hidden />Repeat</Button> : null}
          </>}
        />;
      })}
    </ol> : <div className="px-4 pb-4 sm:px-5"><EmptyState title="No prescriptions issued" description="Prescriptions for this patient will appear here." /></div>}
    {pagination.totalPages > 1 ? <div className="border-t border-border px-4 py-3 sm:px-5">
      <ClientPagination {...pagination} onPageChange={setPage} className="!mt-0" />
    </div> : null}
    {preview ? <PrescriptionPreviewDialog key={preview.id} title={`Prescription ${preview.prescriptionNo}`}
      previewPath={`/clinical/prescriptions/${preview.id}/preview`} printPath={printPath(preview.id)}
      onClose={() => setPreview(null)} onPrint={() => pdf.print.mutate(preview.id)}
      printing={pdf.print.isPending} printFailed={pdf.print.isError && pdf.print.variables === preview.id} /> : null}
  </Card>;
}

function PrescriptionHistoryRow({ title, date, provider, status, diagnosis, followUp, medicines, details = [], documentActions, sendActions, actions, printFailed }: {
  title: string;
  date: string;
  provider?: string | null;
  status?: ReactNode;
  diagnosis?: string | null;
  followUp?: string;
  medicines: Array<{ id: string; name: string; directions: string; instructions?: string | null }>;
  details?: Array<{ title: string; value?: string | null }>;
  documentActions?: ReactNode;
  sendActions?: ReactNode;
  actions?: ReactNode;
  printFailed?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const detailsId = useId();
  const medicineLabel = medicines.length ? `${medicines.length} ${medicines.length === 1 ? 'medicine' : 'medicines'}` : 'Details';

  return <li className={cn('px-4 py-4 last:rounded-b-card sm:px-5', expanded && 'bg-surface-raised')}>
    <div className="grid items-start gap-x-5 gap-y-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)_auto]">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
          <h3 className="min-w-0 text-sm font-semibold tabular-nums [overflow-wrap:anywhere]">{title}</h3>
          {status}
        </div>
        <div className="mt-1.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-sm text-muted-foreground [overflow-wrap:anywhere]">
          <time dateTime={date} className="tabular-nums">{billDate.format(new Date(date))}</time>
          {provider ? <><span aria-hidden>·</span><span>{provider}</span></> : null}
        </div>
      </div>
      {diagnosis || followUp ? <dl className="min-w-0 space-y-1.5 text-sm [overflow-wrap:anywhere]">
        {diagnosis ? <div><dt className="text-xs font-medium text-muted-foreground">Diagnosis</dt><dd className="mt-0.5 leading-5 text-foreground">{diagnosis}</dd></div> : null}
        {followUp ? <div className="flex flex-wrap items-baseline gap-x-2"><dt className="text-xs font-medium text-muted-foreground">Follow-up</dt><dd className="tabular-nums">{followUp}</dd></div> : null}
      </dl> : null}
      <div className="flex flex-wrap items-center gap-2 lg:col-start-3 lg:row-start-1" role="group" aria-label={`Actions for ${title}`}>
        <Button type="button" variant="ghost" className="text-primary hover:text-primary" aria-expanded={expanded} aria-controls={detailsId}
          onClick={() => setExpanded((value) => !value)}>
          {medicineLabel}<ChevronDown className={cn('size-4 shrink-0', expanded && 'rotate-180')} aria-hidden />
        </Button>
        {documentActions}
      </div>
    </div>
    {sendActions ? <div className="mt-3 flex flex-wrap items-center gap-2 lg:justify-end" role="group" aria-label={`Send ${title}`}>{sendActions}</div> : null}
    {printFailed ? <p role="alert" className="mt-2 text-sm text-danger">Could not prepare the prescription for printing. Try again.</p> : null}
    <div id={detailsId} hidden={!expanded}>
      {expanded ? <div className="mt-4 space-y-3 rounded-control border border-border bg-surface p-3 sm:p-4">
        {actions ? <div className="flex flex-wrap gap-2 border-b border-border pb-3" role="group" aria-label="Prescription document actions">{actions}</div> : null}
        <div className={cn('grid gap-4', details.length > 0 && 'md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]')}>
          <section className="min-w-0" aria-label="Prescribed medicines">
            <h4 className="text-sm font-semibold">Medicines</h4>
            {medicines.length ? <ol className="mt-2 list-decimal divide-y divide-border pl-5 text-sm [overflow-wrap:anywhere]">
              {medicines.map((item) => <li key={item.id} className="py-2 first:pt-0 last:pb-0">
                <strong className="font-semibold">{item.name}</strong>
                {item.directions ? <p className="mt-0.5 text-muted-foreground">{item.directions}</p> : null}
                {item.instructions ? <p className="mt-0.5 whitespace-pre-line text-muted-foreground">{item.instructions}</p> : null}
              </li>)}
            </ol> : <p className="mt-1 text-sm text-muted-foreground">No medicines prescribed</p>}
          </section>
          {details.length ? <dl className="min-w-0 space-y-2 border-t border-border pt-3 text-sm [overflow-wrap:anywhere] md:border-l md:border-t-0 md:pl-4 md:pt-0">
            {details.map(({ title: name, value }) => <div key={name}>
              <dt className="text-xs font-medium text-muted-foreground">{name}</dt>
              <dd className="mt-0.5">{value}</dd>
            </div>)}
          </dl> : null}
        </div>
      </div> : null}
    </div>
  </li>;
}

function ClinicalComposer({ kind, patient, authorizedDoctors, defaultDoctorId, initialPrescription, onClose, onSaved }: { kind: 'encounter' | 'prescription'; patient: Patient360; resources: ClinicResource[]; authorizedDoctors: StaffMember[]; defaultDoctorId?: string; initialPrescription?: ClinicalPrescription; onClose: () => void; onSaved: () => void }) {
  const queryClient = useQueryClient();
  const titleId = useId();
  const catalogueSaving = useIsMutating({ mutationKey: ['prescription-catalogue'] }) > 0;
  const [printLanguage, setPrintLanguage] = useState<'en' | 'mr'>(initialPrescription?.printLanguage ?? 'en');
  const [editingDemographics, setEditingDemographics] = useState(false);
  const [age, setAge] = useState(patient.age == null ? '' : String(patient.age));
  const [sex, setSex] = useState<string>(patient.sex ?? '');
  const ageValid = age === '' || (/^\d+$/.test(age) && Number(age) >= 1 && Number(age) <= 120);
  const saveDemographics = useMutation({
    mutationFn: () => apiRequest(`/patients/${patient.id}`, { method: 'PATCH', body: JSON.stringify({ age: age ? Number(age) : null, sex: sex || null }) }),
    onSuccess: async () => { await queryClient.invalidateQueries({ queryKey: ['patient-360', patient.id] }); setEditingDemographics(false); },
  });
  const [values, setValues] = useState<Record<string, string | boolean>>(() => {
    const history = (patient.prescriptions ?? [])
      .filter((prescription) => prescription.status === 'SIGNED')
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    const height = history.find((prescription) => prescription.height != null)?.height;
    const weight = history.find((prescription) => prescription.weight != null)?.weight;
    const followUpDays = initialPrescription ? initialPrescription.followUpDays : 30;
    const customFollowUp = followUpDays != null && ![30, 40, 60, 90].includes(followUpDays);
    return {
      doctorId: defaultDoctorId ?? '',
      visitDate: nowLocal(),
      type: 'CONSULTATION',
      prescribedAt: nowLocal().slice(0, 10),
      consultationType: initialPrescription?.consultationType ?? 'Consultation',
      height: height == null ? '' : String(height),
      weight: weight == null ? '' : String(weight),
      followUpDays: customFollowUp ? 'custom' : String(followUpDays ?? ''),
      customFollowUpDays: customFollowUp ? String(followUpDays) : '',
      consultationNotes: initialPrescription?.consultationNotes ?? '',
      precautions: initialPrescription?.precautions ?? '',
    };
  });
  const [prescriptionItems, setPrescriptionItems] = useState<PrescriptionDraftItem[]>(() => initialPrescription?.items.map(({ id, medicineId, ...item }) => ({
    ...item,
    draftId: id,
    medicineId: medicineId ?? undefined,
  })) ?? []);
  const [diagnoses, setDiagnoses] = useState<string[]>(initialPrescription?.diagnoses ?? (initialPrescription?.diagnosisSummary ? [initialPrescription.diagnosisSummary] : []));
  const [treatments, setTreatments] = useState<string[]>(initialPrescription?.treatments ?? []);
  const [suggestedTreatments, setSuggestedTreatments] = useState<string[]>(initialPrescription?.suggestedTreatments ?? []);
  const [generalSuggestions, setGeneralSuggestions] = useState<string[]>(initialPrescription?.generalSuggestions ?? []);
  const [investigations, setInvestigations] = useState<string[]>(initialPrescription?.investigations ?? []);
  const set = (key: string, value: string | boolean) => setValues((current) => ({ ...current, [key]: value }));
  const mutation = useMutation({ mutationFn: async () => {
    if (kind === 'encounter') {
      await apiRequest(`/clinical/patients/${patient.id}/encounters`, { method: 'POST', body: JSON.stringify({ branchId: patient.branchId, doctorId: values.doctorId, type: values.type, visitDate: values.visitDate, chiefComplaint: values.chiefComplaint, diagnosis: values.diagnosis, assessment: values.assessment, treatmentAdvised: values.treatmentAdvised, clinicalNotes: values.clinicalNotes, status: 'DRAFT' }) });
      return null;
    }
    const followUpDays = Number(values.followUpDays === 'custom' ? values.customFollowUpDays : values.followUpDays);
    return apiRequest<{ data: ClinicalPrescription }>(`/clinical/patients/${patient.id}/prescriptions`, {
      method: 'POST',
      body: JSON.stringify({
        doctorId: values.doctorId,
        printLanguage,
        prescribedAt: values.prescribedAt,
        consultationType: values.consultationType,
        consultationSummary: values.consultationType,
        consultationNotes: values.consultationNotes,
        diagnoses,
        diagnosisSummary: diagnoses.join(', '),
        treatments,
        suggestedTreatments,
        height: values.height || undefined,
        weight: values.weight || undefined,
        generalSuggestions,
        investigations,
        precautions: values.precautions,
        followUpDays: followUpDays || undefined,
        items: prescriptionItems.map((item) => ({
          medicineId: item.medicineId,
          saveToCatalogue: item.saveToCatalogue,
          medicineName: item.medicineName,
          genericName: item.genericName ?? undefined,
          medicineType: item.medicineType || undefined,
          strength: item.strength || undefined,
          strengthUnit: item.strengthUnit || undefined,
          route: item.route || undefined,
          dosage: item.dosage,
          frequency: item.frequency,
          duration: item.duration,
          instructions: item.instructions || undefined,
        })),
      }),
    });
  }, onSuccess: (result) => {
    if (result) {
      const prescription = result.data;
      queryClient.setQueryData<{ data: Patient360 }>(['patient-360', patient.id], (cached) => cached && ({
        ...cached,
        data: { ...cached.data, prescriptions: [prescription, ...(cached.data.prescriptions ?? []).filter((entry) => entry.id !== prescription.id)] },
      }));
      void queryClient.invalidateQueries({ queryKey: ['clinical-medicines'] });
      void queryClient.invalidateQueries({ queryKey: ['medicines'] });
    }
    onSaved();
  } });
  const itemErrors = mutation.error instanceof ApiError ? (mutation.error.issues as { fieldErrors?: { items?: string[] } } | undefined)?.fieldErrors?.items : undefined;
  const saveError = mutation.isError ? (
    <p role="alert" className="rounded-control bg-danger-soft px-3 py-2 text-sm text-danger">
      {itemErrors?.join(' ') || mutation.error.message}
    </p>
  ) : null;

  if (kind === 'encounter') {
    return (
      <div role="dialog" aria-modal="true" aria-labelledby={titleId} className="fixed inset-0 z-50 overflow-y-auto bg-black/40 p-4">
        <Card className="mx-auto w-full max-w-2xl">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-primary">Clinical encounter</p>
              <h2 id={titleId} className="text-xl font-semibold">New encounter</h2>
              <p className="text-sm text-muted-foreground">{patient.fullName} · {patient.patientNo}</p>
            </div>
            <Button variant="ghost" onClick={onClose} aria-label="Close encounter form"><X className="size-4" />Close</Button>
          </div>
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <Field label="Encounter type"><Select value={String(values.type)} onChange={(event) => set('type', event.target.value)}>{['CONSULTATION', 'VIDEO_CONSULTATION', 'FOLLOW_UP_CONSULTATION', 'PROCEDURE', 'TREATMENT_SESSION', 'REVIEW', 'EMERGENCY_REVIEW', 'OTHER'].map((item) => <option key={item}>{label(item)}</option>)}</Select></Field>
            <Field label="Visit date"><Input type="datetime-local" value={String(values.visitDate)} onChange={(event) => set('visitDate', event.target.value)} /></Field>
            <TextField label="Chief complaint" name="chiefComplaint" values={values} set={set} />
            <TextField label="Diagnosis" name="diagnosis" values={values} set={set} />
            <TextField label="Assessment" name="assessment" values={values} set={set} />
            <TextField label="Treatment advised" name="treatmentAdvised" values={values} set={set} />
            <Area label="Clinical notes" name="clinicalNotes" values={values} set={set} />
          </div>
          <div className="mt-5 space-y-3">
            {saveError}
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="secondary" onClick={onClose}>Cancel</Button>
              <Button disabled={mutation.isPending} onClick={() => mutation.mutate()}>{mutation.isPending ? 'Issuing...' : 'Save'}</Button>
            </div>
          </div>
        </Card>
      </div>
    );
  }

  const customFollowUp = values.followUpDays === 'custom';
  const followUpDays = Number(customFollowUp ? values.customFollowUpDays : values.followUpDays);
  const issueHint = editingDemographics ? 'Save or cancel your patient edits first.'
    : !values.doctorId ? 'Choose a prescribing doctor to continue.'
    : catalogueSaving ? 'Saving catalogue changes…' : '';
  const close = () => { if (!mutation.isPending && !saveDemographics.isPending && !catalogueSaving) onClose(); };

  return (
    <Dialog open title={initialPrescription ? 'Repeat prescription' : 'New prescription'}
      description={`${patient.fullName} · ${patient.patientNo}`} onClose={close}
      className="w-[min(96vw,80rem)]"
      footer={
        <div className="w-full space-y-2">
          {saveError}
          <div className="flex flex-wrap items-center justify-between gap-2">
            {issueHint ? <p role="status" className="text-sm text-muted-foreground">{issueHint}</p> : null}
            <div className="ml-auto flex flex-wrap justify-end gap-2">
              <Button type="button" variant="secondary" disabled={mutation.isPending || saveDemographics.isPending || catalogueSaving} onClick={close}>Cancel</Button>
              <Button type="button" loading={mutation.isPending} disabled={Boolean(issueHint)} onClick={() => mutation.mutate()}>
                {mutation.isPending ? 'Issuing…' : 'Issue prescription'}
              </Button>
            </div>
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        <section aria-label="Patient details" className="rounded-card border border-border bg-surface-raised p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-semibold">Patient details</h3>
            {!editingDemographics ? <Button type="button" variant="ghost" onClick={() => setEditingDemographics(true)}>
              <Pencil className="size-4" aria-hidden />Edit age and sex
            </Button> : null}
          </div>
          <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-3 lg:grid-cols-4">
            <PrescriptionDetail title="Name" value={patient.fullName} />
            <PrescriptionDetail title="Age" value={patient.age} />
            <PrescriptionDetail title="Sex" value={patient.sex ? label(patient.sex) : undefined} />
            <PrescriptionDetail title="Marital status" value={patient.maritalStatus} />
          </dl>
          {editingDemographics ? (
            <div className="mt-4 space-y-3 border-t border-border pt-4">
              <div className="grid items-start gap-3 sm:grid-cols-2">
                <FormField label="Age" error={ageValid ? undefined : 'Enter an age from 1 to 120.'}>
                  <Input autoFocus type="number" min="1" max="120" step="1" value={age} onChange={(event) => setAge(event.target.value)} />
                </FormField>
                <FormField label="Sex">
                  <Select value={sex} onChange={(event) => setSex(event.target.value)}>
                    <option value="">Not recorded</option>
                    <option value="MALE">Male</option>
                    <option value="FEMALE">Female</option>
                    <option value="OTHER">Other</option>
                  </Select>
                </FormField>
              </div>
              {saveDemographics.isError ? <p role="alert" className="text-sm text-danger">{saveDemographics.error.message}</p> : null}
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="secondary" disabled={saveDemographics.isPending} onClick={() => {
                  setAge(patient.age == null ? '' : String(patient.age));
                  setSex(patient.sex ?? '');
                  saveDemographics.reset();
                  setEditingDemographics(false);
                }}>Cancel edits</Button>
                <Button type="button" disabled={!ageValid} loading={saveDemographics.isPending} onClick={() => saveDemographics.mutate()}>Save age and sex</Button>
              </div>
            </div>
          ) : null}
        </section>

        {patient.medicalProfile?.criticalAlert ? (
          <p className="flex items-start gap-2 rounded-control border border-danger/30 bg-danger-soft p-3 text-sm font-semibold text-danger" role="alert">
            <ShieldAlert className="size-4 shrink-0" aria-hidden />
            <span className="[overflow-wrap:anywhere]">Critical medical alert{patient.medicalProfile.clinicalAlerts ? ` · ${patient.medicalProfile.clinicalAlerts}` : ''}</span>
          </p>
        ) : null}
        <PrescriptionSection title="Consultation">
          <div className="grid items-start gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <FormField label="Prescribing doctor">
              <Select value={String(values.doctorId)} onChange={(event) => set('doctorId', event.target.value)} required>
                <option value="">Choose authorized doctor</option>
                {authorizedDoctors.map((doctor) => <option key={doctor.id} value={doctor.id}>{doctor.name}</option>)}
              </Select>
            </FormField>
            <FormField label="Prescription date">
              <Input type="date" value={String(values.prescribedAt)} onChange={(event) => set('prescribedAt', event.target.value)} />
            </FormField>
            <FormField label="Visit type">
              <Select value={String(values.consultationType)} onChange={(event) => set('consultationType', event.target.value)}>
                <option value="Consultation">Consultation</option>
                <option value="Video Consultation">Video consultation</option>
              </Select>
            </FormField>
            <div className="grid grid-cols-2 gap-3">
              <FormField label="Height (cm)"><Input type="number" min="1" step="0.1" value={String(values.height)} onChange={(event) => set('height', event.target.value)} /></FormField>
              <FormField label="Weight (kg)"><Input type="number" min="1" step="0.1" value={String(values.weight)} onChange={(event) => set('weight', event.target.value)} /></FormField>
            </div>
          </div>
          <PrescriptionHistory patient={patient} />
          <div className="grid items-start gap-3 sm:grid-cols-2">
            <FormField label="Consultation notes">
              <Textarea value={String(values.consultationNotes)} onChange={(event) => set('consultationNotes', event.target.value)} />
            </FormField>
            <PrescriptionOptionPicker type="DIAGNOSIS" label="Diagnosis" value={diagnoses} onChange={setDiagnoses} />
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border pt-3">
            <div className="space-y-1">
              <p className="text-sm font-medium">Print language</p>
              <SegmentedControl label="Print language" options={[{ label: 'English', value: 'en' }, { label: 'मराठी', value: 'mr' }]} value={printLanguage} onChange={setPrintLanguage} />
            </div>
            {printLanguage === 'mr' ? <p className="max-w-md text-sm text-muted-foreground">Write custom directions and notes in Marathi if you want them printed in Marathi.</p> : null}
          </div>
        </PrescriptionSection>

        <PrescriptionMedicines items={prescriptionItems} onChange={setPrescriptionItems} printLanguage={printLanguage} />

        <PrescriptionSection title="Treatment and advice">
          <div className="grid items-start gap-3 sm:grid-cols-2">
            <PrescriptionOptionPicker type="TREATMENT" branchId={patient.branchId} label="Procedure done" value={treatments} onChange={setTreatments} placeholder="Search or add a procedure" />
            <PrescriptionOptionPicker type="TREATMENT" branchId={patient.branchId} label="Suggested treatments" value={suggestedTreatments} onChange={setSuggestedTreatments} />
            <PrescriptionOptionPicker type="GENERAL_SUGGESTION" label="General suggestions" value={generalSuggestions} onChange={setGeneralSuggestions} />
            <PrescriptionOptionPicker type="INVESTIGATION" label="Investigations / Advice" value={investigations} onChange={setInvestigations} />
            <FormField label="Precautions" className="sm:col-span-2">
              <Textarea value={String(values.precautions)} onChange={(event) => set('precautions', event.target.value)} />
            </FormField>
          </div>
          <div className="grid items-start gap-3 border-t border-border pt-4 sm:grid-cols-2 lg:grid-cols-3">
            <FormField label="Follow-up">
              <Select value={String(values.followUpDays)} onChange={(event) => set('followUpDays', event.target.value)}>
                <option value="">No follow-up</option>
                <option value="30">After 30 days</option>
                <option value="40">After 40 days</option>
                <option value="60">After 60 days</option>
                <option value="90">After 90 days</option>
                <option value="custom">Custom number of days</option>
              </Select>
            </FormField>
            {customFollowUp ? <FormField label="Custom follow-up days"><Input type="number" min="1" value={String(values.customFollowUpDays ?? '')} onChange={(event) => set('customFollowUpDays', event.target.value)} /></FormField> : null}
            {followUpDays > 0 ? <p className="self-end text-sm text-muted-foreground">The follow-up will be printed and added to reminders.</p> : null}
          </div>
        </PrescriptionSection>
      </div>
    </Dialog>
  );
}

function PrescriptionSection({ title, children }: { title: string; children: ReactNode }) {
  return <section aria-label={title} className="min-w-0 space-y-4 rounded-card border border-border bg-surface p-4">
    <h3 className="text-base font-semibold">{title}</h3>
    {children}
  </section>;
}

function PrescriptionDetail({ title, value }: { title: string; value?: string | number | null }) {
  return <div className="min-w-0">
    <dt className="text-sm text-muted-foreground">{title}</dt>
    <dd className="font-medium [overflow-wrap:anywhere]">{value?.toString().trim() || 'Not recorded'}</dd>
  </div>;
}

function PrescriptionHistory({ patient }: { patient: Patient360 }) {
  const profile = patient.medicalProfile;
  const previous = patient.prescriptions?.filter((prescription) => prescription.status === 'SIGNED').sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())[0];
  const fields: Array<[string, string | null | undefined]> = [
    ['Medical history', profile?.medicalHistory], ['Current medicines', profile?.currentMedications],
    ['Drug allergies', profile?.allergyToDrugs], ['Product allergies', profile?.productAllergies], ['Food allergies', profile?.foodAllergies],
    ['Surgical history', profile?.surgicalHistory], ['Previous aesthetic procedures', profile?.previousAestheticProcedures],
    ['Skin concern', profile?.skinConcern], ['Hair concern', profile?.hairConcern], ['Family history', profile?.familyHistory],
    ['Pregnancy', profile?.pregnancyStatus], ['Breastfeeding', profile?.breastfeedingStatus], ['Menstrual history', profile?.menstrualHistory],
    ['Smoking', profile?.smokingStatus], ['Alcohol', profile?.alcoholHistory], ['Clinical alerts', profile?.clinicalAlerts],
  ];
  const recorded = fields.filter(([, value]) => value?.trim());
  const previousDetails = previous ? ([
    ['Diagnosis', previous.diagnoses?.join(', ') || previous.diagnosisSummary],
    ['Treatment provided', previous.treatments?.join(', ')],
    ['Suggested treatments', previous.suggestedTreatments?.join(', ')],
    ['Patient history notes', previous.patientHistory],
    ['Consultation notes', previous.consultationNotes],
    ['General suggestions', previous.generalSuggestions?.join(', ')],
    ['Investigations / advice', previous.investigations?.join(', ')],
    ['Instructions', previous.instructions],
    ['Precautions', previous.precautions],
    ['Follow-up', previous.followUpDays ? `After ${previous.followUpDays} days` : undefined],
  ] as Array<[string, string | null | undefined]>).filter(([, value]) => value?.trim()) : [];
  return <section className="space-y-3 rounded-card border border-border bg-surface-raised p-4" aria-label="Recorded patient history">
    <h4 className="text-sm font-semibold">Recorded patient history</h4>
    {recorded.length ? <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{recorded.map(([title, value]) => <div key={title} className="min-w-0"><dt className="text-xs font-semibold text-muted-foreground">{title}</dt><dd className="whitespace-pre-wrap break-words text-sm">{value}</dd></div>)}</dl> : <p className="text-sm text-muted-foreground">{profile ? 'No medical history has been recorded.' : 'Medical profile unavailable.'}</p>}
    <div className="space-y-3 border-t border-border pt-3">
      <h4 className="font-semibold">Latest prescription</h4>
      {previous ? <>
        <p className="text-sm text-muted-foreground">{new Date(previous.prescribedAt).toLocaleDateString('en-IN', { dateStyle: 'medium', timeZone: 'Asia/Kolkata' })} · {previous.prescriptionNo} · {previous.doctor.name}</p>
        {previousDetails.length ? <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{previousDetails.map(([title, value]) => <div key={title} className="min-w-0"><dt className="text-xs font-semibold text-muted-foreground">{title}</dt><dd className="whitespace-pre-wrap break-words text-sm">{value}</dd></div>)}</dl> : null}
        {previous.items.length ? <div><p className="text-xs font-semibold text-muted-foreground">Medicines</p><ul className="mt-1 space-y-2">{previous.items.map((item) => <li key={item.id} className="text-sm [overflow-wrap:anywhere]"><span className="font-semibold">{item.medicineName}</span>{[item.dosage, item.route, item.frequency, item.duration, item.instructions].filter(Boolean).length ? <div>{[item.dosage, item.route, item.frequency, item.duration, item.instructions].filter(Boolean).join(' · ').replace(/\n/g, ' · ')}</div> : null}</li>)}</ul></div> : null}
      </> : <p className="text-sm text-muted-foreground">No previous issued prescription.</p>}
    </div>
  </section>;
}

function Field({ label: title, children }: { label: string; children: React.ReactNode }) { return <label className="grid gap-1 text-sm"><span className="font-semibold text-foreground">{title}</span>{children}</label>; }
function TextField({ label: title, name, values, set, type = 'text' }: { label: string; name: string; values: Record<string, string | boolean>; set: (name: string, value: string) => void; type?: string }) { return <Field label={title}><Input type={type} value={String(values[name] ?? '')} onChange={(event) => set(name, event.target.value)} /></Field>; }
function Area({ label: title, name, values, set }: { label: string; name: string; values: Record<string, string | boolean>; set: (name: string, value: string) => void }) { return <label className="grid gap-1 text-sm sm:col-span-2"><span className="font-medium">{title}</span><textarea className="min-h-24 rounded-control border border-border bg-surface px-3 py-2" value={String(values[name] ?? '')} onChange={(event) => set(name, event.target.value)} /></label>; }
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
