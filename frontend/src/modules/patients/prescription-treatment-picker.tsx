'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { filterAndRankSearch } from '@/lib/search';
import { apiRequest } from '@/services/api';
import type { ClinicService } from '@/types/appointment';
import type { PrescriptionSuggestion } from '@/types/clinical';

type TreatmentOption = { name: string; category?: string | null };
const treatmentKey = (name: string) => name.trim().toLowerCase();

export function PrescriptionTreatmentPicker({ branchId, label, value, onChange }: {
  branchId: string;
  label: string;
  value: string[];
  onChange: (treatments: string[]) => void;
}) {
  const id = useId();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(false);
  const term = search.trim();
  const debounced = useDebouncedValue(term, 180);
  const services = useQuery({
    queryKey: ['patient-treatment-services', branchId],
    queryFn: () => apiRequest<{ data: ClinicService[] }>(`/front-desk/services?branchId=${encodeURIComponent(branchId)}`),
    enabled: open,
  });
  const saved = useQuery({
    queryKey: ['prescription-suggestions', 'TREATMENT', debounced],
    queryFn: () => apiRequest<{ data: PrescriptionSuggestion[] }>(`/clinical/prescription-suggestions?type=TREATMENT&search=${encodeURIComponent(debounced)}`),
    enabled: open,
  });
  const catalogue = new Map<string, TreatmentOption>();
  for (const service of services.data?.data ?? []) {
    if (service.active && service.resourceType === 'TREATMENT_ROOM') catalogue.set(treatmentKey(service.name), service);
  }
  for (const entry of saved.data?.data ?? []) {
    const key = treatmentKey(entry.value);
    if (!catalogue.has(key)) catalogue.set(key, { name: entry.value });
  }
  const options = filterAndRankSearch([...catalogue.values()].sort((a, b) => a.name.localeCompare(b.name)), term, (item) => [item.name], (item) => [item.category]);
  const selected = new Set(value.map(treatmentKey));
  const exactMatch = catalogue.get(treatmentKey(term));
  const searching = term !== debounced || services.isLoading || saved.isLoading;
  const canCreate = term.length >= 2 && !searching && !exactMatch && !selected.has(treatmentKey(term));

  function pick(name: string) {
    if (!selected.has(treatmentKey(name))) onChange([...value, name]);
    setSearch('');
    setOpen(false);
  }

  const save = useMutation({
    mutationKey: ['prescription-catalogue'],
    mutationFn: (name: string) => apiRequest<{ data: PrescriptionSuggestion }>('/clinical/prescription-suggestions', {
      method: 'POST', body: JSON.stringify({ type: 'TREATMENT', value: name }),
    }),
    onSuccess: ({ data }) => {
      pick(data.value);
      void queryClient.invalidateQueries({ queryKey: ['prescription-suggestions', 'TREATMENT'] });
    },
  });

  function addSearch() {
    if (save.isPending || searching) return;
    if (exactMatch) pick(exactMatch.name);
    else if (canCreate) save.mutate(term);
  }

  return <div className="min-w-0 space-y-2 sm:col-span-2" onBlur={(event) => {
    if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
  }}>
    <label htmlFor={id} className="block text-sm font-medium text-foreground">{label}</label>
    {value.length ? <ul className="flex flex-wrap gap-2" aria-label={`Selected ${label.toLowerCase()}`}>
      {value.map((name) => <li key={name} className="inline-flex max-w-full items-center gap-1 rounded-control bg-primary-soft py-0.5 pl-2.5 text-sm text-primary">
        <span className="[overflow-wrap:anywhere]">{name}</span>
        <Button type="button" variant="ghost" className="h-8 w-8 shrink-0 px-0" disabled={save.isPending}
          onClick={() => onChange(value.filter((item) => item !== name))} aria-label={`Remove ${name}`}><X className="size-4" /></Button>
      </li>)}
    </ul> : null}
    <Input id={id} value={search} maxLength={200} readOnly={save.isPending} autoComplete="off" placeholder="Search treatment catalogue"
      onFocus={() => setOpen(true)} onClick={() => setOpen(true)}
      onChange={(event) => { setSearch(event.target.value); setOpen(true); save.reset(); }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') { event.preventDefault(); addSearch(); }
        if (event.key === 'Escape' && open) { event.preventDefault(); setOpen(false); }
      }} />
    {open ? <div className="overflow-hidden rounded-control border border-border bg-surface">
      {searching ? <p role="status" className="p-3 text-sm text-muted-foreground">Searching treatments…</p> : <>
        {services.isError || saved.isError ? <p role="status" className="p-3 text-sm text-muted-foreground">Some catalogue entries could not be loaded.</p> : null}
        {options.length ? <ul className="max-h-48 overflow-y-auto p-1" aria-label="Treatment catalogue">
          {options.map((item) => <li key={treatmentKey(item.name)}>
            <button type="button" className="flex w-full flex-wrap items-baseline justify-between gap-x-3 rounded-control px-3 py-2 text-left text-sm hover:bg-muted focus-visible:outline focus-visible:outline-primary disabled:opacity-60"
              onClick={() => pick(item.name)} disabled={save.isPending || selected.has(treatmentKey(item.name))}>
              <span className="[overflow-wrap:anywhere]">{item.name}</span>
              {item.category ? <span className="text-xs text-muted-foreground">{item.category}</span> : null}
            </button>
          </li>)}
        </ul> : <p className="px-3 py-2 text-sm text-muted-foreground">No matching treatments.</p>}
      </>}
      {canCreate ? <div className="border-t border-border p-2">
        <Button type="button" variant="secondary" className="h-auto max-w-full whitespace-normal text-left [overflow-wrap:anywhere]"
          disabled={save.isPending} onClick={addSearch}>{save.isPending ? 'Saving treatment…' : `Add “${term}” to catalogue`}</Button>
      </div> : null}
    </div> : null}
    {save.isError ? <p role="alert" className="text-sm text-danger">{save.error.message}</p> : null}
  </div>;
}
