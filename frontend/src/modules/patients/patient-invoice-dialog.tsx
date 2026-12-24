'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import { Plus, ReceiptText, Search, Trash2 } from 'lucide-react';
import { useId, useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { RecordDialog } from '@/components/ui/record-actions';
import { Select } from '@/components/ui/select';
import { clinicDateKey } from '@/lib/clinic-time';
import { filterAndRankSearch } from '@/lib/search';
import { apiRequest } from '@/services/api';
import type { ClinicService } from '@/types/appointment';
import type { Patient360 } from '@/types/clinical';
import { billingPaymentMethods } from './billing-payment-methods';

const itemNames = {
  CONSULTATION: 'Consultation',
  VIDEO_CONSULTATION: 'Video consultation',
  FOLLOW_UP: 'Follow-up',
  ADVANCE: 'Advance',
  TREATMENT: 'Treatment',
} as const;
type ItemKind = keyof typeof itemNames;
type DraftItem = {
  id: string;
  kind: ItemKind;
  service?: ClinicService;
  customName?: string;
  rate: string;
  discountPercent: string;
  units: string;
  taxType: 'GST' | 'NON_GST';
  gstRate: string;
};
type CreatedInvoice = { id: string };
type BillingTreatment = { id: string; name: string };
type TreatmentOption = BillingTreatment & { service?: ClinicService };

const newItem = (): DraftItem => ({ id: crypto.randomUUID(), kind: 'CONSULTATION', rate: '', discountPercent: '', units: '1', taxType: 'NON_GST', gstRate: '5' });
const billingTreatmentPath = '/billing/treatments';
const billingTreatmentKey = ['billing-treatments'] as const;
const treatmentNameKey = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase();
const maxUnits = 99_999_999;
const maxTotalPaise = 999_999_999_999;
const gstRates = ['5', '12', '18', '28'];
const defaultTerms = 'Services once provided are subject to the clinic cancellation and refund policy.';
const money = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });

export function PatientInvoiceDialog({ patient, onClose, onSaved }: {
  patient: Patient360;
  onClose: () => void;
  onSaved: () => void;
}) {
  const formId = useId();
  const [writeKey] = useState(() => crypto.randomUUID());
  const [items, setItems] = useState(() => [newItem()]);
  const [invoiceDate, setInvoiceDate] = useState(() => clinicDateKey());
  const [notes, setNotes] = useState('');
  const [terms, setTerms] = useState(defaultTerms);
  const [discountReason, setDiscountReason] = useState('');
  const [validUntil, setValidUntil] = useState('');
  const [payingNow, setPayingNow] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('');
  const created = useRef<CreatedInvoice | null>(null);
  const [invoiceCreated, setInvoiceCreated] = useState(false);
  const hasTreatmentItem = items.some((item) => item.kind === 'TREATMENT');
  const services = useQuery({
    queryKey: ['patient-treatment-services', patient.branchId],
    queryFn: () => apiRequest<{ data: ClinicService[] }>(`/front-desk/services?branchId=${encodeURIComponent(patient.branchId)}`),
    enabled: hasTreatmentItem,
  });
  const savedTreatments = useQuery({
    queryKey: billingTreatmentKey,
    queryFn: () => apiRequest<{ data: BillingTreatment[] }>(billingTreatmentPath),
    enabled: hasTreatmentItem,
    staleTime: 0,
  });
  const hasGstItem = items.some((item) => item.taxType === 'GST');
  const clinicSettings = useQuery({
    queryKey: ['settings'],
    queryFn: () => apiRequest<{ data: { gstNumber?: string | null } }>('/settings'),
    enabled: hasGstItem,
    // The GSTIN may have just been added in another tab.
    staleTime: 0,
    refetchOnWindowFocus: true,
  });
  const validGstin = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][A-Z0-9]Z[A-Z0-9]$/.test((clinicSettings.data?.data.gstNumber ?? '').trim().toUpperCase());
  const catalogueTreatments = (services.data?.data ?? []).filter((service) => service.active && service.resourceType === 'TREATMENT_ROOM');
  const catalogueNames = new Set(catalogueTreatments.map((service) => treatmentNameKey(service.name)));
  const treatments: TreatmentOption[] = [
    ...catalogueTreatments.map((service) => ({ id: service.id, name: service.name, service })),
    ...(savedTreatments.data?.data ?? []).filter(({ name }) => !catalogueNames.has(treatmentNameKey(name))),
  ];
  const lines = items.map((item, index) => {
    const quantity = Number(item.units);
    const unitPrice = Number(item.rate);
    const grossPaise = Math.round(unitPrice * 100) * quantity;
    const discountPercent = Number(item.discountPercent || 0);
    const discountPaise = Math.round(grossPaise * discountPercent / 100);
    return {
      type: item.customName ? 'CUSTOM' : 'SERVICE',
      description: item.kind === 'TREATMENT' ? item.service?.name ?? item.customName : itemNames[item.kind],
      serviceId: item.service?.id,
      quantity,
      unitPrice,
      discount: discountPaise / 100,
      taxPercent: item.taxType === 'GST' ? Number(item.gstRate) : 0,
      sortOrder: (index + 1) * 10,
    };
  });
  const validRates = items.every(({ rate }) => /^\d+(?:\.\d{1,2})?$|^\.\d{1,2}$/.test(rate) && Number.isFinite(Number(rate)));
  const validUnits = items.every(({ units }) => /^\d+$/.test(units) && Number(units) > 0 && Number(units) <= maxUnits);
  const validDiscounts = items.every(({ discountPercent }) => {
    if (discountPercent === '') return true;
    if (!/^\d+(?:\.\d+)?$|^\.\d+$/.test(discountPercent) || !Number.isFinite(Number(discountPercent))) return false;
    return Number(discountPercent) >= 0 && Number(discountPercent) <= 100;
  });
  const lineAmounts = lines.map(({ unitPrice, quantity, discount, taxPercent }) => {
    const subtotal = Math.round(unitPrice * 100) * quantity;
    const discountAmount = Math.round(discount * 100);
    const taxable = subtotal - discountAmount;
    const taxAmount = (taxable / 100) * taxPercent / 100;
    return { subtotal, discount: discountAmount, tax: Math.round((taxAmount + Number.EPSILON) * 100) };
  });
  const subtotalPaise = lineAmounts.reduce((sum, line) => sum + line.subtotal, 0);
  const discountPaise = lineAmounts.reduce((sum, line) => sum + line.discount, 0);
  const taxPaise = lineAmounts.reduce((sum, line) => sum + line.tax, 0);
  const totalPaise = subtotalPaise - discountPaise + taxPaise;
  const total = totalPaise / 100;
  const payingPaise = hasTreatmentItem ? Math.round(Number(payingNow || 0) * 100) : totalPaise;
  const displayPayingPaise = Number.isFinite(payingPaise) ? Math.max(0, payingPaise) : 0;
  const validPayment = (!hasTreatmentItem || payingNow === '' || /^\d+(?:\.\d{1,2})?$|^\.\d{1,2}$/.test(payingNow)) &&
    Number.isSafeInteger(payingPaise) && payingPaise >= 0 && payingPaise <= totalPaise &&
    (payingPaise === 0 || billingPaymentMethods.some(([mode]) => mode === paymentMethod));
  const valid = Boolean(invoiceDate) && validRates && validUnits && validDiscounts && totalPaise > 0 && totalPaise <= maxTotalPaise &&
    lines.every((line) => line.description) && (!hasTreatmentItem || Boolean(validUntil)) && (!hasGstItem || validGstin) && (!discountPaise || Boolean(discountReason.trim())) && validPayment;
  const updateItem = (id: string, changes: Partial<DraftItem>) =>
    setItems((current) => current.map((item) => item.id === id ? { ...item, ...changes } : item));

  const mutation = useMutation({
    mutationFn: async () => {
      if (!created.current) {
        const { data } = await apiRequest<{ data: CreatedInvoice }>('/billing/invoices', {
          method: 'POST',
          headers: { 'Idempotency-Key': writeKey },
          body: JSON.stringify({ patientId: patient.id, branchId: patient.branchId, invoiceDate: `${invoiceDate}T00:00`, notes: notes.trim() || undefined, terms: terms.trim() || undefined, discountReason: discountReason.trim() || undefined, validUntil: hasTreatmentItem ? validUntil : undefined, items: lines }),
        });
        created.current = data;
        setInvoiceCreated(true);
      }
      const { id } = created.current;
      await apiRequest(`/billing/invoices/${id}/issue`, { method: 'POST', body: JSON.stringify({}) });
      if (payingPaise > 0) {
        await apiRequest(`/billing/invoices/${id}/payments`, {
          method: 'POST',
          headers: { 'Idempotency-Key': `${writeKey}-payment` },
          body: JSON.stringify({ patientId: patient.id, branchId: patient.branchId, amount: payingPaise / 100, mode: paymentMethod }),
        });
      }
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
    <RecordDialog wide title="Generate bill" subtitle={`${patient.fullName} · ${patient.patientNo}`} onClose={close}
      footer={<>
        <Button type="button" variant="secondary" disabled={mutation.isPending} onClick={close}>{invoiceCreated ? 'Close' : 'Cancel'}</Button>
        <Button form={formId} type="submit" disabled={!valid} loading={mutation.isPending}>
          {mutation.isPending ? 'Generating…' : invoiceCreated ? 'Retry saving bill' : 'Generate bill'}
        </Button>
      </>}
    >
      <form id={formId} className="space-y-5" onSubmit={(event) => {
        event.preventDefault();
        if (valid && !mutation.isPending) mutation.mutate();
      }}>
        <div className="max-w-lg rounded-card border border-border bg-surface-raised p-4">
          <InvoiceField label="Bill date">
            <Input type="date" className="tabular-nums" required disabled={locked} value={invoiceDate} onChange={(event) => setInvoiceDate(event.target.value)} />
          </InvoiceField>
        </div>
        <fieldset disabled={locked} className="min-w-0 space-y-3">
          <div className="flex items-center gap-3 rounded-card border border-primary/15 bg-primary-soft/45 px-4 py-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-card bg-primary text-primary-foreground shadow-card"><ReceiptText className="size-4" aria-hidden /></span>
            <div><h3 className="text-sm font-semibold text-foreground">Bill items</h3><p className="text-xs text-muted-foreground">Enter a unit price and quantity for each item.</p></div>
          </div>
          {items.map((item, index) => (
            <fieldset key={item.id} aria-label={`Item ${index + 1}`} className="min-w-0 rounded-dialog border border-border bg-surface p-3.5 shadow-card sm:p-4">
              <div className="mb-3 flex items-center justify-between gap-3"><p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">Item {String(index + 1).padStart(2, '0')}</p>
                {items.length > 1 ? <Button type="button" variant="ghost" className="size-8 p-0 text-muted-foreground" aria-label={`Remove item ${index + 1}`} onClick={() => setItems((current) => current.filter(({ id }) => id !== item.id))}><Trash2 className="size-4" aria-hidden /></Button> : null}
              </div>
              <div className="grid grid-cols-2 items-end gap-3 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)_minmax(0,0.9fr)_minmax(0,0.65fr)_minmax(0,0.9fr)_minmax(0,0.85fr)]">
                <InvoiceField label="Item">
                  <Select value={item.kind} onChange={(event) => updateItem(item.id, {
                    kind: event.target.value as ItemKind, service: undefined, customName: undefined, rate: '', discountPercent: '', units: '1',
                  })}>
                    {Object.entries(itemNames).map(([kind, name]) => <option key={kind} value={kind}>{name}</option>)}
                  </Select>
                </InvoiceField>
                <InvoiceField label="Unit price (₹)">
                  <Input type="number" min="0" step="0.01" required value={item.rate} onChange={(event) => updateItem(item.id, { rate: event.target.value })} placeholder="0.00" />
                </InvoiceField>
                <InvoiceField label="Discount (%)">
                  <Input type="number" min="0" max="100" step="0.01" value={item.discountPercent} onChange={(event) => updateItem(item.id, { discountPercent: event.target.value })} placeholder="0.00" />
                </InvoiceField>
                <InvoiceField label="Units">
                  <Input type="number" min="1" max={maxUnits} step="1" required value={item.units} onChange={(event) => updateItem(item.id, { units: event.target.value })} />
                </InvoiceField>
                <InvoiceField label="Tax">
                  <Select value={item.taxType} onChange={(event) => updateItem(item.id, { taxType: event.target.value === 'GST' ? 'GST' : 'NON_GST' })}>
                    <option value="NON_GST">No GST</option>
                    <option value="GST">GST</option>
                  </Select>
                </InvoiceField>
                {item.taxType === 'GST' ? <InvoiceField label="GST rate">
                  <Select value={item.gstRate} onChange={(event) => updateItem(item.id, { gstRate: event.target.value })}>
                    {gstRates.map((rate) => <option value={rate} key={rate}>{rate}%</option>)}
                  </Select>
                </InvoiceField> : null}
              </div>
              {item.kind === 'TREATMENT' ? (
                <div className="mt-4 border-t border-border pt-4">
                  {item.service || item.customName ? <div className="flex flex-wrap items-center justify-between gap-2 rounded-control bg-primary-soft px-3 py-1.5">
                    <span className="min-w-0 font-medium [overflow-wrap:anywhere]">{item.service?.name ?? item.customName}</span>
                    <Button type="button" variant="ghost" className="min-h-8 px-3" onClick={() => updateItem(item.id, { service: undefined, customName: undefined })}>Change</Button>
                  </div> : <TreatmentSearch treatments={treatments} loading={services.isPending}
                    failed={services.isError}
                    onRetry={() => { void services.refetch(); }}
                    onSelect={({ service, name }) => updateItem(item.id, { service, customName: service ? undefined : name })} />}
                </div>
              ) : null}
              <p className="mt-3 border-t border-border pt-3 text-right text-sm tabular-nums text-muted-foreground">
                Item subtotal <span className="ml-1 font-semibold text-foreground">{money.format((lineAmounts[index].subtotal - lineAmounts[index].discount) / 100)}</span>
              </p>
            </fieldset>
          ))}
          {hasGstItem && !validGstin ? <p role="alert" className="rounded-card border border-warning/30 bg-warning-soft px-4 py-3 text-sm leading-6 text-warning">
            {clinicSettings.isPending ? 'Checking the clinic GSTIN…' : clinicSettings.isError ? 'Could not verify the clinic GSTIN. Try again before generating a GST bill.' : <>The clinic GSTIN is not saved in Settings yet. <a className="font-semibold underline underline-offset-2" href="/settings?section=clinic" target="_blank" rel="noopener noreferrer">Open Clinic profile</a> and save it once, then return here.</>}
          </p> : null}
          <Button type="button" variant="secondary" className="border border-border bg-surface" onClick={() => setItems((current) => [...current, newItem()])}><Plus className="size-4" aria-hidden />Add item</Button>
        </fieldset>

        {hasTreatmentItem ? <fieldset disabled={locked} className="grid min-w-0 gap-3 rounded-card border border-border bg-surface-raised p-4 sm:grid-cols-[minmax(0,240px)_minmax(0,1fr)] sm:items-end">
          <InvoiceField label="Treatment bill valid till"><Input type="date" required value={validUntil} onChange={(event) => setValidUntil(event.target.value)} /></InvoiceField>
          <p className="text-sm leading-6 text-muted-foreground">Treatment payments are non-refundable. This will be printed on the bill with its validity date.</p>
        </fieldset> : null}

        <div className="grid gap-4 border-t border-border pt-5 sm:grid-cols-[minmax(0,1fr)_minmax(240px,0.8fr)]">
          <fieldset disabled={locked} className="grid min-w-0 content-start gap-4 rounded-dialog border border-border bg-surface p-4 shadow-card">
            <h3 className="text-sm font-semibold text-foreground">Payment on this bill</h3>
            {hasTreatmentItem ? <InvoiceField label="Paying now (₹)"><Input type="number" min="0" max={total} step="0.01" value={payingNow} onChange={(event) => setPayingNow(event.target.value)} placeholder="0.00" /></InvoiceField> : <p className="text-sm text-muted-foreground">This bill is paid in full when generated.</p>}
            <InvoiceField label="Payment method"><Select value={paymentMethod} required={payingPaise > 0} onChange={(event) => setPaymentMethod(event.target.value)}><option value="">Select payment method</option>{billingPaymentMethods.map(([mode, name]) => <option key={mode} value={mode}>{name}</option>)}</Select></InvoiceField>
            {hasTreatmentItem && payingPaise > totalPaise ? <p role="alert" className="text-sm text-danger">Amount paying now cannot exceed the bill total.</p> : null}
          </fieldset>
          <div className="self-start rounded-dialog border border-border bg-surface-raised p-4 shadow-card" aria-live="polite">
            <h3 className="mb-4 text-sm font-semibold text-foreground">Bill summary</h3>
            <dl className="space-y-3 text-sm tabular-nums">
              <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Subtotal</dt><dd>{money.format(subtotalPaise / 100)}</dd></div>
              {discountPaise > 0 ? <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Discount</dt><dd className="text-success">−{money.format(discountPaise / 100)}</dd></div> : null}
              {taxPaise > 0 ? <div className="flex justify-between gap-3"><dt className="text-muted-foreground">GST</dt><dd>{money.format(taxPaise / 100)}</dd></div> : null}
              <div className="flex justify-between gap-3 rounded-control bg-primary-soft px-3 py-2 text-base font-semibold text-primary"><dt>Bill total</dt><dd>{money.format(total)}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-muted-foreground">{hasTreatmentItem ? 'Paying now' : 'Paid in full'}</dt><dd>{money.format(displayPayingPaise / 100)}</dd></div>
              <div className="flex justify-between gap-3 border-t border-border pt-3 text-base font-semibold text-foreground"><dt>Remaining balance</dt><dd>{money.format(Math.max(0, (totalPaise - displayPayingPaise) / 100))}</dd></div>
            </dl>
          </div>
        </div>
        <fieldset disabled={locked} className="grid min-w-0 gap-4 rounded-card border border-border bg-surface-raised p-4 sm:grid-cols-2">
          <InvoiceField label="Notes"><Input value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Optional note for this bill" /></InvoiceField>
          {discountPaise > 0 ? <InvoiceField label="Discount reason"><Input required value={discountReason} onChange={(event) => setDiscountReason(event.target.value)} placeholder="Why is this discount being given?" /></InvoiceField> : null}
          <InvoiceField label="Terms"><textarea className="min-h-24 w-full rounded-card border border-border bg-surface p-3 text-sm leading-5" value={terms} onChange={(event) => setTerms(event.target.value)} /></InvoiceField>
        </fieldset>
        {mutation.isError ? <p role="alert" className="rounded-control bg-danger-soft p-3 text-sm text-danger">
          {invoiceCreated ? 'Bill was created, but saving it did not finish. Retry to complete it. ' : ''}{mutation.error.message}
        </p> : null}
      </form>
    </RecordDialog>
  );
}

function InvoiceField({ label, children }: { label: string; children: ReactNode }) {
  return <label className="grid min-w-0 gap-1.5 text-sm font-medium text-foreground"><span>{label}</span>{children}</label>;
}

function TreatmentSearch({ treatments, loading, failed, onRetry, onSelect }: {
  treatments: TreatmentOption[];
  loading: boolean;
  failed: boolean;
  onRetry: () => void;
  onSelect: (treatment: TreatmentOption) => void;
}) {
  const [search, setSearch] = useState('');
  const saveTreatment = useMutation({
    mutationFn: (name: string) => apiRequest<{ data: BillingTreatment }>(billingTreatmentPath, {
      method: 'POST',
      body: JSON.stringify({ name }),
    }),
  });
  const addTreatment = (name: string) => saveTreatment.mutate(name, { onSuccess: ({ data }) => onSelect(data) });
  const term = search.trim();
  const results = term ? filterAndRankSearch(treatments, term, (item) => [item.name], (item) => [item.service?.category]) : [];
  const exactMatches = results.filter((item) => treatmentNameKey(item.name) === treatmentNameKey(term));
  const canAdd = term.length >= 2 && !loading && !failed && exactMatches.length === 0;
  return <>
    <InvoiceField label="Treatment name">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground" aria-hidden />
        <Input value={search} autoFocus maxLength={160} autoComplete="off" disabled={saveTreatment.isPending} onChange={(event) => { setSearch(event.target.value); saveTreatment.reset(); }} className="pl-9"
          placeholder="Search or add a treatment" onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
            event.preventDefault();
            if (loading || failed || saveTreatment.isPending) return;
            if (exactMatches.length === 1) onSelect(exactMatches[0]);
            else if (results.length === 1) onSelect(results[0]);
            else if (!results.length && canAdd) addTreatment(term);
          }} />
      </div>
    </InvoiceField>
    {term ? <div className="mt-1 overflow-hidden rounded-control border border-border bg-surface" aria-label="Treatment search results">
      {loading ? <p role="status" className="p-3 text-sm text-muted-foreground">Loading treatments…</p>
        : failed ? <div className="p-2"><Button type="button" variant="secondary" onClick={onRetry}>Retry loading treatments</Button></div>
        : results.length ? <ul className="max-h-56 divide-y divide-border overflow-y-auto p-1">
          {results.map((treatment) => <li key={treatment.id}>
            <Button type="button" variant="ghost" disabled={saveTreatment.isPending} className="h-auto min-h-10 w-full justify-start whitespace-normal px-3 py-2 text-left [overflow-wrap:anywhere]" onClick={() => onSelect(treatment)}>
              {treatment.name}
            </Button>
          </li>)}
        </ul> : <p role="status" className="p-3 text-sm text-muted-foreground">No matching treatments.</p>}
      {canAdd ? <div className="border-t border-border p-2">
        <Button type="button" variant="secondary" loading={saveTreatment.isPending} className="h-auto max-w-full whitespace-normal py-2 text-left [overflow-wrap:anywhere]" onClick={() => addTreatment(term)}>
          <Plus className="size-4 shrink-0" aria-hidden />
          <span className="min-w-0">Save “{term}”</span>
        </Button>
        {saveTreatment.isError ? <p role="alert" className="mt-2 text-sm text-danger">{saveTreatment.error.message}</p> : null}
      </div> : null}
    </div> : null}
  </>;
}
