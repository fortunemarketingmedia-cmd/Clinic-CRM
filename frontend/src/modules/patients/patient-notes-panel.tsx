'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { NotebookPen, NotebookText } from 'lucide-react';
import { useState } from 'react';
import { Card } from '@/components/ui/card';
import { ClientPagination, usePagedList } from '@/components/ui/client-pagination';
import { EditButton, EditRecordDialog } from '@/components/ui/record-actions';
import { EmptyState } from '@/components/ui/empty-state';
import { PatientSectionHeader, patientActionAccent } from './patient-overview-ui';
import { apiRequest } from '@/services/api';
import { useSessionStore } from '@/store/session-store';

type Note = { id: string; content: string; createdAt: string; updatedAt: string; author: { id: string; name: string } };
const formatDateTime = (value: string) => new Date(value).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });

export function PatientNotesPanel({ patientId, adding, onCloseAdd }: { patientId: string; adding: boolean; onCloseAdd: () => void }) {
  const { session } = useSessionStore();
  const client = useQueryClient();
  const [editing, setEditing] = useState<Note | null>(null);
  const queryKey = ['patient-notes', patientId];
  const path = `/patients/${patientId}/notes`;
  const notes = useQuery({ queryKey, queryFn: () => apiRequest<{ data: Note[] }>(path) });
  const page = usePagedList(notes.data?.data ?? [], 5);
  const note = adding ? null : editing;

  return <Card className="sm:p-6">
    <PatientSectionHeader title="Patient notes" icon={NotebookPen} accent="notes" />
    {notes.isLoading ? <p className="mt-3 text-sm text-muted-foreground">Loading notes…</p> : null}
    {notes.isError ? <p role="alert" className="mt-3 text-sm text-danger">{notes.error.message}</p> : null}
    {notes.data && !page.total ? <div className="mt-4"><EmptyState title="No patient notes yet" icon={NotebookText} /></div> : null}
    {page.total ? <>
      <ol className="mt-4 divide-y divide-violet-100 rounded-card bg-violet-50/70 px-3.5 sm:px-4">
        {page.visible.map((item) => <li key={item.id} className="py-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="text-sm font-semibold [overflow-wrap:anywhere]">{item.author.name}</span>
              <time className="text-xs text-muted-foreground" dateTime={item.createdAt}>{formatDateTime(item.createdAt)}</time>
              {item.updatedAt !== item.createdAt ? <span className="text-xs text-muted-foreground">Edited <time dateTime={item.updatedAt}>{formatDateTime(item.updatedAt)}</time></span> : null}
            </div>
            {session?.user.role === 'ADMIN' || session?.user.id === item.author.id ? <EditButton label="Edit note" className={patientActionAccent.notes} onClick={() => setEditing(item)} /> : null}
          </div>
          <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed [overflow-wrap:anywhere]">{item.content}</p>
        </li>)}
      </ol>
      <ClientPagination page={page.page} totalPages={page.totalPages} total={page.total} pageSize={page.pageSize} onPageChange={page.setPage} />
    </> : null}
    {adding || editing ? <EditRecordDialog title={note ? 'Edit patient note' : 'Add patient note'}
      fields={[{ name: 'content', label: 'Note', type: 'textarea', required: true, maxLength: 4000 }]}
      initial={{ content: note?.content ?? '' }}
      onSubmit={({ content }) => apiRequest(note ? `${path}/${note.id}` : path, {
        method: note ? 'PATCH' : 'POST', body: JSON.stringify({ content: content.trim() }),
      })}
      onSaved={() => { page.setPage(1); void client.invalidateQueries({ queryKey }); }}
      onClose={adding ? onCloseAdd : () => setEditing(null)}
    /> : null}
  </Card>;
}
