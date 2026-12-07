'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import { CheckCircle2, Plus } from 'lucide-react';
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { useForm, type UseFormReturn } from 'react-hook-form';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { SignaturePad } from '@/components/ui/signature-pad';
import {
  MARITAL_STATUS_OPTIONS,
  MENSTRUAL_HISTORY_OPTIONS,
  PREGNANCY_STATUS_OPTIONS,
  SCAR_HISTORY_OPTIONS,
  SEX_OPTIONS,
} from '@/constants/patient-options';
import { publicApiRequest } from '@/services/public-api';
import type { FormField, FormTemplate } from '@/types/forms';

const qrSchema = z.object({
  branchId: z.string().optional(),
  referredBy: z.string().optional(),
  fullName: z.string().trim().min(2, 'Full name is required'),
  email: z.preprocess((value) => typeof value === 'string' ? value.trim() || undefined : value, z.email().optional()),
  dateOfBirth: z.preprocess((value) => value === '' ? undefined : value, z.iso.date().optional()),
  age: z.preprocess((value) => value === '' ? undefined : value, z.coerce.number().int().positive().max(120).optional()),
  sex: z.preprocess((value) => value === '' ? undefined : value, z.enum(['MALE', 'FEMALE', 'OTHER']).optional()),
  mobile: z.string().trim().min(8, 'Contact number is required'),
  address: z.string().optional(),
  maritalStatus: z.string().optional(),
  occupation: z.string().optional(),
  skinConcern: z.string().optional(),
  hairConcern: z.string().optional(),
  medicalHistory: z.string().optional(),
  currentMedications: z.string().optional(),
  allergyToDrugs: z.string().optional(),
  keloidOrHypertrophicScar: z.string().optional(),
  productsCurrentlyUsed: z.string().optional(),
  menstrualHistory: z.string().optional(),
  pregnancyStatus: z.string().optional(),
  notes: z.string().optional(),
}).catchall(z.unknown());

type QrFormValues = z.infer<typeof qrSchema>;

type RegistrationPreview = {
  patientNo: string;
  fullName: string;
  mobile: string;
  branch: { name: string } | null;
  branches?: Array<{ id: string; name: string }>;
  formTemplate?: FormTemplate | null;
};

type RegistrationResult = { key: string; submitted: true; patientNo: string } | { key: string; submitted: false; message: string };
type Draft = { id: number; key?: string; result?: RegistrationResult };
type RegistrationEditor = { validate: () => QrFormValues | undefined };

export function QrRegistrationForm({ token, onSuccess, initialBranchId }: { token: string; onSuccess?: () => void; initialBranchId?: string }) {
  const clinic = token === 'clinic';
  const path = `/public/qr/${encodeURIComponent(token)}`;
  const registrationQuery = useQuery({
    queryKey: ['qr-registration', token],
    queryFn: () => publicApiRequest<{ data: RegistrationPreview }>(path),
  });
  const editors = useRef(new Map<number, RegistrationEditor>());
  const nextId = useRef(1);
  const [drafts, setDrafts] = useState<Draft[]>([{ id: 0 }]);
  const submit = useMutation({
    mutationFn: async (registrations: Array<{ key: string; values: QrFormValues }>) => {
      if (clinic) return publicApiRequest<{ data: RegistrationResult[] }>(`${path}/batch`, {
        method: 'POST', body: JSON.stringify({ registrations }),
      });
      const [{ key, values }] = registrations;
      const response = await publicApiRequest<{ data: { patientNo: string } }>(path, { method: 'POST', body: JSON.stringify(values) });
      return { data: [{ key, submitted: true as const, patientNo: response.data.patientNo }] };
    },
    onSuccess: ({ data }) => {
      const results = new Map(data.map((result) => [result.key, result]));
      setDrafts((current) => current.map((draft) => ({ ...draft, result: results.get(draft.key ?? '') ?? draft.result })));
      if (data.some((result) => result.submitted)) onSuccess?.();
    },
  });

  const preview = registrationQuery.data?.data;
  if (registrationQuery.isLoading) return <div className="text-sm text-muted-foreground">Loading registration form…</div>;
  if (!preview || registrationQuery.isError) return <p role="alert" className="text-sm text-red-700">This registration link is not valid.</p>;

  const pending = drafts.filter((draft) => !draft.result?.submitted);
  return <Card className="w-full max-w-3xl shadow-lg shadow-primary/5 sm:p-8">
    <div className="mb-6 border-b border-border pb-5">
      <img src="/revive-logo.png" alt="Revive Clinic" className="mb-4 h-12 w-auto object-contain" />
      <h1 className="text-2xl font-semibold">Revive Clinic Registration</h1>
      {!clinic ? <p className="text-sm text-muted-foreground">{preview.patientNo} · {preview.branch?.name}</p> : null}
    </div>
    <form className="space-y-5" noValidate onSubmit={(event) => {
      event.preventDefault();
      if (submit.isPending) return;
      const keys = new Map<number, string>();
      const registrations = pending.flatMap((draft) => {
        const values = editors.current.get(draft.id)?.validate();
        if (!values) return [];
        const key = draft.key ?? crypto.randomUUID();
        keys.set(draft.id, key);
        return [{ key, values }];
      });
      if (!registrations.length) return;
      setDrafts((current) => current.map((draft) => keys.has(draft.id) ? { ...draft, key: keys.get(draft.id), result: undefined } : draft));
      submit.mutate(registrations);
    }}>
      {drafts.map((draft, index) => draft.result?.submitted ? (
        <div key={draft.id} role="status" className="flex items-start gap-3 rounded-xl border bg-primary-soft p-4 text-sm">
          <CheckCircle2 className="size-5 shrink-0 text-primary" />
          <div><strong>Patient {index + 1} registered</strong><p>Patient ID {draft.result.patientNo}</p><p>Consultation booked for today.</p></div>
        </div>
      ) : (
        <RegistrationFields key={draft.id}
          editorRef={(editor) => { if (editor) editors.current.set(draft.id, editor); else editors.current.delete(draft.id); }}
          preview={preview} initialBranchId={initialBranchId} patientNumber={clinic ? index + 1 : undefined}
          disabled={submit.isPending} serverError={draft.result?.message}
          onRemove={clinic && drafts.length > 1 ? () => setDrafts((current) => current.filter((item) => item.id !== draft.id)) : undefined}
        />
      ))}
      {submit.error ? <p role="alert" className="text-sm text-red-700">{submit.error.message}</p> : null}
      <div className="flex flex-wrap gap-2">
        {pending.length ? <Button type="submit" disabled={submit.isPending}>{submit.isPending ? 'Submitting…' : pending.length > 1 ? 'Submit Registrations' : 'Submit Registration'}</Button> : null}
        {clinic ? <Button type="button" variant="secondary" disabled={submit.isPending || pending.length >= 5}
          onClick={() => { const id = nextId.current++; setDrafts((current) => [...current, { id }]); }}><Plus className="size-4" />Add Another Patient</Button> : null}
      </div>
    </form>
  </Card>;
}

function RegistrationFields({ editorRef, preview, initialBranchId, patientNumber, disabled, serverError, onRemove }: {
  editorRef: Ref<RegistrationEditor>; preview: RegistrationPreview; initialBranchId?: string; patientNumber?: number;
  disabled: boolean; serverError?: string; onRemove?: () => void;
}) {
  const form = useForm<QrFormValues>({ defaultValues: {
    branchId: preview.branches?.find(({ id }) => id === initialBranchId)?.id ?? preview.branches?.[0]?.id,
    fullName: preview.fullName, mobile: preview.mobile,
  } });
  const [errors, setErrors] = useState<string[]>([]);
  const currentValues = form.watch();
  const branchId = currentValues.branchId;
  const branchPreview = useQuery({
    queryKey: ['qr-registration', 'clinic', branchId],
    enabled: Boolean(preview.branches && branchId),
    queryFn: () => publicApiRequest<{ data: RegistrationPreview }>(`/public/qr/clinic?branchId=${encodeURIComponent(branchId ?? '')}`),
  });
  const template = preview.branches ? branchPreview.data?.data.formTemplate : preview.formTemplate;
  const loading = Boolean(preview.branches && branchId && branchPreview.isPending);
  const fields = (template?.fields ?? []).filter((field) => isVisible(field, currentValues)).sort((a, b) => a.sortOrder - b.sortOrder);
  useImperativeHandle(editorRef, () => ({
    validate() {
      if (loading || branchPreview.isError) return undefined;
      const values = form.getValues();
      const visibleKeys = new Set(fields.flatMap(({ key }) => [key, `${key}Other`]));
      const payload = template?.fields.length ? Object.fromEntries(Object.entries(values).filter(([key]) => (
        ['branchId', 'fullName', 'mobile'].includes(key) || visibleKeys.has(key)
      ))) : values;
      const parsed = qrSchema.safeParse(payload);
      const problems = fields.filter((field) => {
        const value = values[field.key];
        return field.required && !field.readOnly && (value == null || value === false || value === '' || (Array.isArray(value) && !value.length));
      }).map((field) => `${field.label} is required.`);
      if (!parsed.success) problems.push(...parsed.error.issues.map((issue) => `${issue.path[0] === 'email' ? 'Email: ' : ''}${issue.message}`));
      if (preview.branches && !branchId) problems.push('Select a branch.');
      setErrors([...new Set(problems)]);
      return parsed.success && !problems.length ? parsed.data : undefined;
    },
  }));

  return <fieldset disabled={disabled} className="grid gap-4 rounded-xl border border-border p-4 md:grid-cols-2">
    {patientNumber ? <legend className="px-2 font-semibold">Patient {patientNumber}</legend> : null}
    {preview.branches ? <label className="grid gap-1.5 text-sm font-medium">Branch
      <Select {...form.register('branchId')}><option value="">Select branch</option>{preview.branches.map((branch) => (
        <option key={branch.id} value={branch.id}>{branch.name}</option>
      ))}</Select>
    </label> : null}
    {loading ? <p className="text-sm text-muted-foreground">Loading registration fields…</p> : branchPreview.isError ? (
      <p role="alert" className="text-sm text-red-700">Could not load the form for this branch. <button type="button" className="underline" onClick={() => void branchPreview.refetch()}>Retry</button></p>
    ) : fields.length ? fields.map((field) => (
      <QrTemplateField key={`${template?.id}:${field.id ?? field.key}`} field={field} register={form.register}
        setValue={(value) => form.setValue(field.key, value, { shouldDirty: true })}
        setOtherValue={(value) => form.setValue(`${field.key}Other`, value, { shouldDirty: true })}
        otherValue={currentValues[`${field.key}Other`]} />
    )) : <LegacyRegistrationFields form={form} />}
    {errors.length || serverError ? <ul role="alert" className="space-y-1 rounded-md bg-red-50 p-3 text-sm text-red-700 md:col-span-2">
      {errors.map((message) => <li key={message}>{message}</li>)}{serverError ? <li>{serverError}</li> : null}
    </ul> : null}
    {onRemove ? <div className="md:col-span-2"><Button type="button" variant="ghost" onClick={onRemove}>Remove form</Button></div> : null}
  </fieldset>;
}

type Register = ReturnType<typeof useForm<QrFormValues>>['register'];

function QrTemplateField({ field, register, setValue, setOtherValue, otherValue }: { field: FormField; register: Register; setValue: (value: unknown) => void; setOtherValue: (value: unknown) => void; otherValue: unknown }) {
  const input = register(field.key);
  const label = <span className="text-sm font-medium">{field.label}{field.required ? ' *' : ''}</span>;
  const otherOption = (field.options ?? []).find((option) => option.toLowerCase() === 'other');
  const [showOther, setShowOther] = useState(false);
  useEffect(() => {
    if (otherValue) setShowOther(true);
  }, [otherValue]);
  if (field.type === 'CHECKBOX' || field.type === 'DECLARATION') return <label className="flex items-start gap-2 rounded-md border p-3 md:col-span-2"><input type="checkbox" disabled={field.readOnly} {...input} /><span>{label}{field.helpText ? <span className="mt-1 block text-xs text-muted-foreground">{field.helpText}</span> : null}</span></label>;
  if (field.type === 'DROPDOWN' || field.type === 'RADIO') return <label className="grid gap-1.5">{label}<Select disabled={field.readOnly} {...input} onChange={(event) => { input.onChange(event); const isOther = Boolean(otherOption && event.target.value === otherOption); setShowOther(isOther); if (!isOther) setOtherValue(''); }}><option value="">Select</option>{(field.options ?? []).map((option) => <option key={option} value={option}>{formatOptionLabel(option)}</option>)}</Select>{otherOption && showOther ? <Input className="mt-1" value={String(otherValue ?? '')} placeholder={`Please specify ${field.label.toLowerCase()}`} onChange={(event) => setOtherValue(event.target.value)} autoFocus /> : null}</label>;
  if (field.type === 'MULTI_SELECT') return <label className="grid gap-1.5">{label}<select multiple disabled={field.readOnly} className="min-h-24 rounded-md border bg-background p-2 text-sm" {...input}>{(field.options ?? []).map((option) => <option key={option} value={option}>{option}</option>)}</select></label>;
  if (field.type === 'SIGNATURE') return <div className="grid gap-1.5 md:col-span-2">{label}<SignaturePad onChange={setValue} disabled={field.readOnly} /></div>;
  if (field.type === 'FILE_UPLOAD' || field.type === 'IMAGE_UPLOAD') return <label className="grid gap-1.5">{label}<Input type="file" accept={field.type === 'IMAGE_UPLOAD' ? 'image/*' : undefined} disabled={field.readOnly} onChange={(event) => setValue(event.target.files?.[0]?.name ?? '')} /></label>;
  return <label className="grid gap-1.5">{label}<Input type={field.type === 'NUMBER' ? 'number' : field.type === 'DATE' ? 'date' : field.key === 'email' ? 'email' : field.key === 'mobile' ? 'tel' : 'text'} placeholder={field.placeholder ?? undefined} readOnly={field.readOnly} {...input} />{field.helpText ? <span className="text-xs text-muted-foreground">{field.helpText}</span> : null}</label>;
}

function isVisible(field: FormField, values: Record<string, unknown>) {
  if (field.hidden) return false;
  if (!field.condition) return true;
  const actual = values[field.condition.field];
  if (field.condition.operator === 'EQUALS') return actual === field.condition.value;
  if (field.condition.operator === 'NOT_EQUALS') return actual !== field.condition.value;
  return String(actual ?? '').includes(String(field.condition.value ?? ''));
}

function formatOptionLabel(value: string) {
  const normalized = value.replaceAll('_', ' ');
  return normalized === normalized.toUpperCase()
    ? normalized.toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase())
    : normalized;
}

function LegacyRegistrationFields({ form }: { form: UseFormReturn<QrFormValues> }) {
  const { register } = form;
  return <><Input placeholder="Referred by" {...register('referredBy')} /><Input placeholder="Full name" {...register('fullName')} /><Input type="number" placeholder="Age" {...register('age')} /><Select {...register('sex')}><option value="">Select sex</option>{SEX_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</Select><Input type="tel" placeholder="Contact number" aria-label="Contact number" {...register('mobile')} /><Input type="email" placeholder="Email" aria-label="Email" {...register('email')} /><label className="grid gap-1.5 text-sm font-medium">Date of birth<Input type="date" {...register('dateOfBirth')} /></label><Input placeholder="Address" {...register('address')} /><Select {...register('maritalStatus')}><option value="">Select marital status</option>{MARITAL_STATUS_OPTIONS.map((option) => <option key={option} value={option}>{option}</option>)}</Select><Input placeholder="Occupation" {...register('occupation')} /><Input placeholder="Skin concern" {...register('skinConcern')} /><Input placeholder="Hair concern" {...register('hairConcern')} /><YesNoOtherField form={form} name="medicalHistory" label="Medical history" /><YesNoOtherField form={form} name="currentMedications" label="Current medications" /><YesNoOtherField form={form} name="allergyToDrugs" label="Drug allergies" /><Select {...register('keloidOrHypertrophicScar')}><option value="">Keloid / hypertrophic scar history</option>{SCAR_HISTORY_OPTIONS.map((option) => <option key={option} value={option}>{option}</option>)}</Select><YesNoOtherField form={form} name="productsCurrentlyUsed" label="Products currently used" /><Select {...register('menstrualHistory')}><option value="">Select menstrual history</option>{MENSTRUAL_HISTORY_OPTIONS.map((option) => <option key={option} value={option}>{option}</option>)}</Select><Select {...register('pregnancyStatus')}><option value="">Select pregnancy status</option>{PREGNANCY_STATUS_OPTIONS.map((option) => <option key={option} value={option}>{option}</option>)}</Select><Input placeholder="Other notes" {...register('notes')} /></>;
}

function YesNoOtherField({ form, name, label }: { form: UseFormReturn<QrFormValues>; name: 'medicalHistory' | 'currentMedications' | 'allergyToDrugs' | 'productsCurrentlyUsed'; label: string }) {
  const value = String(form.watch(name) ?? '');
  const initialMode = value === '' ? '' : value === 'Yes' || value === 'No' ? value : 'Other';
  const [mode, setMode] = useState(initialMode);
  const [otherText, setOtherText] = useState(initialMode === 'Other' ? value : '');
  useEffect(() => {
    if (value && value !== 'Yes' && value !== 'No') {
      setMode('Other');
      setOtherText(value);
    }
  }, [value]);
  return (
    <label className="grid gap-1.5">
      <span className="text-sm font-medium">{label}</span>
      <Select
        value={mode}
        onChange={(event) => {
          const next = event.target.value;
          setMode(next);
          form.setValue(name, next === 'Other' ? otherText : next, { shouldDirty: true });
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
            form.setValue(name, event.target.value, { shouldDirty: true });
          }}
        />
      ) : null}
    </label>
  );
}
