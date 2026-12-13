'use client';

import { useMutation } from '@tanstack/react-query';
import { Download, FileSpreadsheet } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { RecordDialog } from '@/components/ui/record-actions';
import { Select } from '@/components/ui/select';
import { StatusBadge } from '@/components/ui/status-badge';
import { apiUpload } from '@/services/api';
import type { Branch } from '@/types/branch';

type ImportResult = {
  received: number;
  imported: number;
  issues: Array<{ row: number; status: 'duplicate' | 'invalid' | 'failed'; message: string }>;
};

const template = 'Name,Mobile,Email,Address,Source,Priority,Interested Treatment,Notes\r\n';
const resultLabels = { duplicate: 'Duplicate', invalid: 'Needs correction', failed: 'Could not save' } as const;

export function LeadImportDialog({ branches, initialBranchId, onClose, onImported }: {
  branches: Branch[];
  initialBranchId: string;
  onClose: () => void;
  onImported: () => void;
}) {
  const [branchId, setBranchId] = useState(initialBranchId);
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState('');
  const upload = useMutation({
    mutationFn: (selected: File) => apiUpload<{ data: ImportResult }>('/leads/import', selected, { branchId }),
    onSuccess: ({ data }) => { if (data.imported) onImported(); },
  });
  const result = upload.data?.data;
  const close = () => { if (!upload.isPending) onClose(); };

  return (
    <RecordDialog title="Import leads" subtitle="Add enquiries from a CSV or Excel workbook to one branch." onClose={close}
      footer={result ? <Button type="button" onClick={close}>Done</Button> : <>
        <Button type="button" variant="secondary" disabled={upload.isPending} onClick={close}>Cancel</Button>
        <Button type="submit" form="lead-import-form" disabled={!file || !branchId} loading={upload.isPending}>
          <FileSpreadsheet className="size-4" aria-hidden />{upload.isPending ? 'Importing…' : 'Import leads'}
        </Button>
      </>}
    >
      {result ? (
        <div className="space-y-4">
          <p role="status" className="rounded-card border border-success/30 bg-success-soft p-3 font-medium text-success">
            {result.imported} of {result.received} {result.received === 1 ? 'row' : 'rows'} imported
          </p>
          {result.issues.length ? (
            <ul aria-label="Rows not imported" className="divide-y divide-border rounded-card border border-border bg-surface">
              {result.issues.map((issue) => (
                <li key={issue.row} className="p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">Row {issue.row}</span>
                    <StatusBadge tone={issue.status === 'failed' ? 'danger' : 'warning'}>{resultLabels[issue.status]}</StatusBadge>
                  </div>
                  <p className="mt-1 text-sm text-muted-foreground">{issue.message}</p>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : (
        <form id="lead-import-form" className="space-y-4" onSubmit={(event) => {
          event.preventDefault();
          if (file && branchId && !upload.isPending) upload.mutate(file);
        }}>
          <div className="rounded-card border border-border bg-event-cyan p-4 text-sm text-foreground">
            <p>Use <strong>Name</strong> and <strong>Mobile</strong> as column headers. Format phone numbers as text in Excel to preserve leading zeros. Only the first sheet is imported.</p>
            <a className="mt-2 inline-flex items-center gap-1.5 font-semibold text-primary underline underline-offset-4"
              href={`data:text/csv;charset=utf-8,${encodeURIComponent(template)}`} download="revive-leads-template.csv">
              <Download className="size-4" aria-hidden />Download CSV template
            </a>
          </div>
          <label className="grid gap-1.5 font-medium">
            Destination branch
            <Select value={branchId} onChange={(event) => setBranchId(event.target.value)} required disabled={upload.isPending}>
              <option value="">Choose branch</option>
              {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
            </Select>
          </label>
          <label className="grid gap-1.5 font-medium">
            CSV or Excel file
            <Input type="file" accept=".csv,.xlsx" required disabled={upload.isPending} aria-describedby="lead-import-file-help"
              onChange={(event) => {
                upload.reset();
                const selected = event.target.files?.[0];
                const error = selected && (!/\.(csv|xlsx)$/i.test(selected.name) ? 'Choose a .csv or .xlsx file.'
                  : selected.size > 2 * 1024 * 1024 ? 'Choose a file smaller than 2 MB.' : '');
                setFileError(error ?? '');
                setFile(error ? null : selected ?? null);
              }} />
          </label>
          <p id="lead-import-file-help" className="text-xs leading-relaxed text-muted-foreground">Up to 250 leads and 2 MB per file. Existing contacts in the selected branch are skipped.</p>
          {fileError || upload.isError ? <p role="alert" className="rounded-card bg-danger-soft p-3 text-sm text-danger">{fileError || upload.error?.message}</p> : null}
        </form>
      )}
    </RecordDialog>
  );
}
