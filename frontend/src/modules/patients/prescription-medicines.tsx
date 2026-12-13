'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { type Dispatch, type SetStateAction, useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { RecordDialog } from '@/components/ui/record-actions';
import { Select } from '@/components/ui/select';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { apiRequest } from '@/services/api';
import type { PrescriptionItem, PrescriptionSuggestion } from '@/types/clinical';
import { splitMedicineStrength } from './medicine-strength';

type MedicineOption = { id: string; name: string; genericName?: string | null; strength?: string | null; form?: string | null };
type MedicineNameTarget = { medicineId?: string; draftId: string; name: string; strength?: string; form?: string };
type Directions = 'dosage' | 'timing' | 'frequency' | 'duration' | 'instructions';
export type PrescriptionDraftItem = Omit<PrescriptionItem, 'id' | 'medicineId'> & {
  draftId: string;
  medicineId?: string;
  saveToCatalogue?: boolean;
};

const doses = ['1 tablet', '1/2 tablet', '1 capsule', '5 ml', '10 ml', 'Apply a thin layer', 'Apply 2–3 drops', 'One fingertip unit', 'Use as face wash', 'Use as shampoo', 'As directed'];
const frequencies = ['Morning', 'Afternoon', 'Evening', 'Night', 'Morning and Afternoon', 'Morning and Night', 'Every 5–6 Hours', 'Every 6 Hours', 'Twice a Week', 'Before Breakfast', 'After Breakfast', 'Before Dinner', 'After Dinner'];
const durations = ['For Today', '3 days', '5 days', '7 days', '10 days', '15 days', '30 days', '40 days', '60 days', '90 days'];
const customOption = '__custom__';

function newItem(name: string): PrescriptionDraftItem {
  return { draftId: crypto.randomUUID(), medicineName: name, dosage: '', frequency: '', duration: '' };
}

export function PrescriptionMedicines({ items, onChange }: {
  items: PrescriptionDraftItem[];
  onChange: Dispatch<SetStateAction<PrescriptionDraftItem[]>>;
}) {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [manualName, setManualName] = useState('');
  const [editTarget, setEditTarget] = useState<MedicineNameTarget | null>(null);
  const focusDraftId = useRef<string | null>(null);
  const term = search.trim();
  const debounced = useDebouncedValue(term, 180);
  const query = useQuery({
    queryKey: ['clinical-medicines', debounced],
    queryFn: () => apiRequest<{ data: MedicineOption[] }>(`/clinical/medicines?search=${encodeURIComponent(debounced)}`),
    enabled: Boolean(debounced),
  });
  const medicines = query.data?.data ?? [];

  function selectMedicine(medicine: MedicineOption) {
    const { strength, strengthUnit } = splitMedicineStrength(medicine.strength);
    const item = { ...newItem(medicine.name), medicineId: medicine.id, genericName: medicine.genericName, medicineType: medicine.form, strength, strengthUnit };
    focusDraftId.current = item.draftId;
    onChange((current) => [...current, item]);
    setSearch('');
  }

  function editItem(item: PrescriptionDraftItem) {
    setEditTarget({
      medicineId: item.medicineId,
      draftId: item.draftId,
      name: item.medicineName,
      strength: [item.strength, item.strengthUnit].filter(Boolean).join(' ') || undefined,
      form: item.medicineType || undefined,
    });
  }

  function applyMedicineName(medicine: MedicineOption) {
    if (!editTarget) return;
    onChange((current) => current.map((item) => item.draftId === editTarget.draftId || item.medicineId === medicine.id
      ? { ...item, medicineId: medicine.id, medicineName: medicine.name, saveToCatalogue: false }
      : item));
    closeNameEditor();
    void queryClient.invalidateQueries({ queryKey: ['clinical-medicines'] });
    void queryClient.invalidateQueries({ queryKey: ['medicines'] });
  }

  function closeNameEditor() {
    focusDraftId.current = editTarget?.draftId ?? null;
    setEditTarget(null);
  }

  const update = (id: string, field: Directions, value: string) => onChange((current) => current.map((item) => item.draftId === id ? { ...item, [field]: value } : item));

  return <section className="min-w-0 space-y-4 rounded-card border border-border p-4 sm:col-span-2" aria-label="Medicines">
    <h3 className="font-semibold">Medicines</h3>
    <div>
      <FormField label="Search medicine catalogue">
        <div className="relative">
          <Search aria-hidden className="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground" />
          <Input className="pl-9" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search by medicine name" />
        </div>
      </FormField>
      {term ? <div className="mt-1 max-h-56 overflow-y-auto rounded-control border border-border bg-surface p-1" aria-label="Medicine search results">
        {term !== debounced || query.isFetching ? <p role="status" className="p-3 text-sm text-muted-foreground">Searching medicines…</p>
          : query.isError ? <p role="alert" className="p-3 text-sm text-danger">Could not load medicines.</p>
          : medicines.length ? <ul className="divide-y divide-border">{medicines.map((medicine) => <li key={medicine.id}>
            <Button type="button" variant="ghost" className="h-auto min-h-10 w-full justify-start whitespace-normal px-3 py-2 text-left [overflow-wrap:anywhere]"
              onClick={() => selectMedicine(medicine)}>
              <span className="min-w-0">{medicine.name}{medicine.strength ? ` · ${medicine.strength}` : ''}</span>
            </Button>
          </li>)}</ul> : <p className="p-3 text-sm text-muted-foreground">No catalogue medicine found.</p>}
      </div> : null}
    </div>

    <div className="flex flex-wrap items-end gap-3">
      <FormField label="New medicine name" className="min-w-0 flex-1 basis-48">
        <Input value={manualName} onChange={(event) => setManualName(event.target.value)} maxLength={160} />
      </FormField>
      <Button type="button" variant="secondary" disabled={manualName.trim().length < 2} onClick={() => {
        const item = { ...newItem(manualName.trim()), saveToCatalogue: true };
        focusDraftId.current = item.draftId;
        onChange((current) => [...current, item]);
        setManualName('');
      }}><Plus className="size-4" />Add medicine</Button>
    </div>

    {items.length ? <ol className="space-y-3" aria-label="Prescription medicines">
      {items.map((item, index) => <li key={item.draftId} className="rounded-control border border-border bg-surface-raised p-3">
        <div className="flex items-start justify-between gap-2">
          <Button type="button" variant="ghost" className="h-auto min-w-0 flex-1 justify-start whitespace-normal px-2 py-2 text-left font-semibold text-primary [overflow-wrap:anywhere]"
            ref={(button) => {
              if (button && focusDraftId.current === item.draftId) {
                focusDraftId.current = null;
                button.focus();
              }
            }}
            onClick={() => editItem(item)} aria-label={`Edit prescription medicine ${item.medicineName}`}>
            <Pencil className="size-4 shrink-0" />
            <span className="min-w-0">{index + 1}. {item.medicineName}{item.strength ? ` · ${item.strength}${item.strengthUnit ? ` ${item.strengthUnit}` : ''}` : ''}</span>
          </Button>
          <Button type="button" variant="ghost" className="h-10 w-10 shrink-0 px-0" onClick={() => onChange((current) => current.filter((entry) => entry.draftId !== item.draftId))} aria-label={`Remove ${item.medicineName}`}><Trash2 className="size-4" /></Button>
        </div>
        <div className="mt-3 grid items-start gap-3 sm:grid-cols-2">
          <FormField label="Dose / application">
            <PrescriptionSelect value={item.dosage} placeholder="Choose dose" options={doses} onChange={(value) => update(item.draftId, 'dosage', value)} />
          </FormField>
          <FormField label="Timing (optional)">
            <Input value={item.timing ?? ''} onChange={(event) => update(item.draftId, 'timing', event.target.value)} placeholder="e.g. after food" />
          </FormField>
          <CustomDirections type="FREQUENCY" value={item.frequency} onChange={(value) => update(item.draftId, 'frequency', value)} />
          <CustomDirections type="DURATION" value={item.duration} onChange={(value) => update(item.draftId, 'duration', value)} />
          <InstructionPicker value={item.instructions ?? ''} onChange={(value) => update(item.draftId, 'instructions', value)} />
        </div>
      </li>)}
    </ol> : null}
    {editTarget ? <MedicineNameDialog target={editTarget} onClose={closeNameEditor} onSaved={applyMedicineName} /> : null}
  </section>;
}

function MedicineNameDialog({ target, onClose, onSaved }: {
  target: MedicineNameTarget; onClose: () => void; onSaved: (medicine: MedicineOption) => void;
}) {
  const formId = useId();
  const [name, setName] = useState(target.name);
  const save = useMutation({
    mutationKey: ['prescription-catalogue'],
    mutationFn: () => apiRequest<{ data: MedicineOption }>(target.medicineId ? `/medicines/${target.medicineId}` : '/medicines', {
      method: target.medicineId ? 'PATCH' : 'POST',
      body: JSON.stringify(target.medicineId ? { name: name.trim() } : { name: name.trim(), strength: target.strength, form: target.form }),
    }),
    onSuccess: ({ data }) => onSaved(data),
  });
  const close = () => { if (!save.isPending) onClose(); };
  return <RecordDialog title="Edit medicine name" subtitle="The saved name will be used in the medicine catalogue and this prescription." onClose={close} footer={<>
    <Button type="button" variant="secondary" onClick={close} disabled={save.isPending}>Cancel</Button>
    <Button type="submit" form={formId} disabled={name.trim().length < 2 || save.isPending}>{save.isPending ? 'Saving…' : 'Save to catalogue'}</Button>
  </>}>
    <form id={formId} onSubmit={(event) => { event.preventDefault(); if (!save.isPending && name.trim().length >= 2) save.mutate(); }}>
      <FormField label="Medicine name" error={save.error?.message}>
        <Input autoFocus required maxLength={160} value={name} onChange={(event) => { setName(event.target.value); save.reset(); }} readOnly={save.isPending} />
      </FormField>
    </form>
  </RecordDialog>;
}

function CustomDirections({ type, value, onChange }: { type: 'FREQUENCY' | 'DURATION'; value: string; onChange: (value: string) => void }) {
  const [custom, setCustom] = useState(false);
  const queryClient = useQueryClient();
  const label = type === 'FREQUENCY' ? 'Frequency' : 'Duration';
  const key = ['prescription-suggestions', type];
  const query = useQuery({ queryKey: key, queryFn: () => apiRequest<{ data: PrescriptionSuggestion[] }>(`/clinical/prescription-suggestions?type=${type}`) });
  const options = [...new Set([...(type === 'FREQUENCY' ? frequencies : durations), ...(query.data?.data ?? []).map((entry) => entry.value)])];
  const save = useMutation({
    mutationKey: ['prescription-catalogue'],
    mutationFn: () => apiRequest<{ data: PrescriptionSuggestion }>('/clinical/prescription-suggestions', {
      method: 'POST', body: JSON.stringify({ type, value: value.trim() }),
    }),
    onSuccess: ({ data }) => {
      onChange(data.value);
      setCustom(false);
      void queryClient.invalidateQueries({ queryKey: key });
    },
  });
  return <div className="min-w-0 space-y-2">
    <FormField label={label}>
      <PrescriptionSelect value={custom ? customOption : value} placeholder={`Choose ${label.toLowerCase()}`} options={options} allowCustom disabled={save.isPending}
        onChange={(next) => { setCustom(next === customOption); onChange(next === customOption ? '' : next); save.reset(); }} />
    </FormField>
    {custom ? <div className="flex flex-wrap items-start gap-2">
      <FormField label={`Custom ${label.toLowerCase()}`} className="flex-1 basis-48" error={save.error?.message}>
        <Input autoFocus value={value} maxLength={200} readOnly={save.isPending} onChange={(event) => { onChange(event.target.value); save.reset(); }} />
      </FormField>
      <Button type="button" variant="secondary" className="mt-6" disabled={value.trim().length < 2 || save.isPending} onClick={() => save.mutate()}>
        {save.isPending ? 'Saving…' : `Save ${label.toLowerCase()}`}
      </Button>
    </div> : null}
  </div>;
}

function PrescriptionSelect({ value, placeholder, options, allowCustom = false, disabled = false, onChange }: {
  value: string; placeholder: string; options: string[]; allowCustom?: boolean; disabled?: boolean; onChange: (value: string) => void;
}) {
  return <Select value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)}>
    <option value="">{placeholder}</option>
    <option value="None">None</option>
    {value && value !== 'None' && value !== customOption && !options.includes(value) ? <option value={value}>{value}</option> : null}
    {options.filter((option) => option !== 'None' && option !== customOption).map((option) => <option key={option}>{option}</option>)}
    {allowCustom ? <option value={customOption}>Custom</option> : null}
  </Select>;
}

function InstructionPicker({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const query = useQuery({ queryKey: ['prescription-instructions'], queryFn: () => apiRequest<{ data: PrescriptionSuggestion[] }>('/clinical/prescription-suggestions?type=INSTRUCTION') });
  return <div className="space-y-2 sm:col-span-2">
    <FormField label="Application instructions">
      <Select value="" onChange={(event) => onChange(event.target.value)}>
        <option value="">Choose a saved instruction</option>
        {(query.data?.data ?? []).map((suggestion) => <option key={suggestion.id} value={suggestion.value}>{suggestion.value}</option>)}
      </Select>
    </FormField>
    <Input aria-label="Custom application instructions" value={value} onChange={(event) => onChange(event.target.value)} onBlur={() => {
      if (value.trim()) void apiRequest('/clinical/prescription-suggestions', { method: 'POST', body: JSON.stringify({ type: 'INSTRUCTION', value: value.trim() }) }).catch(() => undefined);
    }} placeholder="Or type a custom instruction" />
  </div>;
}
