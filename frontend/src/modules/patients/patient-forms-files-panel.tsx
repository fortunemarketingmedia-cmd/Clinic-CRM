'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, FileCheck2, Plus, Save, Upload } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { patientSectionHeading } from './patient-overview-ui';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { DeleteRecordButton, LockedBadge } from '@/components/ui/record-actions';
import { SignaturePad } from '@/components/ui/signature-pad';
import { apiBlob, apiRequest, apiUpload } from '@/services/api';
import { useSessionStore } from '@/store/session-store';
import type { Patient360 } from '@/types/clinical';
import type { ConsentRecord, ConsentTemplate, FormField, FormSubmission, FormTemplate, SecurePatientFile } from '@/types/forms';
import type { StaffMember } from '@/types/front-desk';

const label = (value: string) => value.replaceAll('_', ' ').toLowerCase().replace(/^./, (letter) => letter.toUpperCase());
const format = (value?: string | null) => value ? new Date(value).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '-';

export function PatientFormsPanel({ patient }: { patient: Patient360 }) {
  const client = useQueryClient(); const [formTemplateId, setFormTemplateId] = useState(''); const [formValues, setFormValues] = useState<Record<string, unknown>>({});
  const [consentTemplateId, setConsentTemplateId] = useState(''); const [signerName, setSignerName] = useState(patient.fullName); const [signature, setSignature] = useState(''); const [guardianName, setGuardianName] = useState(''); const [guardianSignature, setGuardianSignature] = useState('');
  const [withdrawalTarget, setWithdrawalTarget] = useState<{ id: string; name: string } | null>(null); const [withdrawalReason, setWithdrawalReason] = useState('');
  const forms = useQuery({ queryKey: ['patient-form-templates', patient.branchId], queryFn: () => apiRequest<{ data: FormTemplate[] }>(`/forms/templates?branchId=${patient.branchId}&status=PUBLISHED`) });
  const submissions = useQuery({ queryKey: ['patient-form-submissions', patient.id], queryFn: () => apiRequest<{ data: FormSubmission[] }>(`/forms/patients/${patient.id}/submissions`) });
  const consentTemplates = useQuery({ queryKey: ['patient-consent-templates', patient.branchId], queryFn: () => apiRequest<{ data: ConsentTemplate[] }>(`/consents/templates?branchId=${patient.branchId}`) });
  const records = useQuery({ queryKey: ['patient-consents', patient.id], queryFn: () => apiRequest<{ data: ConsentRecord[] }>(`/consents/patients/${patient.id}`) });
  const staff = useQuery({ queryKey: ['consent-witnesses', patient.branchId], queryFn: () => apiRequest<{ data: StaffMember[] }>(`/front-desk/staff?branchId=${patient.branchId}`) });
  const selectedForm = forms.data?.data.find((item) => item.id === formTemplateId); const selectedConsent = consentTemplates.data?.data.find((item) => item.id === consentTemplateId && item.status === 'PUBLISHED');
  const submit = useMutation({ mutationFn: () => apiRequest('/forms/submissions', { method: 'POST', body: JSON.stringify({ templateId: formTemplateId, patientId: patient.id, values: formValues }) }), onSuccess: () => { setFormTemplateId(''); setFormValues({}); client.invalidateQueries({ queryKey: ['patient-form-submissions', patient.id] }); } });
  const sign = useMutation({ mutationFn: () => apiRequest('/consents/sign', { method: 'POST', body: JSON.stringify({ templateId: consentTemplateId, patientId: patient.id, signerName, signatureBase64: signature, guardianName: guardianName || undefined, guardianRelationship: guardianName ? 'Guardian' : undefined, guardianSignatureBase64: guardianSignature || undefined, staffWitnessId: staff.data?.data[0]?.id || undefined }) }), onSuccess: () => { setConsentTemplateId(''); setSignature(''); setGuardianSignature(''); client.invalidateQueries({ queryKey: ['patient-consents', patient.id] }); client.invalidateQueries({ queryKey: ['patient-360', patient.id] }); } });
  const withdraw = useMutation({ mutationFn: ({ id, reason }: { id: string; reason: string }) => apiRequest(`/consents/${id}/withdraw`, { method: 'POST', body: JSON.stringify({ reason }) }), onSuccess: () => { setWithdrawalTarget(null); setWithdrawalReason(''); client.invalidateQueries({ queryKey: ['patient-consents', patient.id] }); client.invalidateQueries({ queryKey: ['patient-360', patient.id] }); } });
  const pdf = useMutation({ mutationFn: (id: string) => apiBlob(`/consents/${id}/pdf`), onSuccess: (blob) => { const url = URL.createObjectURL(blob); window.open(url, '_blank', 'noopener,noreferrer'); window.setTimeout(() => URL.revokeObjectURL(url), 60_000); } });
  return <><div className="grid gap-4 xl:grid-cols-2"><Card><h2 className="font-semibold">Complete a form</h2><Select className="mt-3" value={formTemplateId} onChange={(event) => { setFormTemplateId(event.target.value); setFormValues({}); }}><option value="">Choose published form</option>{forms.data?.data.map((template) => <option key={template.id} value={template.id}>{template.name} - v{template.currentVersion}</option>)}</Select>{selectedForm ? <div className="mt-4 space-y-3">{selectedForm.fields.filter((field) => isVisible(field, formValues)).map((field) => <DynamicField key={field.key} field={field} value={formValues[field.key]} otherValue={formValues[`${field.key}Other`]} onChange={(value) => setFormValues((current) => ({ ...current, [field.key]: value }))} onOtherChange={(value) => setFormValues((current) => ({ ...current, [`${field.key}Other`]: value }))} />)}{submit.isError ? <ErrorText text={submit.error.message} /> : null}<Button className="w-full" disabled={submit.isPending} onClick={() => submit.mutate()}>{submit.isPending ? 'Submitting...' : 'Submit versioned form'}</Button></div> : null}<div className="mt-5 border-t pt-4"><h3 className="text-sm font-semibold">Submission history</h3><History empty="No forms submitted." items={(submissions.data?.data ?? []).map((item) => <div key={item.id}><div className="font-medium">{item.template.name}</div><div className="text-xs text-muted-foreground">{format(item.submittedAt)} - {label(item.status)}</div></div>)} /></div></Card>
    <Card><h2 className="font-semibold">Capture consent</h2><Select className="mt-3" value={consentTemplateId} onChange={(event) => { setConsentTemplateId(event.target.value); setSignature(''); }}><option value="">Choose published consent</option>{consentTemplates.data?.data.filter((item) => item.status === 'PUBLISHED' && item.type !== 'PROCEDURE_SPECIFIC_CONSENT').map((template) => <option key={template.id} value={template.id}>{template.name} - v{template.currentVersion}</option>)}</Select><p className="mt-2 text-xs text-muted-foreground">Procedure-specific consents are completed from the Treatment tab with both patient and doctor signatures.</p>{selectedConsent ? <div className="mt-4 space-y-3"><div className="max-h-40 overflow-y-auto rounded-control bg-muted p-3 text-sm whitespace-pre-wrap">{selectedConsent.consentText}</div><Input value={signerName} onChange={(event) => setSignerName(event.target.value)} placeholder="Signer name" /><SignaturePad onChange={setSignature} />{selectedConsent.requiresGuardian ? <><Input placeholder="Guardian name" value={guardianName} onChange={(event) => setGuardianName(event.target.value)} /><SignaturePad onChange={setGuardianSignature} /></> : null}{sign.isError ? <ErrorText text={sign.error.message} /> : null}<Button className="w-full" disabled={!signature || sign.isPending} onClick={() => sign.mutate()}>{sign.isPending ? 'Generating signed PDF...' : 'Sign consent'}</Button></div> : null}<div className="mt-5 border-t pt-4"><h3 className="text-sm font-semibold">Consent history</h3><History empty="No consent records." items={(records.data?.data ?? []).map((record) => <div key={record.id} className="flex items-start justify-between gap-2"><div><div className="font-medium">{record.template.name} - v{record.templateVersion}</div><div className="text-xs text-muted-foreground">{format(record.signedAt)} - {label(record.status)}</div>{record.withdrawalReason ? <div className="text-xs text-danger">{record.withdrawalReason}</div> : null}</div><div className="flex gap-1"><Button className="h-8 px-2 text-xs" variant="secondary" onClick={() => pdf.mutate(record.id)}>PDF</Button>{record.status === 'SIGNED' ? <Button className="h-8 px-2 text-xs" variant="ghost" onClick={() => { setWithdrawalTarget({ id: record.id, name: record.template.name }); setWithdrawalReason(''); }}>Withdraw</Button> : null}</div></div>)} /></div></Card></div>{withdrawalTarget ? <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-black/40 p-4" role="dialog" aria-modal="true"><Card className="w-full max-w-md"><h2 className="text-lg font-semibold">Withdraw consent</h2><p className="mt-1 text-sm text-muted-foreground">{withdrawalTarget.name} · this action is recorded in the patient audit trail.</p><label className="mt-4 grid gap-1 text-sm"><span className="font-medium">Withdrawal reason</span><textarea className="min-h-28 rounded-control border border-border bg-surface px-3 py-2" value={withdrawalReason} onChange={(event) => setWithdrawalReason(event.target.value)} placeholder="Explain why consent is being withdrawn" /></label>{withdraw.isError ? <ErrorText text={withdraw.error.message} /> : null}<div className="mt-5 flex justify-end gap-2"><Button variant="secondary" onClick={() => setWithdrawalTarget(null)}>Cancel</Button><Button disabled={withdrawalReason.trim().length < 3 || withdraw.isPending} onClick={() => withdraw.mutate({ id: withdrawalTarget.id, reason: withdrawalReason.trim() })}>{withdraw.isPending ? 'Withdrawing...' : 'Withdraw consent'}</Button></div></Card></div> : null}</>;
}

function isVisible(field: FormField, values: Record<string, unknown>) { if (field.hidden) return false; const condition = (field as FormField & { condition?: { field: string; operator: string; value: unknown } }).condition; if (!condition) return true; const actual = values[condition.field]; if (condition.operator === 'EQUALS') return actual === condition.value; if (condition.operator === 'NOT_EQUALS') return actual !== condition.value; return String(actual ?? '').includes(String(condition.value ?? '')); }
function DynamicField({ field, value, otherValue, onChange, onOtherChange }: { field: FormField; value: unknown; otherValue: unknown; onChange: (value: unknown) => void; onOtherChange: (value: unknown) => void }) { const otherOption = (field.options ?? []).find((option) => option.toLowerCase() === 'other'); const [showOther, setShowOther] = useState(Boolean(otherValue) || value === otherOption); useEffect(() => { if (value === otherOption || otherValue) setShowOther(true); }, [otherOption, otherValue, value]); if (field.type === 'SIGNATURE') return <label className="grid gap-1 text-sm"><span className="font-medium">{field.label}{field.required ? ' *' : ''}</span><SignaturePad onChange={onChange} /></label>; if (field.type === 'CHECKBOX' || field.type === 'DECLARATION') return <label className="flex gap-2 text-sm"><input type="checkbox" checked={Boolean(value)} disabled={field.readOnly} onChange={(event) => onChange(event.target.checked)} />{field.label}{field.required ? ' *' : ''}</label>; if (field.type === 'DROPDOWN' || field.type === 'RADIO') return <label className="grid gap-1 text-sm"><span className="font-medium">{field.label}</span><Select disabled={field.readOnly} value={String(value ?? '')} onChange={(event) => { const next = event.target.value; onChange(next); const isOther = Boolean(otherOption && next === otherOption); setShowOther(isOther); if (!isOther) onOtherChange(''); }}><option value="">Select</option>{field.options?.map((option) => <option key={option}>{option}</option>)}</Select>{otherOption && showOther ? <Input className="mt-1" value={String(otherValue ?? '')} placeholder={`Please specify ${field.label.toLowerCase()}`} onChange={(event) => onOtherChange(event.target.value)} autoFocus /> : null}</label>; return <label className="grid gap-1 text-sm"><span className="font-medium">{field.label}{field.required ? ' *' : ''}</span><Input type={field.type === 'NUMBER' ? 'number' : field.type === 'DATE' ? 'date' : 'text'} readOnly={field.readOnly} placeholder={field.placeholder ?? undefined} value={String(value ?? '')} onChange={(event) => onChange(event.target.value)} /></label>; }

export function PatientGalleryPanel({ patient }: { patient: Patient360 }) {
  const client = useQueryClient(); const [upload, setUpload] = useState({ fileType: 'BEFORE_IMAGE', annotation: '', marketingPermission: false }); const [selectedFiles, setSelectedFiles] = useState<File[]>([]); const [previewUrl, setPreviewUrl] = useState<string | null>(null); const [uploadKeys, setUploadKeys] = useState<string[]>([]); const [progress, setProgress] = useState(0); const [beforeId, setBeforeId] = useState(''); const [afterId, setAfterId] = useState('');
  const [showUpload, setShowUpload] = useState(false);
  const [pickerVersion, setPickerVersion] = useState(0);
  const files = useQuery({ queryKey: ['patient-gallery', patient.id], queryFn: () => apiRequest<{ data: SecurePatientFile[] }>(`/files?patientId=${patient.id}&gallery=true`), refetchInterval: (query) => ((query.state.data as { data?: SecurePatientFile[] } | undefined)?.data?.some((item) => ['QUEUED', 'PROCESSING'].includes(item.optimizationStatus ?? '')) ? 3000 : false) }); const images = files.data?.data ?? []; const before = images.find((item) => item.id === beforeId); const after = images.find((item) => item.id === afterId);
  const selectImages = (selected: File[]) => { if (previewUrl) URL.revokeObjectURL(previewUrl); setSelectedFiles(selected); setPreviewUrl(selected[0] ? URL.createObjectURL(selected[0]) : null); setUploadKeys(selected.map(() => crypto.randomUUID())); };
  const clearUpload = () => { selectImages([]); setUpload({ fileType: 'BEFORE_IMAGE', annotation: '', marketingPermission: false }); setPickerVersion((version) => version + 1); setProgress(0); };
  const mutation = useMutation({ mutationFn: async () => { if (!selectedFiles.length) throw new Error('Choose one or more images'); setProgress(0); const results = []; for (const [index, file] of selectedFiles.entries()) results.push(await apiUpload('/files', file, { patientId: patient.id, fileType: upload.fileType, originalFilename: file.name, mimeType: file.type, idempotencyKey: uploadKeys[index], clinicalUsePermission: true, marketingPermission: upload.marketingPermission, visibility: 'CLINICAL_ONLY', visitDate: new Date().toISOString(), annotation: upload.annotation.trim() ? { note: upload.annotation.trim() } : undefined }, (percent) => setProgress(Math.round(((index + percent / 100) / selectedFiles.length) * 100)))); return results; }, onSuccess: () => { clearUpload(); setShowUpload(false); client.invalidateQueries({ queryKey: ['patient-gallery', patient.id] }); } });
  return <div className="space-y-4">
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className={patientSectionHeading}>Clinical photos</h2>
          <p className="mt-1 text-sm text-muted-foreground">{images.length} saved photo{images.length === 1 ? '' : 's'} · before, progress, and after treatment</p>
        </div>
        {!showUpload ? <Button type="button" onClick={() => setShowUpload(true)}><Plus className="size-4" aria-hidden />{images.length ? 'Add more photos' : 'Add photos'}</Button> : null}
      </div>
      {showUpload ? <div className="mt-5 rounded-dialog border border-border bg-muted/30 p-4 sm:p-5">
        <h3 className="text-base font-semibold text-foreground">Add clinical photos</h3>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">Select one or more photos, choose their stage, and add a short note before saving.</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <FieldLabel title="Select photos">
          <Input key={pickerVersion} type="file" className="patient-photo-picker" multiple accept="image/*" onChange={(event) => selectImages(Array.from(event.target.files ?? []))} />
        </FieldLabel>
        <FieldLabel title="Photo stage">
          <Select value={upload.fileType} onChange={(event) => setUpload({ ...upload, fileType: event.target.value })}>
            <option value="BEFORE_IMAGE">Before treatment</option>
            <option value="AFTER_IMAGE">After treatment</option>
            <option value="CLINICAL_PHOTOGRAPH">Progress photograph</option>
          </Select>
        </FieldLabel>
        <FieldLabel title="Short clinical note" className="sm:col-span-2">
          <Input placeholder="Treatment/session and visible progress" value={upload.annotation} onChange={(event) => setUpload({ ...upload, annotation: event.target.value })} />
        </FieldLabel>
        <div className="flex flex-wrap items-center justify-between gap-3 sm:col-span-2">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={upload.marketingPermission} onChange={(event) => setUpload({ ...upload, marketingPermission: event.target.checked })} />
            Approved for marketing use
          </label>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" disabled={mutation.isPending} onClick={() => { clearUpload(); setShowUpload(false); }}>Cancel</Button>
            <Button type="button" disabled={!selectedFiles.length || mutation.isPending} onClick={() => mutation.mutate()}>
              <Save className="size-4" aria-hidden />{mutation.isPending ? `Saving ${progress}%` : `Save ${selectedFiles.length || ''} photo${selectedFiles.length === 1 ? '' : 's'}`}
            </Button>
          </div>
        </div>
      </div>
      {previewUrl ? (
        <div className="mt-4 flex items-start gap-3 rounded-card border border-border bg-surface p-3">
          <img src={previewUrl} alt="Selected image preview" className="h-28 w-28 rounded object-cover" />
          <div className="min-w-0 text-sm"><div className="font-semibold">Ready to upload</div><div className="mt-1 text-muted-foreground">{selectedFiles.length} photo{selectedFiles.length === 1 ? '' : 's'} selected</div><p className="mt-1 text-xs text-muted-foreground [overflow-wrap:anywhere]">{selectedFiles.map((file) => file.name).join(', ')}</p></div>
        </div>
      ) : null}
      {mutation.isError ? <ErrorText text={mutation.error.message} /> : null}
      </div> : null}
    </Card>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{images.map((image) => <Card key={image.id} className="overflow-hidden p-0"><PrivateImage filePath={image.derivativeUrls?.gallery ?? image.accessUrl} alt={image.originalFilename ?? image.name} className="aspect-[4/3] w-full object-cover" /><div className="p-3"><div className="font-medium">{label(image.fileType)}</div><div className="text-xs text-muted-foreground">{format(image.visitDate ?? image.createdAt)}</div>{image.annotation?.note ? <p className="mt-2 text-sm">{String(image.annotation.note)}</p> : null}<div className="mt-2 flex flex-wrap items-center justify-between gap-2"><div className="text-xs">Clinical: {image.clinicalUsePermission ? 'Yes' : 'No'} - Marketing: {image.marketingPermission ? 'Yes' : 'No'}</div><DeleteRecordButton kind="file" id={image.id} what="photo" name={`${label(image.fileType)} · ${format(image.visitDate ?? image.createdAt)}`} onDeleted={() => client.invalidateQueries({ queryKey: ['patient-gallery', patient.id] })} /></div></div></Card>)}</div>{!images.length ? <Card className="py-10 text-center text-sm text-muted-foreground">No clinical photographs recorded.</Card> : null}
    {images.length ? <Card><h2 className={patientSectionHeading}>Before-and-after comparison</h2><div className="mt-3 grid gap-3 sm:grid-cols-2"><Select value={beforeId} onChange={(event) => setBeforeId(event.target.value)}><option value="">Choose before image</option>{images.filter((item) => item.fileType === 'BEFORE_IMAGE').map((item) => <option key={item.id} value={item.id}>{item.originalFilename} - {format(item.visitDate)}</option>)}</Select><Select value={afterId} onChange={(event) => setAfterId(event.target.value)}><option value="">Choose after image</option>{images.filter((item) => item.fileType === 'AFTER_IMAGE').map((item) => <option key={item.id} value={item.id}>{item.originalFilename} - {format(item.visitDate)}</option>)}</Select></div>{before && after ? <><div className="mt-4 grid grid-cols-2 gap-2"><ComparisonImage title="Before" file={before} /><ComparisonImage title="After" file={after} /></div><Button className="mt-3" variant="secondary" onClick={() => exportComparison(before, after)}><Download className="size-4" />Export watermarked comparison</Button></> : null}</Card> : null}</div>;
}

export function PatientDocumentsPanel({ patient }: { patient: Patient360 }) {
  const { session } = useSessionStore();
  const client = useQueryClient();
  const [filesToUpload, setFilesToUpload] = useState<File[]>([]);
  const [uploadKeys, setUploadKeys] = useState<string[]>([]);
  const [progress, setProgress] = useState(0);
  const [fileType, setFileType] = useState('MEDICAL_REPORT');
  const [inputVersion, setInputVersion] = useState(0);
  const files = useQuery({ queryKey: ['secure-patient-files', patient.id], queryFn: () => apiRequest<{ data: SecurePatientFile[] }>(`/files?patientId=${patient.id}`) });
  const upload = useMutation({
    mutationFn: async () => {
      if (!filesToUpload.length) throw new Error('Choose one or more documents');
      setProgress(0);
      for (const [index, selected] of filesToUpload.entries()) {
        await apiUpload('/files', selected, {
          patientId: patient.id, fileType, originalFilename: selected.name, mimeType: selected.type,
          idempotencyKey: uploadKeys[index], clinicalUsePermission: fileType !== 'INVOICE',
          marketingPermission: false, visibility: fileType === 'INVOICE' || fileType === 'PAYMENT_RECEIPT' ? 'ADMINISTRATIVE' : 'CARE_TEAM',
        }, (percent) => setProgress(Math.round(((index + percent / 100) / filesToUpload.length) * 100)));
      }
    },
    onSuccess: () => { setFilesToUpload([]); setUploadKeys([]); setProgress(0); setInputVersion((version) => version + 1); },
    onSettled: () => { client.invalidateQueries({ queryKey: ['secure-patient-files', patient.id] }); },
  });
  const documents = (files.data?.data ?? []).filter((item) => !['CLINICAL_PHOTOGRAPH', 'BEFORE_IMAGE', 'AFTER_IMAGE'].includes(item.fileType));
  const download = useMutation({ mutationFn: async (item: SecurePatientFile) => {
    const url = URL.createObjectURL(await apiBlob(item.accessUrl));
    const link = document.createElement('a');
    link.href = url;
    link.download = item.originalFilename ?? item.name;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  } });
  return <div className="space-y-4"><Card><div><p className="text-xs font-semibold uppercase tracking-wider text-primary">Documents</p><h2 className={patientSectionHeading}>Upload documents</h2><p className="mt-1 text-sm text-muted-foreground">Choose multiple files and save them together under the selected document type.</p></div><div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(220px,1fr)_220px_auto]"><FieldLabel title="Choose files"><Input key={inputVersion} type="file" multiple accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.txt,.csv" onChange={(event) => { const selected = Array.from(event.target.files ?? []); setFilesToUpload(selected); setUploadKeys(selected.map(() => crypto.randomUUID())); }} /></FieldLabel><FieldLabel title="Document type"><Select value={fileType} onChange={(event) => setFileType(event.target.value)}>{['MEDICAL_REPORT', 'PRESCRIPTION', 'CONSENT', ...(session?.user.role === 'ADMIN' ? ['INVOICE', 'PAYMENT_RECEIPT'] : []), 'IDENTITY_DOCUMENT', 'OTHER_DOCUMENT'].map((item) => <option key={item} value={item}>{label(item)}</option>)}</Select></FieldLabel><Button className="self-end" disabled={!filesToUpload.length || upload.isPending} onClick={() => upload.mutate()}><Upload className="size-4" />{upload.isPending ? `Saving ${progress}%` : `Save ${filesToUpload.length || ''} document${filesToUpload.length === 1 ? '' : 's'}`}</Button></div>{filesToUpload.length ? <p className="mt-2 text-xs text-muted-foreground">Selected {filesToUpload.length} file{filesToUpload.length === 1 ? '' : 's'}: {filesToUpload.map((item) => item.name).join(', ')}</p> : null}{upload.isError ? <ErrorText text={upload.error.message} /> : null}</Card><Card><div className="mb-3"><h2 className={patientSectionHeading}>Saved documents</h2>{download.isError ? <ErrorText text={download.error.message} /> : null}<p className="text-xs text-muted-foreground">{documents.length} file{documents.length === 1 ? '' : 's'} in this patient record</p></div><div className="space-y-2">{documents.map((item) => <div key={item.id} className="flex items-center gap-2 rounded-control border p-3 hover:bg-muted"><button type="button" onClick={() => download.mutate(item)} className="flex min-w-0 flex-1 items-center justify-between gap-3"><div className="min-w-0"><div className="break-words font-medium">{item.originalFilename ?? item.name}</div><div className="text-xs text-muted-foreground">{label(item.fileType)} · {format(item.createdAt)} · {item.visibility.replaceAll('_', ' ')}</div></div><FileCheck2 className="size-5 shrink-0 text-primary" /></button>{item.fileType === 'CONSENT' ? <LockedBadge /> : <DeleteRecordButton kind="file" id={item.id} what="document" name={item.originalFilename ?? item.name} iconOnly onDeleted={() => client.invalidateQueries({ queryKey: ['secure-patient-files', patient.id] })} />}</div>)}{!documents.length ? <div className="py-8 text-center text-sm text-muted-foreground">No documents uploaded yet.</div> : null}</div></Card></div>;
}

function History({ items, empty }: { items: React.ReactNode[]; empty: string }) { return <div className="mt-2 space-y-2 text-sm">{items.length ? items.map((item, index) => <div key={index} className="rounded-control border p-3">{item}</div>) : <p className="py-4 text-center text-muted-foreground">{empty}</p>}</div>; }
function FieldLabel({ title, className = '', children }: { title: string; className?: string; children: React.ReactNode }) { return <label className={`grid gap-1 text-sm ${className}`}><span className="font-medium">{title}</span>{children}</label>; }
function ErrorText({ text }: { text: string }) { return <p className="mt-2 text-sm text-danger">{text}</p>; }
function ComparisonImage({ title, file }: { title: string; file: SecurePatientFile }) { return <div className="relative overflow-hidden rounded-control border"><PrivateImage filePath={file.derivativeUrls?.preview ?? file.accessUrl} alt={title} className="aspect-[4/3] w-full object-cover" /><span className="absolute left-2 top-2 rounded bg-black/70 px-2 py-1 text-xs text-white">{title}</span></div>; }
async function exportComparison(before: SecurePatientFile, after: SecurePatientFile) { const load = async (filePath: string) => { const url = URL.createObjectURL(await apiBlob(filePath)); try { const image = new Image(); image.src = url; await image.decode(); return image; } finally { URL.revokeObjectURL(url); } }; const [beforeImage, afterImage] = await Promise.all([load(before.derivativeUrls?.preview ?? before.accessUrl), load(after.derivativeUrls?.preview ?? after.accessUrl)]); const canvas = document.createElement('canvas'); canvas.width = 1600; canvas.height = 700; const context = canvas.getContext('2d'); if (!context) return; context.fillStyle = '#fff'; context.fillRect(0, 0, canvas.width, canvas.height); context.drawImage(beforeImage, 0, 0, 800, 600); context.drawImage(afterImage, 800, 0, 800, 600); context.fillStyle = '#a51d2d'; context.font = 'bold 28px sans-serif'; context.fillText('BEFORE', 24, 646); context.fillText('AFTER', 824, 646); context.globalAlpha = 0.25; context.font = 'bold 42px sans-serif'; context.fillText('REVIVE CLINIC - CLINICAL COPY', 420, 340); const link = document.createElement('a'); link.download = `comparison-${before.id}-${after.id}.png`; link.href = canvas.toDataURL('image/png'); link.click(); }

function PrivateImage({ filePath, alt, className }: { filePath: string; alt: string; className: string }) {
  const target = useRef<HTMLDivElement>(null);
  const [result, setResult] = useState<{ path: string; url: string }>();
  useEffect(() => {
    let active = true;
    let url = '';
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      void apiBlob(filePath).then((blob) => {
        if (!active) return;
        url = URL.createObjectURL(blob);
        setResult({ path: filePath, url });
      }).catch(() => { if (active) setResult({ path: filePath, url: '' }); });
    });
    if (target.current) observer.observe(target.current);
    return () => { active = false; observer.disconnect(); if (url) URL.revokeObjectURL(url); };
  }, [filePath]);
  const file = result?.path === filePath ? result : undefined;
  return <div ref={target} className={className}>{file?.url ? <img src={file.url} alt={alt} className="size-full object-cover" /> : file ? <span>Image unavailable</span> : null}</div>;
}
