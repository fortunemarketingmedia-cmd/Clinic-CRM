'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Trash2, X } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { filterAndRankSearch } from '@/lib/search';
import { cn } from '@/lib/utils';
import { apiRequest } from '@/services/api';
import type { ClinicService } from '@/types/appointment';
import type { PrescriptionSuggestion } from '@/types/clinical';

type PickerOption = { name: string; category?: string | null };
const optionKey = (name: string) => name.trim().toLowerCase();
const unchangedName = (name: string) => name;

type OptionType = Exclude<PrescriptionSuggestion['type'], 'PHRASE'>;
type SavedOptions = { data: Array<PrescriptionSuggestion & { active: boolean }> };
const optionPath = '/clinical/prescription-suggestions';

export function PrescriptionOptionPicker({ type, branchId, label, value, onChange, defaults = [], displayName = unchangedName, canonicalName = unchangedName, className, placeholder }: {
  type: OptionType;
  branchId?: string;
  label: string;
  value: string[];
  onChange: (options: string[]) => void;
  defaults?: readonly string[];
  displayName?: (name: string) => string;
  canonicalName?: (name: string) => string;
  className?: string;
  placeholder?: string;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(false);
  const term = search.trim();
  const [removing, setRemoving] = useState<string | null>(null);
  const queryKey = ['prescription-suggestions', type] as const;
  const services = useQuery({
    queryKey: ['patient-treatment-services', branchId],
    queryFn: () => apiRequest<{ data: ClinicService[] }>(`/front-desk/services?branchId=${encodeURIComponent(branchId ?? '')}`),
    enabled: Boolean(branchId),
  });
  const saved = useQuery({
    queryKey,
    queryFn: ({ signal }) => apiRequest<SavedOptions>(`${optionPath}?type=${type}&includeInactive=1`, { signal }),
  });
  const choiceKey = (name: string) => optionKey(canonicalName(name));
  const catalogue = new Map<string, PickerOption>(defaults.map((name) => [choiceKey(name), { name }]));
  for (const service of services.data?.data ?? []) {
    if (service.active && service.resourceType === 'TREATMENT_ROOM') catalogue.set(choiceKey(service.name), service);
  }
  const savedOptions = saved.data?.data ?? [];
  const activeNames = new Set(savedOptions.filter((entry) => entry.active).map((entry) => choiceKey(entry.value)));
  for (const entry of savedOptions) {
    const key = choiceKey(entry.value);
    if (!activeNames.has(key)) catalogue.delete(key);
    else if (entry.active && (!catalogue.has(key) || key !== optionKey(entry.value))) catalogue.set(key, { name: entry.value });
  }
  const entries = [...catalogue.values()];
  if (type === 'TREATMENT') entries.sort((a, b) => a.name.localeCompare(b.name));
  const options = filterAndRankSearch(entries, term, (item) => [item.name, canonicalName(item.name), displayName(item.name)], (item) => [item.category]);
  const selected = new Set(value.map(choiceKey));
  const exactMatch = catalogue.get(choiceKey(term)) ?? entries.find((item) => optionKey(displayName(item.name)) === optionKey(term));
  const loading = services.isLoading || saved.isLoading;
  const canCreate = term.length >= 2 && !loading && !exactMatch && !selected.has(choiceKey(term));

  function close() {
    setOpen(false);
    setRemoving(null);
  }

  function pick(name: string) {
    if (!selected.has(choiceKey(name))) onChange([...value, canonicalName(name)]);
    setSearch('');
    close();
  }

  const changeOption = useMutation({
    mutationKey: ['prescription-catalogue'],
    mutationFn: ({ name, active }: { name: string; active: boolean }) => apiRequest<{ data: SavedOptions['data'][number] }>(optionPath, {
      method: active ? 'POST' : 'PATCH',
      body: JSON.stringify(active ? { type, value: name } : { type, value: name, active }),
    }),
    onSuccess: async ({ data }) => {
      await queryClient.cancelQueries({ queryKey });
      queryClient.setQueryData<SavedOptions>(queryKey, (current) => ({
        data: [...(current?.data ?? []).filter((entry) => optionKey(entry.value) !== optionKey(data.value)), data],
      }));
      if (data.active) pick(data.value);
      else setRemoving(null);
      void queryClient.invalidateQueries({ queryKey });
    },
  });

  function addSearch() {
    if (changeOption.isPending) return;
    input.current?.focus({ preventScroll: true });
    if (exactMatch) pick(exactMatch.name);
    else if (canCreate) changeOption.mutate({ name: term, active: true });
  }

  return <div className={cn('min-w-0 space-y-2', className)} onBlur={(event) => {
    if (!event.currentTarget.contains(event.relatedTarget)) close();
  }}>
    <label htmlFor={id} className="block text-sm font-medium text-foreground">{label}</label>
    {value.length ? <ul className="flex flex-wrap gap-2" aria-label={`Selected ${label.toLowerCase()}`}>
      {value.map((name) => <li key={name} className="inline-flex max-w-full items-center gap-1 rounded-control bg-primary-soft py-0.5 pl-2.5 text-sm text-primary">
        <span className="[overflow-wrap:anywhere]">{displayName(name)}</span>
        <Button type="button" variant="ghost" className="h-8 w-8 shrink-0 px-0" disabled={changeOption.isPending}
          onClick={() => onChange(value.filter((item) => item !== name))} aria-label={`Remove ${displayName(name)}`}><X className="size-4" /></Button>
      </li>)}
    </ul> : null}
    <Input ref={input} id={id} value={search} maxLength={200} readOnly={changeOption.isPending} autoComplete="off" placeholder={placeholder ?? (type === 'TREATMENT' ? 'Search treatment catalogue' : `Search or add ${label.toLowerCase()}`)}
      onFocus={() => setOpen(true)} onClick={() => setOpen(true)}
      onChange={(event) => { setSearch(event.target.value); setOpen(true); setRemoving(null); changeOption.reset(); }}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'Enter') { event.preventDefault(); addSearch(); }
        if (event.key === 'Escape' && open) { event.preventDefault(); close(); }
      }} />
    {open ? <div className="overflow-hidden rounded-control border border-border bg-surface">
      {services.isError || saved.isError ? <p role="status" className="p-3 text-sm text-muted-foreground">Some catalogue entries could not be loaded.</p> : null}
      {options.length ? <ul className="max-h-48 divide-y divide-border overflow-y-auto p-1" aria-label={`${label} options`}>
        {options.map((item) => <li key={choiceKey(item.name)} className="min-w-0">
          <div className="flex items-start gap-1">
            <Button type="button" variant="ghost" className="h-auto min-h-10 min-w-0 flex-1 justify-start whitespace-normal px-3 py-2 text-left [overflow-wrap:anywhere]"
              onClick={() => { input.current?.focus({ preventScroll: true }); pick(item.name); }} disabled={changeOption.isPending || selected.has(choiceKey(item.name))}>
              <span className="min-w-0">{displayName(item.name)}{item.category ? <span className="block text-xs text-muted-foreground">{item.category}</span> : null}</span>
            </Button>
            <Button type="button" variant="ghost" className="size-10 shrink-0 p-0 text-danger hover:text-danger"
              aria-label={`Remove ${displayName(item.name)} from dropdown`} disabled={loading || changeOption.isPending}
              onClick={() => { changeOption.reset(); setRemoving(item.name); }}><Trash2 className="size-4" aria-hidden /></Button>
          </div>
          {removing === item.name ? <div className="space-y-2 rounded-control bg-danger-soft p-2">
            <p className="text-sm text-danger [overflow-wrap:anywhere]">Remove “{displayName(item.name)}” from this dropdown?</p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="secondary" disabled={changeOption.isPending} onClick={() => setRemoving(null)}>Cancel</Button>
              <Button type="button" variant="danger" disabled={changeOption.isPending}
                onClick={() => { input.current?.focus({ preventScroll: true }); changeOption.mutate({ name: item.name, active: false }); }}>Remove option</Button>
            </div>
          </div> : null}
        </li>)}
      </ul> : <p className="px-3 py-2 text-sm text-muted-foreground">{loading ? 'Loading saved options…' : term ? 'No matching options.' : 'No options saved yet.'}</p>}
      {canCreate ? <div className="border-t border-border p-2">
        <Button type="button" variant="secondary" className="h-auto max-w-full whitespace-normal text-left [overflow-wrap:anywhere]"
          disabled={changeOption.isPending} onClick={addSearch}>{changeOption.isPending ? 'Saving option…' : `Add “${term}” to catalogue`}</Button>
      </div> : null}
    </div> : null}
    {changeOption.isError ? <p role="alert" className="text-sm text-danger">{changeOption.error.message}</p> : null}
  </div>;
}
