'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  Clock,
  Plus,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useForm, type Resolver } from 'react-hook-form';
import { z } from 'zod';
import { DeleteRecordButton } from '@/components/ui/record-actions';
import { StatusBadge } from '@/components/ui/status-badge';
import { consultationVisitTypes, visitTypeLabel } from '@/lib/appointment-visit';
import {
  CLINIC_TIME_ZONE,
  calendarDateKey,
  clinicDateKey,
  clinicDateRange,
  clinicDateTime,
  clinicDateTimeInput,
  clinicHour,
  formatClinicTime as formatTime,
} from '@/lib/clinic-time';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/ui/page-header';
import { Card } from '@/components/ui/card';
import { DetailField } from '@/components/ui/detail-field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { PageSkeleton } from '@/components/ui/skeleton';
import { ApiError, apiRequest } from '@/services/api';
import { useSessionStore } from '@/store/session-store';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import type { Appointment, ClinicService } from '@/types/appointment';
import type { Branch } from '@/types/branch';
import type { AppointmentStatus } from '@/types/appointment';
import type { Lead } from '@/types/lead';
import { Patient360View } from '@/modules/patients/patient-360-view';
import { resolveAppointmentPatientId } from './appointment-patient';

type PackageMaster = {
  id: string;
  branchId?: string | null;
  name: string;
  description?: string | null;
  includedServices: string[];
  totalSessions: number;
  validityDays: number;
  price: string;
  taxPercent: string;
  active: boolean;
};

const appointmentStatuses: Array<{ label: string; value: AppointmentStatus }> = [
  { label: 'Requested', value: 'REQUESTED' },
  { label: 'Slot proposed', value: 'SLOT_PROPOSED' },
  { label: 'Scheduled', value: 'SCHEDULED' },
  { label: 'Confirmation pending', value: 'CONFIRMATION_PENDING' },
  { label: 'Confirmed', value: 'CONFIRMED' },
  { label: 'Arrived', value: 'CHECKED_IN' },
  { label: 'Checked in', value: 'WAITING' },
  { label: 'In consultation', value: 'IN_CONSULTATION' },
  { label: 'Treatment in progress', value: 'TREATMENT_IN_PROGRESS' },
  { label: 'Billing pending', value: 'BILLING_PENDING' },
  { label: 'Completed', value: 'COMPLETED' },
  { label: 'Rescheduled', value: 'RESCHEDULED' },
  { label: 'No show', value: 'NO_SHOW' },
  { label: 'Cancelled', value: 'CANCELLED' },
];

const sourceOptions = [
  { label: 'Phone call', value: 'PHONE_CALL' },
  { label: 'Website', value: 'WEBSITE' },
  { label: 'Walk-in', value: 'WALK_IN' },
];

const visitPurposeOptions = [
  { label: 'Consultation', value: 'CONSULTATION' },
  { label: 'Treatment room', value: 'TREATMENT_ROOM' },
] as const;

const bookingPlanOptions = [
  { label: 'Consultation / checkup only', value: 'CONSULTATION' },
  { label: 'Single treatment session', value: 'SINGLE_TREATMENT' },
  { label: 'Treatment package', value: 'PACKAGE' },
] as const;

const STANDARD_CONSULTATION_MINUTES = 30;
const STANDARD_CONSULTATION_BUFFER_MINUTES = 10;

function moneyNumber(value: string | number | null | undefined) {
  if (value === null || value === undefined) return 0;
  const parsed = typeof value === 'number' ? value : Number(value.replace(/[^\d.-]/g, ''));
  return Number.isFinite(parsed) ? parsed : 0;
}

function normalizedName(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function packageMatchesService(packageMaster: PackageMaster, serviceName: string) {
  const normalizedService = normalizedName(serviceName);
  return packageMaster.includedServices.some((includedService) => {
    const normalizedIncluded = normalizedName(includedService);
    return normalizedService.includes(normalizedIncluded) || normalizedIncluded.includes(normalizedService);
  });
}

function formatCurrency(value: number) {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(value);
}

function optionLabel<T extends string>(options: ReadonlyArray<{ label: string; value: T }>, value?: T | null) {
  return options.find((item) => item.value === value)?.label ?? value?.replaceAll('_', ' ').toLowerCase() ?? '-';
}

function appointmentSourceFromLead(source: Lead['source']) {
  if (source === 'WEBSITE' || source === 'WALK_IN' || source === 'PHONE_CALL') return source;
  return 'PHONE_CALL';
}

function appointmentProblem(error: unknown, action: 'book' | 'update' = 'book') {
  if (!error) return null;
  const message = error instanceof Error ? error.message : `Appointment could not be ${action === 'update' ? 'updated' : 'booked'}.`;
  const status = error instanceof ApiError ? error.status : undefined;
  const lower = message.toLowerCase();

  if (lower.includes('not available for this interval')) {
    return {
      title: 'Selected slot is not available',
      reason: 'The selected staff member or resource is booked, blocked, or outside working hours.',
      guidance: 'Try a different time or check availability in Schedules & Rooms.',
      kind: 'availability' as const,
    };
  }

  if (lower.includes('branch')) {
    return {
      title: 'Branch needs attention',
      reason: 'This appointment cannot be saved with the selected branch.',
      guidance: 'Select the correct branch and then book the appointment again.',
      kind: 'branch' as const,
    };
  }

  if (lower.includes('service')) {
    return {
      title: 'Treatment service is not available',
      reason: 'The selected treatment service could not be found for this branch.',
      guidance: 'Choose another treatment service or switch to consultation.',
      kind: 'service' as const,
    };
  }

  if (status === 400 || lower.includes('required')) {
    return {
      title: 'Some appointment details are missing',
      reason: message,
      guidance: 'Check name, mobile, branch, date/time, and room selection before saving.',
      kind: 'validation' as const,
    };
  }

  return {
    title: action === 'update' ? 'Appointment could not be updated' : 'Appointment could not be booked',
    reason: message,
    guidance: 'Please review the appointment details and try again.',
    kind: 'unknown' as const,
  };
}

type AppointmentWorkflowAction = 'ARRIVED' | 'NOT_ARRIVED' | 'CANCELLED' | 'CHECK_IN' | 'COMPLETE';

function appointmentActionPayload(action: AppointmentWorkflowAction) {
  if (action === 'COMPLETE') return { status: 'COMPLETED' as AppointmentStatus };
  if (action === 'ARRIVED') return { status: 'CHECKED_IN' as AppointmentStatus };
  if (action === 'CHECK_IN') return { status: 'WAITING' as AppointmentStatus };
  if (action === 'NOT_ARRIVED') return { status: 'NO_SHOW' as AppointmentStatus, noShowReason: 'Marked not arrived from the appointment list' };
  return { status: 'CANCELLED' as AppointmentStatus, cancellationReason: 'Cancelled from the appointment list' };
}

const appointmentSchema = z
  .object({
    name: z.string().min(2, 'Name is required'),
    leadId: z.string().optional(),
    mobile: z.string().min(8, 'Mobile number is required'),
    address: z.string().optional(),
    source: z.string().min(1, 'Source is required'),
    branchId: z.string().min(1, 'Branch is required'),
    appointmentAt: z.string().min(1, 'Appointment time is required'),
    appointmentType: z.enum(['CLINIC_VISIT', 'VIDEO_CONSULTATION', 'TREATMENT', 'FOLLOW_UP']),
    resourceType: z.enum(['CONSULTATION', 'TREATMENT_ROOM']),
    roomNumber: z.coerce.number().int().min(1).max(4).optional(),
    notes: z.string().optional(),
    customTreatmentName: z.string().optional(),
    serviceId: z.string().optional(),
    durationMinutes: z.coerce.number().int().min(5).max(480).optional(),
    bufferMinutes: z.coerce.number().int().min(0).max(120).optional(),
    doctorId: z.string().optional(),
    resourceId: z.string().optional(),
    equipmentId: z.string().optional(),
    bookingPlan: z.enum(['CONSULTATION', 'SINGLE_TREATMENT', 'PACKAGE']).default('CONSULTATION'),
    packageMasterId: z.string().optional(),
    paymentStatus: z.enum(['NOT_PAID', 'PAID']).default('NOT_PAID'),
    paymentMode: z.enum(['CASH', 'UPI', 'CARD', 'BANK_TRANSFER', 'OTHER']).optional(),
  })
  .refine((value) => value.resourceType !== 'TREATMENT_ROOM' || Boolean(value.roomNumber), {
    message: 'Select a treatment room',
    path: ['roomNumber'],
  });

type AppointmentFormValues = z.infer<typeof appointmentSchema>;

function formatDate(value: string) {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'UTC',
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(new Date(value));
}

function monthKey(date: Date) {
  return `${date.getUTCFullYear()}-${date.getUTCMonth()}`;
}

function monthRange(monthDate: Date) {
  return {
    start: new Date(Date.UTC(monthDate.getUTCFullYear(), monthDate.getUTCMonth(), 1)),
    end: new Date(Date.UTC(monthDate.getUTCFullYear(), monthDate.getUTCMonth() + 1, 0)),
  };
}

function weekRange(date: Date) {
  const start = new Date(date);
  start.setUTCDate(start.getUTCDate() - start.getUTCDay());
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 6);
  return { start, end };
}

function addMinutes(value: Date, minutes: number) {
  return new Date(value.getTime() + minutes * 60_000);
}

function buildMonthDays(monthDate: Date) {
  const first = new Date(Date.UTC(monthDate.getUTCFullYear(), monthDate.getUTCMonth(), 1));
  const start = new Date(first);
  start.setUTCDate(first.getUTCDate() - first.getUTCDay());
  const daysInMonth = new Date(Date.UTC(monthDate.getUTCFullYear(), monthDate.getUTCMonth() + 1, 0)).getUTCDate();
  const cells = Math.ceil((first.getUTCDay() + daysInMonth) / 7) * 7;
  return Array.from({ length: cells }, (_, index) => {
    const day = new Date(start);
    day.setUTCDate(start.getUTCDate() + index);
    return day;
  });
}

function statusClass(appointment: Appointment) {
  if (appointment.status === 'CHECKED_IN' || appointment.status === 'COMPLETED') return 'bg-success-soft text-success';
  if (appointment.status === 'NO_SHOW' || appointment.status === 'CANCELLED') return 'bg-danger-soft text-danger';
  if (appointment.status === 'RESCHEDULED') return 'bg-warning-soft text-warning';
  if (appointment.status === 'WAITING' || appointment.status === 'IN_CONSULTATION') return 'bg-event-cyan text-foreground';
  if (appointment.appointmentType === 'VIDEO_CONSULTATION') return 'bg-event-violet text-foreground';
  return 'bg-primary-soft text-primary';
}

function calendarCardClass(appointment: Appointment) {
  if (appointment.status === 'CANCELLED' || appointment.status === 'NO_SHOW') return 'border-danger/30 border-l-danger bg-danger-soft';
  if (appointment.status === 'COMPLETED' || appointment.status === 'CHECKED_IN') return 'border-border border-l-chart-3 bg-event-green';
  if (appointment.status === 'RESCHEDULED') return 'border-warning/30 border-l-warning bg-warning-soft';
  if (appointment.status === 'WAITING' || appointment.status === 'IN_CONSULTATION') return 'border-border border-l-chart-2 bg-event-cyan';
  if (appointment.appointmentType === 'VIDEO_CONSULTATION') return 'border-border border-l-chart-4 bg-event-violet';
  return 'border-border border-l-chart-1 bg-primary-soft';
}

function MiniAppointmentCalendar({ date, onNavigate, onSelect }: { date: Date; onNavigate: (direction: -1 | 1) => void; onSelect: (day: Date) => void }) {
  const today = clinicDateKey();
  const selected = calendarDateKey(date);
  return <div aria-label="Appointment date picker">
    <div className="mb-3 flex items-center justify-between gap-2">
      <button type="button" aria-label="Previous month" onClick={() => onNavigate(-1)} className="grid size-8 place-items-center rounded-control border border-border bg-surface hover:bg-muted"><ChevronLeft className="size-4" /></button>
      <strong className="text-xs font-semibold">{new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(date)}</strong>
      <button type="button" aria-label="Next month" onClick={() => onNavigate(1)} className="grid size-8 place-items-center rounded-control border border-border bg-surface hover:bg-muted"><ChevronRight className="size-4" /></button>
    </div>
    <div className="grid grid-cols-7 gap-y-1 text-center">
      {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((day) => <span key={day} className="py-1 text-[10px] font-semibold uppercase text-muted-foreground">{day}</span>)}
      {buildMonthDays(date).map((day) => {
        const key = calendarDateKey(day);
        const outside = day.getUTCMonth() !== date.getUTCMonth();
        return <button key={key} type="button" aria-label={formatDate(key)} aria-pressed={key === selected} onClick={() => onSelect(day)} className={`mx-auto grid size-7 place-items-center rounded-full text-xs tabular-nums transition-colors ${key === selected ? 'bg-primary text-white' : key === today ? 'bg-event-blue font-semibold text-foreground' : outside ? 'text-muted-foreground/50 hover:bg-muted' : 'text-foreground hover:bg-primary-soft'}`}>{day.getUTCDate()}</button>;
      })}
    </div>
  </div>;
}

function AppointmentCalendarCard({ appointment, onSelect, compact = false, hideTime = false, hideStatus = false }: { appointment: Appointment; onSelect: (appointment: Appointment) => void; compact?: boolean; hideTime?: boolean; hideStatus?: boolean }) {
  const type = visitTypeLabel(appointment);
  const customTreatment = appointment.notes?.split('\n').find((line) => line.startsWith('Treatment:'))?.replace(/^Treatment:\s*/, '');
  const service = appointment.service?.name ?? customTreatment;
  const isTreatmentRoom = appointment.resourceType === 'TREATMENT_ROOM';
  return <button type="button" title={`${appointment.lead?.name ?? 'Patient'} · ${type}${service ? ` · ${service}` : ''}${isTreatmentRoom ? '' : ` · ${formatTime(appointment.appointmentAt)}`} · ${optionLabel(appointmentStatuses, appointment.status)}`} onClick={() => onSelect(appointment)} className={`flex w-full min-w-0 flex-col gap-2 rounded-control border border-l-4 p-3 text-left transition hover:brightness-[0.98] ${calendarCardClass(appointment)}`}>
    <span className="flex flex-wrap items-center justify-between gap-1.5"><span className="rounded-control bg-surface/85 px-2 py-0.5 text-[11px] font-semibold text-foreground">{type}</span>{!hideTime && !isTreatmentRoom ? <span className="text-[11px] font-semibold tabular-nums text-foreground">{formatTime(appointment.appointmentAt)}</span> : null}</span>
    <span className="min-w-0 break-words text-sm font-semibold leading-snug text-foreground">{appointment.lead?.name ?? 'Patient'}</span>
    {!compact ? <span className="min-w-0 break-words text-xs leading-snug text-muted-foreground">{service ?? (isTreatmentRoom ? 'Treatment' : '')}{!isTreatmentRoom ? ` · ${appointment.durationMinutes} min` : ''}</span> : null}
    {!hideStatus ? <span className="min-w-0 break-words text-xs leading-snug text-muted-foreground">{optionLabel(appointmentStatuses, appointment.status)}{appointment.doctor?.name && !compact ? ` · ${appointment.doctor.name}` : ''}</span> : null}
  </button>;
}

function AppointmentRoomsBoard({ appointments, roomAppointments, onSelect }: {
  appointments: Appointment[];
  roomAppointments: Appointment[];
  onSelect: (appointment: Appointment) => void;
}) {
  const columns = [
    { label: 'Appointments', items: appointments },
    ...[1, 2, 3, 4].map((roomNumber) => ({ label: `Room ${roomNumber}`, items: roomAppointments.filter((appointment) => appointment.roomNumber === roomNumber) })),
  ];
  const allBookings = columns.flatMap((column) => column.items);
  const times = [...new Set(allBookings.map((appointment) => new Date(appointment.appointmentAt).getTime()))].sort((first, second) => first - second);
  return <div className="max-h-[75vh] overflow-auto" aria-label="Appointment and consultation room schedule">
    <div className="flex items-center justify-between border-b border-border bg-surface-raised px-5 py-3 sm:px-6">
      <div><h3 className="text-sm font-semibold text-foreground">Appointment room board</h3><p className="text-xs text-muted-foreground">Consultations, video visits, and treatment-room bookings for the selected day</p></div>
      <span className="rounded-control bg-primary-soft px-3 py-1 text-xs font-semibold text-primary">{appointments.length + roomAppointments.length} bookings</span>
    </div>
    <div className="overflow-x-auto bg-surface-raised p-4 sm:p-5">
      <div className="min-w-[1180px] overflow-hidden rounded-card border border-border bg-surface shadow-card">
        <div className="grid grid-cols-[88px_repeat(5,minmax(180px,1fr))] border-b border-border bg-surface-raised">
          <div className="flex items-center justify-center border-r border-border px-2 py-3 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Time</div>
          {columns.map((column) => <div key={column.label} className="flex items-center justify-between gap-2 border-r border-border px-3 py-3 last:border-r-0"><h4 className="text-sm font-semibold text-foreground">{column.label}</h4><span className="rounded-full bg-muted px-2.5 py-1 text-xs font-semibold text-muted-foreground">{column.items.length}</span></div>)}
        </div>
        {times.length ? times.map((time) => <div key={time} className="grid min-h-32 grid-cols-[88px_repeat(5,minmax(180px,1fr))] border-b border-border last:border-b-0">
          <div className="border-r border-border bg-surface-raised px-2 py-3 text-center text-xs font-semibold tabular-nums text-muted-foreground">{formatTime(new Date(time).toISOString())}</div>
          {columns.map((column) => {
            const items = column.items.filter((appointment) => new Date(appointment.appointmentAt).getTime() === time);
            return <div key={`${column.label}-${time}`} className="space-y-2 border-r border-border p-2 last:border-r-0">
              {items.map((appointment) => <AppointmentCalendarCard key={appointment.id} appointment={appointment} onSelect={onSelect} compact={column.label === 'Appointments'} hideTime hideStatus={column.label !== 'Appointments'} />)}
            </div>;
          })}
        </div>) : <div className="grid min-h-56 place-items-center px-4 text-sm text-muted-foreground">No bookings in this range.</div>}
      </div>
    </div>
  </div>;
}

function AppointmentList({ appointments, onSelect, onEdit, onAction, pendingId }: {
  appointments: Appointment[];
  pendingId?: string;
  onSelect: (appointment: Appointment) => void;
  onEdit: (appointment: Appointment) => void;
  onAction: (appointment: Appointment, action: AppointmentWorkflowAction) => void;
}) {
  const days = Object.entries(appointments.reduce<Record<string, Appointment[]>>((groups, appointment) => {
    const key = clinicDateKey(appointment.appointmentAt);
    groups[key] = [...(groups[key] ?? []), appointment];
    return groups;
  }, {})).sort(([first], [second]) => first.localeCompare(second));
  return <div className="space-y-5 px-4 py-5 sm:px-6" aria-label="Appointment list">
    {days.map(([date, dayAppointments]) => <section key={date} aria-label={`${formatDate(date)} appointments`}>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 px-1"><h3 className="text-sm font-semibold text-foreground">{formatDate(date)}</h3><span className="text-xs tabular-nums text-muted-foreground">{dayAppointments.length} appointment{dayAppointments.length === 1 ? '' : 's'}</span></div>
      <div className="overflow-hidden rounded-card border border-border bg-surface">
        {dayAppointments.map((appointment, index) => <div key={appointment.id} className={`grid gap-3 p-4 transition-colors hover:bg-surface-raised lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center ${index > 0 ? 'border-t border-border' : ''}`}>
          <button type="button" className="flex min-w-0 items-start gap-3 rounded-control text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary" onClick={() => onSelect(appointment)} aria-label={`View appointment for ${appointment.lead?.name ?? 'Patient'}`}>
            <span className="flex min-w-[88px] shrink-0 items-center justify-center gap-1.5 rounded-control bg-event-blue px-2.5 py-2 text-xs font-semibold tabular-nums text-foreground"><Clock className="size-3.5 shrink-0 text-primary" aria-hidden />{formatTime(appointment.appointmentAt)}</span>
            <span className="min-w-0">
              <span className="block break-words text-[15px] font-semibold leading-5 text-foreground">{appointment.lead?.name ?? 'Patient'}</span>
              <span className="mt-1 block break-words text-xs leading-5 text-foreground">{visitTypeLabel(appointment)}{appointment.service?.name ? ` · ${appointment.service.name}` : ''}{appointment.resourceType === 'TREATMENT_ROOM' ? '' : ` · ${appointment.durationMinutes} min`}</span>
              <span className="mt-1 flex flex-wrap gap-x-2 gap-y-0.5 text-xs leading-5 text-muted-foreground">
                {appointment.lead?.mobile ? <span>{appointment.lead.mobile}</span> : null}
                {appointment.branch?.name ? <span>{appointment.branch.name}</span> : null}
                {appointment.doctor?.name ? <span>{appointment.doctor.name}</span> : null}
              </span>
              {appointment.notes ? <span className="mt-1 block break-words text-xs leading-5 text-muted-foreground">{appointment.notes}</span> : null}
            </span>
          </button>
          <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3 lg:justify-end lg:border-t-0 lg:pt-0">
            <AppointmentWorkflowActions appointment={appointment} onReschedule={() => onEdit(appointment)} onAction={(action) => onAction(appointment, action)} showActionDropdown={false} pending={pendingId === appointment.id} />
            <DeleteRecordButton kind="appointment" id={appointment.id} what="appointment" name={`${appointment.lead?.name ?? 'Patient'} · ${formatDate(date)} ${formatTime(appointment.appointmentAt)}`} />
          </div>
        </div>)}
      </div>
    </section>)}
    {!days.length ? <div className="rounded-card border border-dashed border-border bg-surface-raised px-4 py-12 text-center text-sm text-muted-foreground">No appointments found in this range.</div> : null}
  </div>;
}

function AppointmentWorkflowActions({ appointment, onReschedule, onAction, showActionDropdown = true, pending = false }: { appointment: Appointment; onReschedule: () => void; onAction: (action: AppointmentWorkflowAction) => void; showActionDropdown?: boolean; pending?: boolean }) {
  const { session } = useSessionStore();
  const isReceptionist = session?.user.role === 'RECEPTIONIST';
  const canReschedule = (isReceptionist || session?.user.role === 'ADMIN') && ['SCHEDULED', 'CONFIRMATION_PENDING', 'CONFIRMED', 'RESCHEDULED'].includes(appointment.status);
  const finished = ['CHECKED_IN', 'WAITING', 'IN_CONSULTATION', 'COMPLETED', 'NO_SHOW', 'CANCELLED'].includes(appointment.status);
  const canRecordArrival = isReceptionist && ['SCHEDULED', 'CONFIRMATION_PENDING', 'CONFIRMED'].includes(appointment.status);
  return <div className="flex flex-wrap gap-2" onClick={(event) => event.stopPropagation()}>
    {canReschedule ? <Button type="button" variant="secondary" onClick={onReschedule}><RotateCcw className="size-4" />Reschedule</Button> : null}
    {canRecordArrival && showActionDropdown ? <Select aria-label="Appointment action" value="" onChange={(event) => { if (event.target.value) onAction(event.target.value as 'ARRIVED' | 'NOT_ARRIVED' | 'CANCELLED'); }}><option value="">Action</option><option value="ARRIVED">Arrived</option><option value="NOT_ARRIVED">Not arrived</option><option value="CANCELLED">Cancelled</option></Select> : <StatusBadge tone={['CHECKED_IN', 'COMPLETED'].includes(appointment.status) ? 'success' : ['NO_SHOW', 'CANCELLED'].includes(appointment.status) ? 'danger' : ['WAITING', 'IN_CONSULTATION'].includes(appointment.status) ? 'info' : 'neutral'} className="capitalize">{(appointment.status === 'CHECKED_IN' ? 'ARRIVED' : !showActionDropdown || finished ? appointment.status.replaceAll('_', ' ') : 'PENDING').toLowerCase()}</StatusBadge>}
    {isReceptionist && appointment.status === 'CHECKED_IN' ? <Button type="button" onClick={() => onAction('CHECK_IN')}>Check in</Button> : null}
    {!showActionDropdown && (session?.user.role === 'ADMIN' || isReceptionist) && ['WAITING', 'IN_CONSULTATION', 'TREATMENT_IN_PROGRESS', 'BILLING_PENDING'].includes(appointment.status) ? <Button type="button" variant="secondary" disabled={pending} onClick={() => onAction('COMPLETE')} aria-label={`Mark ${appointment.lead?.name ?? 'patient'} appointment complete`}>{pending ? 'Saving…' : 'Mark complete'}</Button> : null}
  </div>;
}

export function AppointmentsView() {
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const { session, selectedBranchId, setSelectedBranchId } = useSessionStore();
  const isAdmin = session?.user.role === 'ADMIN';
  const isReceptionist = session?.user.role === 'RECEPTIONIST';
  const canBookAppointment = isAdmin || isReceptionist;
  const [calendarDate, setCalendarDate] = useState(() => new Date(clinicDateKey()));
  const [calendarView, setCalendarView] = useState<'today' | 'week' | 'month' | 'custom'>('today');
  const [selectedDate, setSelectedDate] = useState(clinicDateKey);
  const [showDateAppointments, setShowDateAppointments] = useState(false);
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search.trim(), 250);
  const [visitTypeFilter, setVisitTypeFilter] = useState('');
  const [editingAppointment, setEditingAppointment] = useState<Appointment | null>(null);
  const [selectedAppointment, setSelectedAppointment] = useState<Appointment | null>(null);
  const [selectedPatientId, setSelectedPatientId] = useState<string | null>(null);
  const [showAppointmentForm, setShowAppointmentForm] = useState(false);
  const [viewMode, setViewMode] = useState<'rooms' | 'calendar' | 'list'>('rooms');
  const [customFrom, setCustomFrom] = useState(clinicDateKey);
  const [customTo, setCustomTo] = useState(clinicDateKey);

  const openAppointment = (appointment: Appointment) => {
    setSelectedAppointment(appointment);
  };

  useEffect(() => {
    if (!selectedPatientId && !showDateAppointments) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [selectedPatientId, showDateAppointments]);

  const branchesQuery = useQuery({
    queryKey: ['branches'],
    queryFn: () => apiRequest<{ data: Branch[] }>('/branches'),
  });

  const branches = branchesQuery.data?.data ?? [];
  const activeBranchId = isAdmin
    ? (selectedBranchId ?? '')
    : selectedBranchId || branches[0]?.id || '';
  useEffect(() => {
    if (!branches.length) return;
    if (isAdmin && selectedBranchId === null) {
      setSelectedBranchId('');
      return;
    }
    if (
      !isAdmin &&
      (!selectedBranchId || !branches.some((branch) => branch.id === selectedBranchId))
    ) {
      setSelectedBranchId(branches[0].id);
    }
  }, [branches, isAdmin, selectedBranchId, setSelectedBranchId]);

  const range = useMemo(() => {
    if (calendarView === 'today') return { start: calendarDate, end: calendarDate };
    if (calendarView === 'week') return weekRange(calendarDate);
    if (calendarView === 'custom') return {
      start: new Date(customFrom),
      end: new Date(customTo),
    };
    return monthRange(calendarDate);
  }, [calendarDate, calendarView, customFrom, customTo]);
  const activeRange = range;
  const appointmentQueryString = useMemo(() => {
    const params = new URLSearchParams();
    if (!isAdmin || activeBranchId) params.set('branchId', activeBranchId);
    if (debouncedSearch) params.set('search', debouncedSearch);
    const { start, end } = clinicDateRange(calendarDateKey(activeRange.start), calendarDateKey(activeRange.end));
    params.set('dateFrom', start.toISOString());
    params.set('dateTo', end.toISOString());
    // The calendar needs the complete visible date range in one response.
    params.set('pageSize', '500');
    return params.toString();
  }, [activeBranchId, activeRange.end, activeRange.start, debouncedSearch, isAdmin]);

  const appointmentsQuery = useQuery({
    queryKey: ['appointments', appointmentQueryString],
    queryFn: async ({ signal }) => {
      type AppointmentPage = { data: Appointment[]; meta: { totalPages: number } };
      const first = await apiRequest<AppointmentPage>(`/appointments?${appointmentQueryString}`, { signal });
      const data = [...first.data];
      for (let page = 2; page <= first.meta.totalPages; page++) {
        const next = await apiRequest<AppointmentPage>(`/appointments?${appointmentQueryString}&page=${page}`, { signal });
        data.push(...next.data);
      }
      return { data };
    },
    placeholderData: keepPreviousData,
    enabled: Boolean(isAdmin || activeBranchId),
  });
  const appointmentsUpdating = search.trim() !== debouncedSearch || appointmentsQuery.isFetching;

  const allAppointments = useMemo(
    () => [...(appointmentsQuery.data?.data ?? [])].sort(
        (first, second) =>
          new Date(first.appointmentAt).getTime() - new Date(second.appointmentAt).getTime(),
      ),
    [appointmentsQuery.data],
  );
  const appointments = useMemo(
    () => allAppointments.filter((appointment) => appointment.resourceType === 'CONSULTATION'
        && (!visitTypeFilter || appointment.appointmentType === visitTypeFilter)),
    [allAppointments, visitTypeFilter],
  );
  const roomAppointments = useMemo(
    () => allAppointments.filter((appointment) => appointment.resourceType === 'TREATMENT_ROOM'
      && (!visitTypeFilter || appointment.appointmentType === visitTypeFilter)),
    [allAppointments, visitTypeFilter],
  );

  const monthDays = useMemo(() => buildMonthDays(calendarDate), [calendarDate]);
  const weekDays = useMemo(() => Array.from({ length: 7 }, (_, index) => {
    const day = new Date(range.start);
    day.setUTCDate(day.getUTCDate() + index);
    return day;
  }), [range.start]);
  const appointmentHours = appointments.map((appointment) => clinicHour(appointment.appointmentAt));
  const firstCalendarHour = Math.min(8, ...appointmentHours);
  const lastCalendarHour = Math.max(18, ...appointmentHours);
  const calendarHours = Array.from({ length: lastCalendarHour - firstCalendarHour + 1 }, (_, index) => firstCalendarHour + index);
  const moveCalendar = (direction: -1 | 1) => {
    const next = new Date(calendarDate);
    if (calendarView === 'today') next.setUTCDate(next.getUTCDate() + direction);
    else if (calendarView === 'week') next.setUTCDate(next.getUTCDate() + direction * 7);
    else if (calendarView === 'month') next.setUTCMonth(next.getUTCMonth() + direction);
    setCalendarDate(next);
    setSelectedDate(calendarDateKey(next));
  };
  const appointmentsByDate = useMemo(() => {
    return appointments.reduce<Record<string, Appointment[]>>((groups, appointment) => {
      const key = clinicDateKey(appointment.appointmentAt);
      groups[key] = [...(groups[key] ?? []), appointment];
      return groups;
    }, {});
  }, [appointments]);

  const selectedDayAppointments = appointmentsByDate[selectedDate] ?? [];
  const selectedDateLabel = formatDate(selectedDate);

  const form = useForm<AppointmentFormValues>({
    resolver: zodResolver(appointmentSchema) as Resolver<AppointmentFormValues>,
    defaultValues: {
      name: '',
      leadId: '',
      mobile: '',
      address: '',
      source: '',
      branchId: activeBranchId,
      appointmentAt: '',
      appointmentType: 'CLINIC_VISIT',
      resourceType: 'CONSULTATION',
      roomNumber: undefined,
      notes: '',
      customTreatmentName: '',
      serviceId: '',
      durationMinutes: STANDARD_CONSULTATION_MINUTES,
      bufferMinutes: STANDARD_CONSULTATION_BUFFER_MINUTES,
      doctorId: '',
      resourceId: '',
      equipmentId: '',
      bookingPlan: 'CONSULTATION',
      packageMasterId: '',
      paymentStatus: 'NOT_PAID',
      paymentMode: undefined,
    },
  });
  const formBranchId = form.watch('branchId');
  const formAppointmentType = form.watch('appointmentType');
  const formResourceType = form.watch('resourceType');
  const formServiceId = form.watch('serviceId');
  const formPackageMasterId = form.watch('packageMasterId');
  const formBookingPlan = form.watch('bookingPlan');
  const formLeadId = form.watch('leadId');
  const formPatientName = form.watch('name');
  const customTreatmentName = form.watch('customTreatmentName');
  const [treatmentSearch, setTreatmentSearch] = useState('');
  const selectedRoomNumber = form.watch('roomNumber');
  const formDataBranchId = formBranchId || activeBranchId;

  const servicesQuery = useQuery({
    queryKey: ['appointment-services', formDataBranchId],
    queryFn: () =>
      apiRequest<{ data: ClinicService[] }>(
        `/front-desk/services${formDataBranchId ? `?branchId=${formDataBranchId}` : ''}`,
      ),
    enabled: Boolean(formDataBranchId),
  });
  const packageMastersQuery = useQuery({
    queryKey: ['appointment-package-masters', formDataBranchId],
    queryFn: () =>
      apiRequest<{ data: PackageMaster[] }>(
        `/billing/package-masters${formDataBranchId ? `?branchId=${formDataBranchId}` : ''}`,
      ),
    // Package prices are financial data: only administrators may load them.
    enabled: isAdmin,
  });
  const selectedService = servicesQuery.data?.data.find((service) => service.id === formServiceId);
  const activePackageMasters = useMemo(
    () => (packageMastersQuery.data?.data ?? []).filter((item) => item.active),
    [packageMastersQuery.data?.data],
  );
  const availablePackageMasters = useMemo(
    () => {
      const branchMatches = activePackageMasters.filter((item) => !item.branchId || item.branchId === formDataBranchId);
      return branchMatches.length ? branchMatches : activePackageMasters;
    },
    [activePackageMasters, formDataBranchId],
  );
  const matchingPackageMasters = useMemo(
    () => selectedService
      ? availablePackageMasters.filter((item) => {
        return packageMatchesService(item, selectedService.name);
      })
      : availablePackageMasters,
    [availablePackageMasters, selectedService],
  );
  const treatmentBillingOptions = useMemo(() => {
    const serviceOptions = (servicesQuery.data?.data ?? [])
      .filter((service) => service.resourceType === 'TREATMENT_ROOM')
      .map((service) => {
        const matchedPackage = availablePackageMasters.find((item) => packageMatchesService(item, service.name));
        const rate = moneyNumber(service.basePrice);
        const fallbackRate = matchedPackage ? Math.round(moneyNumber(matchedPackage.price) / Math.max(1, matchedPackage.totalSessions)) : 0;
        const displayRate = rate || fallbackRate;
        return { kind: 'service' as const, id: service.id, label: `${service.category ? `${service.category} - ` : ''}${service.name}`, meta: displayRate ? formatCurrency(displayRate) : '', rate: displayRate };
      });
    const packageOptions = availablePackageMasters.map((item) => ({ kind: 'package' as const, id: item.id, label: item.name, meta: `${item.totalSessions} sessions - ${formatCurrency(moneyNumber(item.price))}`, rate: moneyNumber(item.price) }));
    return { serviceOptions, packageOptions };
  }, [availablePackageMasters, servicesQuery.data?.data]);
  const selectedTreatmentBillingValue = formPackageMasterId ? `package:${formPackageMasterId}` : formServiceId ? `service:${formServiceId}` : '';
  const treatmentSearchOptions = (servicesQuery.data?.data ?? [])
    .filter((service) => service.active && service.resourceType === 'TREATMENT_ROOM')
    .filter((service) => service.name.toLowerCase().includes(treatmentSearch.trim().toLowerCase()));
  const selectedLeadForBooking = formLeadId ? { name: formPatientName || 'this lead' } : undefined;
  const availableRoomNumbers = [1, 2, 3, 4];

  useEffect(() => {
    if (!editingAppointment && activeBranchId) form.setValue('branchId', activeBranchId);
  }, [activeBranchId, editingAppointment, form]);

  useEffect(() => {
    const createRequested = searchParams.get('create') === '1';
    if (!createRequested || !canBookAppointment) return;
    setShowAppointmentForm(true);
    const resourceType = searchParams.get('resourceType') === 'TREATMENT_ROOM' ? 'TREATMENT_ROOM' : 'CONSULTATION';
    form.setValue('resourceType', resourceType);
    const date = searchParams.get('date');
    if (date) form.setValue('appointmentAt', `${date}T10:00`);
    const leadId = searchParams.get('leadId');
    if (leadId) {
      form.setValue('leadId', leadId);
      const name = searchParams.get('name');
      const mobile = searchParams.get('mobile');
      const address = searchParams.get('address');
      const source = searchParams.get('source');
      const branchId = searchParams.get('branchId');
      const appointmentType = searchParams.get('appointmentType');
      if (name) form.setValue('name', name);
      if (mobile) form.setValue('mobile', mobile);
      if (address) form.setValue('address', address);
      if (source) form.setValue('source', appointmentSourceFromLead(source as Lead['source']));
      if (branchId) form.setValue('branchId', branchId);
      if (appointmentType === 'CLINIC_VISIT' || appointmentType === 'VIDEO_CONSULTATION' || appointmentType === 'TREATMENT' || appointmentType === 'FOLLOW_UP') form.setValue('appointmentType', appointmentType);
    }
  }, [canBookAppointment, form, searchParams]);

  useEffect(() => {
    if (formResourceType !== 'CONSULTATION') return;
    form.setValue('serviceId', '');
    form.setValue('roomNumber', undefined);
    form.setValue('packageMasterId', '');
    form.setValue('bookingPlan', 'CONSULTATION');
    form.setValue('durationMinutes', STANDARD_CONSULTATION_MINUTES);
    form.setValue('bufferMinutes', STANDARD_CONSULTATION_BUFFER_MINUTES);
  }, [form, formResourceType]);

  useEffect(() => {
    if (formResourceType !== 'TREATMENT_ROOM' || !selectedRoomNumber) return;
    if (!availableRoomNumbers.includes(Number(selectedRoomNumber))) {
      form.setValue('roomNumber', undefined);
    }
  }, [availableRoomNumbers, form, formResourceType, selectedRoomNumber]);

  useEffect(() => {
    if (formBookingPlan !== 'PACKAGE') return;
    if (formPackageMasterId && availablePackageMasters.some((item) => item.id === formPackageMasterId)) return;

    const nextPackage = matchingPackageMasters[0] ?? availablePackageMasters[0];
    if (nextPackage) {
      form.setValue('packageMasterId', nextPackage.id, { shouldDirty: true, shouldValidate: true });
    }
  }, [availablePackageMasters, form, formBookingPlan, formPackageMasterId, matchingPackageMasters]);

  const createAppointment = useMutation({
    mutationFn: (values: AppointmentFormValues) => {
      const packageMaster = packageMastersQuery.data?.data.find((item) => item.id === values.packageMasterId);
      const bookingSummary = [
        `Booking plan: ${bookingPlanOptions.find((item) => item.value === values.bookingPlan)?.label ?? values.bookingPlan}`,
        packageMaster ? `Package: ${packageMaster.name}` : null,
        values.appointmentType === 'TREATMENT' && values.customTreatmentName ? `Treatment: ${values.customTreatmentName}` : null,
      ].filter(Boolean).join('\n');
      return apiRequest<{ data: Appointment }>('/appointments', {
        method: 'POST',
        body: JSON.stringify({
          ...values,
          appointmentAt: clinicDateTime(values.appointmentAt).toISOString(),
          leadId: values.leadId || undefined,
          notes: [bookingSummary, values.notes].filter(Boolean).join('\n\n') || undefined,
          serviceId: values.resourceType === 'CONSULTATION' || values.customTreatmentName ? undefined : values.serviceId || undefined,
          packageMasterId: values.resourceType === 'TREATMENT_ROOM' && values.bookingPlan === 'PACKAGE' ? values.packageMasterId || undefined : undefined,
          doctorId: undefined,
          resourceId: values.resourceId || undefined,
          equipmentId: values.equipmentId || undefined,
        }),
      });
    },
    onSuccess: () => {
      form.reset({
        name: '',
        leadId: '',
        mobile: '',
        address: '',
        source: '',
        branchId: activeBranchId,
        appointmentAt: '',
        appointmentType: 'CLINIC_VISIT',
        resourceType: 'CONSULTATION',
        roomNumber: undefined,
        notes: '',
        customTreatmentName: '',
        serviceId: '',
        durationMinutes: STANDARD_CONSULTATION_MINUTES,
        bufferMinutes: STANDARD_CONSULTATION_BUFFER_MINUTES,
        doctorId: '',
        resourceId: '',
        equipmentId: '',
        bookingPlan: 'CONSULTATION',
        packageMasterId: '',
        paymentStatus: 'NOT_PAID',
        paymentMode: undefined,
      });
      setShowAppointmentForm(false);
      queryClient.invalidateQueries({ queryKey: ['appointments'] });
      queryClient.invalidateQueries({ queryKey: ['leads'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-overview'] });
    },
  });

  const updateAppointment = useMutation({
    mutationFn: ({
      id,
      values,
    }: {
      id: string;
      values: Omit<
        Partial<AppointmentFormValues>,
        'roomNumber' | 'serviceId' | 'doctorId' | 'resourceId' | 'equipmentId'
      > & {
        status?: AppointmentStatus;
        cancellationReason?: string;
        noShowReason?: string;
        rescheduleReason?: string;
        roomNumber?: number | null;
        serviceId?: string | null;
        doctorId?: string | null;
        resourceId?: string | null;
        equipmentId?: string | null;
      };
    }) =>
      apiRequest<{ data: Appointment }>(`/appointments/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(values),
      }),
    onSuccess: () => {
      setEditingAppointment(null);
      setShowAppointmentForm(false);
      setSelectedAppointment(null);
      queryClient.invalidateQueries({ queryKey: ['appointments'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-overview'] });
    },
  });
  const bookingError = editingAppointment ? updateAppointment.error : createAppointment.error;
  const bookingProblem = appointmentProblem(bookingError, editingAppointment ? 'update' : 'book');

  function startEdit(appointment: Appointment) {
    if (!canBookAppointment) return;
    updateAppointment.reset();
    setSelectedAppointment(null);
    setEditingAppointment(appointment);
    setShowAppointmentForm(true);
    form.reset({
      name: appointment.lead?.name ?? '',
      leadId: '',
      mobile: appointment.lead?.mobile ?? '',
      address: appointment.lead?.address ?? '',
      source: appointment.lead?.source ?? 'PHONE_CALL',
      branchId: appointment.branchId,
      appointmentAt: clinicDateTimeInput(appointment.appointmentAt),
      appointmentType: appointment.appointmentType,
      resourceType: appointment.resourceType ?? 'CONSULTATION',
      roomNumber: appointment.roomNumber ?? undefined,
      notes: appointment.notes ?? '',
      customTreatmentName: appointment.resourceType === 'TREATMENT_ROOM' && !appointment.serviceId ? '' : '',
      serviceId: appointment.serviceId ?? '',
      durationMinutes: appointment.resourceType === 'CONSULTATION' ? STANDARD_CONSULTATION_MINUTES : appointment.durationMinutes ?? STANDARD_CONSULTATION_MINUTES,
      bufferMinutes: appointment.resourceType === 'CONSULTATION' ? STANDARD_CONSULTATION_BUFFER_MINUTES : appointment.bufferMinutes ?? 0,
      doctorId: appointment.doctorId ?? '',
      resourceId: appointment.resourceId ?? '',
      equipmentId: appointment.equipmentId ?? '',
      bookingPlan: 'CONSULTATION',
      packageMasterId: '',
      paymentStatus: 'NOT_PAID',
      paymentMode: undefined,
    });
  }

  function onSubmit(values: AppointmentFormValues) {
    const consultationValues = {
      ...values,
      resourceType: 'CONSULTATION' as const,
      roomNumber: undefined,
      serviceId: undefined,
      resourceId: undefined,
      equipmentId: undefined,
      bookingPlan: 'CONSULTATION' as const,
      packageMasterId: undefined,
      durationMinutes: STANDARD_CONSULTATION_MINUTES,
      bufferMinutes: STANDARD_CONSULTATION_BUFFER_MINUTES,
    };
    if (editingAppointment) {
      const changes = {
        name: values.name.trim() !== editingAppointment.lead?.name ? values.name.trim() : undefined,
        mobile: values.mobile.trim() !== editingAppointment.lead?.mobile ? values.mobile.trim() : undefined,
        address: values.address !== (editingAppointment.lead?.address ?? '') ? values.address : undefined,
        source: values.source !== editingAppointment.lead?.source ? values.source : undefined,
        branchId: values.branchId !== editingAppointment.branchId ? values.branchId : undefined,
        appointmentAt: values.appointmentAt !== clinicDateTimeInput(editingAppointment.appointmentAt)
          ? clinicDateTime(values.appointmentAt).toISOString()
          : undefined,
        appointmentType: values.appointmentType !== editingAppointment.appointmentType ? values.appointmentType : undefined,
        notes: values.notes !== (editingAppointment.notes ?? '') ? values.notes : undefined,
      };
      if (Object.values(changes).every((value) => value === undefined)) {
        setEditingAppointment(null);
        setShowAppointmentForm(false);
        return;
      }
      updateAppointment.mutate({ id: editingAppointment.id, values: changes });
      return;
    }
    createAppointment.mutate(values.appointmentType === 'TREATMENT'
      ? { ...values, durationMinutes: undefined, bufferMinutes: undefined }
      : consultationValues);
  }

  if (appointmentsQuery.isLoading) return <PageSkeleton />;

  return (
    <section className="space-y-6">
      <PageHeader
        title="Appointments"
        description="Consultation and video-consultation calendar. Treatment-room bookings stay in Schedules & Rooms."
        actions={<>
          <div className="relative w-full sm:w-60 lg:w-64">
            <Search className="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground" aria-hidden />
            <Input className="h-10 pl-9" placeholder="Search name or mobile" aria-label="Search appointments" value={search} onChange={(event) => setSearch(event.target.value)} />
          </div>
          {canBookAppointment ? <Button type="button" onClick={() => setShowAppointmentForm(true)}><Plus className="size-4" />Add new appointment</Button> : null}
        </>}
      />

      <Card className="overflow-hidden p-0 sm:p-0">
        <div className="grid lg:grid-cols-[240px_minmax(0,1fr)]">
          <aside className="border-b border-border bg-surface-raised p-4 sm:p-5 lg:border-b-0 lg:border-r" aria-label="Appointment filters">
            <MiniAppointmentCalendar date={calendarDate} onNavigate={(direction) => { const next = new Date(calendarDate); next.setUTCMonth(next.getUTCMonth() + direction); setCalendarDate(next); setSelectedDate(calendarDateKey(next)); setCalendarView('month'); }} onSelect={(day) => { setCalendarDate(day); setSelectedDate(calendarDateKey(day)); setCalendarView('today'); }} />
            <div className="mt-5 border-t border-border pt-5">
              <label htmlFor="appointment-type-filter" className="mb-2 block text-xs font-semibold uppercase tracking-[0.1em] text-muted-foreground">Visit type</label>
              <Select id="appointment-type-filter" value={visitTypeFilter} onChange={(event) => setVisitTypeFilter(event.target.value)}>
                <option value="">All visits</option>
                {Object.entries(consultationVisitTypes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </Select>
            </div>
            <div className="mt-5 hidden border-t border-border pt-5 lg:block">
              <div className="mb-3 flex items-center justify-between"><p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">Patient queue</p><span className="rounded-control bg-muted px-1.5 text-xs font-semibold text-foreground">{appointments.length}</span></div>
              <div className="space-y-1">
                {appointments.slice(0, 7).map((appointment) => (
                  <button key={appointment.id} type="button" onClick={() => openAppointment(appointment)} className="flex w-full items-start gap-2.5 rounded-control px-2 py-2 text-left transition hover:bg-surface">
                    <span className="grid size-8 shrink-0 place-items-center rounded-full bg-primary-soft text-xs font-semibold text-primary">{(appointment.lead?.name ?? 'P').slice(0, 1).toUpperCase()}</span>
                    <span className="min-w-0"><span className="block break-words text-xs font-semibold text-foreground">{appointment.lead?.name ?? 'Patient'}</span><span className="block text-xs text-muted-foreground">{new Intl.DateTimeFormat('en-IN', { timeZone: CLINIC_TIME_ZONE, day: '2-digit', month: 'short' }).format(new Date(appointment.appointmentAt))} · {formatTime(appointment.appointmentAt)}</span></span>
                  </button>
                ))}
                {!appointments.length ? <p className="px-2 py-3 text-xs text-muted-foreground">No appointments in this period.</p> : null}
              </div>
            </div>
          </aside>

          <div className="min-w-0 bg-surface">
            <div className="flex flex-col gap-3 border-b border-border px-4 py-4 sm:px-6 xl:flex-row xl:items-center xl:justify-between">
              <div className="flex min-w-0 items-center gap-2">
                <div className="min-w-0 flex-1"><p className="text-sm font-semibold text-foreground">{calendarView === 'month' ? new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(calendarDate) : calendarView === 'today' ? formatDate(calendarDateKey(calendarDate)) : `${formatDate(calendarDateKey(activeRange.start))} – ${formatDate(calendarDateKey(activeRange.end))}`}</p><p className="text-xs text-muted-foreground" role="status">{appointmentsUpdating ? 'Updating appointments…' : `${appointments.length} appointment${appointments.length === 1 ? '' : 's'} in this view`}</p></div>
                {calendarView !== 'custom' ? <div className="flex shrink-0 items-center gap-1"><button type="button" onClick={() => moveCalendar(-1)} aria-label={`Previous ${calendarView}`} className="grid size-9 place-items-center rounded-control border border-border text-muted-foreground hover:bg-muted"><ChevronLeft className="size-4" /></button><button type="button" onClick={() => moveCalendar(1)} aria-label={`Next ${calendarView}`} className="grid size-9 place-items-center rounded-control border border-border text-muted-foreground hover:bg-muted"><ChevronRight className="size-4" /></button></div> : null}
              </div>
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <div role="group" aria-label="Appointment date range" className="flex max-w-full flex-wrap gap-1 rounded-control bg-muted p-1">
                  {(['today', 'week', 'month', 'custom'] as const).map((period) => <button key={period} type="button" aria-pressed={calendarView === period} onClick={() => { setCalendarView(period); if (period === 'today') { const now = new Date(clinicDateKey()); setCalendarDate(now); setSelectedDate(calendarDateKey(now)); } else if (period !== 'custom') setSelectedDate(calendarDateKey(calendarDate)); }} className={`min-h-8 rounded-control px-3 text-xs font-semibold transition-colors ${calendarView === period ? 'bg-foreground text-white shadow-card' : 'text-muted-foreground hover:bg-surface hover:text-foreground'}`}>{period === 'custom' ? 'Custom range' : period[0].toUpperCase() + period.slice(1)}</button>)}
                </div>
                <div role="tablist" aria-label="Appointment views" className="inline-flex rounded-control border border-border bg-surface p-1">
                  <button type="button" role="tab" aria-selected={viewMode === 'rooms'} onClick={() => setViewMode('rooms')} className={`rounded-control px-3 py-1.5 text-xs font-semibold transition ${viewMode === 'rooms' ? 'bg-primary-soft text-primary shadow-card' : 'text-muted-foreground hover:text-foreground'}`}>Room</button>
                  <button type="button" role="tab" aria-selected={viewMode === 'calendar'} onClick={() => setViewMode('calendar')} className={`rounded-control px-3 py-1.5 text-xs font-semibold transition ${viewMode === 'calendar' ? 'bg-primary-soft text-primary shadow-card' : 'text-muted-foreground hover:text-foreground'}`}>Calendar</button>
                  <button type="button" role="tab" aria-selected={viewMode === 'list'} onClick={() => setViewMode('list')} className={`rounded-control px-3 py-1.5 text-xs font-semibold transition ${viewMode === 'list' ? 'bg-primary-soft text-primary shadow-card' : 'text-muted-foreground hover:text-foreground'}`}>List</button>
                </div>
              </div>
            </div>

            {calendarView === 'custom' ? (
              <div className="flex flex-wrap items-end gap-3 border-b border-border bg-surface-raised px-5 py-3 sm:px-6">
                <label className="min-w-[150px] text-xs font-medium text-muted-foreground">From
                  <Input type="date" className="mt-1" value={customFrom} onChange={(event) => { const next = event.target.value; if (!next) return; setCustomFrom(next); if (next > customTo) setCustomTo(next); }} />
                </label>
                <label className="min-w-[150px] text-xs font-medium text-muted-foreground">To
                  <Input type="date" className="mt-1" value={customTo} min={customFrom} onChange={(event) => { if (event.target.value) setCustomTo(event.target.value); }} />
                </label>
                <span className="pb-2 text-xs text-muted-foreground">Appointments from {formatDate(customFrom)} to {formatDate(customTo)}</span>
              </div>
            ) : null}

        {viewMode === 'rooms' ? (
          <AppointmentRoomsBoard
            appointments={appointments}
            roomAppointments={roomAppointments}
            onSelect={openAppointment}
          />
        ) : null}

        {viewMode === 'list' ? <AppointmentList
          appointments={allAppointments}
          onSelect={openAppointment}
          onEdit={startEdit}
          pendingId={updateAppointment.isPending ? updateAppointment.variables?.id : undefined}
          onAction={(appointment, action) => updateAppointment.mutate({ id: appointment.id, values: appointmentActionPayload(action) })}
        /> : null}

        {viewMode === 'calendar' && calendarView === 'custom' ? (
          <div className="max-h-[75vh] overflow-y-auto px-5 py-5 sm:px-6">
            {appointments.length ? <div className="space-y-6">
              {Object.entries(appointmentsByDate).sort(([first], [second]) => first.localeCompare(second)).map(([date, dayAppointments]) => (
                <section key={date} aria-label={`${formatDate(date)} appointments`}>
                  <div className="mb-3 flex items-center justify-between border-b border-border pb-2"><h3 className="text-sm font-semibold text-foreground">{formatDate(date)}</h3><span className="text-xs text-muted-foreground">{dayAppointments.length} appointment{dayAppointments.length === 1 ? '' : 's'}</span></div>
                  <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                    {dayAppointments.map((appointment) => <AppointmentCalendarCard key={appointment.id} appointment={appointment} onSelect={openAppointment} />)}
                  </div>
                </section>
              ))}
            </div> : <div className="grid min-h-80 place-items-center rounded-dialog border border-dashed border-border px-4 text-center text-sm text-muted-foreground">No appointments in the selected date range.</div>}
          </div>
        ) : null}

        {viewMode === 'calendar' && calendarView === 'today' ? (
          <div className="max-h-[75vh] overflow-y-auto" aria-label={`${formatDate(calendarDateKey(calendarDate))} appointment timeline`}>
            <div className="flex items-center justify-between border-b border-border bg-surface-raised px-5 py-3 sm:px-6">
              <div><h3 className="text-sm font-semibold text-foreground">{formatDate(calendarDateKey(calendarDate))}</h3><p className="text-xs text-muted-foreground">Detailed daily appointment schedule</p></div>
              <span className="rounded-control bg-primary-soft px-3 py-1 text-xs font-semibold text-primary">{(appointmentsByDate[calendarDateKey(calendarDate)] ?? []).length} appointments</span>
            </div>
            {calendarHours.map((hour) => {
              const visits = (appointmentsByDate[calendarDateKey(calendarDate)] ?? []).filter((appointment) => clinicHour(appointment.appointmentAt) === hour);
              return <div key={`today-${hour}`} className="grid min-h-24 grid-cols-[72px_minmax(0,1fr)] border-b border-border sm:grid-cols-[92px_minmax(0,1fr)]">
                <div className="border-r border-border px-2 py-4 text-right text-xs font-medium tabular-nums text-muted-foreground">{new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', hour: '2-digit', hour12: true }).format(new Date(Date.UTC(2026, 0, 1, hour)))}</div>
                <div className="grid gap-2 p-2 sm:grid-cols-2 sm:p-3 xl:grid-cols-3">
                  {visits.map((appointment) => <AppointmentCalendarCard key={appointment.id} appointment={appointment} onSelect={openAppointment} />)}
                </div>
              </div>;
            })}
          </div>
        ) : null}

        {viewMode === 'calendar' && calendarView === 'week' ? (
          <div className="max-h-[75vh] overflow-auto" aria-label="Weekly appointment schedule">
            <div className="border-b border-border bg-surface-raised px-4 py-2 text-xs text-muted-foreground lg:hidden">Scroll sideways to see every day of the week.</div>
            <div className="grid min-w-[920px] grid-cols-[72px_repeat(7,minmax(120px,1fr))] text-xs">
              <div className="sticky top-0 z-10 flex items-center justify-center border-b border-r border-border bg-surface-raised text-xs font-medium text-muted-foreground">GMT+5:30</div>
              {weekDays.map((day) => {
                const today = calendarDateKey(day) === clinicDateKey();
                return <button key={calendarDateKey(day)} type="button" onClick={() => { setSelectedDate(calendarDateKey(day)); setShowDateAppointments(true); }} className="sticky top-0 z-10 border-b border-r border-border bg-surface px-2 py-3 text-center hover:bg-primary-soft"><span className="block text-xs font-medium uppercase tracking-wide text-muted-foreground">{new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', weekday: 'short' }).format(day)}</span><span className={`mx-auto mt-1 grid size-7 place-items-center rounded-full text-sm font-semibold ${today ? 'bg-foreground text-white' : 'text-foreground'}`}>{day.getUTCDate()}</span></button>;
              })}
              {calendarHours.flatMap((hour) => [
                <div key={`time-${hour}`} className="border-b border-r border-dashed border-border bg-surface px-2 pt-2 text-right text-xs font-medium tabular-nums text-muted-foreground">{new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', hour: '2-digit', hour12: true }).format(new Date(Date.UTC(2026, 0, 1, hour)))}</div>,
                ...weekDays.map((day) => {
                  const key = calendarDateKey(day);
                  const visits = (appointmentsByDate[key] ?? []).filter((appointment) => clinicHour(appointment.appointmentAt) === hour);
                  return <div key={`${key}-${hour}`} className="min-h-28 space-y-2 border-b border-r border-dashed border-border bg-surface p-1.5 hover:bg-primary-soft/30">
                    {visits.map((appointment) => <AppointmentCalendarCard key={appointment.id} appointment={appointment} onSelect={openAppointment} compact />)}
                  </div>;
                }),
              ])}
            </div>
          </div>
        ) : null}

        {viewMode === 'calendar' && calendarView === 'month' ? (
          <div className="grid grid-cols-7 overflow-hidden border-t border-border text-sm">
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => (
              <div
                key={day}
                className="border-b border-border bg-surface-raised px-2 py-3 text-center text-xs font-semibold uppercase tracking-wide text-muted-foreground"
              >
                {day}
              </div>
            ))}
            {monthDays.map((day) => {
              const key = calendarDateKey(day);
              const dayAppointments = appointmentsByDate[key] ?? [];
              const isCurrentMonth = monthKey(day) === monthKey(calendarDate);
              const isToday = key === clinicDateKey();
              const isSelected = key === selectedDate;

              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={isSelected}
                  aria-label={`${formatDate(key)}${isToday ? ', today' : ''}${isSelected ? ', selected' : ''}`}
                  className={[
                    'relative min-h-14 min-w-0 border-b border-r border-border p-1 text-left transition hover:bg-muted/60 sm:min-h-32 sm:p-2.5',
                    !isCurrentMonth ? 'bg-muted/30 text-muted-foreground' : 'bg-surface',
                    isToday && !isSelected ? 'bg-primary-soft/60 ring-1 ring-inset ring-primary/35' : '',
                    isSelected ? '!bg-primary/10 ring-2 ring-inset ring-primary shadow-card' : '',
                  ].join(' ')}
                  onClick={() => {
                    setSelectedDate(key);
                    setShowDateAppointments(true);
                  }}
                >
                  <div className="flex flex-col items-center gap-1 sm:mb-2 sm:flex-row sm:justify-between">
                    <span
                      className={[
                        'inline-flex size-7 items-center justify-center rounded-full text-xs font-semibold',
                        isSelected ? 'bg-primary text-white' : '',
                        isToday && !isSelected ? 'bg-primary text-white' : '',
                      ].join(' ')}
                    >
                      {day.getUTCDate()}
                    </span>
                    <div className="flex items-center gap-1">
                      {isToday ? (
                        <span className="hidden rounded-full bg-primary-soft px-1.5 py-0.5 text-xs font-semibold uppercase tracking-wide text-primary sm:inline">
                          Today
                        </span>
                      ) : null}
                      {dayAppointments.length ? (
                        <span className="rounded-control bg-muted px-1.5 py-0.5 text-xs">
                          {dayAppointments.length}
                        </span>
                      ) : null}
                    </div>
                  </div>
                  <div className="hidden space-y-1 sm:block">
                    {dayAppointments.slice(0, 4).map((appointment) => (
                      <div
                        key={appointment.id}
                        title={`${formatTime(appointment.appointmentAt)} · ${appointment.lead?.name ?? 'Patient'} · ${visitTypeLabel(appointment)} · ${optionLabel(appointmentStatuses, appointment.status)}`}
                        className={`truncate rounded-control px-2 py-1 text-xs ${statusClass(appointment)}`}
                      >
                        {formatTime(appointment.appointmentAt)} {appointment.lead?.name}
                        {appointment.resourceType === 'TREATMENT_ROOM'
                          ? ` - R${appointment.roomNumber}`
                          : ''}
                      </div>
                    ))}
                    {dayAppointments.length > 4 ? (
                      <div className="text-xs text-muted-foreground">
                        +{dayAppointments.length - 4} more
                      </div>
                    ) : null}
                  </div>
                </button>
              );
            })}
          </div>
        ) : null}

          </div>
        </div>
      </Card>

      {showDateAppointments ? (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-labelledby="date-appointments-title">
          <Card className="max-h-[80vh] w-full max-w-2xl overflow-hidden p-0 shadow-popover">
            <div className="flex items-start justify-between gap-3 border-b border-border px-5 py-4">
              <div>
                <h2 id="date-appointments-title" className="text-lg font-semibold">{selectedDateLabel}</h2>
                <p className="text-sm text-muted-foreground">{selectedDayAppointments.length} appointment{selectedDayAppointments.length === 1 ? '' : 's'}</p>
              </div>
              <Button type="button" variant="secondary" aria-label="Close date appointments" onClick={() => setShowDateAppointments(false)}>
                <X className="size-4" />
                Close
              </Button>
            </div>
            <div className="max-h-[calc(80vh-78px)] overflow-y-auto p-4">
              {selectedDayAppointments.length ? (
                <div className="space-y-2">
                  {selectedDayAppointments.map((appointment) => (
                    <button
                      key={appointment.id}
                      type="button"
                      className="flex w-full items-center gap-3 rounded-card border border-border p-3 text-left transition hover:border-primary/40 hover:bg-muted/60"
                      onClick={() => {
                        setShowDateAppointments(false);
                        openAppointment(appointment);
                      }}
                    >
                      <span className="flex min-w-20 items-center gap-2 font-semibold">
                        <Clock className="size-4 text-primary" />
                        {formatTime(appointment.appointmentAt)}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block break-words font-medium">{appointment.lead?.name ?? 'Patient'}</span>
                        <span className="block text-xs text-foreground">{visitTypeLabel(appointment)}</span>
                        <span className="block break-words text-xs text-muted-foreground">{appointment.lead?.mobile ?? '-'} · {appointment.branch?.name ?? 'Branch not set'}</span>
                      </span>
                      <StatusBadge tone={['CHECKED_IN', 'COMPLETED'].includes(appointment.status) ? 'success' : ['NO_SHOW', 'CANCELLED'].includes(appointment.status) ? 'danger' : ['WAITING', 'IN_CONSULTATION'].includes(appointment.status) ? 'info' : 'neutral'} className="shrink-0 capitalize">
                        {(appointment.status === 'CHECKED_IN' ? 'ARRIVED' : appointment.status.replaceAll('_', ' ')).toLowerCase()}
                      </StatusBadge>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="rounded-card border border-dashed border-border px-4 py-10 text-center text-sm text-muted-foreground">No appointments on this date.</div>
              )}
            </div>
          </Card>
        </div>
      ) : null}

      {selectedAppointment ? (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/40 p-4" role="dialog" aria-modal="true" aria-label="Appointment details">
          <Card className="mx-auto my-[5vh] max-w-3xl shadow-popover">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-xl font-semibold">
                  {selectedAppointment.lead?.name ?? 'Appointment'}
                </h2>
                <p className="text-sm text-muted-foreground">
                  {formatDate(clinicDateKey(selectedAppointment.appointmentAt))} -{' '}
                  {formatTime(selectedAppointment.appointmentAt)}
                </p>
              </div>
              <Button
                type="button"
                variant="secondary"
                onClick={() => setSelectedAppointment(null)}
              >
                Close
              </Button>
            </div>
            <dl className="mt-5 grid gap-3 sm:grid-cols-2">
              <AppointmentDetail label="Mobile" value={selectedAppointment.lead?.mobile ?? '-'} />
              <AppointmentDetail label="Branch" value={selectedAppointment.branch?.name ?? '-'} />
              <AppointmentDetail
                label="Status"
                value={optionLabel(appointmentStatuses, selectedAppointment.status)}
              />
              <AppointmentDetail
                label="Visit type"
                value={visitTypeLabel(selectedAppointment)}
              />
              <AppointmentDetail
                label="Resource"
                value={
                  selectedAppointment.resourceType === 'TREATMENT_ROOM'
                    ? `Treatment room ${selectedAppointment.roomNumber}`
                    : optionLabel(visitPurposeOptions, selectedAppointment.resourceType)
                }
              />
              <AppointmentDetail
                label="Source"
                value={optionLabel(sourceOptions, selectedAppointment.lead?.source as 'PHONE_CALL' | 'WEBSITE' | 'WALK_IN' | undefined)}
              />
              <AppointmentDetail label="Notes" value={selectedAppointment.notes ?? '-'} />
            </dl>
            <div className="mt-5 flex flex-wrap gap-2">
              {canBookAppointment ? <Button type="button" onClick={() => startEdit(selectedAppointment)}>
                <RotateCcw className="size-4" />
                Edit / reschedule
              </Button> : null}
              {resolveAppointmentPatientId(selectedAppointment) ? <Button type="button" variant="secondary" onClick={() => {
                const patientId = resolveAppointmentPatientId(selectedAppointment);
                if (!patientId) return;
                setSelectedAppointment(null);
                setSelectedPatientId(patientId);
              }}>View patient profile</Button> : null}
              <DeleteRecordButton kind="appointment" id={selectedAppointment.id} what="appointment" className="h-10 px-4 text-sm" name={`${selectedAppointment.lead?.name ?? 'Appointment'} · ${formatDate(clinicDateKey(selectedAppointment.appointmentAt))} ${formatTime(selectedAppointment.appointmentAt)}`} onDeleted={() => setSelectedAppointment(null)} />
            </div>
          </Card>
        </div>
      ) : null}

      {selectedPatientId ? (
        <div
          className="fixed inset-0 z-50 bg-black/45 p-2 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Patient master record"
        >
          <div className="mx-auto flex h-full max-w-[1600px] flex-col overflow-hidden rounded-dialog bg-background shadow-popover">
            <div className="flex shrink-0 items-center justify-between border-b border-border bg-surface px-4 py-3 sm:px-6">
              <div>
                <h2 className="font-semibold">Patient master record</h2>
                <p className="text-xs text-muted-foreground">Complete Patient 360 record</p>
              </div>
              <Button
                type="button"
                variant="secondary"
                aria-label="Close patient record"
                onClick={() => setSelectedPatientId(null)}
              >
                <X className="size-4" />
                Close
              </Button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-6">
              <Patient360View patientId={selectedPatientId} embedded />
            </div>
          </div>
        </div>
      ) : null}

      {showAppointmentForm || editingAppointment ? (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/45 p-3 sm:p-6" role="dialog" aria-modal="true" aria-labelledby="appointment-form-title">
          <Card className="mx-auto max-w-5xl shadow-popover sm:p-6">
            <h2 id="appointment-form-title" className="border-b border-border pb-4 text-xl font-semibold">
              {editingAppointment ? 'Edit Appointment' : selectedLeadForBooking ? 'Book Proposed Lead' : 'Create New Appointment'}
            </h2>
            {selectedLeadForBooking ? (
              <div className="mt-3 rounded-control border border-primary/20 bg-primary/5 px-3 py-2 text-sm text-primary">
                Booking appointment for {selectedLeadForBooking.name}. Saving this form will move the lead out of the active lead pipeline.
              </div>
            ) : null}
            <form className="mt-5 grid gap-5 lg:grid-cols-3 [&>*]:min-w-0" onSubmit={form.handleSubmit(onSubmit)}>
              <input type="hidden" {...form.register('leadId')} />
              <label className="order-2 block space-y-2">
                <span className="text-sm font-medium">Source</span>
                <Select {...form.register('source')}>
                  <option value="">Select source</option>
                  {editingAppointment?.lead?.source && !sourceOptions.some((option) => option.value === editingAppointment.lead?.source) ? (
                    <option value={editingAppointment.lead.source}>{optionLabel([], editingAppointment.lead.source)}</option>
                  ) : null}
                  {sourceOptions.map((source) => (
                    <option key={source.value} value={source.value}>
                      {source.label}
                    </option>
                  ))}
                </Select>
                {form.formState.errors.source ? <span role="alert" className="text-xs text-danger">{form.formState.errors.source.message}</span> : null}
              </label>
              {formResourceType === 'TREATMENT_ROOM' ? (
                <label className="order-10 block space-y-2">
                  <span className="text-sm font-medium">Treatment room number</span>
                  <Select {...form.register('roomNumber')}>
                    <option value="">Select room</option>
                    {availableRoomNumbers.map((room) => (
                      <option key={room} value={room}>
                        Room {room}
                      </option>
                    ))}
                  </Select>
                  {form.formState.errors.roomNumber ? (
                    <span className="text-xs text-danger">
                      {form.formState.errors.roomNumber.message}
                    </span>
                  ) : null}
                </label>
              ) : null}
              {formResourceType === 'TREATMENT_ROOM' && formAppointmentType !== 'TREATMENT' ? (
                <label className="order-9 block space-y-2">
                  <span className="text-sm font-medium">Treatment service</span>
                  <Select
                    value={selectedTreatmentBillingValue}
                    disabled={!formDataBranchId}
                    onChange={(event) => {
                      const [kind, id] = event.target.value.split(':');
                      if (!kind || !id) {
                        form.setValue('serviceId', '');
                        form.setValue('packageMasterId', '');
                        form.setValue('bookingPlan', 'SINGLE_TREATMENT');
                        return;
                      }
                      if (kind === 'package') {
                        const packageMaster = availablePackageMasters.find((item) => item.id === id);
                        const matchedService = packageMaster
                          ? servicesQuery.data?.data.find((service) => service.resourceType === 'TREATMENT_ROOM' && packageMatchesService(packageMaster, service.name))
                          : undefined;
                        form.setValue('packageMasterId', id);
                        form.setValue('bookingPlan', 'PACKAGE');
                        if (matchedService) {
                          form.setValue('serviceId', matchedService.id);
                          form.setValue('durationMinutes', matchedService.durationMinutes);
                          form.setValue('bufferMinutes', matchedService.bufferMinutes);
                        }
                        return;
                      }
                      const service = servicesQuery.data?.data.find((item) => item.id === id);
                      form.setValue('serviceId', id);
                      form.setValue('packageMasterId', '');
                      form.setValue('bookingPlan', 'SINGLE_TREATMENT');
                      if (service) {
                        form.setValue('durationMinutes', service.durationMinutes);
                        form.setValue('bufferMinutes', service.bufferMinutes);
                        form.setValue('resourceType', service.resourceType);
                      }
                    }}
                  >
                    <option value="">{formDataBranchId ? 'Select treatment service' : 'Select branch first'}</option>
                    {treatmentBillingOptions.serviceOptions.length ? (
                      <optgroup label="Single treatment services">
                        {treatmentBillingOptions.serviceOptions.map((option) => (
                          <option key={option.id} value={`service:${option.id}`}>
                            {option.label} - {option.meta}
                          </option>
                        ))}
                      </optgroup>
                    ) : null}
                    {treatmentBillingOptions.packageOptions.length ? (
                      <optgroup label="Treatment packages">
                        {treatmentBillingOptions.packageOptions.map((option) => (
                          <option key={option.id} value={`package:${option.id}`}>
                            {option.label} - {option.meta}
                          </option>
                        ))}
                      </optgroup>
                    ) : null}
                  </Select>
                  {packageMastersQuery.isError ? (
                    <span className="text-xs text-danger">Treatment rates could not be loaded. Please try again.</span>
                  ) : null}
                </label>
              ) : null}
              <label className="order-5 block space-y-2">
                <span className="text-sm font-medium">Client name</span>
                <Input
                  placeholder="Full name"
                  {...form.register('name')}
                />
                {form.formState.errors.name ? <span role="alert" className="text-xs text-danger">{form.formState.errors.name.message}</span> : null}
              </label>
              <label className="order-6 block space-y-2">
                <span className="text-sm font-medium">Mobile</span>
                <Input
                  placeholder="Mobile number"
                  {...form.register('mobile')}
                />
                {form.formState.errors.mobile ? <span role="alert" className="text-xs text-danger">{form.formState.errors.mobile.message}</span> : null}
              </label>
              <label className="order-7 block space-y-2">
                <span className="text-sm font-medium">Address</span>
                <Input
                  placeholder="Address"
                  {...form.register('address')}
                />
              </label>
              <label className="order-1 block space-y-2">
                <span className="text-sm font-medium">Branch</span>
                <Select
                  {...form.register('branchId')}
                  onChange={(event) => {
                    form.setValue('branchId', event.target.value);
                    form.setValue('serviceId', '');
                    form.setValue('doctorId', '');
                    form.setValue('resourceId', '');
                    form.setValue('equipmentId', '');
                    form.setValue('roomNumber', undefined);
                    form.setValue('packageMasterId', '');
                    form.setValue('paymentStatus', 'NOT_PAID');
                    form.setValue('paymentMode', undefined);
                  }}
                >
                  <option value="">Select branch</option>
                  {branches.map((branch) => (
                    <option key={branch.id} value={branch.id}>
                      {branch.name}
                    </option>
                  ))}
                </Select>
                {form.formState.errors.branchId ? <span role="alert" className="text-xs text-danger">{form.formState.errors.branchId.message}</span> : null}
              </label>
              <label className="order-4 block space-y-2">
                <span className="text-sm font-medium">Visit type</span>
                <Select {...form.register('appointmentType')} onChange={(event) => {
                  const type = event.target.value as AppointmentFormValues['appointmentType'];
                  form.setValue('appointmentType', type, { shouldDirty: true, shouldValidate: true });
                  if (type === 'TREATMENT') {
                    form.setValue('resourceType', 'TREATMENT_ROOM', { shouldDirty: true, shouldValidate: true });
                    form.setValue('bookingPlan', 'SINGLE_TREATMENT');
                  } else if (formResourceType === 'TREATMENT_ROOM') {
                    form.setValue('resourceType', 'CONSULTATION', { shouldDirty: true, shouldValidate: true });
                    form.setValue('roomNumber', undefined);
                    form.setValue('serviceId', '');
                    form.setValue('packageMasterId', '');
                  }
                }}>
                  {Object.entries(consultationVisitTypes).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </Select>
              </label>
              {formAppointmentType === 'TREATMENT' ? <div className="order-[11] rounded-card border border-primary/20 bg-primary-soft/35 p-4 lg:col-span-3">
                <label className="grid gap-2 text-sm font-medium">
                  <span>Treatment catalogue</span>
                  <Input value={treatmentSearch} onChange={(event) => setTreatmentSearch(event.target.value)} placeholder="Search treatment or add a one-off treatment" />
                </label>
                {treatmentSearch.trim() ? <div className="mt-2 overflow-hidden rounded-control border border-border bg-surface">
                  {treatmentSearchOptions.length ? <div className="divide-y divide-border">{treatmentSearchOptions.slice(0, 8).map((service) => <button key={service.id} type="button" className="block w-full px-3 py-2 text-left text-sm hover:bg-surface-raised" onClick={() => { form.setValue('serviceId', service.id, { shouldDirty: true, shouldValidate: true }); form.setValue('customTreatmentName', '', { shouldDirty: true }); setTreatmentSearch(service.name); }}>{service.name}</button>)}</div> : null}
                  {!treatmentSearchOptions.some((service) => service.name.toLowerCase() === treatmentSearch.trim().toLowerCase()) ? <button type="button" className="w-full border-t border-border px-3 py-2 text-left text-sm font-medium text-primary hover:bg-primary-soft" onClick={() => { form.setValue('serviceId', '', { shouldDirty: true, shouldValidate: true }); form.setValue('customTreatmentName', treatmentSearch.trim(), { shouldDirty: true, shouldValidate: true }); }}>{`Use “${treatmentSearch.trim()}” for this appointment only`}</button> : null}
                </div> : null}
                {customTreatmentName ? <p className="mt-2 text-xs text-primary">One-off treatment: {customTreatmentName}</p> : null}
              </div> : null}
              <label className="order-3 block space-y-2">
                <span className="text-sm font-medium">Date and time (IST)</span>
                <Input type="datetime-local" {...form.register('appointmentAt')} />
                {form.formState.errors.appointmentAt ? <span role="alert" className="text-xs text-danger">{form.formState.errors.appointmentAt.message}</span> : null}
              </label>
              {bookingError ? (
                <div className="order-[19] rounded-card border border-danger/30 bg-danger-soft p-4 text-sm text-danger lg:col-span-3">
                  <div className="font-semibold">{bookingProblem?.title ?? (editingAppointment ? 'Appointment could not be updated' : 'Appointment could not be booked')}</div>
                  <p className="mt-1">{bookingProblem?.reason ?? 'Please review the appointment details and try again.'}</p>
                  <p className="mt-1 text-danger">{bookingProblem?.guidance}</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {bookingProblem?.kind === 'availability' ? (
                      <>
                        <Button
                          type="button"
                          variant="secondary"
                          onClick={() => {
                            const current = form.getValues('appointmentAt');
                            const date = current ? clinicDateTime(current) : new Date();
                            form.setValue('appointmentAt', clinicDateTimeInput(addMinutes(date, 30)), { shouldDirty: true, shouldValidate: true });
                          }}
                        >
                          Try next 30 min
                        </Button>
                        {formResourceType === 'TREATMENT_ROOM' ? (
                          <Button
                            type="button"
                            variant="secondary"
                            onClick={() => form.setValue('roomNumber', undefined, { shouldDirty: true, shouldValidate: true })}
                          >
                            Choose another room
                          </Button>
                        ) : null}
                      </>
                    ) : null}
                    {bookingProblem?.kind === 'service' ? (
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => {
                          form.setValue('resourceType', 'CONSULTATION', { shouldDirty: true, shouldValidate: true });
                          form.setValue('serviceId', '');
                        }}
                      >
                        Switch to consultation
                      </Button>
                    ) : null}
                    {bookingProblem?.kind === 'branch' ? (
                      <Button type="button" variant="secondary" onClick={() => form.setFocus('branchId')}>
                        Select branch
                      </Button>
                    ) : null}
                  </div>
                </div>
              ) : null}
              <div className="order-[20] flex gap-3 lg:col-span-3">
                <Button
                  type="submit"
                  disabled={createAppointment.isPending || updateAppointment.isPending}
                >
                  <CalendarClock className="size-4" />
                  {editingAppointment ? 'Save Changes' : 'Schedule'}
                </Button>
                {editingAppointment ? (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => {
                      setEditingAppointment(null);
                      setShowAppointmentForm(false);
                      form.reset({
                        name: '',
                        leadId: '',
                        mobile: '',
                        address: '',
                        source: '',
                        branchId: activeBranchId,
                        appointmentAt: '',
                        appointmentType: 'CLINIC_VISIT',
                        resourceType: 'CONSULTATION',
                        roomNumber: undefined,
                        notes: '',
                        serviceId: '',
                        durationMinutes: 30,
                        bufferMinutes: 0,
                        doctorId: '',
                        resourceId: '',
                        equipmentId: '',
                        bookingPlan: 'CONSULTATION',
                        packageMasterId: '',
                        paymentStatus: 'NOT_PAID',
                        paymentMode: undefined,
                      });
                    }}
                  >
                    Cancel
                  </Button>
                ) : null}
                {!editingAppointment ? (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => {
                      setShowAppointmentForm(false);
                      form.reset({
                        name: '',
                        leadId: '',
                        mobile: '',
                        address: '',
                        source: '',
                        branchId: activeBranchId,
                        appointmentAt: '',
                        appointmentType: 'CLINIC_VISIT',
                        resourceType: 'CONSULTATION',
                        roomNumber: undefined,
                        notes: '',
                        serviceId: '',
                        durationMinutes: 30,
                        bufferMinutes: 0,
                        doctorId: '',
                        resourceId: '',
                        equipmentId: '',
                        bookingPlan: 'CONSULTATION',
                        packageMasterId: '',
                        paymentStatus: 'NOT_PAID',
                        paymentMode: undefined,
                      });
                    }}
                  >
                    Close
                  </Button>
                ) : null}
              </div>
            </form>
          </Card>
        </div>
      ) : null}
    </section>
  );
}


function AppointmentDetail({ label, value }: { label: string; value: string | number }) {
  return <DetailField label={label} value={value} />;
}
