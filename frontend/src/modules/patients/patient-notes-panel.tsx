'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ClientPagination, usePagedList } from '@/components/ui/client-pagination';
import { EditButton, EditRecordDialog } from '@/components/ui/record-actions';
import { apiRequest } from '@/services/api';
import { useSessionStore } from '@/store/session-store';

type Note = { id: string; content: string; createdAt: string; updatedAt: string; author: { id: string; name: string } };
const formatDateTime = (value: string) => new Date(value).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });

export function PatientNotesPanel({ patientId }: { patientId: string }) {
  const { session } = useSessionStore();
  const client = useQueryClient();
  const [editing, setEditing] = useState<Note | 'new' | null>(null);
  const queryKey = ['patient-notes', patientId];
  const path = `/patients/${patientId}/notes`;
  const notes = useQuery({ queryKey, queryFn: () => apiRequest<{ data: Note[] }>(path) });
  const page = usePagedList(notes.data?.data ?? [], 5);
  const note = editing === 'new' ? null : editing;

  return <Card className="sm:p-6">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="font-semibold">Patient notes</h2>
      <Button type="button" variant="secondary" onClick={() => setEditing('new')}><Plus className="size-4" />Add Notes</Button>
    </div>
    {notes.isLoading ? <p className="mt-3 text-sm text-muted-foreground">Loading notes…</p> : null}
    {notes.isError ? <p role="alert" className="mt-3 text-sm text-red-700">{notes.error.message}</p> : null}
    {notes.data && !page.total ? <p className="mt-3 text-sm text-muted-foreground">No patient notes yet.</p> : null}
    {page.total ? <>
      <ol className="mt-3 divide-y divide-border">
        {page.visible.map((item) => <li key={item.id} className="space-y-2 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs text-muted-foreground">
              <strong className="text-foreground">{item.author.name}</strong> · <time dateTime={item.createdAt}>{formatDateTime(item.createdAt)}</time>
              {item.updatedAt !== item.createdAt ? <> · Edited <time dateTime={item.updatedAt}>{formatDateTime(item.updatedAt)}</time></> : null}
            </div>
            {session?.user.role === 'ADMIN' || session?.user.id === item.author.id ? <EditButton label="Edit note" onClick={() => setEditing(item)} /> : null}
          </div>
          <p className="whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">{item.content}</p>
        </li>)}
      </ol>
      <ClientPagination page={page.page} totalPages={page.totalPages} total={page.total} pageSize={page.pageSize} onPageChange={page.setPage} />
    </> : null}
    {editing ? <EditRecordDialog title={note ? 'Edit patient note' : 'Add patient note'}
      fields={[{ name: 'content', label: 'Note', type: 'textarea', required: true, maxLength: 4000 }]}
      initial={{ content: note?.content ?? '' }}
      onSubmit={({ content }) => apiRequest(note ? `${path}/${note.id}` : path, {
        method: note ? 'PATCH' : 'POST', body: JSON.stringify({ content: content.trim() }),
      })}
      onSaved={() => { page.setPage(1); void client.invalidateQueries({ queryKey }); }}
      onClose={() => setEditing(null)}
    /> : null}
  </Card>;
}
