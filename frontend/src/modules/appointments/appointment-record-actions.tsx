'use client';

import { useState } from 'react';
import { DeleteRecordButton, EditButton } from '@/components/ui/record-actions';
import type { Appointment } from '@/types/appointment';
import type { Branch } from '@/types/branch';
import { ConsultationBookingDialog } from './consultation-booking-dialog';

const when = (value: string) => new Date(value).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });

export function AppointmentRecordActions({ appointment, branches, canEdit, onChanged, name, className }: { appointment: Appointment; branches: Branch[]; canEdit: boolean; onChanged?: () => void; name?: string; className?: string }) {
  const [editing, setEditing] = useState(false);
  const patientName = name ?? appointment.lead?.patient?.fullName ?? appointment.lead?.name ?? 'Appointment';
  const label = `${patientName} · ${when(appointment.appointmentAt)}`;

  return <div className={className ?? 'flex flex-wrap items-center gap-1.5'} onClick={(event) => event.stopPropagation()}>
    {canEdit ? <EditButton onClick={() => setEditing(true)} /> : null}
    <DeleteRecordButton kind="appointment" id={appointment.id} what="appointment" name={label} onDeleted={onChanged} />
    {editing ? <ConsultationBookingDialog
      appointment={appointment}
      branches={branches}
      initialBranchId={appointment.branchId}
      initialName={patientName}
      onClose={() => setEditing(false)}
      onSaved={() => { setEditing(false); onChanged?.(); }}
    /> : null}
  </div>;
}
