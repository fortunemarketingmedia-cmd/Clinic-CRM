'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import { CheckCircle2, Plus } from 'lucide-react';
import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Select } from '@/components/ui/select';
import { emptyClientProfile, newClientProfileSchema, type ClientProfileValues } from '@/lib/client-profile';
import { apiRequest } from '@/services/api';
import { publicApiRequest } from '@/services/public-api';
import { ClientProfileForm, profileIssues } from '../patients/client-profile-form';

type RegistrationPreview = {
  patientNo: string;
  fullName: string;
  mobile: string;
  branch: { name: string } | null;
  branches?: Array<{ id: string; name: string }>;
};
type Result = { key: string; submitted: true; patientNo: string } | { key: string; submitted: false; message: string };
type Draft = {
  id: number;
  branchId?: string;
  values: ClientProfileValues;
  attempt?: { key: string; payload: string };
  result?: Result;
  errors?: ReturnType<typeof profileIssues>;
};
type Registration = { key: string; values: { branchId?: string; clientProfile: ClientProfileValues } };
const batchSize = 20;

export function QrRegistrationForm({ token, onSuccess, initialBranchId, manual = false }: {
  token: string; onSuccess?: () => void; initialBranchId?: string; manual?: boolean;
}) {
  const path = `/public/qr/${encodeURIComponent(token)}`;
  const query = useQuery({
    queryKey: ['client-registration', token, manual],
    queryFn: async () => {
      if (!manual) return publicApiRequest<{ data: RegistrationPreview }>(path);
      const { data: branches } = await apiRequest<{ data: NonNullable<RegistrationPreview['branches']> }>('/branches');
      return { data: { patientNo: '', fullName: '', mobile: '', branch: null, branches } };
    },
  });
  if (query.isLoading) return <p className="text-sm text-muted-foreground">Loading registration form…</p>;
  if (!query.data || query.isError) return <p role="alert" className="text-sm text-danger">Registration is unavailable.</p>;
  return <RegistrationForm preview={query.data.data} path={path} manual={manual} reusable={token === 'clinic'} initialBranchId={initialBranchId} onSuccess={onSuccess} />;
}

function RegistrationForm({ preview, path, manual, reusable, initialBranchId, onSuccess }: {
  preview: RegistrationPreview; path: string; manual: boolean; reusable: boolean; initialBranchId?: string; onSuccess?: () => void;
}) {
  const defaultBranch = reusable
    ? preview.branches?.find(({ name }) => name.trim().toLowerCase() === 'sharanpur road')
    : undefined;
  const initialBranch = defaultBranch?.id
    ?? preview.branches?.find(({ id }) => id === initialBranchId)?.id
    ?? preview.branches?.[0]?.id;
  const [drafts, setDrafts] = useState<Draft[]>([{ id: 1, branchId: initialBranch, values: { ...emptyClientProfile, fullName: preview.fullName, mobile: preview.mobile } }]);
  const nextId = useRef(2);
  const pending = drafts.filter((draft) => !draft.result?.submitted);

  const save = useMutation({
    mutationFn: async (registrations: Registration[]) => {
      for (let start = 0; start < registrations.length; start += batchSize) {
        const batch = registrations.slice(start, start + batchSize);
        let data: Result[];
        if (reusable) {
          const endpoint = manual ? '/patients/registration' : `${path}/batch`;
          const request = manual ? apiRequest : publicApiRequest;
          ({ data } = await request<{ data: Result[] }>(endpoint, { method: 'POST', body: JSON.stringify({ registrations: batch }) }));
        } else {
          const [item] = batch;
          const response = await publicApiRequest<{ data: { patientNo: string } }>(path, { method: 'POST', body: JSON.stringify(item.values) });
          data = [{ key: item.key, submitted: true, patientNo: response.data.patientNo }];
        }
        const results = new Map(data.map((result) => [result.key, result]));
        setDrafts((current) => current.map((draft) => {
          const result = results.get(draft.attempt?.key ?? '');
          return result ? { ...draft, result } : draft;
        }));
        if (data.some((result) => result.submitted)) onSuccess?.();
      }
    },
  });

  function update(id: number, patch: Partial<Draft>) {
    setDrafts((current) => current.map((draft) => draft.id === id ? { ...draft, ...patch } : draft));
  }

  return <Card className="w-full max-w-3xl shadow-popover sm:p-6">
    <div className="mb-4 border-b border-border pb-3">
      <img src="/revive-logo.png" alt="Revive Clinic" className="mb-3 h-10 w-auto object-contain" />
      <h1 className="text-xl font-semibold">Client Profile Form</h1>
      {!reusable ? <p className="text-sm text-muted-foreground">{preview.patientNo} · {preview.branch?.name}</p> : null}
    </div>
    <form className="space-y-4" noValidate onSubmit={(event) => {
      event.preventDefault();
      if (save.isPending) return;
      const registrations: Registration[] = [];
      const next = drafts.map((draft) => {
        if (draft.result?.submitted) return draft;
        const parsed = newClientProfileSchema.safeParse(draft.values);
        const errors = parsed.success ? {} : profileIssues(parsed.error.issues);
        if (!parsed.success || (reusable && !draft.branchId)) return { ...draft, errors, result: undefined };
        const values = { branchId: draft.branchId, clientProfile: parsed.data };
        const payload = JSON.stringify(values);
        const attempt = draft.attempt?.payload === payload ? draft.attempt : { key: crypto.randomUUID(), payload };
        registrations.push({ key: attempt.key, values });
        return { ...draft, attempt, errors, result: undefined };
      });
      setDrafts(next);
      if (registrations.length) save.mutate(registrations);
    }}>
      {drafts.map((draft, index) => draft.result?.submitted ? (
        <div key={draft.id} role="status" className="flex items-start gap-3 rounded-card border bg-primary-soft p-3 text-sm">
          <CheckCircle2 className="size-5 shrink-0 text-primary" />
          <div><strong>Patient {index + 1} registered</strong><p>{draft.values.fullName} · Patient ID {draft.result.patientNo}</p></div>
        </div>
      ) : (
        <fieldset key={draft.id} disabled={save.isPending} className="min-w-0 space-y-3 rounded-card border border-border p-3">
          {reusable ? <legend className="px-2 font-semibold">Patient {index + 1}</legend> : null}
          {preview.branches ? <label className="grid max-w-xs gap-1 text-sm font-medium">Branch
            <Select value={draft.branchId ?? ''} onChange={(event) => update(draft.id, { branchId: event.target.value })}>
              <option value="">Select branch</option>
              {preview.branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
            </Select>
            {!draft.branchId && draft.errors ? <span role="alert" className="text-xs text-danger">Select a branch.</span> : null}
          </label> : null}
          <ClientProfileForm values={draft.values} onChange={(values) => update(draft.id, { values })} errors={draft.errors ?? {}} />
          {draft.result?.message ? <p role="alert" className="rounded-control bg-danger-soft p-2 text-sm text-danger">{draft.result.message}</p> : null}
          {reusable ? <Button type="button" variant="ghost" onClick={() => setDrafts((current) => current.filter((item) => item.id !== draft.id))}>Remove Patient Form</Button> : null}
        </fieldset>
      ))}
      {save.error ? <p role="alert" className="text-sm text-danger">{save.error.message} You can retry the remaining forms.</p> : null}
      <div className="flex flex-wrap gap-2">
        {pending.length ? <Button type="submit" disabled={save.isPending}>{save.isPending ? 'Submitting…' : pending.length > 1 ? 'Submit Registrations' : 'Submit Registration'}</Button> : null}
        {reusable ? <Button type="button" variant="secondary" disabled={save.isPending} onClick={() => {
          const id = nextId.current++;
          setDrafts((current) => [...current, { id, branchId: initialBranch, values: emptyClientProfile }]);
        }}><Plus className="size-4" />Add Another Patient</Button> : null}
      </div>
    </form>
  </Card>;
}
