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

type DraftItem = {
  id: string;
  kind: 'CONSULTATION' | 'VIDEO_CONSULTATION' | 'TREATMENT';
  service?: ClinicService;
  rate: string;
  taxType: 'GST' | 'NON_GST';
  gstRate: string;
  sacCode: string;
};
type CreatedInvoice = { id: string };

const newItem = (): DraftItem => ({ id: crypto.randomUUID(), kind: 'CONSULTATION', rate: '', taxType: 'NON_GST', gstRate: '18', sacCode: '' });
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
  const [validUntil, setValidUntil] = useState('');
  const [payingNow, setPayingNow] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('');
  const [placeOfSupplyState, setPlaceOfSupplyState] = useState('');
  const [placeOfSupplyCode, setPlaceOfSupplyCode] = useState('');
  const [taxKind, setTaxKind] = useState<'CGST_SGST' | 'IGST'>('CGST_SGST');
  const [recipientGstin, setRecipientGstin] = useState('');
  const created = useRef<CreatedInvoice | null>(null);
  const [invoiceCreated, setInvoiceCreated] = useState(false);
  const services = useQuery({
    queryKey: ['patient-treatment-services', patient.branchId],
    queryFn: () => apiRequest<{ data: ClinicService[] }>(`/front-desk/services?branchId=${encodeURIComponent(patient.branchId)}`),
    enabled: items.some((item) => item.kind === 'TREATMENT'),
  });
  const hasGstItem = items.some((item) => item.taxType === 'GST');
  const clinicSettings = useQuery({
    queryKey: ['settings'],
    queryFn: () => apiRequest<{ data: { gstNumber?: string | null; state?: string | null } }>('/settings'),
    enabled: hasGstItem,
  });
  const validGstin = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][A-Z0-9]Z[A-Z0-9]$/.test((clinicSettings.data?.data.gstNumber ?? '').trim().toUpperCase());
  const supplierStateCode = (clinicSettings.data?.data.gstNumber ?? '').slice(0, 2);
  const resolvedPlaceState = placeOfSupplyState || clinicSettings.data?.data.state || (supplierStateCode === '27' ? 'Maharashtra' : '');
  const resolvedPlaceCode = placeOfSupplyCode || supplierStateCode;
  const validTaxDetails = !hasGstItem || (resolvedPlaceState.trim().length >= 2 && /^[0-9]{2}$/.test(resolvedPlaceCode) && (resolvedPlaceCode === supplierStateCode ? taxKind === 'CGST_SGST' : taxKind === 'IGST') && (!recipientGstin.trim() || /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][A-Z0-9]Z[A-Z0-9]$/.test(recipientGstin.trim().toUpperCase())));
  const treatments = (services.data?.data ?? []).filter((service) => service.active && service.resourceType === 'TREATMENT_ROOM');
  const lines = items.map((item, index) => ({
    type: 'SERVICE',
    description: item.kind === 'CONSULTATION' ? 'Consultation' : item.kind === 'VIDEO_CONSULTATION' ? 'Video consultation' : item.service?.name,
    serviceId: item.service?.id,
    quantity: 1,
    unitPrice: Number(item.rate),
    taxPercent: item.taxType === 'GST' ? Number(item.gstRate) : 0,
    sacCode: item.taxType === 'GST' ? item.sacCode.trim() : undefined,
    sortOrder: (index + 1) * 10,
  }));
  const validRates = items.every(({ rate }) => /^\d+(?:\.\d{1,2})?$|^\.\d{1,2}$/.test(rate) && Number.isFinite(Number(rate)));
  const hasTreatmentItem = items.some((item) => item.kind === 'TREATMENT');
  const subtotalPaise = lines.reduce((sum, line) => sum + Math.round(line.unitPrice * 100), 0);
  const taxPaise = lines.reduce((sum, line) => sum + Math.round(Math.round(line.unitPrice * 100) * line.taxPercent / 100), 0);
  const totalPaise = subtotalPaise + taxPaise;
  const total = totalPaise / 100;
  const payingPaise = hasTreatmentItem ? Math.round(Number(payingNow || 0) * 100) : totalPaise;
  const displayPayingPaise = Number.isFinite(payingPaise) ? Math.max(0, payingPaise) : 0;
  const validPayment = (!hasTreatmentItem || payingNow === '' || /^\d+(?:\.\d{1,2})?$|^\.\d{1,2}$/.test(payingNow)) &&
    Number.isSafeInteger(payingPaise) && payingPaise >= 0 && payingPaise <= totalPaise &&
    (payingPaise === 0 || billingPaymentMethods.some(([mode]) => mode === paymentMethod));
  const valid = Boolean(invoiceDate) && validRates && Number.isSafeInteger(subtotalPaise + taxPaise) && total > 0 &&
    items.every((item) => item.taxType !== 'GST' || /^[0-9]{4,8}$/.test(item.sacCode.trim())) &&
    lines.every((line) => line.description) && (!hasTreatmentItem || Boolean(validUntil)) && (!hasGstItem || validGstin) && validTaxDetails && validPayment;
  const updateItem = (id: string, changes: Partial<DraftItem>) =>
    setItems((current) => current.map((item) => item.id === id ? { ...item, ...changes } : item));

  const mutation = useMutation({
    mutationFn: async () => {
      if (!created.current) {
        const { data } = await apiRequest<{ data: CreatedInvoice }>('/billing/invoices', {
          method: 'POST',
          headers: { 'Idempotency-Key': writeKey },
          body: JSON.stringify({ patientId: patient.id, branchId: patient.branchId, invoiceDate: `${invoiceDate}T00:00`, notes: notes.trim() || undefined, terms: terms.trim() || undefined, validUntil: hasTreatmentItem ? validUntil : undefined, items: lines, ...(hasGstItem ? { placeOfSupplyState: resolvedPlaceState.trim(), placeOfSupplyCode: resolvedPlaceCode, taxKind, recipientGstin: recipientGstin.trim().toUpperCase() || undefined } : {}) }),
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
      <form id={formId} className="space-y-6" onSubmit={(event) => {
        event.preventDefault();
        if (valid && !mutation.isPending) mutation.mutate();
      }}>
        <div className="max-w-xs">
          <InvoiceField label="Bill date">
            <Input type="date" className="tabular-nums" required disabled={locked} value={invoiceDate} onChange={(event) => setInvoiceDate(event.target.value)} />
          </InvoiceField>
        </div>
        <fieldset disabled={locked} className="min-w-0 space-y-3">
          <div className="flex items-center gap-2">
            <span className="flex size-9 items-center justify-center rounded-card bg-primary-soft text-primary"><ReceiptText className="size-4" aria-hidden /></span>
            <div><h3 className="text-sm font-semibold text-foreground">Bill items</h3><p className="text-xs text-muted-foreground">Select a treatment to fill its catalogue price, then adjust the rate if needed.</p></div>
          </div>
          {items.map((item, index) => (
            <fieldset key={item.id} aria-label={`Item ${index + 1}`} className="min-w-0 rounded-dialog border border-border bg-surface p-4 shadow-card">
              <div className="mb-3 flex items-center justify-between gap-3"><p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">Item {String(index + 1).padStart(2, '0')}</p>
                {items.length > 1 ? <Button type="button" variant="ghost" className="size-8 p-0 text-muted-foreground" aria-label={`Remove item ${index + 1}`} onClick={() => setItems((current) => current.filter(({ id }) => id !== item.id))}><Trash2 className="size-4" aria-hidden /></Button> : null}
              </div>
              <div className="grid grid-cols-2 items-end gap-3 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,0.9fr)_minmax(0,0.85fr)]">
                <InvoiceField label="Item">
                  <Select value={item.kind} onChange={(event) => updateItem(item.id, {
                    kind: event.target.value === 'TREATMENT' ? 'TREATMENT' : event.target.value === 'VIDEO_CONSULTATION' ? 'VIDEO_CONSULTATION' : 'CONSULTATION', service: undefined, rate: '',
                  })}>
                    <option value="CONSULTATION">Consultation</option>
                    <option value="VIDEO_CONSULTATION">Video consultation</option>
                    <option value="TREATMENT">Treatment</option>
                  </Select>
                </InvoiceField>
                <InvoiceField label="Price (₹) · editable">
                  <Input type="number" min="0" step="0.01" required value={item.rate} onChange={(event) => updateItem(item.id, { rate: event.target.value })} placeholder="0.00" />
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
              {item.taxType === 'GST' ? <div className="mt-3 max-w-xs"><InvoiceField label="SAC / HSN code"><Input inputMode="numeric" maxLength={8} required value={item.sacCode} onChange={(event) => updateItem(item.id, { sacCode: event.target.value })} placeholder="Enter the accountant-approved code" /></InvoiceField></div> : null}
              {item.kind === 'TREATMENT' ? (
                <div className="mt-4 border-t border-border pt-4">
                  {item.service ? <div className="flex flex-wrap items-center justify-between gap-2 rounded-control bg-primary-soft px-3 py-1.5">
                    <span className="min-w-0 font-medium [overflow-wrap:anywhere]">{item.service.name}{item.service.basePrice != null ? <span className="ml-2 text-xs font-normal text-muted-foreground">Catalogue {money.format(Number(item.service.basePrice))}</span> : null}</span>
                    <Button type="button" variant="ghost" className="min-h-8 px-3" onClick={() => updateItem(item.id, { service: undefined, rate: '' })}>Change</Button>
                  </div> : <TreatmentSearch treatments={treatments} loading={services.isPending} failed={services.isError}
                    onRetry={() => { void services.refetch(); }}
                    onSelect={(service) => updateItem(item.id, { service, rate: service.basePrice == null ? '' : String(service.basePrice) })} />}
                </div>
              ) : null}
            </fieldset>
          ))}
          {hasGstItem && !validGstin ? <p role="alert" className="rounded-card border border-warning/30 bg-warning-soft px-4 py-3 text-sm leading-6 text-warning">
            {clinicSettings.isPending ? 'Checking the clinic GSTIN…' : clinicSettings.isError ? 'Could not verify the clinic GSTIN. Try again before generating a GST bill.' : <>A GST bill needs the clinic GSTIN. <a className="font-semibold underline underline-offset-2" href="/settings?section=clinic" target="_blank" rel="noopener noreferrer">Open Clinic profile</a> to enter it, or choose No GST if this service is exempt.</>}
          </p> : null}
          {hasGstItem ? <div className="grid gap-3 rounded-card border border-border bg-surface p-4 sm:grid-cols-2">
            <InvoiceField label="Place of supply state"><Input required value={resolvedPlaceState} onChange={(event) => setPlaceOfSupplyState(event.target.value)} placeholder="Maharashtra" /></InvoiceField>
            <InvoiceField label="State code"><Input required inputMode="numeric" maxLength={2} value={resolvedPlaceCode} onChange={(event) => setPlaceOfSupplyCode(event.target.value)} placeholder="27" /></InvoiceField>
            <InvoiceField label="GST type"><Select value={taxKind} onChange={(event) => setTaxKind(event.target.value === 'IGST' ? 'IGST' : 'CGST_SGST')}><option value="CGST_SGST">CGST + SGST (same state)</option><option value="IGST">IGST (different state)</option></Select></InvoiceField>
            <InvoiceField label="Recipient GSTIN (if registered)"><Input maxLength={15} value={recipientGstin} onChange={(event) => setRecipientGstin(event.target.value)} placeholder="Optional" /></InvoiceField>
            {!validTaxDetails ? <p role="alert" className="text-xs text-danger sm:col-span-2">Enter the correct place of supply and choose the matching GST type.</p> : null}
          </div> : null}
          <Button type="button" variant="secondary" className="border border-border bg-surface" onClick={() => setItems((current) => [...current, newItem()])}><Plus className="size-4" aria-hidden />Add item</Button>
        </fieldset>

        {hasTreatmentItem ? <fieldset disabled={locked} className="grid min-w-0 gap-3 rounded-card border border-border bg-surface p-4 sm:grid-cols-[minmax(0,240px)_minmax(0,1fr)] sm:items-end">
          <InvoiceField label="Treatment bill valid till"><Input type="date" required value={validUntil} onChange={(event) => setValidUntil(event.target.value)} /></InvoiceField>
          <p className="text-sm leading-6 text-muted-foreground">Treatment payments are non-refundable. This will be printed on the bill with its validity date.</p>
        </fieldset> : null}

        <div className="grid gap-4 border-t border-border pt-5 sm:grid-cols-[minmax(0,1fr)_minmax(240px,0.8fr)]">
          <fieldset disabled={locked} className="grid min-w-0 content-start gap-4 rounded-dialog border border-border bg-surface p-4 shadow-card">
            <h3 className="text-sm font-semibold text-foreground">Payment on this bill</h3>
            {hasTreatmentItem ? <InvoiceField label="Paying now (₹)"><Input type="number" min="0" max={total} step="0.01" value={payingNow} onChange={(event) => setPayingNow(event.target.value)} placeholder="0.00" /></InvoiceField> : <p className="text-sm text-muted-foreground">Consultation bills are paid in full when generated.</p>}
            <InvoiceField label="Payment method"><Select value={paymentMethod} required={payingPaise > 0} onChange={(event) => setPaymentMethod(event.target.value)}><option value="">Select payment method</option>{billingPaymentMethods.map(([mode, name]) => <option key={mode} value={mode}>{name}</option>)}</Select></InvoiceField>
            {hasTreatmentItem && payingPaise > totalPaise ? <p role="alert" className="text-sm text-danger">Amount paying now cannot exceed the bill total.</p> : null}
          </fieldset>
          <div className="self-start rounded-dialog border border-border bg-surface p-4 shadow-card" aria-live="polite">
            <h3 className="mb-4 text-sm font-semibold text-foreground">Bill summary</h3>
            <dl className="space-y-3 text-sm tabular-nums">
              <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Subtotal</dt><dd>{money.format(subtotalPaise / 100)}</dd></div>
              {taxPaise > 0 ? <div className="flex justify-between gap-3"><dt className="text-muted-foreground">GST</dt><dd>{money.format(taxPaise / 100)}</dd></div> : null}
              <div className="flex justify-between gap-3 border-t border-border pt-3 text-base font-semibold text-primary"><dt>Bill total</dt><dd>{money.format(total)}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-muted-foreground">{hasTreatmentItem ? 'Paying now' : 'Paid in full'}</dt><dd>{money.format(displayPayingPaise / 100)}</dd></div>
              <div className="flex justify-between gap-3 border-t border-border pt-3 text-base font-semibold text-foreground"><dt>Remaining balance</dt><dd>{money.format(Math.max(0, (totalPaise - displayPayingPaise) / 100))}</dd></div>
            </dl>
          </div>
        </div>
        <fieldset disabled={locked} className="grid min-w-0 gap-4 sm:grid-cols-2">
          <InvoiceField label="Notes"><Input value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Optional note for this bill" /></InvoiceField>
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
        <ul aria-label="Matching treatments" className="mt-2 max-h-44 divide-y divide-border overflow-y-auto rounded-control border border-border">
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
