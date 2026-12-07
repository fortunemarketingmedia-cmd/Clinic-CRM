'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import { EditRecordDialog, RecordDialog, fromLocalInput, toDateInput, toDateTimeInput, withoutEmpty } from '@/components/ui/record-actions';
import { apiRequest } from '@/services/api';
import type { ClinicalEncounter, Patient360 } from '@/types/clinical';
import type { Branch } from '@/types/branch';
import type { Patient, PatientSession, TreatmentPackage } from '@/types/patient';

import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { clientProfileSchema, clinicDateLabel } from '@/lib/client-profile';
import { ClientProfileForm, patientProfileValues, profileIssues } from './client-profile-form';

// Edit dialogs for the records shown on a patient's file. Delete buttons use DeleteRecordButton directly.

export function PatientEditDialog({ patient, onClose, onSaved }: { patient: Patient; onClose: () => void; onSaved?: () => void }) {
  const detail = useQuery({
    queryKey: ['patient-edit-details', patient.id],
    queryFn: () => apiRequest<{ data: Patient }>(`/patients/${patient.id}`),
    initialData: patient.medicalProfile !== undefined ? { data: patient } : undefined,
  });
  const current = detail.data?.data;
  if (!current) return <RecordDialog title="Edit Patient Details" onClose={onClose} footer={<Button variant="secondary" onClick={onClose}>Close</Button>}>
    <p className="text-sm">{detail.isError ? 'Patient details could not be loaded.' : 'Loading patient details…'}</p>
  </RecordDialog>;
  return <PatientProfileEditor patient={current} onClose={onClose} onSaved={onSaved} />;
}

function PatientProfileEditor({ patient, onClose, onSaved }: { patient: Patient; onClose: () => void; onSaved?: () => void }) {
  const id = useId();
  const [values, setValues] = useState(() => patientProfileValues(patient));
  const [branchId, setBranchId] = useState(patient.branchId);
  const [errors, setErrors] = useState<ReturnType<typeof profileIssues>>({});
  const branches = useQuery({ queryKey: ['branches'], queryFn: () => apiRequest<{ data: Branch[] }>('/branches') });
  const options = new Map((branches.data?.data ?? []).map((branch) => [branch.id, branch.name]));
  if (!options.has(patient.branchId)) options.set(patient.branchId, patient.branch?.name ?? 'Current branch');
  const save = useMutation({
    mutationFn: (profile: typeof values) => apiRequest(`/patients/${patient.id}`, {
      method: 'PATCH', body: JSON.stringify({ branchId, clientProfile: profile }),
    }),
    onSuccess: () => { onSaved?.(); onClose(); },
  });

  return <RecordDialog wide title="Edit Patient Details" subtitle={patient.patientNo} onClose={onClose} footer={<>
    <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
    <Button type="submit" form={id} disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save changes'}</Button>
  </>}>
    <form id={id} noValidate onSubmit={(event) => {
      event.preventDefault();
      if (save.isPending) return;
      const parsed = clientProfileSchema.safeParse(values);
      setErrors(parsed.success ? {} : profileIssues(parsed.error.issues));
      if (parsed.success) save.mutate(parsed.data);
    }}>
      <ClientProfileForm values={values} onChange={setValues} errors={errors}
        registrationDate={clinicDateLabel(new Date(patient.registeredAt ?? patient.createdAt))}
        signatureOnFile={patient.intakeAttestation?.signature} legacyProfile={patient.medicalProfile} />
      <label className="mt-4 grid max-w-xs gap-1 border-t pt-3 text-sm font-medium">Assigned Branch
        <Select value={branchId} onChange={(event) => setBranchId(event.target.value)}>
          {[...options].map(([value, label]) => <option value={value} key={value}>{label}</option>)}
        </Select>
      </label>
      {branches.isError ? <p className="mt-2 text-sm text-red-700">Branch choices could not be loaded.</p> : null}
      {save.isError ? <p role="alert" className="mt-2 text-sm text-red-700">{save.error.message}</p> : null}
    </form>
  </RecordDialog>;
}

export function TreatmentRecordEditDialog({ patientId, session, onClose, onSaved }: { patientId: string; session: PatientSession; onClose: () => void; onSaved?: () => void }) {
  return <EditRecordDialog
    wide
    title="Edit treatment record"
    initial={{ treatmentType: session.treatmentType, visitDate: toDateTimeInput(session.visitDate), doctorConsulted: session.doctorConsulted ?? '', chiefComplaint: session.chiefComplaint ?? '', diagnosis: session.diagnosis ?? '', treatmentSuggested: session.treatmentSuggested ?? '', treatmentTaken: session.treatmentTaken ?? '', medicinesPrescribed: session.medicinesPrescribed ?? '', followupDate: toDateInput(session.followupDate), notes: session.notes ?? '' }}
    fields={[
      { name: 'treatmentType', label: 'Record type', type: 'select', required: true, options: ['CONSULTATION', 'VIDEO_CONSULTATION', 'TREATMENT_ROOM', 'PROCEDURE', 'FOLLOW_UP', 'OTHER'].map((value) => ({ value, label: value.replaceAll('_', ' ') })) },
      { name: 'visitDate', label: 'Visit date & time', type: 'datetime', required: true },
      { name: 'doctorConsulted', label: 'Doctor / provider' },
      { name: 'chiefComplaint', label: 'Chief complaint' },
      { name: 'diagnosis', label: 'Diagnosis' },
      { name: 'treatmentSuggested', label: 'Treatment suggested' },
      { name: 'treatmentTaken', label: 'Treatment taken' },
      { name: 'medicinesPrescribed', label: 'Medicines prescribed', type: 'textarea' },
      { name: 'followupDate', label: 'Follow-up date', type: 'date' },
      { name: 'notes', label: 'Notes', type: 'textarea' },
    ]}
    onSubmit={(values) => apiRequest(`/patients/${patientId}/sessions/${session.id}`, { method: 'PATCH', body: JSON.stringify(withoutEmpty({ ...values, visitDate: fromLocalInput(values.visitDate), followupDate: fromLocalInput(values.followupDate) })) })}
    onClose={onClose}
    onSaved={onSaved}
  />;
}

export function EncounterEditDialog({ encounter, onClose, onSaved }: { encounter: ClinicalEncounter; onClose: () => void; onSaved?: () => void }) {
  return <EditRecordDialog
    wide
    title="Edit consultation note"
    subtitle={`Dr. ${encounter.doctor.name}`}
    initial={{ type: encounter.type, visitDate: toDateTimeInput(encounter.visitDate), chiefComplaint: encounter.chiefComplaint ?? '', history: encounter.history ?? '', examination: encounter.examination ?? '', assessment: encounter.assessment ?? '', diagnosis: encounter.diagnosis ?? '', treatmentAdvised: encounter.treatmentAdvised ?? '', procedurePerformed: encounter.procedurePerformed ?? '', followUpPlan: encounter.followUpPlan ?? '', clinicalNotes: encounter.clinicalNotes ?? '' }}
    fields={[
      { name: 'type', label: 'Encounter type', type: 'select', required: true, options: ['CONSULTATION', 'VIDEO_CONSULTATION', 'FOLLOW_UP_CONSULTATION', 'PROCEDURE', 'TREATMENT_SESSION', 'REVIEW', 'EMERGENCY_REVIEW', 'OTHER'].map((value) => ({ value, label: value.replaceAll('_', ' ') })) },
      { name: 'visitDate', label: 'Visit date & time', type: 'datetime', required: true },
      { name: 'chiefComplaint', label: 'Chief complaint' },
      { name: 'history', label: 'History', type: 'textarea' },
      { name: 'examination', label: 'Examination', type: 'textarea' },
      { name: 'assessment', label: 'Assessment', type: 'textarea' },
      { name: 'diagnosis', label: 'Diagnosis' },
      { name: 'treatmentAdvised', label: 'Treatment advised' },
      { name: 'procedurePerformed', label: 'Procedure performed' },
      { name: 'followUpPlan', label: 'Follow-up plan' },
      { name: 'clinicalNotes', label: 'Clinical notes', type: 'textarea' },
    ]}
    onSubmit={(values) => apiRequest(`/clinical/encounters/${encounter.id}`, { method: 'PATCH', body: JSON.stringify(withoutEmpty({ ...values, visitDate: fromLocalInput(values.visitDate) })) })}
    onClose={onClose}
    onSaved={onSaved}
  />;
}

export function PackageEditDialog({ item, onClose, onSaved }: { item: TreatmentPackage; onClose: () => void; onSaved?: () => void }) {
  return <EditRecordDialog
    title="Edit package"
    subtitle={`${item.completedSessions} of ${item.totalSessions} sessions used`}
    initial={{ name: item.name, totalSessions: String(item.totalSessions), expiryDate: toDateInput(item.expiryDate), notes: item.notes ?? '' }}
    fields={[
      { name: 'name', label: 'Package name', required: true },
      { name: 'totalSessions', label: 'Total sessions', type: 'number', min: Math.max(1, item.completedSessions), required: true, hint: 'Cannot be lower than the sessions already used.' },
      { name: 'expiryDate', label: 'Valid until', type: 'date' },
      { name: 'notes', label: 'Notes', type: 'textarea' },
    ]}
    onSubmit={(values) => apiRequest(`/billing/patient-packages/${item.id}`, { method: 'PATCH', body: JSON.stringify({ name: values.name.trim(), totalSessions: Number(values.totalSessions), expiryDate: values.expiryDate ? fromLocalInput(values.expiryDate) : null, notes: values.notes }) })}
    onClose={onClose}
    onSaved={onSaved}
  />;
}

export function InvoiceEditDialog({ invoice, onClose, onSaved }: { invoice: Patient360['invoices'][number]; onClose: () => void; onSaved?: () => void }) {
  return <EditRecordDialog
    title="Edit invoice"
    subtitle={`${invoice.invoiceNo} · amounts and items stay as billed`}
    initial={{ invoiceDate: toDateInput(invoice.invoiceDate), dueDate: toDateInput(invoice.dueDate), notes: invoice.notes ?? '', terms: invoice.terms ?? '' }}
    fields={[
      { name: 'invoiceDate', label: 'Invoice date', type: 'date', required: true },
      { name: 'dueDate', label: 'Due date', type: 'date' },
      { name: 'notes', label: 'Notes', type: 'textarea' },
      { name: 'terms', label: 'Terms', type: 'textarea' },
    ]}
    onSubmit={(values) => apiRequest(`/billing/invoices/${invoice.id}`, { method: 'PATCH', body: JSON.stringify({ invoiceDate: fromLocalInput(values.invoiceDate), dueDate: values.dueDate ? fromLocalInput(values.dueDate) : null, notes: values.notes, terms: values.terms }) })}
    onClose={onClose}
    onSaved={onSaved}
  />;
}
