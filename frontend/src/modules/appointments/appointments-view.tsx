'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CalendarClock,
  CalendarDays,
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
import { Button } from '@/components/ui/button';
import { StatusBadge } from '@/components/ui/status-badge';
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

const appointmentTypeOptions = [
  { label: 'In-clinic consultancy', value: 'CLINIC_VISIT' },
  { label: 'Video consultancy', value: 'VIDEO_CONSULTATION' },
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

type AppointmentWorkflowAction = 'ARRIVED' | 'NOT_ARRIVED' | 'CANCELLED' | 'CHECK_IN';

function appointmentActionPayload(action: AppointmentWorkflowAction) {
  if (action === 'ARRIVED') return { status: 'CHECKED_IN' as AppointmentStatus };
  if (action === 'CHECK_IN') return { status: 'WAITING' as AppointmentStatus };
  if (action === 'NOT_ARRIVED') return { status: 'NO_SHOW' as AppointmentStatus, noShowReason: 'Marked not arrived from the consultancy appointment calendar' };
  return { status: 'CANCELLED' as AppointmentStatus, cancellationReason: 'Cancelled from the consultancy appointment calendar' };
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
    appointmentType: z.enum(['CLINIC_VISIT', 'VIDEO_CONSULTATION']),
    resourceType: z.enum(['CONSULTATION', 'TREATMENT_ROOM']),
    roomNumber: z.coerce.number().int().min(1).max(4).optional(),
    notes: z.string().optional(),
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

function localDateKey(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function toDateTimeLocal(value?: string | null) {
  if (!value) return '';
  const date = new Date(value);
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

function formatTime(value: string) {
  return new Intl.DateTimeFormat('en-IN', { hour: '2-digit', minute: '2-digit' }).format(
    new Date(value),
  );
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat('en-IN', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(new Date(`${value}T12:00:00`));
}

function monthKey(date: Date) {
  return `${date.getFullYear()}-${date.getMonth()}`;
}

function monthRange(monthDate: Date) {
  return {
    start: new Date(monthDate.getFullYear(), monthDate.getMonth(), 1),
    end: new Date(monthDate.getFullYear(), monthDate.getMonth() + 1, 0),
  };
}

function weekRange(date: Date) {
  const start = new Date(date);
  start.setDate(start.getDate() - start.getDay());
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + 6);
  end.setHours(23, 59, 59, 999);
  return { start, end };
}

function dayRange(date: Date) {
  const start = new Date(date);
  start.setHours(0, 0, 0, 0);
  const end = new Date(date);
  end.setHours(23, 59, 59, 999);
  return { start, end };
}

function addMinutes(value: Date, minutes: number) {
  return new Date(value.getTime() + minutes * 60_000);
}

function intervalsOverlap(first: { start: Date; end: Date }, second: { start: Date; end: Date }) {
  return first.start < second.end && second.start < first.end;
}

function buildMonthDays(monthDate: Date) {
  const first = new Date(monthDate.getFullYear(), monthDate.getMonth(), 1);
  const start = new Date(first);
  start.setDate(first.getDate() - first.getDay());
  return Array.from({ length: 42 }, (_, index) => {
    const day = new Date(start);
    day.setDate(start.getDate() + index);
    return day;
  });
}

function statusClass(status: AppointmentStatus) {
  if (status === 'CHECKED_IN' || status === 'COMPLETED') return 'bg-success-soft text-success';
  if (status === 'NO_SHOW' || status === 'CANCELLED') return 'bg-danger-soft text-danger';
  if (status === 'RESCHEDULED') return 'bg-warning-soft text-warning';
  return 'bg-primary/10 text-primary';
}

function calendarCardClass(appointment: Appointment) {
  if (appointment.status === 'CANCELLED' || appointment.status === 'NO_SHOW') return 'border-danger/30 bg-danger-soft';
  if (appointment.status === 'COMPLETED' || appointment.status === 'CHECKED_IN') return 'border-success/30 bg-success-soft';
  if (appointment.appointmentType === 'VIDEO_CONSULTATION') return 'border-info/30 bg-info-soft';
  if (appointment.status === 'CONFIRMED') return 'border-primary/30 bg-primary-soft';
  return 'border-border bg-surface-raised';
}

export function AppointmentsView() {
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const { session, selectedBranchId, setSelectedBranchId } = useSessionStore();
  const isAdmin = session?.user.role === 'ADMIN';
  const isReceptionist = session?.user.role === 'RECEPTIONIST';
  const canBookAppointment = isAdmin || isReceptionist;
  const [calendarDate, setCalendarDate] = useState(new Date());
  const [calendarView, setCalendarView] = useState<'today' | 'week' | 'month' | 'custom'>('week');
  const [selectedDate, setSelectedDate] = useState(localDateKey(new Date()));
  const [showDateAppointments, setShowDateAppointments] = useState(false);
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search.trim(), 250);
  const [visitTypeFilter, setVisitTypeFilter] = useState('');
  const [editingAppointment, setEditingAppointment] = useState<Appointment | null>(null);
  const [selectedAppointment, setSelectedAppointment] = useState<Appointment | null>(null);
  const [selectedPatientId, setSelectedPatientId] = useState<string | null>(null);
  const [showAppointmentForm, setShowAppointmentForm] = useState(false);
  const [viewMode, setViewMode] = useState<'calendar' | 'list'>('calendar');
  const [dateFilter, setDateFilter] = useState<'TODAY' | 'TOMORROW' | 'WEEK' | 'MONTH' | 'CUSTOM'>('TODAY');
  const [customFrom, setCustomFrom] = useState(localDateKey(new Date()));
  const [customTo, setCustomTo] = useState(localDateKey(new Date()));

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
    if (calendarView === 'today') return dayRange(calendarDate);
    if (calendarView === 'week') return weekRange(calendarDate);
    if (calendarView === 'custom') return {
      start: dayRange(new Date(`${customFrom}T12:00:00`)).start,
      end: dayRange(new Date(`${customTo}T12:00:00`)).end,
    };
    const days = buildMonthDays(calendarDate);
    return { start: dayRange(days[0]).start, end: dayRange(days[days.length - 1]).end };
  }, [calendarDate, calendarView, customFrom, customTo]);
  const filterRange = useMemo(() => {
    const today = new Date();
    if (dateFilter === 'TODAY') return dayRange(today);
    if (dateFilter === 'TOMORROW') {
      const tomorrow = new Date(today);
      tomorrow.setDate(tomorrow.getDate() + 1);
      return dayRange(tomorrow);
    }
    if (dateFilter === 'WEEK') {
      const start = dayRange(today).start;
      const end = new Date(start);
      end.setDate(end.getDate() + 6);
      end.setHours(23, 59, 59, 999);
      return { start, end };
    }
    if (dateFilter === 'CUSTOM') {
      return {
        start: new Date(`${customFrom}T00:00:00`),
        end: new Date(`${customTo}T23:59:59`),
      };
    }
    return monthRange(today);
  }, [customFrom, customTo, dateFilter]);
  const activeRange = viewMode === 'calendar' ? range : filterRange;
  const appointmentQueryString = useMemo(() => {
    const params = new URLSearchParams();
    if (!isAdmin || activeBranchId) params.set('branchId', activeBranchId);
    if (debouncedSearch) params.set('search', debouncedSearch);
    params.set('dateFrom', new Date(`${localDateKey(activeRange.start)}T00:00:00`).toISOString());
    params.set('dateTo', new Date(`${localDateKey(activeRange.end)}T23:59:59`).toISOString());
    // The calendar needs the complete visible date range in one response.
    params.set('pageSize', '500');
    return params.toString();
  }, [activeBranchId, activeRange.end, activeRange.start, debouncedSearch, isAdmin]);

  const appointmentsQuery = useQuery({
    queryKey: ['appointments', appointmentQueryString],
    queryFn: () => apiRequest<{ data: Appointment[] }>(`/appointments?${appointmentQueryString}`),
    enabled: Boolean(isAdmin || activeBranchId),
  });

  const appointments = useMemo(
    () =>
      [...(appointmentsQuery.data?.data ?? [])].sort(
        (first, second) =>
          new Date(first.appointmentAt).getTime() - new Date(second.appointmentAt).getTime(),
      ).filter((appointment) => appointment.resourceType === 'CONSULTATION'
        && (!visitTypeFilter || appointment.appointmentType === visitTypeFilter)),
    [appointmentsQuery.data, visitTypeFilter],
  );

  const monthDays = useMemo(() => buildMonthDays(calendarDate), [calendarDate]);
  const weekDays = useMemo(() => Array.from({ length: 7 }, (_, index) => {
    const day = new Date(range.start);
    day.setDate(day.getDate() + index);
    return day;
  }), [range.start]);
  const appointmentHours = appointments.map((appointment) => new Date(appointment.appointmentAt).getHours());
  const firstCalendarHour = Math.min(8, ...appointmentHours);
  const lastCalendarHour = Math.max(18, ...appointmentHours);
  const calendarHours = Array.from({ length: lastCalendarHour - firstCalendarHour + 1 }, (_, index) => firstCalendarHour + index);
  const moveCalendar = (direction: -1 | 1) => {
    const next = new Date(calendarDate);
    if (calendarView === 'today') next.setDate(next.getDate() + direction);
    else if (calendarView === 'week') next.setDate(next.getDate() + direction * 7);
    else if (calendarView === 'month') next.setMonth(next.getMonth() + direction);
    setCalendarDate(next);
  };
  const appointmentsByDate = useMemo(() => {
    return appointments.reduce<Record<string, Appointment[]>>((groups, appointment) => {
      const key = localDateKey(new Date(appointment.appointmentAt));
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
  const formResourceType = form.watch('resourceType');
  const formAppointmentAt = form.watch('appointmentAt');
  const formServiceId = form.watch('serviceId');
  const formPackageMasterId = form.watch('packageMasterId');
  const formBookingPlan = form.watch('bookingPlan');
  const formLeadId = form.watch('leadId');
  const formPatientName = form.watch('name');
  const formDurationMinutes = form.watch('durationMinutes') ?? 30;
  const formBufferMinutes = form.watch('bufferMinutes') ?? 0;
  const selectedRoomNumber = form.watch('roomNumber');
  const formDataBranchId = formBranchId || activeBranchId;
  const formAppointmentDate = formAppointmentAt ? new Date(formAppointmentAt) : null;
  const roomAvailabilityRange = useMemo(
    () => (formAppointmentDate && !Number.isNaN(formAppointmentDate.getTime()) ? dayRange(formAppointmentDate) : null),
    [formAppointmentDate],
  );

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
        return { kind: 'service' as const, id: service.id, label: `${service.category ? `${service.category} - ` : ''}${service.name}`, meta: `${service.durationMinutes} min${displayRate ? ` - ${formatCurrency(displayRate)}` : ''}`, rate: displayRate };
      });
    const packageOptions = availablePackageMasters.map((item) => ({ kind: 'package' as const, id: item.id, label: item.name, meta: `${item.totalSessions} sessions - ${formatCurrency(moneyNumber(item.price))}`, rate: moneyNumber(item.price) }));
    return { serviceOptions, packageOptions };
  }, [availablePackageMasters, servicesQuery.data?.data]);
  const selectedTreatmentBillingValue = formPackageMasterId ? `package:${formPackageMasterId}` : formServiceId ? `service:${formServiceId}` : '';
  const selectedLeadForBooking = formLeadId ? { name: formPatientName || 'this lead' } : undefined;
  const roomAppointmentsQuery = useQuery({
    queryKey: [
      'appointment-room-availability',
      formDataBranchId,
      roomAvailabilityRange?.start.toISOString(),
      roomAvailabilityRange?.end.toISOString(),
    ],
    queryFn: () => {
      const params = new URLSearchParams({
        branchId: formDataBranchId,
        dateFrom: roomAvailabilityRange?.start.toISOString() ?? '',
        dateTo: roomAvailabilityRange?.end.toISOString() ?? '',
      });
      return apiRequest<{ data: Appointment[] }>(`/appointments?${params.toString()}`);
    },
    enabled: Boolean(formDataBranchId && roomAvailabilityRange && formResourceType === 'TREATMENT_ROOM'),
  });
  const availableRoomNumbers = useMemo(() => {
    const rooms = [1, 2, 3, 4];
    if (!formAppointmentDate || Number.isNaN(formAppointmentDate.getTime())) return rooms;
    const requestedInterval = {
      start: formAppointmentDate,
      end: addMinutes(formAppointmentDate, Number(formDurationMinutes) + Number(formBufferMinutes)),
    };
    return rooms.filter((room) => {
      return !(roomAppointmentsQuery.data?.data ?? []).some((appointment) => {
        if (appointment.id === editingAppointment?.id) return false;
        if (appointment.branchId !== formDataBranchId) return false;
        if (appointment.resourceType !== 'TREATMENT_ROOM' || appointment.roomNumber !== room) return false;
        if (appointment.status === 'CANCELLED' || appointment.status === 'NO_SHOW') return false;
        const existingStart = new Date(appointment.appointmentAt);
        const existingEnd = addMinutes(
          appointment.endAt ? new Date(appointment.endAt) : addMinutes(existingStart, appointment.durationMinutes),
          appointment.bufferMinutes,
        );
        return intervalsOverlap(requestedInterval, { start: existingStart, end: existingEnd });
      });
    });
  }, [
    editingAppointment?.id,
    formAppointmentDate,
    formBufferMinutes,
    formDataBranchId,
    formDurationMinutes,
    roomAppointmentsQuery.data,
  ]);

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
      if (appointmentType === 'CLINIC_VISIT' || appointmentType === 'VIDEO_CONSULTATION') form.setValue('appointmentType', appointmentType);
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
        values.resourceType === 'CONSULTATION' ? 'Visit: Standard consultation' : selectedService ? `Treatment: ${selectedService.name}` : null,
        packageMaster ? `Package: ${packageMaster.name}` : null,
      ].filter(Boolean).join('\n');
      return apiRequest<{ data: Appointment }>('/appointments', {
        method: 'POST',
        body: JSON.stringify({
          ...values,
          leadId: values.leadId || undefined,
          notes: [bookingSummary, values.notes].filter(Boolean).join('\n\n') || undefined,
          serviceId: values.resourceType === 'CONSULTATION' ? undefined : values.serviceId || undefined,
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
      appointmentAt: toDateTimeLocal(appointment.appointmentAt),
      appointmentType: appointment.appointmentType,
      resourceType: appointment.resourceType ?? 'CONSULTATION',
      roomNumber: appointment.roomNumber ?? undefined,
      notes: appointment.notes ?? '',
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
        appointmentAt: new Date(values.appointmentAt).getTime() !== new Date(editingAppointment.appointmentAt).getTime() ? values.appointmentAt : undefined,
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
    createAppointment.mutate(consultationValues);
  }

  if (appointmentsQuery.isLoading) return <PageSkeleton />;

  return (
    <section className="space-y-6">
      <PageHeader
        title="Appointments"
        description="Consultation and video-consultation calendar. Treatment-room bookings stay in Schedules & Rooms."
        actions={<>
          <div className="relative w-full sm:w-72 lg:w-80">
            <Search className="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground" aria-hidden />
            <Input className="h-10 pl-9" placeholder="Search name or mobile" aria-label="Search appointments" value={search} onChange={(event) => setSearch(event.target.value)} />
          </div>
          {canBookAppointment ? <Button type="button" onClick={() => setShowAppointmentForm(true)}><Plus className="size-4" />Add new appointment</Button> : null}
        </>}
      />

      <Card className="overflow-hidden p-0 sm:p-0">
        <div className="grid items-start lg:grid-cols-[240px_minmax(0,1fr)]">
          <aside className="border-b border-border bg-surface-raised p-5 lg:border-b-0 lg:border-r" aria-label="Appointment filters">
            <div className="mb-6">
              <label htmlFor="appointment-type-filter" className="mb-2 block text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">Visit type</label>
              <Select id="appointment-type-filter" value={visitTypeFilter} onChange={(event) => setVisitTypeFilter(event.target.value)}>
                <option value="">All visits</option>
                {appointmentTypeOptions.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
              </Select>
            </div>
            <div className="border-t border-border pt-5">
              <div className="mb-3 flex items-center justify-between"><p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">Patient queue</p><span className="rounded-control bg-muted px-1.5 text-xs font-semibold text-foreground">{appointments.length}</span></div>
              <div className="space-y-1">
                {appointments.slice(0, 7).map((appointment) => (
                  <button key={appointment.id} type="button" onClick={() => openAppointment(appointment)} className="flex w-full items-center gap-2.5 rounded-card px-2 py-2 text-left transition hover:bg-surface">
                    <span className="grid size-8 shrink-0 place-items-center rounded-full bg-primary-soft text-xs font-semibold text-primary">{(appointment.lead?.name ?? 'P').slice(0, 1).toUpperCase()}</span>
                    <span className="min-w-0"><span className="block truncate text-xs font-semibold text-foreground">{appointment.lead?.name ?? 'Patient'}</span><span className="block truncate text-xs text-muted-foreground">{new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short' }).format(new Date(appointment.appointmentAt))} · {formatTime(appointment.appointmentAt)}</span></span>
                  </button>
                ))}
                {!appointments.length ? <p className="px-2 py-3 text-xs text-muted-foreground">No appointments in this period.</p> : null}
              </div>
            </div>
          </aside>

          <div className="min-w-0 bg-surface">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4 sm:px-6">
              <div className="flex items-center gap-2">
                <span className="inline-flex h-9 items-center gap-2 rounded-control border border-border bg-surface px-3 text-xs font-semibold text-foreground"><CalendarDays className="size-4 text-muted-foreground" aria-hidden />{viewMode === 'calendar' ? calendarView === 'custom' ? 'Custom range' : new Intl.DateTimeFormat('en-IN', { dateStyle: calendarView === 'today' ? 'medium' : undefined, month: calendarView === 'today' ? undefined : 'long', year: calendarView === 'today' ? undefined : 'numeric' }).format(calendarDate) : 'Appointments'}</span>
                {viewMode === 'calendar' && calendarView !== 'custom' ? <><button type="button" onClick={() => moveCalendar(-1)} aria-label={`Previous ${calendarView}`} className="grid size-9 place-items-center rounded-control text-muted-foreground hover:bg-muted"><ChevronLeft className="size-4" /></button><button type="button" onClick={() => moveCalendar(1)} aria-label={`Next ${calendarView}`} className="grid size-9 place-items-center rounded-control text-muted-foreground hover:bg-muted"><ChevronRight className="size-4" /></button></> : null}
                {viewMode === 'calendar' ? <button type="button" onClick={() => { setCalendarDate(new Date()); setCalendarView('today'); }} className="hidden rounded-control px-2.5 py-2 text-xs font-medium text-primary hover:bg-primary-soft sm:inline-flex">Today</button> : null}
              </div>
              <div className="flex items-center gap-2">
                {viewMode === 'calendar' ? <Select aria-label="Calendar layout" className="h-9 w-32 rounded-control text-xs" value={calendarView} onChange={(event) => { const next = event.target.value as 'today' | 'week' | 'month' | 'custom'; setCalendarView(next); if (next === 'today') setCalendarDate(new Date()); }}><option value="today">Today</option><option value="week">Week</option><option value="month">Month</option><option value="custom">Custom range</option></Select> : null}
                <div role="tablist" aria-label="Appointment views" className="inline-flex rounded-control bg-muted p-1">
                  <button type="button" role="tab" aria-selected={viewMode === 'calendar'} onClick={() => setViewMode('calendar')} className={`rounded-control px-3 py-1.5 text-xs font-semibold transition ${viewMode === 'calendar' ? 'bg-surface text-foreground shadow-card' : 'text-muted-foreground hover:text-foreground'}`}>Schedule</button>
                  <button type="button" role="tab" aria-selected={viewMode === 'list'} onClick={() => setViewMode('list')} className={`rounded-control px-3 py-1.5 text-xs font-semibold transition ${viewMode === 'list' ? 'bg-surface text-foreground shadow-card' : 'text-muted-foreground hover:text-foreground'}`}>List</button>
                </div>
              </div>
            </div>

            {viewMode === 'calendar' && calendarView === 'custom' ? (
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

        {viewMode === 'list' ? (
          <div className="flex flex-wrap items-center gap-2 border-b border-border py-3">
            {(
              [
                { value: 'TODAY', label: 'Today' },
                { value: 'TOMORROW', label: 'Tomorrow' },
                { value: 'WEEK', label: 'Next 7 days' },
                { value: 'MONTH', label: 'This month' },
                { value: 'CUSTOM', label: 'Custom range' },
              ] as const
            ).map((option) => (
              <Button
                key={option.value}
                type="button"
                variant={dateFilter === option.value ? 'primary' : 'secondary'}
                onClick={() => setDateFilter(option.value)}
              >
                {option.label}
              </Button>
            ))}
            {dateFilter === 'CUSTOM' ? (
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  type="date"
                  aria-label="From date"
                  value={customFrom}
                  onChange={(event) => { const next = event.target.value; if (!next) return; setCustomFrom(next); if (next > customTo) setCustomTo(next); }}
                />
                <span className="text-sm text-muted-foreground">to</span>
                <Input
                  type="date"
                  aria-label="To date"
                  value={customTo}
                  min={customFrom}
                  onChange={(event) => { if (event.target.value) setCustomTo(event.target.value); }}
                />
              </div>
            ) : null}
            <span className="ml-auto text-xs text-muted-foreground">
              {formatDate(localDateKey(activeRange.start))} - {formatDate(localDateKey(activeRange.end))}
            </span>
          </div>
        ) : null}

        {viewMode === 'calendar' && calendarView === 'custom' ? (
          <div className="max-h-[75vh] overflow-y-auto px-5 py-5 sm:px-6">
            {appointments.length ? <div className="space-y-6">
              {Object.entries(appointmentsByDate).sort(([first], [second]) => first.localeCompare(second)).map(([date, dayAppointments]) => (
                <section key={date} aria-label={`${formatDate(date)} appointments`}>
                  <div className="mb-3 flex items-center justify-between border-b border-border pb-2"><h3 className="text-sm font-semibold text-foreground">{formatDate(date)}</h3><span className="text-xs text-muted-foreground">{dayAppointments.length} appointment{dayAppointments.length === 1 ? '' : 's'}</span></div>
                  <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                    {dayAppointments.map((appointment) => <button key={appointment.id} type="button" onClick={() => openAppointment(appointment)} className={`rounded-card border p-3 text-left transition hover:brightness-[0.98] ${calendarCardClass(appointment)}`}>
                      <span className="flex items-center justify-between gap-2"><span className="min-w-0 break-words text-sm font-semibold text-foreground">{appointment.lead?.name ?? 'Patient'}</span><span className="shrink-0 text-xs font-semibold tabular-nums text-foreground">{formatTime(appointment.appointmentAt)}</span></span>
                      <span className="mt-1 block text-xs text-muted-foreground">{appointment.service?.name ?? optionLabel(appointmentTypeOptions, appointment.appointmentType)} · {appointment.durationMinutes} min</span>
                      <span className="mt-2 block text-xs text-muted-foreground">{optionLabel(appointmentStatuses, appointment.status)}{appointment.doctor?.name ? ` · ${appointment.doctor.name}` : ''}</span>
                    </button>)}
                  </div>
                </section>
              ))}
            </div> : <div className="grid min-h-80 place-items-center rounded-dialog border border-dashed border-border px-4 text-center text-sm text-muted-foreground">No appointments in the selected date range.</div>}
          </div>
        ) : null}

        {viewMode === 'calendar' && calendarView === 'today' ? (
          <div className="max-h-[75vh] overflow-y-auto" aria-label={`${formatDate(localDateKey(calendarDate))} appointment timeline`}>
            <div className="flex items-center justify-between border-b border-border bg-surface-raised px-5 py-3 sm:px-6">
              <div><h3 className="text-sm font-semibold text-foreground">{formatDate(localDateKey(calendarDate))}</h3><p className="text-xs text-muted-foreground">Detailed daily appointment schedule</p></div>
              <span className="rounded-full bg-primary-soft px-3 py-1 text-xs font-semibold text-primary">{(appointmentsByDate[localDateKey(calendarDate)] ?? []).length} appointments</span>
            </div>
            {calendarHours.map((hour) => {
              const visits = (appointmentsByDate[localDateKey(calendarDate)] ?? []).filter((appointment) => new Date(appointment.appointmentAt).getHours() === hour);
              return <div key={`today-${hour}`} className="grid min-h-24 grid-cols-[72px_minmax(0,1fr)] border-b border-border sm:grid-cols-[92px_minmax(0,1fr)]">
                <div className="border-r border-border px-2 py-4 text-right text-xs font-medium tabular-nums text-muted-foreground">{new Intl.DateTimeFormat('en-IN', { hour: '2-digit', hour12: true }).format(new Date(2026, 0, 1, hour))}</div>
                <div className="grid gap-2 p-2 sm:grid-cols-2 sm:p-3 xl:grid-cols-3">
                  {visits.map((appointment) => <button key={appointment.id} type="button" onClick={() => openAppointment(appointment)} className={`flex min-w-0 flex-col gap-2 rounded-card border p-3 text-left transition hover:brightness-[0.98] ${calendarCardClass(appointment)}`}>
                    <span className="flex min-w-0 items-center justify-between gap-2"><span className="min-w-0 break-words text-sm font-semibold text-foreground">{appointment.lead?.name ?? 'Patient'}</span><span className="shrink-0 text-xs font-semibold tabular-nums text-foreground">{formatTime(appointment.appointmentAt)}</span></span>
                    <span className="text-xs text-muted-foreground">{appointment.service?.name ?? optionLabel(appointmentTypeOptions, appointment.appointmentType)} · {appointment.durationMinutes} min</span>
                    <span className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground"><span>{appointment.doctor?.name ?? appointment.branch?.name ?? 'Clinic'}</span><span className="font-medium text-foreground">{optionLabel(appointmentStatuses, appointment.status)}</span></span>
                  </button>)}
                </div>
              </div>;
            })}
          </div>
        ) : null}

        {viewMode === 'calendar' && calendarView === 'week' ? (
          <div className="max-h-[75vh] overflow-auto">
            <div className="grid min-w-[900px] grid-cols-[68px_repeat(7,minmax(112px,1fr))] text-xs">
              <div className="flex items-center justify-center border-b border-r border-border bg-surface text-xs font-medium text-muted-foreground">GMT+5:30</div>
              {weekDays.map((day) => {
                const today = localDateKey(day) === localDateKey(new Date());
                return <button key={localDateKey(day)} type="button" onClick={() => { setSelectedDate(localDateKey(day)); setShowDateAppointments(true); }} className="border-b border-r border-border bg-surface px-2 py-3 text-center hover:bg-muted/60"><span className="block text-xs font-medium uppercase tracking-wide text-muted-foreground">{new Intl.DateTimeFormat('en-IN', { weekday: 'short' }).format(day)}</span><span className={`mx-auto mt-1 grid size-7 place-items-center rounded-full text-sm font-semibold ${today ? 'bg-primary text-white' : 'text-foreground'}`}>{day.getDate()}</span></button>;
              })}
              {calendarHours.flatMap((hour) => [
                <div key={`time-${hour}`} className="border-b border-r border-border bg-surface px-2 pt-2 text-right text-xs font-medium tabular-nums text-muted-foreground">{new Intl.DateTimeFormat('en-IN', { hour: '2-digit', hour12: true }).format(new Date(2026, 0, 1, hour))}</div>,
                ...weekDays.map((day) => {
                  const key = localDateKey(day);
                  const visits = (appointmentsByDate[key] ?? []).filter((appointment) => new Date(appointment.appointmentAt).getHours() === hour);
                  return <div key={`${key}-${hour}`} className="min-h-24 space-y-1 border-b border-r border-border bg-surface p-1 hover:bg-primary-soft/50">
                    {visits.map((appointment) => <button key={appointment.id} type="button" onClick={() => openAppointment(appointment)} className={`w-full rounded-control border px-2 py-2 text-left shadow-card transition hover:brightness-[0.98] ${calendarCardClass(appointment)}`}>
                      <span className="flex items-center gap-1.5"><span className="grid size-5 shrink-0 place-items-center rounded-full bg-white/80 text-xs font-bold text-foreground">{(appointment.lead?.name ?? 'P').slice(0, 1).toUpperCase()}</span><span className="truncate text-xs font-semibold text-foreground">{appointment.lead?.name ?? 'Patient'}</span></span>
                      <span className="mt-1 block truncate text-xs text-muted-foreground">{appointment.service?.name ?? (appointment.appointmentType === 'VIDEO_CONSULTATION' ? 'Video consultation' : 'Consultation')}</span>
                      <span className="mt-2 block text-xs font-medium tabular-nums text-muted-foreground">{formatTime(appointment.appointmentAt)} · {appointment.durationMinutes} min</span>
                    </button>)}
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
              const key = localDateKey(day);
              const dayAppointments = appointmentsByDate[key] ?? [];
              const isCurrentMonth = monthKey(day) === monthKey(calendarDate);
              const isToday = key === localDateKey(new Date());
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
                      {day.getDate()}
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
                        className={`truncate rounded-control px-2 py-1 text-xs ${statusClass(appointment.status)}`}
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

        {viewMode === 'list' ? (
          <AppointmentList
            appointments={appointments}
            onSelect={openAppointment}
            onEdit={startEdit}
            onAction={(appointment, action) =>
              updateAppointment.mutate({ id: appointment.id, values: appointmentActionPayload(action) })
            }
          />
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
                  {formatDate(localDateKey(new Date(selectedAppointment.appointmentAt)))} -{' '}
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
                label="Type"
                value={optionLabel(appointmentTypeOptions, selectedAppointment.appointmentType)}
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
              <DeleteRecordButton kind="appointment" id={selectedAppointment.id} what="appointment" className="h-10 px-4 text-sm" name={`${selectedAppointment.lead?.name ?? 'Appointment'} · ${formatDate(localDateKey(new Date(selectedAppointment.appointmentAt)))} ${formatTime(selectedAppointment.appointmentAt)}`} onDeleted={() => setSelectedAppointment(null)} />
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
                  <Select {...form.register('roomNumber')} disabled={!formAppointmentAt || roomAppointmentsQuery.isLoading}>
                    <option value="">
                      {!formAppointmentAt
                        ? 'Select date and time first'
                        : roomAppointmentsQuery.isLoading
                          ? 'Checking room availability...'
                          : availableRoomNumbers.length
                            ? 'Select available room'
                            : 'No rooms available'}
                    </option>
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
              {formResourceType === 'TREATMENT_ROOM' ? (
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
                <span className="text-sm font-medium">Appointment type</span>
                <Select {...form.register('appointmentType')}>
                  {appointmentTypeOptions.map((type) => (
                    <option key={type.value} value={type.value}>
                      {type.label}
                    </option>
                  ))}
                </Select>
              </label>
              <label className="order-3 block space-y-2">
                <span className="text-sm font-medium">Date and time</span>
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
                            const date = current ? new Date(current) : new Date();
                            date.setMinutes(date.getMinutes() + 30);
                            form.setValue('appointmentAt', toDateTimeLocal(date.toISOString()), { shouldDirty: true, shouldValidate: true });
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


function AppointmentList({
  appointments,
  onSelect,
  onEdit,
  onAction,
}: {
  appointments: Appointment[];
  onSelect: (appointment: Appointment) => void;
  onEdit: (appointment: Appointment) => void;
  onAction: (appointment: Appointment, action: AppointmentWorkflowAction) => void;
}) {
  return (
    <div className="mt-4 space-y-3">
      {appointments.map((appointment) => (
        <div
          key={appointment.id}
          className="grid gap-3 rounded-dialog border border-border bg-surface p-3.5 transition-colors hover:border-primary/30 sm:p-4 lg:grid-cols-[minmax(0,1fr)_auto_auto] lg:items-center"
        >
          <button type="button" className="flex min-w-0 items-start gap-3 rounded-control text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary sm:gap-4" onClick={() => onSelect(appointment)} aria-label={`View appointment for ${appointment.lead?.name ?? 'Patient'}`}>
            <span className="flex min-w-[92px] shrink-0 items-center gap-2 rounded-card bg-primary-soft px-3 py-2 text-sm font-semibold tabular-nums text-primary">
              <Clock className="size-4 shrink-0" aria-hidden />
              {formatTime(appointment.appointmentAt)}
            </span>
            <span className="min-w-0 py-0.5">
              <span className="block text-[15px] font-semibold leading-6 text-foreground [overflow-wrap:anywhere]">{appointment.lead?.name ?? 'Patient'}</span>
              <span className="mt-1 flex flex-wrap gap-1.5 text-xs leading-5 text-muted-foreground [&>span]:rounded-control [&>span]:bg-muted/60 [&>span]:px-1.5">
                {appointment.lead?.mobile ? <span>{appointment.lead.mobile}</span> : null}
                {appointment.branch?.name ? <span>{appointment.branch.name}</span> : null}
                {appointment.lead?.source ? <span className="capitalize">{appointment.lead.source.replaceAll('_', ' ').toLowerCase()}</span> : null}
                <span>{appointment.resourceType === 'TREATMENT_ROOM' ? `Room ${appointment.roomNumber}` : 'Consultation'}</span>
              </span>
            </span>
          </button>
          <AppointmentWorkflowActions
            appointment={appointment}
            onReschedule={() => onEdit(appointment)}
            onAction={(action) => onAction(appointment, action)}
            showActionDropdown={false}
          />
          <div className="flex lg:justify-end">
            <DeleteRecordButton kind="appointment" id={appointment.id} what="appointment" name={`${appointment.lead?.name ?? 'Patient'} · ${formatDate(localDateKey(new Date(appointment.appointmentAt)))} ${formatTime(appointment.appointmentAt)}`} />
          </div>
        </div>
      ))}
      {!appointments.length ? (
        <div className="rounded-control border border-dashed border-border px-4 py-10 text-center text-sm text-muted-foreground">
          No appointments found.
        </div>
      ) : null}
    </div>
  );
}

function AppointmentWorkflowActions({ appointment, onReschedule, onAction, showActionDropdown = true }: { appointment: Appointment; onReschedule: () => void; onAction: (action: AppointmentWorkflowAction) => void; showActionDropdown?: boolean }) {
  const { session } = useSessionStore();
  const isReceptionist = session?.user.role === 'RECEPTIONIST';
  const finished = ['CHECKED_IN', 'WAITING', 'IN_CONSULTATION', 'COMPLETED', 'NO_SHOW', 'CANCELLED'].includes(appointment.status);
  const canRecordArrival = isReceptionist && ['SCHEDULED', 'CONFIRMATION_PENDING', 'CONFIRMED'].includes(appointment.status);
  return <div className="flex flex-wrap gap-2" onClick={(event) => event.stopPropagation()}>
    {canRecordArrival ? <Button type="button" variant="secondary" onClick={onReschedule}><RotateCcw className="size-4" />Reschedule</Button> : null}
    {canRecordArrival && showActionDropdown ? <Select aria-label="Appointment action" value="" onChange={(event) => { if (event.target.value) onAction(event.target.value as 'ARRIVED' | 'NOT_ARRIVED' | 'CANCELLED'); }}><option value="">Action</option><option value="ARRIVED">Arrived</option><option value="NOT_ARRIVED">Not arrived</option><option value="CANCELLED">Cancelled</option></Select> : <StatusBadge tone={['CHECKED_IN', 'COMPLETED'].includes(appointment.status) ? 'success' : ['NO_SHOW', 'CANCELLED'].includes(appointment.status) ? 'danger' : ['WAITING', 'IN_CONSULTATION'].includes(appointment.status) ? 'info' : 'neutral'} className="capitalize">{(appointment.status === 'CHECKED_IN' ? 'ARRIVED' : !showActionDropdown || finished ? appointment.status.replaceAll('_', ' ') : 'PENDING').toLowerCase()}</StatusBadge>}
    {isReceptionist && appointment.status === 'CHECKED_IN' ? <Button type="button" onClick={() => onAction('CHECK_IN')}>Check in</Button> : null}
  </div>;
}

function AppointmentDetail({ label, value }: { label: string; value: string | number }) {
  return <DetailField label={label} value={value} />;
}
