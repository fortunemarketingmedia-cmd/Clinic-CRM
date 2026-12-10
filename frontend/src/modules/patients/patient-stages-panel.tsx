'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CalendarDays, ChevronLeft, ChevronRight, Eraser, Eye, Plus, Undo2, X, Zap } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { StatusBadge } from '@/components/ui/status-badge';
import { PatientDetail, patientSectionHeading } from './patient-overview-ui';
import { DeleteRecordButton, EditButton, RecordDialog } from '@/components/ui/record-actions';
import { cn } from '@/lib/utils';
import { apiRequest } from '@/services/api';
import { useSessionStore } from '@/store/session-store';
import { treatmentAreaLabels, type ChartMarking, type Patient360, type ProcedureSession, type TreatmentArea } from '@/types/clinical';
import type { StaffMember } from '@/types/front-desk';
import { HifuFaceNeckChart } from './hifu-face-neck-chart';

// Digital version of the clinic's sitting sheets: drawable face/body charts, the HIFU face & neck KJ boxes, or a manual record.
type ChartType = 'FACE' | 'BODY' | 'HIFU' | 'OTHER';
type Sheet = 'HIFU' | 'MANUAL' | TreatmentArea;
type AreaMarkings = Partial<Record<TreatmentArea, ChartMarking[]>>;
const isDiagram = (sheet: Sheet): sheet is TreatmentArea => sheet !== 'HIFU' && sheet !== 'MANUAL';
const faceChart = { src: '/charts/face-chart.png', ratio: 425 / 410 };
const bodyChart = { src: '/charts/body-chart.png', ratio: 709 / 926 };
const charts: Record<TreatmentArea, typeof faceChart> = { FACE: faceChart, BODY: bodyChart, NECK: faceChart, SCALP: faceChart, OTHER: bodyChart };
const chartLabels: Record<ChartType, string> = { FACE: 'Face', BODY: 'Body', HIFU: 'HIFU', OTHER: 'Other' };
const sheetLabels: Record<Sheet, string> = { ...treatmentAreaLabels, HIFU: 'HIFU KJ', MANUAL: 'Manual details' };
const areaSheets = Object.keys(treatmentAreaLabels) as TreatmentArea[];

function storedMarkings(record?: ProcedureSession, fallback?: ChartType): AreaMarkings {
  const markings = record?.chartMarkings;
  if (!Array.isArray(markings)) return markings ?? {};
  const sheet = record?.chartType ?? fallback;
  return sheet === 'FACE' || sheet === 'BODY' ? { [sheet]: markings } : {};
}
const faceAreas = /face|lip|chin|forehead|forhead|brow|side lock|beard|cheek|jaw|ear lobe|neck|eyes|facial|hifu - (eyes|lower|full face)/i;
const defaultChartFor = (name: string): ChartType => /^hifu\b/i.test(name) && /face|neck|eyes/i.test(name) ? 'HIFU' : faceAreas.test(name) ? 'FACE' : 'BODY';
const formatDay = (value?: string | null) => value ? new Date(value).toLocaleDateString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '—';
const toDateInput = (value: Date) => `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;
const sittingOrder = (a: ProcedureSession, b: ProcedureSession) => (a.sittingNumber ?? 0) - (b.sittingNumber ?? 0) || +new Date(a.performedAt ?? a.createdAt) - +new Date(b.performedAt ?? b.createdAt);

/** Sitting sheets for one treatment. Recording is unlocked only once the treatment's consent is signed. */
export function CourseSittings({ patient, course, canRecord, hasConsent }: { patient: Patient360; course: string; canRecord: boolean; hasConsent: boolean }) {
  const sessions = useMemo(() => (patient.procedureSessions ?? []).filter((session) => session.status !== 'CANCELLED'), [patient.procedureSessions]);
  const [recording, setRecording] = useState<{ course: string; chart: ChartType; sitting: number } | null>(null);
  const [editing, setEditing] = useState<ProcedureSession | null>(null);
  const track = useRef<HTMLDivElement>(null);
  const trackId = useId();
  const [scroll, setScroll] = useState({ previous: false, next: false });
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['patient-360', patient.id] });
  const courseSessions = sessions.filter((session) => session.procedureName === course).sort(sittingOrder);
  const chartType: ChartType = courseSessions.at(-1)?.chartType ?? defaultChartFor(course);
  const nextSitting = Math.max(0, ...courseSessions.map((session) => session.sittingNumber ?? 0)) + 1;
  const canStart = canRecord && hasConsent;
  const sittingCount = courseSessions.length;

  const updateScroll = () => {
    const element = track.current;
    if (!element) return;
    const previous = element.scrollLeft > 1;
    const next = element.scrollLeft + element.clientWidth < element.scrollWidth - 1;
    setScroll((current) => current.previous === previous && current.next === next ? current : { previous, next });
  };

  useEffect(() => {
    const element = track.current;
    if (!element) return;
    const observer = new ResizeObserver(updateScroll);
    observer.observe(element);
    return () => observer.disconnect();
  }, [sittingCount]);

  const move = (direction: -1 | 1) => {
    const element = track.current;
    if (!element) return;
    const max = element.scrollWidth - element.clientWidth;
    const stops = Array.from(element.children, (child) => Math.min((child as HTMLElement).offsetLeft, max));
    const left = direction === 1 ? stops.find((stop) => stop > element.scrollLeft + 1)
      : stops.findLast((stop) => stop < element.scrollLeft - 1);
    if (left !== undefined) element.scrollTo({ left });
  };

  return <div className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h4 className={patientSectionHeading}>Sittings</h4>
        <p className="text-sm text-muted-foreground">{chartLabels[chartType]} sitting sheet · {courseSessions.length} recorded{courseSessions.length ? ` · last on ${formatDay(courseSessions.at(-1)?.performedAt ?? courseSessions.at(-1)?.createdAt)}` : ''}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {sittingCount > 1 ? <div className="flex gap-1.5">
          <Button type="button" variant="secondary" className="size-10 p-0" aria-label="Previous sitting" aria-controls={trackId} disabled={!scroll.previous} onClick={() => move(-1)}><ChevronLeft className="size-5" aria-hidden /></Button>
          <Button type="button" variant="secondary" className="size-10 p-0" aria-label="Next sitting" aria-controls={trackId} disabled={!scroll.next} onClick={() => move(1)}><ChevronRight className="size-5" aria-hidden /></Button>
        </div> : null}
        {canStart ? <Button type="button" onClick={() => setRecording({ course, chart: chartType, sitting: nextSitting })}><Plus className="size-4" />Record sitting {nextSitting}</Button> : null}
      </div>
    </div>
    {!hasConsent ? <div className="flex items-start gap-3 rounded-dialog border border-warning/30 bg-warning-soft p-4 text-sm text-warning"><AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden /><p><b>Consent required.</b> Sittings can be recorded once the informed consent for this treatment is signed by the patient and the doctor.</p></div> : null}
    {sittingCount ? <div ref={track} id={trackId} role="region" aria-label="Recorded sittings" tabIndex={sittingCount > 1 ? 0 : undefined}
      onScroll={updateScroll}
      className={cn('relative grid min-w-0 grid-flow-col snap-x snap-mandatory items-start gap-4 overflow-x-auto scroll-smooth rounded-dialog pb-3 motion-reduce:scroll-auto focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary',
        sittingCount === 1 ? 'auto-cols-[100%]' : 'auto-cols-[88%] md:auto-cols-[70%] xl:auto-cols-[60%]')}>
      {courseSessions.map((session) => <SittingCard key={session.id} session={session} fallbackChart={chartType} canEdit={canRecord} onEdit={() => setEditing(session)} onDeleted={refresh} />)}
    </div> : <p className="rounded-dialog border border-dashed border-border py-10 text-center text-sm text-muted-foreground">No sittings recorded for this treatment yet.</p>}

    {recording ? <RecordSittingDialog patient={patient} course={recording.course} defaultChart={recording.chart} sittingNumber={recording.sitting} hasConsent onClose={() => setRecording(null)} /> : null}
    {editing ? <RecordSittingDialog patient={patient} course={editing.procedureName} defaultChart={editing.chartType ?? chartType} sittingNumber={editing.sittingNumber ?? 1} hasConsent existing={editing} onClose={() => setEditing(null)} /> : null}
  </div>;
}

function SittingCard({ session, fallbackChart, canEdit, onEdit, onDeleted }: { session: ProcedureSession; fallbackChart: ChartType; canEdit: boolean; onEdit: () => void; onDeleted: () => void }) {
  const chart = session.chartType ?? fallbackChart;
  const mode = session.deviceParameters?.mode;
  const energy = session.deviceParameters?.energyKj;
  const energyNotRequired = session.deviceParameters?.energyNotRequired;
  const hasShading = Object.values(storedMarkings(session, chart)).some((markings) => markings.length > 0);
  const hifuValues = session.chartValues ?? {};
  const areas = session.treatmentAreas ?? [];
  const details = [chart === 'OTHER' && !hasShading ? null : session.treatmentArea, session.procedureNotes].filter(Boolean);
  return <article className="min-w-0 snap-start rounded-dialog border border-border bg-surface p-4 sm:p-5">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div className="min-w-0">
        <h5 className="text-base font-semibold leading-snug [overflow-wrap:anywhere]">{session.sittingName || `${chartLabels[chart]} sitting`}</h5>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">{formatDay(session.performedAt ?? session.createdAt)} · {session.practitioner.name}</p>
      </div>
      <StatusBadge tone={session.status === 'COMPLETED' ? 'success' : session.status === 'PLANNED' ? 'warning' : 'info'}>
        {session.status.replaceAll('_', ' ').toLowerCase().replace(/^./, (letter) => letter.toUpperCase())}
      </StatusBadge>
    </div>
    <SavedSittingCharts session={session} fallbackChart={chart} compact />
    {chart === 'OTHER' ? <div className="mt-4 rounded-card border border-dashed border-border bg-muted/40 p-4 text-sm"><strong className="font-semibold">Manual sitting</strong><p className={cn('mt-1', !session.treatmentArea && 'text-muted-foreground')}>{session.treatmentArea || 'No manual details entered.'}</p></div> : null}
    <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 rounded-card bg-muted/50 p-3 sm:grid-cols-3 sm:p-4">
      <PatientDetail title="Type" value={chartLabels[chart]} />
      <PatientDetail title="Sitting number" value={session.sittingNumber} />
      <PatientDetail title="Mode" value={mode === 'FREE' ? 'Free' : mode === 'FAST' ? 'Fast' : undefined} />
      {chart === 'HIFU' ? <PatientDetail title="KJ boxes" value={`${Object.keys(hifuValues).length} filled`} /> : null}
      <PatientDetail title="Energy" value={energyNotRequired ? 'Not required' : energy != null ? `${energy} KJ` : undefined} />
    </dl>
    {areas.length ? <ul aria-label="Treatment areas" className="mt-3 flex flex-wrap gap-2">{areas.map((area) => <li key={area} className="rounded-full bg-primary-soft px-2.5 py-1 text-xs font-medium text-primary">{treatmentAreaLabels[area]}</li>)}</ul> : null}
    {details.length ? <p className="mt-3 whitespace-pre-wrap border-t border-border pt-3 text-sm leading-relaxed [overflow-wrap:anywhere]">{details.join(' · ')}</p> : null}
    <div className="mt-4 flex flex-wrap gap-2"><SittingPreviewButton session={session} fallbackChart={chart} />{canEdit ? <EditButton onClick={onEdit} /> : null}<DeleteRecordButton kind="sitting" buttonLabel="Delete Sitting" id={session.id} what="treatment sitting" name={`${session.sittingName || `${chartLabels[chart]} sitting`} · Sitting ${session.sittingNumber ?? '—'} · ${formatDay(session.performedAt ?? session.createdAt)}`} warning={session.packageId ? 'This sitting was counted against a package; the package session is given back.' : undefined} onDeleted={onDeleted} /></div>
  </article>;
}

function SavedSittingCharts({ session, fallbackChart, compact = false }: { session: ProcedureSession; fallbackChart: ChartType; compact?: boolean }) {
  const markings = storedMarkings(session, fallbackChart);
  const markedAreas = areaSheets.filter((item) => markings[item]?.length);
  const hifuValues = session.chartValues ?? {};
  return <>
    {markedAreas.length ? <div className={cn('mt-3 grid gap-3', markedAreas.length > 1 && 'grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))]')}>{markedAreas.map((item) => <figure key={item} className="rounded-control border p-2">
      <figcaption className="mb-1 text-xs font-medium">{treatmentAreaLabels[item]}</figcaption>
      <ChartDiagram chart={item} markings={markings[item] ?? []} className="mx-auto max-w-[220px]" />
    </figure>)}</div> : null}
    {fallbackChart === 'HIFU' || Object.keys(hifuValues).length ? <section className="mt-3" aria-label="HIFU KJ values">
      <div className="overflow-x-auto rounded-control border"><HifuFaceNeckChart values={hifuValues} className={compact ? 'mx-auto max-w-[640px]' : 'min-w-[640px]'} /></div>
    </section> : null}
  </>;
}

export function SittingPreviewButton({ session, fallbackChart }: { session: ProcedureSession; fallbackChart?: ChartType }) {
  const [open, setOpen] = useState(false);
  if (session.status !== 'COMPLETED') return null;
  const chart = session.chartType ?? fallbackChart ?? defaultChartFor(session.procedureName);
  const mode = session.deviceParameters?.mode;
  const energy = session.deviceParameters?.energyKj;
  const labels = (session.treatmentAreas ?? []).map((item) => treatmentAreaLabels[item]).join(', ');
  const details: Array<[string, string | undefined | null]> = [
    ['Treatment', session.procedureName],
    ['Sitting number', session.sittingNumber?.toString()],
    ['Date', formatDay(session.performedAt ?? session.createdAt)],
    ['Treating practitioner', session.practitioner.name],
    ['Assistant', session.assistant?.name],
    ['Sitting type', chartLabels[chart]],
    ['Treatment areas', labels],
    ['Area details', session.treatmentArea],
    ['Mode', mode === 'FREE' ? 'Free' : mode === 'FAST' ? 'Fast' : undefined],
    ['Energy', session.deviceParameters?.energyNotRequired ? 'Not required' : energy != null ? `${energy} KJ` : undefined],
    ['Room', session.room?.name],
    ['Device', session.device?.name],
    ['Device serial number', session.deviceSerialNumber],
    ['Anaesthesia', session.anaesthesia],
    ['Patient tolerance', session.patientTolerance],
    ['Immediate reaction', session.immediateReaction],
    ['Complication', session.complication],
  ];
  return <>
    <Button type="button" variant="secondary" className="h-8 px-2.5 text-xs" onClick={() => setOpen(true)}><Eye className="size-3.5" />Preview Sitting</Button>
    {open ? <RecordDialog wide title="Preview Sitting" subtitle={session.sittingName ?? session.procedureName}
      onClose={() => setOpen(false)} footer={<Button type="button" variant="secondary" onClick={() => setOpen(false)}>Done</Button>}>
      <dl className="grid gap-x-5 gap-y-3 rounded-card border border-border bg-muted/40 p-4 sm:grid-cols-2 lg:grid-cols-3">
        {details.filter(([, value]) => value).map(([title, value]) => <PatientDetail key={title} title={title} value={value} />)}
      </dl>
      <SavedSittingCharts session={session} fallbackChart={chart} />
      <section className="mt-4 space-y-3">
        <div><h3 className="text-sm font-semibold">Sitting notes</h3><p className={cn('mt-1 whitespace-pre-wrap text-sm leading-relaxed [overflow-wrap:anywhere]', !session.procedureNotes && 'text-muted-foreground')}>{session.procedureNotes || 'No sitting notes recorded.'}</p></div>
        {session.postCareInstructions ? <div><h3 className="text-sm font-semibold">Post-care instructions</h3><p className="mt-1 whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">{session.postCareInstructions}</p></div> : null}
      </section>
    </RecordDialog> : null}
  </>;
}

const strokePath = (points: Array<[number, number]>) => points.length === 1 ? `M${points[0][0]} ${points[0][1]}l0.0001 0` : points.map(([x, y], index) => `${index ? 'L' : 'M'}${x} ${y}`).join('');

function ChartDiagram({ chart, markings, className, children }: { chart: TreatmentArea; markings: ChartMarking[]; className?: string; children?: React.ReactNode }) {
  return <div className={cn('relative w-full select-none', className)} style={{ aspectRatio: charts[chart].ratio }}>
    <img src={charts[chart].src} alt={`${treatmentAreaLabels[chart]} chart`} draggable={false} className="absolute inset-0 size-full object-contain" />
    <svg viewBox="0 0 1 1" preserveAspectRatio="none" className="absolute inset-0 size-full" aria-hidden>
      {markings.map((marking, index) => <path key={index} d={strokePath(marking.points)} fill="none" stroke="rgb(220 38 38 / 0.45)" strokeWidth={chart === 'FACE' ? 14 : 10} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />)}
    </svg>
    {children}
  </div>;
}

function MarkingCanvas({ chart, markings, onChange }: { chart: TreatmentArea; markings: ChartMarking[]; onChange: (markings: ChartMarking[]) => void }) {
  const [current, setCurrent] = useState<Array<[number, number]> | null>(null);
  const points = useRef<Array<[number, number]> | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const point = (event: React.PointerEvent): [number, number] => {
    const rect = ref.current!.getBoundingClientRect();
    return [Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)), Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height))].map((value) => Math.round(value * 1000) / 1000) as [number, number];
  };
  const finish = () => {
    if (points.current?.length && markings.length < 200) onChange([...markings, { points: points.current }]);
    points.current = null;
    setCurrent(null);
  };
  return <div ref={ref} className="touch-none cursor-crosshair" onPointerDown={(event) => {
    if (markings.length >= 200) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    points.current = [point(event)];
    setCurrent(points.current);
  }} onPointerMove={(event) => {
    const stroke = points.current;
    if (!stroke || stroke.length >= 1000) return;
    const next = point(event);
    const last = stroke[stroke.length - 1];
    if (Math.hypot(next[0] - last[0], next[1] - last[1]) <= 0.004) return;
    points.current = [...stroke, next];
    setCurrent(points.current);
  }} onPointerUp={finish} onPointerCancel={finish}>
    <ChartDiagram chart={chart} markings={current ? [...markings, { points: current }] : markings} />
  </div>;
}

function RecordSittingDialog({ patient, course, defaultChart, sittingNumber, hasConsent, existing, onClose }: { patient: Patient360; course: string; defaultChart: ChartType; sittingNumber: number; hasConsent: boolean; existing?: ProcedureSession; onClose: () => void }) {
  const client = useQueryClient();
  const { session } = useSessionStore();
  const [sheet, setSheet] = useState<Sheet>(defaultChart === 'OTHER' ? 'MANUAL' : defaultChart);
  const editingAt = existing ? new Date(existing.performedAt ?? existing.createdAt) : null;
  const [areaMarkings, setAreaMarkings] = useState(() => storedMarkings(existing, defaultChart));
  const markedAreas = areaSheets.filter((item) => areaMarkings[item]?.length);
  const markings = isDiagram(sheet) ? areaMarkings[sheet] ?? [] : [];
  const setMarkings = (strokes: ChartMarking[]) => {
    if (isDiagram(sheet)) setAreaMarkings((current) => ({ ...current, [sheet]: strokes }));
  };
  const [hifuValues, setHifuValues] = useState<Record<string, string>>(existing?.chartValues ?? {});
  const [date, setDate] = useState(toDateInput(editingAt ?? new Date()));
  const [sittingName, setSittingName] = useState(existing?.sittingName ?? '');
  const [sitting, setSitting] = useState(String(sittingNumber));
  const [mode, setMode] = useState<'FREE' | 'FAST' | ''>(existing?.deviceParameters?.mode ?? '');
  const [energy, setEnergy] = useState(existing?.deviceParameters?.energyKj != null ? String(existing.deviceParameters.energyKj) : '');
  const [energyNotRequired, setEnergyNotRequired] = useState(Boolean(existing?.deviceParameters?.energyNotRequired));
  const [areas, setAreas] = useState<TreatmentArea[]>(existing ? existing.treatmentAreas ?? [] : []);
  const [area, setArea] = useState(existing?.treatmentArea ?? '');
  const [notes, setNotes] = useState(existing?.procedureNotes ?? '');
  const [doctorId, setDoctorId] = useState(existing?.practitioner.id ?? '');
  const [packageId, setPackageId] = useState('');
  const [consentVerified, setConsentVerified] = useState(hasConsent);

  const staffQuery = useQuery({ queryKey: ['consent-doctors', patient.branchId], queryFn: () => apiRequest<{ data: StaffMember[] }>(`/front-desk/staff?branchId=${encodeURIComponent(patient.branchId)}`) });
  const doctors = (staffQuery.data?.data ?? []).filter((member) => ['ADMIN', 'DOCTOR'].includes(member.role));
  const effectiveDoctorId = doctorId || (doctors.find((member) => member.id === session?.user.id)?.id ?? (doctors.length === 1 ? doctors[0].id : ''));
  const packages = (patient.packages ?? []).filter((item) => (item.status ?? 'ACTIVE') === 'ACTIVE' && item.completedSessions < item.totalSessions);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    const overflow = document.body.style.overflow; document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = overflow; };
  }, [onClose]);

  const sittingValue = Number(sitting);
  const energyValue = energy.trim() === '' ? null : Number(energy);
  const filledHifuValues = Object.fromEntries(Object.entries(hifuValues).map(([id, value]) => [id, value.trim()]).filter(([, value]) => value));
  const hasKj = Object.keys(filledHifuValues).length > 0;
  const chart = defaultChart === 'HIFU' || hasKj ? 'HIFU'
    : defaultChart === 'FACE' || defaultChart === 'BODY' ? defaultChart
    : markedAreas.includes('FACE') ? 'FACE' : markedAreas.length ? 'BODY' : 'OTHER';
  const problems = [
    !date && 'Choose the sitting date',
    !sittingName.trim() && 'Give this sitting a name',
    !(Number.isInteger(sittingValue) && sittingValue >= 1) && 'Enter a valid sitting number',
    !mode && 'Choose the mode (Free or Fast)',
    !energyNotRequired && (energyValue == null || !Number.isFinite(energyValue) || energyValue <= 0) && 'Enter the energy in KJ or choose Not Required',
    !markedAreas.length && !hasKj && !area.trim() && 'Shade a treatment area, enter HIFU KJ or add manual details',
    !effectiveDoctorId && 'Select the treating doctor',
    !consentVerified && 'Confirm the consent before recording',
  ].filter(Boolean) as string[];

  const save = useMutation({
    mutationFn: () => {
      const now = editingAt ?? new Date(); const [year, month, day] = date.split('-').map(Number);
      const performedAt = new Date(year, month - 1, day, now.getHours(), now.getMinutes());
      if (existing) return apiRequest(`/clinical/procedure-sessions/${existing.id}`, { method: 'PATCH', body: JSON.stringify({
        practitionerId: effectiveDoctorId, treatmentAreas: [...new Set([...areas, ...markedAreas])], treatmentArea: area.trim(), procedureNotes: notes.trim(), performedAt,
        sittingName: sittingName.trim(), sittingNumber: sittingValue, chartType: chart,
        chartMarkings: areaMarkings, chartValues: filledHifuValues,
        deviceParameters: { mode, energyKj: energyNotRequired ? null : energyValue, energyNotRequired },
      }) });
      return apiRequest(`/clinical/patients/${patient.id}/procedure-sessions`, { method: 'POST', body: JSON.stringify({
        branchId: patient.branchId, procedureName: course, practitionerId: effectiveDoctorId, packageId: packageId || undefined,
        treatmentAreas: [...new Set([...areas, ...markedAreas])], treatmentArea: area.trim() || undefined, procedureNotes: notes.trim() || undefined, status: 'COMPLETED', performedAt, consentVerified,
        sittingName: sittingName.trim(), sittingNumber: sittingValue, chartType: chart,
        chartMarkings: areaMarkings, chartValues: filledHifuValues,
        deviceParameters: { mode, energyKj: energyNotRequired ? null : energyValue, energyNotRequired },
      }) });
    },
    onSuccess: async () => { await client.invalidateQueries({ queryKey: ['patient-360', patient.id] }); onClose(); },
  });

  return createPortal(<div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6" role="dialog" aria-modal="true" aria-label={`Record sitting for ${course}`}>
    <button type="button" aria-label="Close" className="absolute inset-0 bg-black/40 animate-fade-in" onClick={onClose} />
    <div className={cn('relative flex max-h-full w-full flex-col overflow-hidden rounded-dialog bg-background shadow-popover animate-fade-in', sheet === 'HIFU' ? 'max-w-6xl' : 'max-w-5xl')}>
      <header className="flex items-start justify-between gap-3 border-b bg-surface px-5 py-4">
        <div><p className="text-xs font-semibold uppercase tracking-wider text-primary">{existing ? 'Edit sitting' : 'Record sitting'}</p><h2 className="text-lg font-semibold">{course}</h2></div>
        <Button type="button" variant="ghost" className="size-9 p-0" onClick={onClose} aria-label="Close"><X className="size-5" /></Button>
      </header>
      <div className={cn('grid min-h-0 flex-1 gap-5 overflow-y-auto p-5', sheet !== 'HIFU' && 'lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]')}>
        <section>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-0.5 rounded-control border bg-surface p-0.5" role="radiogroup" aria-label="Treatment charts">
              {([...(/^hifu\b/i.test(course) || defaultChart === 'HIFU' ? ['HIFU' as const] : []), ...areaSheets, 'MANUAL'] as Sheet[]).map((item) => (
                <button key={item} type="button" role="radio" aria-checked={sheet === item} onClick={() => setSheet(item)}
                  className={cn('rounded-control px-2.5 py-1.5 text-xs font-semibold', sheet === item ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground')}>
                  {sheetLabels[item]}{isDiagram(item) && areaMarkings[item]?.length ? ` (${areaMarkings[item]?.length})` : ''}
                </button>
              ))}
            </div>
            {isDiagram(sheet) ? <div className="flex gap-1">
              <Button type="button" variant="ghost" className="h-8 px-2 text-xs" disabled={!markings.length} onClick={() => setMarkings(markings.slice(0, -1))}><Undo2 className="size-3.5" />Undo</Button>
              <Button type="button" variant="ghost" className="h-8 px-2 text-xs" disabled={!markings.length} onClick={() => setMarkings([])}><Eraser className="size-3.5" />Clear</Button>
            </div> : null}
            {sheet === 'HIFU' ? <Button type="button" variant="ghost" className="h-8 px-2 text-xs" disabled={!Object.keys(filledHifuValues).length} onClick={() => setHifuValues({})}><Eraser className="size-3.5" />Clear boxes</Button> : null}
          </div>
          {isDiagram(sheet) ? <div className="mt-3 rounded-card border bg-surface p-4"><div className={cn('mx-auto', sheet === 'FACE' ? 'max-w-[360px]' : 'max-w-[380px]')}><MarkingCanvas key={sheet} chart={sheet} markings={markings} onChange={setMarkings} /></div></div> : null}
          {sheet === 'HIFU' ? <div className="mt-3 overflow-x-auto rounded-card border bg-surface"><HifuFaceNeckChart values={hifuValues} onChange={(id, value) => setHifuValues((current) => ({ ...current, [id]: value }))} className="min-w-[760px]" /></div> : null}
          {sheet === 'MANUAL' ? <div className="mt-3 grid min-h-64 place-items-center rounded-card border border-dashed bg-muted/30 p-8 text-center"><div><CalendarDays className="mx-auto size-9 text-primary" /><h3 className="mt-3 font-semibold">Manual sitting</h3><p className="mt-1 max-w-sm text-sm text-muted-foreground">No chart or image is used. Add the sitting name and details in the form.</p></div></div> : null}
          {isDiagram(sheet) ? <p className="mt-2 text-xs text-muted-foreground">Shade the treated area on the original {sheetLabels[sheet].toLowerCase()} image with your finger, stylus or mouse.</p> : null}
          {sheet === 'HIFU' ? <p className="mt-2 text-xs text-muted-foreground">Type the KJ in each box of the Face &amp; Neck record that was treated · {Object.keys(filledHifuValues).length} filled. Leave untreated boxes empty.</p> : null}
        </section>
        <section className={cn('space-y-4', sheet === 'HIFU' && 'lg:grid lg:grid-cols-2 lg:items-start lg:gap-x-5 lg:gap-y-4 lg:space-y-0')}>
          <label className="grid gap-1 text-sm"><span className="font-medium">Sitting name</span><Input value={sittingName} maxLength={120} onChange={(event) => setSittingName(event.target.value)} placeholder="e.g. Full face HIFU – session 1" /></label>
          <div className="grid grid-cols-2 gap-3">
            <label className="grid gap-1 text-sm"><span className="font-medium">Date</span><Input type="date" value={date} max={toDateInput(new Date())} onChange={(event) => setDate(event.target.value)} /></label>
            <label className="grid gap-1 text-sm"><span className="font-medium">Sitting No</span><Input type="number" min={1} value={sitting} onChange={(event) => setSitting(event.target.value)} /></label>
          </div>
          <div className="grid gap-1 text-sm"><span className="font-medium">Mode</span><div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Mode">{(['FREE', 'FAST'] as const).map((item) => <button key={item} type="button" role="radio" aria-checked={mode === item} onClick={() => setMode(item)} className={cn('h-10 rounded-control border text-sm font-semibold transition', mode === item ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-surface hover:border-primary/40')}>{item === 'FREE' ? 'Free' : 'Fast'}</button>)}</div></div>
          <div className="grid gap-1 text-sm"><span className="font-medium">Energy</span><div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2"><div className="relative"><Zap className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input type="number" inputMode="decimal" min={0} step="0.1" disabled={energyNotRequired} className="pl-9 pr-10" value={energy} onChange={(event) => setEnergy(event.target.value)} placeholder={energyNotRequired ? 'Not Required' : '0'} /><span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm font-semibold text-muted-foreground">KJ</span></div><button type="button" aria-pressed={energyNotRequired} onClick={() => setEnergyNotRequired((current) => !current)} className={cn('rounded-control border px-3 text-sm font-semibold transition', energyNotRequired ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-surface hover:border-primary/40')}>Not Required</button></div></div>
          <label className="grid gap-1 text-sm"><span className="font-medium">Treating doctor</span><Select value={effectiveDoctorId} onChange={(event) => setDoctorId(event.target.value)}><option value="">{staffQuery.isLoading ? 'Loading doctors…' : 'Select doctor'}</option>{doctors.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}</Select></label>
          <fieldset className="rounded-card border p-3 lg:col-span-2">
            <legend className="px-1 text-sm font-medium">Treatment areas</legend>
            <div className="flex flex-wrap gap-x-4 gap-y-2">
              {(Object.keys(treatmentAreaLabels) as TreatmentArea[]).map((item) => (
                <label key={item} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={areas.includes(item) || markedAreas.includes(item)} disabled={markedAreas.includes(item)} onChange={(event) => {
                    const checked = event.target.checked;
                    setAreas((current) => checked ? [...current, item] : current.filter((area) => area !== item));
                  }} />{treatmentAreaLabels[item]}
                </label>
              ))}
            </div>
          </fieldset>
          <label className="grid gap-1 text-sm"><span className="font-medium">{sheet === 'MANUAL' ? 'Manual sitting details' : 'Area details'} {sheet !== 'MANUAL' ? <span className="font-normal text-muted-foreground">(optional)</span> : null}</span><Input value={area} onChange={(event) => setArea(event.target.value)} placeholder={sheet === 'MANUAL' ? 'Describe the treatment area or sitting' : 'e.g. Upper lip, chin'} /></label>
          {packages.length && !existing ? <label className="grid gap-1 text-sm"><span className="font-medium">Count against package <span className="font-normal text-muted-foreground">(optional)</span></span><Select value={packageId} onChange={(event) => setPackageId(event.target.value)}><option value="">Do not deduct a package session</option>{packages.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.totalSessions - item.completedSessions} left</option>)}</Select></label> : null}
          <label className="grid gap-1 text-sm"><span className="font-medium">Notes <span className="font-normal text-muted-foreground">(optional)</span></span><textarea className="min-h-20 rounded-control border border-border bg-surface px-3 py-2 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/15" value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Skin reaction, patient tolerance, advice" /></label>
          {existing ? null : <label className={cn('flex items-start gap-2 rounded-control border p-3 text-sm', hasConsent ? 'border-success/30 bg-success-soft text-success' : 'border-warning/30 bg-warning-soft text-warning')}><input type="checkbox" className="mt-0.5 size-4 accent-[hsl(var(--primary))]" checked={consentVerified} onChange={(event) => setConsentVerified(event.target.checked)} /><span>{hasConsent ? 'Signed consent for this treatment is on file.' : 'No digital consent is signed for this treatment. Tick only if a paper consent has been verified.'}</span></label>}
        </section>
      </div>
      <footer className="flex flex-wrap items-center justify-between gap-3 border-t bg-surface px-5 py-3">
        <p className="text-xs text-muted-foreground">{problems[0] ?? 'Ready to save.'}</p>
        <div className="flex gap-2"><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button type="button" disabled={problems.length > 0 || save.isPending} onClick={() => save.mutate()}>{save.isPending ? 'Saving…' : existing ? 'Save changes' : `Save sitting ${sitting || ''}`}</Button></div>
      </footer>
      {save.isError ? <p role="alert" className="border-t bg-danger-soft px-5 py-2 text-sm text-danger">{save.error.message}</p> : null}
    </div>
  </div>, document.body);
}
