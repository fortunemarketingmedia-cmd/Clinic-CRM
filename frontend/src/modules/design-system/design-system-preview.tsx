'use client';

import { Activity, ArrowRight, Bell, CalendarDays, CircleCheck, Clock3, HeartPulse, MoreHorizontal, Plus, Search, ShieldCheck, Stethoscope, Users } from 'lucide-react';
import { useMemo, useState } from 'react';
import { BrandMark } from '@/components/layout/brand-mark';
import { navigationSections } from '@/components/layout/sidebar';
import { Button } from '@/components/ui/button';
import { Card, CardHeader } from '@/components/ui/card';
import { ColumnChart, DonutChart } from '@/components/ui/data-visuals';
import { Dialog } from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { MetricCard } from '@/components/ui/metric-card';
import { PageHeader } from '@/components/ui/page-header';
import { ScheduleCalendar, type ScheduleEntry } from '@/components/ui/schedule-calendar';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { Select } from '@/components/ui/select';
import { StatusBadge } from '@/components/ui/status-badge';
import { Table, TableCell, TableFrame, TableHead } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';

const days = [
  { key: 'mon', label: 'Mon', date: '14' }, { key: 'tue', label: 'Tue', date: '15' },
  { key: 'wed', label: 'Wed', date: '16' }, { key: 'thu', label: 'Thu', date: '17', today: true },
  { key: 'fri', label: 'Fri', date: '18' },
];
const weekend = [{ key: 'sat', label: 'Sat', date: '19' }, { key: 'sun', label: 'Sun', date: '20' }];
const times = ['09:00', '10:00', '11:00', '12:00'];
const schedule: ScheduleEntry[] = [
  { id: 'a1', day: 'mon', time: '09:00', title: 'Maya Shah', detail: 'Consultation · Room 1', tone: 'primary' },
  { id: 'a2', day: 'tue', time: '10:00', title: 'Arjun Mehta', detail: 'Follow-up · Room 2', tone: 'success' },
  { id: 'a3', day: 'wed', time: '11:00', title: 'Team huddle', detail: 'Clinic operations', tone: 'neutral' },
  { id: 'a4', day: 'thu', time: '09:00', title: 'Riya Kapoor', detail: 'Consultation · Room 1', tone: 'primary' },
  { id: 'a5', day: 'thu', time: '12:00', title: 'Dev Patel', detail: 'Treatment · Room 3', tone: 'success' },
  { id: 'a6', day: 'fri', time: '10:00', title: 'Sara Khan', detail: 'Review · Room 2', tone: 'primary' },
];
const patients = [
  { name: 'Maya Shah', initials: 'MS', id: 'RV-2048', visit: 'Consultation', date: '17 Dec', status: 'Confirmed', tone: 'primary' as const },
  { name: 'Arjun Mehta', initials: 'AM', id: 'RV-2049', visit: 'Follow-up', date: '17 Dec', status: 'Checked in', tone: 'success' as const },
  { name: 'Riya Kapoor', initials: 'RK', id: 'RV-2050', visit: 'Skin review', date: '18 Dec', status: 'Pending', tone: 'warning' as const },
  { name: 'Dev Patel', initials: 'DP', id: 'RV-2051', visit: 'Treatment', date: '18 Dec', status: 'Cancelled', tone: 'danger' as const },
];

function SectionTitle({ eyebrow, title, description }: { eyebrow: string; title: string; description: string }) {
  return <div className="mb-4"><p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary">{eyebrow}</p><h2 className="mt-1 text-xl font-semibold tracking-tight text-foreground sm:text-2xl">{title}</h2><p className="mt-1 max-w-2xl text-sm text-muted-foreground">{description}</p></div>;
}

function Avatar({ initials, size = 'md' }: { initials: string; size?: 'md' | 'lg' }) {
  return <span className={`grid shrink-0 place-items-center rounded-full bg-primary-soft font-semibold text-primary ${size === 'lg' ? 'size-14 text-base' : 'size-9 text-xs'}`}>{initials}</span>;
}

export function DesignSystemPreview() {
  const [period, setPeriod] = useState<'Weekdays' | 'Full week'>('Weekdays');
  const [tableSearch, setTableSearch] = useState('');
  const [tableStatus, setTableStatus] = useState('all');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [selectedEntry, setSelectedEntry] = useState<ScheduleEntry | null>(null);
  const filteredPatients = useMemo(() => patients.filter((patient) =>
    (tableStatus === 'all' || patient.status === tableStatus) && `${patient.name} ${patient.id}`.toLowerCase().includes(tableSearch.toLowerCase()),
  ), [tableSearch, tableStatus]);

  return <div className="min-h-dvh bg-background text-foreground">
    <header className="border-b border-border/70 bg-surface/90">
      <div className="mx-auto flex max-w-[1600px] items-center gap-4 px-4 py-3 sm:px-6 lg:px-8">
        <a href="#top" className="flex shrink-0 items-center" aria-label="REVIVE CRM design system home"><BrandMark /></a>
        <span className="hidden h-7 w-px bg-border sm:block" aria-hidden="true" />
        <span className="hidden text-sm font-medium text-muted-foreground sm:block">Design system preview</span>
        <div className="ml-auto flex items-center gap-2"><span className="hidden rounded-full bg-primary-soft px-3 py-1 text-xs font-semibold text-primary sm:inline-flex">Local preview</span><span className="grid size-10 place-items-center rounded-control border border-border bg-surface text-muted-foreground"><Bell className="size-4" /></span><Avatar initials="RV" /></div>
      </div>
    </header>

    <div className="mx-auto grid max-w-[1600px] lg:grid-cols-[220px_minmax(0,1fr)]">
      <aside className="hidden border-r border-border/70 bg-surface px-4 py-6 lg:block" aria-label="Navigation preview">
        <p className="mb-5 px-3 text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">REVIVE CRM</p>
        <nav aria-label="Existing CRM navigation" className="space-y-6">{navigationSections.map((section) => <div key={section.label || 'main'}>{section.label ? <p className="mb-2 px-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">{section.label}</p> : null}<div className="space-y-1">{section.items.map((item) => <div key={item.href} className={`flex min-h-10 items-center gap-3 rounded-control px-3 text-sm font-medium ${item.href === '/dashboard' ? 'bg-primary-soft text-primary' : 'text-muted-foreground'}`}><item.icon className="size-4" aria-hidden />{item.label}</div>)}</div></div>)}</nav>
      </aside>

      <main id="top" className="min-w-0 space-y-10 px-4 py-7 sm:px-6 lg:px-8 lg:py-9">
        <div className="flex flex-wrap items-start justify-between gap-4"><div><p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary">REVIVE CRM · Foundations</p><h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">Calm care, clear decisions.</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">A compact design system for front desk, clinical care and reporting. The records below are illustrative sample data.</p></div><a href="/dashboard" className="inline-flex min-h-10 items-center gap-2 rounded-control border border-border bg-surface px-4 text-sm font-semibold text-foreground hover:bg-muted">Open CRM <ArrowRight className="size-4" /></a></div>
        <nav aria-label="Preview sections" className="flex gap-2 overflow-x-auto border-b border-border pb-3 lg:hidden">{[['dashboard','Dashboard'],['components','Components'],['appointments','Appointments'],['patient','Patient'],['records','Records']].map(([href,label]) => <a key={href} href={`#${href}`} className="whitespace-nowrap rounded-control bg-surface px-3 py-2 text-xs font-semibold text-muted-foreground">{label}</a>)}</nav>

        <section id="dashboard" className="space-y-5">
          <PageHeader level={2} title="Clinic overview" description="A clear first view of appointments, patients and tasks that need attention." actions={<><Button variant="secondary" type="button"><CalendarDays className="size-4" /> Today</Button><Button type="button" onClick={() => setDialogOpen(true)}><Plus className="size-4" /> New appointment</Button></>} />
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"><MetricCard label="Appointments today" value="24" icon={CalendarDays} hint="6 awaiting check-in" highlight /><MetricCard label="Active patients" value="1,284" icon={Users} hint="+32 this month" /><MetricCard label="Pending follow-ups" value="18" icon={Clock3} hint="4 due today" /><MetricCard label="Care completion" value="92%" icon={HeartPulse} hint="Across active plans" /></div>
          <div className="grid gap-5 xl:grid-cols-[minmax(0,1.45fr)_minmax(300px,0.8fr)]"><Card><CardHeader title="My schedule" description="Upcoming visits across the work week" action={<SegmentedControl label="Schedule period" options={[{ label: 'Weekdays', value: 'Weekdays' }, { label: 'Full week', value: 'Full week' }]} value={period} onChange={setPeriod} />} /><ScheduleCalendar days={period === 'Full week' ? [...days, ...weekend] : days} times={times} entries={schedule} onSelect={(entry) => { setSelectedEntry(entry); setDialogOpen(true); }} /></Card><div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-1"><Card><CardHeader title="Visit outcomes" description="Current service flow" /><DonutChart centerLabel="visits" centerValue="24" data={[{ label: 'Confirmed', value: 16 }, { label: 'Checked in', value: 5 }, { label: 'Pending', value: 3 }]} /></Card><Card><CardHeader title="Weekly activity" description="Appointments completed each day" /><ColumnChart data={[{ label: 'Mon', value: 8 }, { label: 'Tue', value: 12 }, { label: 'Wed', value: 10 }, { label: 'Thu', value: 15 }, { label: 'Fri', value: 11 }]} /></Card></div></div>
        </section>

        <section id="components"><SectionTitle eyebrow="01 · Foundations" title="Components and states" description="Every control uses the same colour roles, border treatment, focus style and spacing rhythm." /><div className="grid gap-5 xl:grid-cols-2"><Card><CardHeader title="Actions" description="One prominent action per task area" /><div className="flex flex-wrap gap-2"><Button onClick={() => setDialogOpen(true)}>Primary action</Button><Button variant="secondary">Secondary</Button><Button variant="ghost">Quiet action</Button><Button variant="danger">Destructive</Button><Button disabled>Disabled</Button></div><div className="mt-6 border-t border-border pt-5"><p className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Status indicators</p><div className="flex flex-wrap gap-2"><StatusBadge tone="primary">Scheduled</StatusBadge><StatusBadge tone="success">Completed</StatusBadge><StatusBadge tone="warning">Needs review</StatusBadge><StatusBadge tone="danger">Cancelled</StatusBadge><StatusBadge tone="info">In consultation</StatusBadge><StatusBadge>Draft</StatusBadge></div></div></Card><Card><CardHeader title="Form fields" description="Labels, hints and validation remain visible" /><div className="grid gap-4 sm:grid-cols-2"><FormField label="Patient name" required><Input required placeholder="Enter full name" /></FormField><FormField label="Visit type"><Select defaultValue="consultation"><option value="consultation">Consultation</option><option value="followup">Follow-up</option></Select></FormField><FormField label="Visit notes" hint="A short summary is enough." className="sm:col-span-2"><Textarea placeholder="Add relevant context" /></FormField></div></Card></div><div className="mt-5 grid gap-5 xl:grid-cols-[1fr_1fr]"><EmptyState title="No appointments in this view" description="New bookings will appear here when the selected day has visits." icon={CalendarDays} action={<Button variant="secondary">Choose another day</Button>} /><Card className="flex items-start gap-4"><span className="grid size-10 shrink-0 place-items-center rounded-control bg-info-soft text-info"><ShieldCheck className="size-5" /></span><div><h3 className="font-semibold">Informational popup</h3><p className="mt-1 text-sm text-muted-foreground">Clinical notices use an icon, a clear title and a short next step. They never rely on colour alone.</p><Button variant="secondary" className="mt-4" onClick={() => setDialogOpen(true)}>Preview dialog</Button></div></Card></div></section>

        <section id="appointments"><SectionTitle eyebrow="02 · Workflow" title="Appointment layout" description="A balanced schedule workspace with clear time, patient and status details." /><Card><CardHeader title="Today’s queue" description="Thursday, 17 December · 3 visits" action={<StatusBadge tone="info">Live schedule</StatusBadge>} /><div className="grid gap-3 md:grid-cols-3">{[{ time: '09:00', name: 'Riya Kapoor', type: 'Consultation', tone: 'primary' as const }, { time: '10:30', name: 'Arjun Mehta', type: 'Follow-up', tone: 'success' as const }, { time: '12:00', name: 'Dev Patel', type: 'Treatment', tone: 'warning' as const }].map((item) => <div key={item.name} className="rounded-control border border-border bg-surface-raised p-4"><div className="flex items-center justify-between gap-2"><span className="text-sm font-semibold tabular-nums text-primary">{item.time}</span><StatusBadge tone={item.tone}>{item.tone === 'success' ? 'Checked in' : item.tone === 'warning' ? 'Awaiting' : 'Confirmed'}</StatusBadge></div><p className="mt-5 font-semibold">{item.name}</p><p className="mt-1 text-sm text-muted-foreground">{item.type} · Room 1</p></div>)}</div></Card></section>

        <section id="patient"><SectionTitle eyebrow="03 · Patient 360" title="Patient profile layout" description="Identity, clinical context and next actions are visible before detailed records." /><div className="grid gap-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(280px,0.75fr)]"><Card><div className="flex flex-wrap items-start gap-4"><Avatar initials="MS" size="lg" /><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><h3 className="text-xl font-semibold">Maya Shah</h3><StatusBadge tone="success">Active</StatusBadge></div><p className="mt-1 text-sm text-muted-foreground">RV-2048 · Nashik Road · Patient since 2024</p></div><Button variant="secondary"><MoreHorizontal className="size-4" /> Actions</Button></div><div className="mt-6 grid gap-4 border-t border-border pt-5 sm:grid-cols-3"><div><p className="text-xs text-muted-foreground">Last visit</p><p className="mt-1 text-sm font-semibold">12 Dec 2026</p></div><div><p className="text-xs text-muted-foreground">Care plan</p><p className="mt-1 text-sm font-semibold">Skin rejuvenation</p></div><div><p className="text-xs text-muted-foreground">Next appointment</p><p className="mt-1 text-sm font-semibold">17 Dec · 09:00</p></div></div></Card><Card><CardHeader title="Care summary" description="The next useful action is easy to find" /><div className="space-y-3"><div className="flex items-center justify-between rounded-control bg-success-soft px-3 py-2 text-sm"><span className="flex items-center gap-2"><CircleCheck className="size-4 text-success" /> Consent recorded</span><span className="font-semibold text-success">Complete</span></div><div className="flex items-center justify-between rounded-control bg-primary-soft px-3 py-2 text-sm"><span className="flex items-center gap-2"><Activity className="size-4 text-primary" /> Treatment progress</span><span className="font-semibold text-primary">3 of 5</span></div><Button className="w-full"><Stethoscope className="size-4" /> Open care record</Button></div></Card></div></section>

        <section id="records"><SectionTitle eyebrow="04 · Records" title="Table and filters" description="Readable rows, compact filters, and consistent status language across operational lists." /><Card><div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><CardHeader title="Upcoming patient visits" description="Illustrative records for component review" className="mb-0" /><div className="flex flex-wrap gap-2"><div className="relative min-w-48 flex-1 sm:flex-none"><Search className="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground" /><Input value={tableSearch} onChange={(event) => setTableSearch(event.target.value)} className="pl-9" placeholder="Search patients" aria-label="Search patients" /></div><Select className="w-40" value={tableStatus} onChange={(event) => setTableStatus(event.target.value)} aria-label="Filter by status"><option value="all">All statuses</option><option value="Confirmed">Confirmed</option><option value="Checked in">Checked in</option><option value="Pending">Pending</option><option value="Cancelled">Cancelled</option></Select></div></div><TableFrame><Table><thead><tr><TableHead>Patient</TableHead><TableHead>Visit</TableHead><TableHead>Date</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Action</TableHead></tr></thead><tbody>{filteredPatients.map((patient) => <tr key={patient.id}><TableCell><div className="flex items-center gap-3"><Avatar initials={patient.initials} /><div><p className="font-semibold">{patient.name}</p><p className="text-xs text-muted-foreground">{patient.id}</p></div></div></TableCell><TableCell>{patient.visit}</TableCell><TableCell className="whitespace-nowrap tabular-nums">{patient.date}</TableCell><TableCell><StatusBadge tone={patient.tone}>{patient.status}</StatusBadge></TableCell><TableCell className="text-right"><Button variant="ghost" className="min-h-8 px-2 text-xs">View</Button></TableCell></tr>)}</tbody></Table>{!filteredPatients.length ? <div className="px-4 py-10 text-center text-sm text-muted-foreground">No matching patients.</div> : null}</TableFrame></Card></section>
        <footer className="border-t border-border pt-6 text-xs text-muted-foreground">REVIVE CRM design system preview · Local development only · Sample data</footer>
      </main>
    </div>
    <Dialog open={dialogOpen} title={selectedEntry ? selectedEntry.title : 'New appointment'} description={selectedEntry ? selectedEntry.detail : 'A reusable dialog with clear fields and actions.'} onClose={() => { setDialogOpen(false); setSelectedEntry(null); }} footer={<><Button variant="secondary" onClick={() => { setDialogOpen(false); setSelectedEntry(null); }}>Cancel</Button><Button onClick={() => { setDialogOpen(false); setSelectedEntry(null); }}>{selectedEntry ? 'Done' : 'Save preview'}</Button></>}><div className="grid gap-4 sm:grid-cols-2"><FormField label="Patient name" className="sm:col-span-2"><Input defaultValue={selectedEntry?.title ?? ''} placeholder="Patient name" /></FormField><FormField label="Appointment date"><Input type="date" /></FormField><FormField label="Visit type"><Select defaultValue="consultation"><option value="consultation">Consultation</option><option value="followup">Follow-up</option><option value="treatment">Treatment</option></Select></FormField><FormField label="Notes" className="sm:col-span-2"><Textarea placeholder="Add a short note" /></FormField></div></Dialog>
  </div>;
}
