'use client';

import { useState } from 'react';
import { DeleteRecordButton, EditButton } from '@/components/ui/record-actions';
import { formatClinicDateTime } from '@/lib/clinic-time';
import type { Appointment } from '@/types/appointment';
import type { Branch } from '@/types/branch';
import { ConsultationBookingDialog } from './consultation-booking-dialog';

export function AppointmentRecordActions({ appointment, branches, canEdit, onChanged, name, className }: { appointment: Appointment; branches: Branch[]; canEdit: boolean; onChanged?: () => void; name?: string; className?: string }) {
  const [editing, setEditing] = useState(false);
  const patientName = name ?? appointment.lead?.patient?.fullName ?? appointment.lead?.name ?? 'Appointment';
  const label = `${patientName} · ${formatClinicDateTime(appointment.appointmentAt)}`;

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
