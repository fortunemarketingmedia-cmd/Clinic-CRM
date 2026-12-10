'use client';

import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { SignaturePad } from '@/components/ui/signature-pad';
import {
  clinicDateLabel, emptyClientProfile, maritalOptions, medicalHistoryOptions, menstrualOptions,
  occupationOptions, patientDeclaration, pregnancyOptions, sexOptions, type ClientProfileValues,
} from '@/lib/client-profile';
import type { MedicalProfile, Patient } from '@/types/patient';

type FieldErrors = Partial<Record<keyof ClientProfileValues, string>>;

export function profileIssues(issues: ReadonlyArray<{ path: PropertyKey[]; message: string }>) {
  return Object.fromEntries(issues.map(({ path, message }) => [path[0], message])) as FieldErrors;
}

function list(value?: string | null) {
  return value?.split('\n').map((item) => item.trim()).filter(Boolean) ?? [];
}

function readAnswer(value?: string | null): ['' | 'Yes' | 'No', string] {
  const match = value?.match(/^yes(?:\s*[—–:-]\s*(.*))?$/i);
  if (match) return ['Yes', match[1] ?? ''];
  return [/^(no|no known history)$/i.test(value ?? '') ? 'No' : '', ''];
}

export function patientProfileValues(patient: Patient): ClientProfileValues {
  const profile = patient.medicalProfile;
  const [drugAllergy, drugAllergyDetails] = readAnswer(profile?.allergyToDrugs);
  const [scarHistory, scarDetails] = readAnswer(profile?.keloidOrHypertrophicScar);
  const menstrualHistory = menstrualOptions.find((option) => option.toLowerCase() === profile?.menstrualHistory?.toLowerCase()) ?? '';
  const pregnancy = pregnancyOptions.find((option) => option.toLowerCase() === profile?.pregnancyStatus?.toLowerCase())
    ?? ({ pregnant: 'Yes', 'not pregnant': 'No' } as const)[profile?.pregnancyStatus?.toLowerCase() as 'pregnant' | 'not pregnant'] ?? '';
  return {
    ...emptyClientProfile, fullName: patient.fullName, age: patient.age ?? '', sex: patient.sex ?? '',
    mobile: patient.mobile, address: patient.address ?? '', maritalStatus: patient.maritalStatus ?? '', occupation: patient.occupation ?? '',
    referredBy: profile?.referredBy ?? '', concerns: [...new Set([...list(profile?.skinConcern), ...list(profile?.hairConcern)])],
    medicalHistory: list(profile?.medicalHistory), medications: profile?.currentMedications ?? '', drugAllergy, drugAllergyDetails,
    scarHistory, scarDetails, productsUsed: profile?.productsCurrentlyUsed ?? '', menstrualHistory, pregnancy,
    declaration: Boolean(patient.intakeAttestation || patient.legacyDeclaration),
  };
}

export function ClientProfileForm({ values, onChange, errors, registrationDate, signatureOnFile, legacyProfile, referralOptions = [] }: {
  values: ClientProfileValues;
  onChange: (values: ClientProfileValues) => void;
  errors: FieldErrors;
  registrationDate?: string;
  signatureOnFile?: string;
  legacyProfile?: MedicalProfile | null;
  referralOptions?: string[];
}) {
  const id = useId();
  const [replaceSignature, setReplaceSignature] = useState(false);
  const set = <K extends keyof ClientProfileValues>(name: K, value: ClientProfileValues[K]) => onChange({ ...values, [name]: value });
  const text = (name: 'referredBy' | 'fullName' | 'mobile' | 'address' | 'medications' | 'drugAllergyDetails' | 'scarDetails' | 'productsUsed') => ({
    value: values[name], onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => set(name, event.target.value),
    'aria-invalid': Boolean(errors[name]), maxLength: name === 'mobile' ? 30 : (name === 'fullName' ? 160 : 1200),
  });
  const select = <K extends 'sex' | 'maritalStatus' | 'drugAllergy' | 'scarHistory' | 'menstrualHistory' | 'pregnancy'>(name: K, options: readonly string[]) =>
    <Select value={values[name]} onChange={(event) => set(name, event.target.value as ClientProfileValues[K])}>
      <option value="">Select</option>
      {values[name] && !options.includes(values[name]) ? <option value={values[name]}>{values[name]}</option> : null}
      {options.map((option) => <option key={option} value={option}>{name === 'sex' ? option[0] + option.slice(1).toLowerCase() : option}</option>)}
    </Select>;

  return <div className="grid gap-x-4 gap-y-3 sm:grid-cols-2">
    <Field label="Referred By" error={errors.referredBy}>
      <Input {...text('referredBy')} list={`${id}-referrals`} placeholder="Search or enter a referral" />
      <datalist id={`${id}-referrals`}>
        {[...new Set([...referralOptions, 'Self', 'Friend or family', 'Online'])].map((item) => <option key={item} value={item} />)}
      </datalist>
    </Field>
    <Field label="Name" error={errors.fullName}><Input {...text('fullName')} autoComplete="name" required /></Field>
    <Field label="Age" error={errors.age}><Input type="number" min={0} max={120} value={values.age} onChange={(event) => set('age', event.target.value === '' ? '' : event.target.valueAsNumber)} /></Field>
    <Field label="Sex" error={errors.sex}>{select('sex', sexOptions)}</Field>
    <Field label="Contact Number" error={errors.mobile}><Input type="tel" {...text('mobile')} autoComplete="tel" required /></Field>
    <Field label="Address" error={errors.address}><textarea rows={2} className="w-full rounded-control border border-border bg-surface px-3 py-1.5 text-sm" {...text('address')} autoComplete="street-address" /></Field>
    <Field label="Marital Status" error={errors.maritalStatus}>{select('maritalStatus', maritalOptions)}</Field>
    <Occupation value={values.occupation} onChange={(value) => set('occupation', value)} error={errors.occupation} />
    <div className="sm:col-span-2"><Field label="Skin or Hair Concern" error={errors.concerns}><textarea rows={3} maxLength={1200} className="w-full rounded-control border border-border bg-surface px-3 py-2 text-sm" value={values.concerns.join(', ')} onChange={(event) => set('concerns', event.target.value ? [event.target.value] : [])} placeholder="Describe the patient's skin or hair concern" /></Field></div>
    <Choices label="Medical History" options={medicalHistoryOptions} values={values.medicalHistory} onChange={(value) => set('medicalHistory', value)} error={errors.medicalHistory} otherOption="Any Other" />
    <Field label="Medications" error={errors.medications}><Input {...text('medications')} /></Field>
    <Field label="Allergy to Drugs" error={errors.drugAllergy}>{select('drugAllergy', ['Yes', 'No'])}</Field>
    {values.drugAllergy === 'Yes' ? <Field label="Drug Allergy Details" error={errors.drugAllergyDetails}><Input {...text('drugAllergyDetails')} /></Field>
      : !values.drugAllergy && legacyProfile?.allergyToDrugs ? <PreviousResponse label="Allergy to Drugs" value={legacyProfile.allergyToDrugs} /> : null}
    <Field label="Keloid or Hypertrophic Scar" error={errors.scarHistory}>{select('scarHistory', ['Yes', 'No'])}</Field>
    {values.scarHistory === 'Yes' ? <Field label="Scar Details" error={errors.scarDetails}><Input {...text('scarDetails')} /></Field>
      : !values.scarHistory && legacyProfile?.keloidOrHypertrophicScar ? <PreviousResponse label="Keloid or Hypertrophic Scar" value={legacyProfile.keloidOrHypertrophicScar} /> : null}
    <Field label="Products Used" error={errors.productsUsed}><Input {...text('productsUsed')} /></Field>
    {values.sex === 'FEMALE' ? <>
      <Field label="Menstrual History" error={errors.menstrualHistory}>{select('menstrualHistory', menstrualOptions)}</Field>
      <Field label="Pregnancy" error={errors.pregnancy}>{select('pregnancy', pregnancyOptions)}</Field>
    </> : null}
    <Field label="Date"><Input type="date" value={registrationDate ?? clinicDateLabel()} readOnly /></Field>
    <div className="sm:col-span-2">
      <p className="mb-1 text-sm font-medium">Signature</p>
      {signatureOnFile && !replaceSignature ? (
        <div className="flex flex-wrap items-center gap-3">
          <img src={signatureOnFile} alt="Patient signature on file" className="h-20 max-w-full rounded-control border bg-surface object-contain" />
          <Button type="button" variant="secondary" onClick={() => { setReplaceSignature(true); set('declaration', false); }}>Capture New Signature</Button>
        </div>
      ) : <SignaturePad compact onChange={(signature) => set('signature', signature)} />}
      {errors.signature ? <p role="alert" className="mt-1 text-xs text-danger">{errors.signature}</p> : null}
    </div>
    <div className="sm:col-span-2">
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1" checked={values.declaration} disabled={Boolean(signatureOnFile && !replaceSignature)} onChange={(event) => set('declaration', event.target.checked)} />
        <span><strong className="block font-medium">Patient Declaration</strong>{patientDeclaration}</span>
      </label>
      {errors.declaration ? <p role="alert" className="mt-1 text-xs text-danger">{errors.declaration}</p> : null}
    </div>
  </div>;
}

function Field({ label, error, children }: { label: string; error?: string; children: React.ReactNode }) {
  return <label className="grid min-w-0 content-start gap-1 text-sm"><span className="font-medium">{label}</span>{children}
    {error ? <span role="alert" className="text-xs text-danger">{error}</span> : null}
  </label>;
}

function PreviousResponse({ label, value }: { label: string; value: string }) {
  return <p className="self-end text-xs text-muted-foreground">{label} previously recorded as {value}</p>;
}

function Occupation({ value, onChange, error }: { value: string; onChange: (value: string) => void; error?: string }) {
  const id = useId();
  const known = occupationOptions.some((option) => option === value);
  const [other, setOther] = useState(Boolean(value && (!known || value === 'Other')));
  return <div className="space-y-1">
    <Field label="Occupation" error={error}>
      <Input value={other ? 'Other' : value} list={`${id}-occupations`} placeholder="Search occupations or choose Other" onChange={(event) => {
        const next = event.target.value;
        setOther(next === 'Other');
        onChange(next);
      }} />
      <datalist id={`${id}-occupations`}>{occupationOptions.map((item) => <option key={item} value={item} />)}</datalist>
    </Field>
    {other ? <Field label="Other Occupation"><Input value={value === 'Other' ? '' : value} maxLength={1200} onChange={(event) => onChange(event.target.value || 'Other')} /></Field> : null}
  </div>;
}

function Choices({ label, options, values, onChange, error, otherOption }: {
  label: string; options: readonly string[]; values: string[]; onChange: (values: string[]) => void; error?: string; otherOption?: string;
}) {
  const [custom, setCustom] = useState('');
  const extras = values.filter((item) => !options.includes(item));
  const add = () => {
    const value = custom.trim();
    if (value && !values.some((item) => item.toLowerCase() === value.toLowerCase())) onChange([...values, value]);
    setCustom('');
  };
  return <fieldset className="min-w-0 rounded-control border px-2.5 pb-2 sm:col-span-2">
    <legend className="px-1 text-sm font-medium">{label}</legend>
    <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-sm">
      {options.map((option) => <label key={option} className="flex items-center gap-1.5">
        <input type="checkbox" checked={values.includes(option)} onChange={(event) => onChange(event.target.checked ? [...values, option] : values.filter((item) => item !== option))} />{option}
      </label>)}
      {extras.map((option) => <Button type="button" key={option} variant="secondary" className="h-7 px-2 text-xs" aria-label={`Remove ${option}`} onClick={() => onChange(values.filter((item) => item !== option))}>{option} ×</Button>)}
    </div>
    {!otherOption || values.includes(otherOption) ? <div className="mt-2 flex items-center gap-2">
      <Input aria-label={`Custom ${label}`} className="h-8" value={custom} maxLength={1200} onChange={(event) => setCustom(event.target.value)}
        onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); add(); } }} />
      <Button type="button" variant="secondary" className="h-8" disabled={!custom.trim()} onClick={add}>Add</Button>
    </div> : null}
    {error ? <p role="alert" className="mt-1 text-xs text-danger">{error}</p> : null}
  </fieldset>;
}
