'use client';

import { useMutation } from '@tanstack/react-query';
import { CalendarClock } from 'lucide-react';
import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { RecordDialog, toDateTimeInput } from '@/components/ui/record-actions';
import { Select } from '@/components/ui/select';
import { apiRequest } from '@/services/api';
import type { Appointment } from '@/types/appointment';
import type { Branch } from '@/types/branch';

const consultationDurationMinutes = 30;
const consultationBufferMinutes = 10;

function supportedSource(source: string) {
  return source === 'WEBSITE' || source === 'WALK_IN' || source === 'PHONE_CALL' ? source : 'PHONE_CALL';
}

/** The patient record uses the same compact fields for booking and editing an appointment. */
export function ConsultationBookingDialog({
  branches,
  initialBranchId,
  initialName = '',
  initialMobile = '',
  initialAddress = '',
  initialSource = 'PHONE_CALL',
  initialDate = new Date(),
  appointment,
  onClose,
  onSaved,
}: {
  branches: Branch[];
  initialBranchId: string;
  initialName?: string;
  initialMobile?: string;
  initialAddress?: string;
  initialSource?: string;
  initialDate?: Date;
  appointment?: Appointment;
  onClose: () => void;
  onSaved: () => void;
}) {
  const formId = useId();
  const [branchId, setBranchId] = useState(appointment?.branchId ?? initialBranchId);
  const [appointmentType, setAppointmentType] = useState<'CLINIC_VISIT' | 'VIDEO_CONSULTATION'>(appointment?.appointmentType ?? 'CLINIC_VISIT');
  const [appointmentAt, setAppointmentAt] = useState(toDateTimeInput(appointment?.appointmentAt ?? initialDate));
  const [notes, setNotes] = useState(appointment?.notes ?? '');
  const originalTime = appointment ? new Date(appointment.appointmentAt).getTime() : null;
  const selectedTime = appointmentAt ? new Date(appointmentAt).getTime() : NaN;
  const valid = Boolean(branchId && appointmentAt && Number.isFinite(selectedTime) && (appointment || (initialName.trim().length >= 2 && initialMobile.trim().length >= 8)));
  const changed = !appointment || branchId !== appointment.branchId || appointmentType !== appointment.appointmentType || selectedTime !== originalTime || notes !== (appointment.notes ?? '');

  const save = useMutation({
    mutationFn: () => apiRequest(appointment ? `/appointments/${appointment.id}` : '/appointments', {
      method: appointment ? 'PATCH' : 'POST',
      body: JSON.stringify(appointment ? {
        branchId: branchId !== appointment.branchId ? branchId : undefined,
        appointmentAt: selectedTime !== originalTime ? appointmentAt : undefined,
        appointmentType: appointmentType !== appointment.appointmentType ? appointmentType : undefined,
        notes: notes !== (appointment.notes ?? '') ? notes : undefined,
      } : {
        name: initialName.trim(),
        mobile: initialMobile.trim(),
        address: initialAddress.trim() || undefined,
        source: supportedSource(initialSource),
        branchId,
        appointmentAt,
        appointmentType,
        resourceType: 'CONSULTATION',
        durationMinutes: consultationDurationMinutes,
        bufferMinutes: consultationBufferMinutes,
        notes: notes.trim() || undefined,
      }),
    }),
    onSuccess: onSaved,
  });

  const title = appointment ? 'Edit appointment' : 'Book appointment';
  return <RecordDialog title={title} subtitle={initialName || appointment?.lead?.name || 'Patient appointment'} onClose={onClose} wide footer={<>
    <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
    <Button type="submit" form={formId} disabled={!valid || !changed || save.isPending}><CalendarClock className="size-4" />{save.isPending ? 'Saving…' : appointment ? 'Save changes' : 'Book appointment'}</Button>
  </>}>
    <form id={formId} className="grid gap-4 sm:grid-cols-2" onSubmit={(event) => { event.preventDefault(); if (valid && changed) save.mutate(); }}>
      <label className="grid gap-1.5 text-sm font-medium">Branch<Select value={branchId} onChange={(event) => setBranchId(event.target.value)}><option value="">Select branch</option>{branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</Select></label>
      <label className="grid gap-1.5 text-sm font-medium">Appointment type<Select value={appointmentType} onChange={(event) => setAppointmentType(event.target.value as typeof appointmentType)}><option value="CLINIC_VISIT">In-clinic consultation</option><option value="VIDEO_CONSULTATION">Video consultation</option></Select></label>
      <label className="grid gap-1.5 text-sm font-medium sm:col-span-2">Date and time<Input type="datetime-local" value={appointmentAt} onChange={(event) => setAppointmentAt(event.target.value)} required /></label>
      <label className="grid gap-1.5 text-sm font-medium sm:col-span-2">Notes <span className="font-normal text-muted-foreground">(optional)</span><textarea className="min-h-24 rounded-card border border-border bg-surface px-3 py-2 text-sm font-normal outline-none focus:border-primary focus:ring-2 focus:ring-primary/15" value={notes} onChange={(event) => setNotes(event.target.value)} /></label>
      {!appointment && (!initialName.trim() || !initialMobile.trim()) ? <p role="alert" className="text-sm text-danger sm:col-span-2">Add the patient’s name and mobile number to their record before booking.</p> : null}
      {save.isError ? <p role="alert" className="rounded-card bg-danger-soft p-3 text-sm text-danger sm:col-span-2">{save.error.message}</p> : null}
    </form>
  </RecordDialog>;
}
