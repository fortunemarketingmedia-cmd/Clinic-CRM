'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { type Dispatch, type SetStateAction, useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { apiRequest } from '@/services/api';
import type { PrescriptionItem } from '@/types/clinical';
import { splitMedicineStrength } from './medicine-strength';
import { PrescriptionOptionPicker } from './prescription-option-picker';

type MedicineOption = { id: string; name: string; genericName?: string | null; strength?: string | null; form?: string | null };
type MedicineNameTarget = { medicineId?: string; draftId: string; name: string; strength?: string; form?: string };
export type PrescriptionDraftItem = Omit<PrescriptionItem, 'id' | 'medicineId'> & {
  draftId: string;
  medicineId?: string;
  saveToCatalogue?: boolean;
};

const directionFields = [
  { field: 'dosage', type: 'DOSE', label: 'Dose / application', defaults: ['1 tablet', '1/2 tablet', '1 capsule', '5 ml', '10 ml', 'Apply a thin layer', 'Apply 2–3 drops', 'One fingertip unit', 'As directed'] },
  { field: 'frequency', type: 'FREQUENCY', label: 'Frequency', defaults: ['Morning', 'Afternoon', 'Evening', 'Night', 'Morning and Afternoon', 'Morning and Night', 'Every 5–6 Hours', 'Every 6 Hours', 'Twice a Week', 'Before Breakfast', 'After Breakfast', 'Before Dinner', 'After Dinner'] },
  { field: 'duration', type: 'DURATION', label: 'Duration', defaults: ['For Today', '3 days', '5 days', '7 days', '10 days', '15 days', '30 days', '40 days', '60 days', '90 days'] },
  { field: 'instructions', type: 'INSTRUCTION', label: 'Application instructions', defaults: ['Use as face wash', 'Use as shampoo'] },
] as const;

const marathiFrequency = ['सकाळी, दुपारी आणि रात्री'];
const marathiApplicationInstructions = [
  'टाळूच्या वरच्या भागावर १ मि.ली. मसाज करून लावणे',
  'चेहऱ्यावर आणि मानेवर लावणे',
  'आंघोळीनंतर ३ मिनिटांच्या आत संपूर्ण अंगाला लावणे',
  'उघड्या अंगाला लावणे',
  'काळ्या डागांवर लावणे',
  'पांढऱ्या चट्ट्यांवर लावणे',
  'केसांना लावणे',
  'डोक्याला लावून ५ मिनिटांनी धुणे',
  'रात्री संपूर्ण डोक्याला लावणे',
  'मानेपासून खाली संपूर्ण अंगाला लावणे',
  'रॅशवर किंवा चट्ट्यांवर लावणे',
  'चेहरा न धुता डागांवर १ तास लावणे',
  'पांढऱ्या चट्ट्यांवर लावून २ मिनिटे कोवळे ऊन दाखवणे',
];

function newItem(name: string): PrescriptionDraftItem {
  return { draftId: crypto.randomUUID(), medicineName: name, dosage: '', frequency: '', duration: '' };
}

export function PrescriptionMedicines({ items, onChange, printLanguage }: {
  items: PrescriptionDraftItem[];
  onChange: Dispatch<SetStateAction<PrescriptionDraftItem[]>>;
  printLanguage: 'en' | 'mr';
}) {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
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
  const searching = term !== debounced || query.isFetching;
  const exactMatches = medicines.filter((medicine) => medicine.name.trim().toLowerCase() === term.toLowerCase());
  const canAddNew = term.length >= 2 && !searching && query.isSuccess && exactMatches.length === 0;
  const fields = directionFields.map((field) => {
    if (printLanguage !== 'mr') return field;
    if (field.field === 'frequency') return { ...field, defaults: [...marathiFrequency, ...field.defaults] };
    if (field.field === 'instructions') return { ...field, defaults: [...marathiApplicationInstructions, ...field.defaults] };
    return field;
  });

  function addItem(item: PrescriptionDraftItem) {
    focusDraftId.current = item.draftId;
    onChange((current) => [...current, item]);
    setSearch('');
  }

  function selectMedicine(medicine: MedicineOption) {
    const { strength, strengthUnit } = splitMedicineStrength(medicine.strength);
    addItem({ ...newItem(medicine.name), medicineId: medicine.id, genericName: medicine.genericName, medicineType: medicine.form, strength, strengthUnit });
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

  const update = (id: string, field: (typeof directionFields)[number]['field'], value: string[]) => onChange((current) => current.map((item) => item.draftId === id ? { ...item, [field]: value.join('\n') } : item));

  return <section className="min-w-0 space-y-4 rounded-card border border-border bg-surface p-4" aria-label="Medicines">
    <div>
      <h3 className="text-base font-semibold">Medicines</h3>
      {items.length === 0 ? <p className="mt-1 text-sm text-muted-foreground">You can issue this prescription without medicines.</p> : null}
    </div>
    <div>
      <FormField label="Medicine name">
        <div className="relative">
          <Search aria-hidden className="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground" />
          <Input className="pl-9" value={search} maxLength={160} autoComplete="off" onChange={(event) => setSearch(event.target.value)}
            placeholder="Search or add a medicine" onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === 'Escape' && search) {
                event.preventDefault();
                setSearch('');
              }
              if (event.key === 'Enter' && term && !searching && query.isSuccess) {
                event.preventDefault();
                if (exactMatches.length === 1) selectMedicine(exactMatches[0]);
                else if (medicines.length === 0 && canAddNew) addItem({ ...newItem(term), saveToCatalogue: true });
              }
            }} />
        </div>
      </FormField>
      {term ? <div className="mt-1 overflow-hidden rounded-control border border-border bg-surface" aria-label="Medicine search results">
          {searching ? <p role="status" className="p-3 text-sm text-muted-foreground">Searching medicines…</p>
            : query.isError ? <p role="alert" className="p-3 text-sm text-danger">Could not load medicines.</p>
            : medicines.length ? <ul className="max-h-56 divide-y divide-border overflow-y-auto p-1">{medicines.map((medicine) => <li key={medicine.id}>
              <Button type="button" variant="ghost" className="h-auto min-h-10 w-full justify-start whitespace-normal px-3 py-2 text-left [overflow-wrap:anywhere]"
                onClick={() => selectMedicine(medicine)}>
                <span className="min-w-0">{medicine.name}</span>
              </Button>
            </li>)}</ul> : <p className="p-3 text-sm text-muted-foreground">No catalogue matches.</p>}
          {canAddNew ? <div className="border-t border-border p-2">
            <Button type="button" variant="secondary" className="h-auto max-w-full whitespace-normal py-2 text-left [overflow-wrap:anywhere]"
              onClick={() => addItem({ ...newItem(term), saveToCatalogue: true })}>
              <Plus className="size-4 shrink-0" aria-hidden />
              <span className="min-w-0">Add “{term}” as a new medicine</span>
            </Button>
          </div> : null}
      </div> : null}
    </div>

    {items.length ? <ol className="space-y-3" aria-label="Prescription medicines">
      {items.map((item) => <li key={item.draftId} className="rounded-control border border-border bg-surface-raised p-3">
        <div className="flex items-start justify-between gap-2 border-b border-border pb-2">
          <h4 className="min-w-0 flex-1 self-center text-sm font-semibold [overflow-wrap:anywhere]">{item.medicineName}</h4>
          <Button type="button" variant="ghost" className="size-10 shrink-0 p-0"
            ref={(button) => {
              if (button && focusDraftId.current === item.draftId) {
                focusDraftId.current = null;
                button.focus();
              }
            }}
            onClick={() => editItem(item)} aria-label={`Edit prescription medicine ${item.medicineName}`}>
            <Pencil className="size-4" aria-hidden />
          </Button>
          <Button type="button" variant="ghost" className="size-10 shrink-0 p-0 text-danger hover:text-danger" onClick={() => onChange((current) => current.filter((entry) => entry.draftId !== item.draftId))} aria-label={`Remove ${item.medicineName}`}><Trash2 className="size-4" aria-hidden /></Button>
        </div>
        <div className="mt-3 grid items-start gap-3 sm:grid-cols-2">
          {fields.map(({ field, type, label, defaults }) => (
            <PrescriptionOptionPicker key={field} type={type} label={label} defaults={defaults}
              value={item[field]?.split('\n').map((entry) => entry.trim()).filter(Boolean) ?? []}
              onChange={(entries) => update(item.draftId, field, entries)} />
          ))}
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
  const nameInput = useRef<HTMLInputElement>(null);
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
  return <Dialog open title="Edit medicine name" description="The saved name will be used in the medicine catalogue and this prescription." onClose={close} initialFocusRef={nameInput} footer={<>
    <Button type="button" variant="secondary" onClick={close} disabled={save.isPending}>Cancel</Button>
    <Button type="submit" form={formId} disabled={name.trim().length < 2 || save.isPending}>{save.isPending ? 'Saving…' : 'Save to catalogue'}</Button>
  </>}>
    <form id={formId} onSubmit={(event) => { event.preventDefault(); if (!save.isPending && name.trim().length >= 2) save.mutate(); }}>
      <FormField label="Medicine name" error={save.error?.message}>
        <Input ref={nameInput} required maxLength={160} value={name} onChange={(event) => { setName(event.target.value); save.reset(); }} readOnly={save.isPending} />
      </FormField>
    </form>
  </Dialog>;
}
