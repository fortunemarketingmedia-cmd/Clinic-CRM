'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import { Plus, Search, Trash2 } from 'lucide-react';
import { useId, useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { RecordDialog, toDateTimeInput } from '@/components/ui/record-actions';
import { Select } from '@/components/ui/select';
import { filterAndRankSearch } from '@/lib/search';
import { apiRequest } from '@/services/api';
import type { ClinicService } from '@/types/appointment';
import type { Patient360 } from '@/types/clinical';

type DraftItem = {
  id: string;
  kind: 'CONSULTATION' | 'TREATMENT';
  service?: ClinicService;
  rate: string;
  taxType: 'GST' | 'NON_GST';
  gstRate: string;
};
type CreatedInvoice = { id: string; totalAmount: number | string };

const newItem = (): DraftItem => ({ id: crypto.randomUUID(), kind: 'CONSULTATION', rate: '', taxType: 'GST', gstRate: '18' });
const gstRates = ['5', '12', '18', '28'];
const paymentMethods = [
  ['UPI', 'UPI'], ['CASH', 'Cash'], ['CARD', 'Card'], ['BANK_TRANSFER', 'Bank transfer'], ['OTHER', 'Other'],
];
const defaultTerms = 'Payment is due on receipt. Services once provided are subject to the clinic cancellation and refund policy.';
const money = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });

export function PatientInvoiceDialog({ patient, onClose, onSaved }: {
  patient: Patient360;
  onClose: () => void;
  onSaved: () => void;
}) {
  const formId = useId();
  const [writeKey] = useState(() => crypto.randomUUID());
  const [items, setItems] = useState(() => [newItem()]);
  const [paymentMode, setPaymentMode] = useState('UPI');
  const [paidAt, setPaidAt] = useState(() => toDateTimeInput(new Date()));
  const [notes, setNotes] = useState('');
  const [terms, setTerms] = useState(defaultTerms);
  const created = useRef<CreatedInvoice | null>(null);
  const [invoiceCreated, setInvoiceCreated] = useState(false);
  const services = useQuery({
    queryKey: ['patient-treatment-services', patient.branchId],
    queryFn: () => apiRequest<{ data: ClinicService[] }>(`/front-desk/services?branchId=${encodeURIComponent(patient.branchId)}`),
    enabled: items.some((item) => item.kind === 'TREATMENT'),
  });
  const treatments = (services.data?.data ?? []).filter((service) => service.active && service.resourceType === 'TREATMENT_ROOM');
  const lines = items.map((item, index) => ({
    type: 'SERVICE',
    description: item.kind === 'CONSULTATION' ? 'Consultation' : item.service?.name,
    serviceId: item.service?.id,
    quantity: 1,
    unitPrice: Number(item.rate),
    taxPercent: item.taxType === 'GST' ? Number(item.gstRate) : 0,
    sortOrder: (index + 1) * 10,
  }));
  const validRates = items.every(({ rate }) => /^\d+(?:\.\d{1,2})?$|^\.\d{1,2}$/.test(rate) && Number.isFinite(Number(rate)));
  const subtotalPaise = lines.reduce((sum, line) => sum + Math.round(line.unitPrice * 100), 0);
  const taxPaise = lines.reduce((sum, line) => sum + Math.round(Math.round(line.unitPrice * 100) * line.taxPercent / 100), 0);
  const total = (subtotalPaise + taxPaise) / 100;
  const valid = validRates && Number.isSafeInteger(subtotalPaise + taxPaise) && total > 0 &&
    lines.every((line) => line.description) && paidAt !== '';
  const updateItem = (id: string, changes: Partial<DraftItem>) =>
    setItems((current) => current.map((item) => item.id === id ? { ...item, ...changes } : item));

  const mutation = useMutation({
    mutationFn: async () => {
      if (!created.current) {
        const { data } = await apiRequest<{ data: CreatedInvoice }>('/billing/invoices', {
          method: 'POST',
          headers: { 'Idempotency-Key': writeKey },
          body: JSON.stringify({ patientId: patient.id, branchId: patient.branchId, notes: notes.trim() || undefined, terms: terms.trim() || undefined, items: lines }),
        });
        created.current = data;
        setInvoiceCreated(true);
      }
      const { id, totalAmount } = created.current;
      await apiRequest(`/billing/invoices/${id}/issue`, { method: 'POST', body: JSON.stringify({}) });
      const amount = Number(totalAmount);
      await apiRequest(`/billing/invoices/${id}/payments`, {
        method: 'POST',
        headers: { 'Idempotency-Key': `${writeKey}-payment` },
        body: JSON.stringify({ patientId: patient.id, amount, mode: paymentMode, paidAt, allocations: [{ invoiceId: id, amount }] }),
      });
    },
    onSuccess: onSaved,
  });
  const locked = mutation.isPending || invoiceCreated;
  const close = () => {
    if (mutation.isPending) return;
    if (invoiceCreated) onSaved();
    else onClose();
  };

  return (
    <RecordDialog wide title="Generate invoice" subtitle={`${patient.fullName} · ${patient.patientNo}`} onClose={close}
      footer={<>
        <Button type="button" variant="secondary" disabled={mutation.isPending} onClick={close}>{invoiceCreated ? 'Close' : 'Cancel'}</Button>
        <Button form={formId} type="submit" disabled={!valid} loading={mutation.isPending}>
          {mutation.isPending ? 'Generating…' : invoiceCreated ? 'Retry completion' : 'Generate invoice'}
        </Button>
      </>}
    >
      <form id={formId} className="space-y-4" onSubmit={(event) => {
        event.preventDefault();
        if (valid && !mutation.isPending) mutation.mutate();
      }}>
        <fieldset disabled={locked} className="min-w-0 space-y-3">
          {items.map((item, index) => (
            <fieldset key={item.id} aria-label={`Item ${index + 1}`} className="min-w-0 rounded-xl border border-border bg-surface p-3.5">
              <div className="grid grid-cols-2 items-end gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,0.8fr)_auto]">
                <InvoiceField label="Item">
                  <Select value={item.kind} onChange={(event) => updateItem(item.id, {
                    kind: event.target.value === 'TREATMENT' ? 'TREATMENT' : 'CONSULTATION', service: undefined, rate: '',
                  })}>
                    <option value="CONSULTATION">Consultation</option>
                    <option value="TREATMENT">Treatment</option>
                  </Select>
                </InvoiceField>
                <InvoiceField label="Rate (₹)">
                  <Input type="number" min="0" step="0.01" required value={item.rate} onChange={(event) => updateItem(item.id, { rate: event.target.value })} placeholder="0.00" />
                </InvoiceField>
                <InvoiceField label="Tax">
                  <Select value={item.taxType} onChange={(event) => updateItem(item.id, { taxType: event.target.value === 'GST' ? 'GST' : 'NON_GST' })}>
                    <option value="GST">GST</option>
                    <option value="NON_GST">Non-GST</option>
                  </Select>
                </InvoiceField>
                {item.taxType === 'GST' ? <InvoiceField label="GST rate">
                  <Select value={item.gstRate} onChange={(event) => updateItem(item.id, { gstRate: event.target.value })}>
                    {gstRates.map((rate) => <option value={rate} key={rate}>{rate}%</option>)}
                  </Select>
                </InvoiceField> : null}
                {items.length > 1 ? <Button type="button" variant="ghost" className="size-10 justify-self-end p-0 sm:col-start-5"
                  aria-label={`Remove item ${index + 1}`} onClick={() => setItems((current) => current.filter(({ id }) => id !== item.id))}>
                  <Trash2 className="size-4" aria-hidden />
                </Button> : null}
              </div>
              {item.kind === 'TREATMENT' ? (
                <div className="mt-3">
                  {item.service ? <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-primary-soft px-3 py-1.5">
                    <span className="min-w-0 font-medium [overflow-wrap:anywhere]">{item.service.name}</span>
                    <Button type="button" variant="ghost" className="min-h-8 px-3" onClick={() => updateItem(item.id, { service: undefined, rate: '' })}>Change</Button>
                  </div> : <TreatmentSearch treatments={treatments} loading={services.isPending} failed={services.isError}
                    onRetry={() => { void services.refetch(); }}
                    onSelect={(service) => updateItem(item.id, { service, rate: service.basePrice == null ? '' : String(service.basePrice) })} />}
                </div>
              ) : null}
            </fieldset>
          ))}
          <Button type="button" variant="secondary" onClick={() => setItems((current) => [...current, newItem()])}><Plus className="size-4" aria-hidden />Add item</Button>
        </fieldset>

        <div className="grid gap-4 border-t border-border pt-4 sm:grid-cols-2">
          <fieldset disabled={locked} className="min-w-0 space-y-3">
            <InvoiceField label="Payment method">
              <Select value={paymentMode} onChange={(event) => setPaymentMode(event.target.value)}>
                {paymentMethods.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </Select>
            </InvoiceField>
            <p className="text-xs text-muted-foreground">Generating the invoice records full payment.</p>
            <details>
              <summary className="cursor-pointer text-sm font-medium text-primary">Payment date, notes and terms</summary>
              <div className="mt-3 space-y-3">
                <InvoiceField label="Payment date and time">
                  <Input type="datetime-local" value={paidAt} onChange={(event) => setPaidAt(event.target.value)} />
                </InvoiceField>
                <InvoiceField label="Notes"><Input value={notes} onChange={(event) => setNotes(event.target.value)} /></InvoiceField>
                <InvoiceField label="Terms"><textarea className="min-h-20 rounded-lg border border-border bg-surface p-2.5 text-sm" value={terms} onChange={(event) => setTerms(event.target.value)} /></InvoiceField>
              </div>
            </details>
          </fieldset>
          <dl className="space-y-2 self-start rounded-xl border border-border bg-surface p-4 text-sm tabular-nums" aria-live="polite">
            <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Subtotal</dt><dd>{money.format(subtotalPaise / 100)}</dd></div>
            {taxPaise > 0 ? <div className="flex justify-between gap-3"><dt className="text-muted-foreground">GST</dt><dd>{money.format(taxPaise / 100)}</dd></div> : null}
            <div className="flex justify-between gap-3 border-t border-border pt-2 text-base font-semibold"><dt>Total</dt><dd>{money.format(total)}</dd></div>
          </dl>
        </div>
        {mutation.isError ? <p role="alert" className="rounded-lg bg-danger-soft p-3 text-sm text-red-800">
          {invoiceCreated ? 'Invoice saved. Retry to finish recording the payment. ' : ''}{mutation.error.message}
        </p> : null}
      </form>
    </RecordDialog>
  );
}

function InvoiceField({ label, children }: { label: string; children: ReactNode }) {
  return <label className="grid min-w-0 gap-1 text-xs font-medium"><span>{label}</span>{children}</label>;
}

function TreatmentSearch({ treatments, loading, failed, onRetry, onSelect }: {
  treatments: ClinicService[];
  loading: boolean;
  failed: boolean;
  onRetry: () => void;
  onSelect: (treatment: ClinicService) => void;
}) {
  const [search, setSearch] = useState('');
  const results = filterAndRankSearch(treatments, search, (item) => [item.name], (item) => [item.category]);
  return <>
    <InvoiceField label="Search treatment">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground" aria-hidden />
        <Input value={search} autoFocus onChange={(event) => setSearch(event.target.value)} className="pl-9"
          placeholder="Treatment name or category" onKeyDown={(event) => {
            if (event.key !== 'Enter') return;
            event.preventDefault();
            if (search.trim() && results.length === 1) onSelect(results[0]);
          }} />
      </div>
    </InvoiceField>
    {loading ? <p role="status" className="mt-2 text-sm text-muted-foreground">Loading treatments…</p>
      : failed ? <Button type="button" variant="secondary" className="mt-2" onClick={onRetry}>Retry loading treatments</Button>
      : results.length ? (
        <ul aria-label="Matching treatments" className="mt-2 max-h-44 divide-y divide-border overflow-y-auto rounded-lg border border-border">
          {results.map((service) => (
            <li key={service.id}>
              <button type="button" onClick={() => onSelect(service)} className="flex w-full flex-wrap items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-muted focus-visible:bg-muted focus-visible:outline-offset-[-2px]">
                <span className="min-w-0 [overflow-wrap:anywhere]">{service.name}</span>
                {service.basePrice != null ? <span className="text-xs tabular-nums text-muted-foreground">{money.format(Number(service.basePrice))}</span> : null}
              </button>
            </li>
          ))}
        </ul>
      ) : <p role="status" className="mt-2 text-sm text-muted-foreground">{search.trim() ? 'No matching treatments.' : 'No treatments in the catalogue.'}</p>}
  </>;
}
