import { cn } from '@/lib/utils';

export type ScheduleDay = { key: string; label: string; date: string; today?: boolean };
export type ScheduleEntry = { id: string; day: string; time: string; title: string; detail: string; tone?: 'primary' | 'neutral' | 'success' };

export function ScheduleCalendar({ days, times, entries, onSelect }: { days: ScheduleDay[]; times: string[]; entries: ScheduleEntry[]; onSelect?: (entry: ScheduleEntry) => void }) {
  return <div className="overflow-x-auto" aria-label="Weekly schedule">
    <div className="grid min-w-[680px] gap-1.5" style={{ gridTemplateColumns: `58px repeat(${days.length}, minmax(110px, 1fr))` }}>
      <span aria-hidden="true" />
      {days.map((day) => <div key={day.key} className={cn('pb-2 text-center text-xs font-medium text-muted-foreground', day.today && 'text-primary')}><span className="block">{day.label}</span><span className="mt-0.5 block font-semibold">{day.date}</span></div>)}
      {times.flatMap((time) => [<span key={`${time}-label`} className="pt-3 text-xs font-medium tabular-nums text-muted-foreground">{time}</span>, ...days.map((day) => {
        const entry = entries.find((item) => item.day === day.key && item.time === time);
        return entry ? <button key={`${day.key}-${time}`} type="button" title={`${entry.title} · ${entry.detail}`} aria-label={`${entry.title}, ${day.label} ${day.date} at ${time}, ${entry.detail}`} onClick={() => onSelect?.(entry)} className={cn('min-h-20 rounded-control border border-border/60 border-l-4 px-3 py-2 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary', entry.tone === 'success' ? 'border-l-chart-3 bg-event-green hover:bg-success-soft' : entry.tone === 'primary' ? 'border-l-chart-1 bg-event-blue hover:bg-event-blue/70' : 'border-l-chart-2 bg-event-cyan hover:bg-info-soft')}>
          <span className="block truncate text-xs font-semibold text-foreground">{entry.title}</span><span className="mt-1 block truncate text-xs text-muted-foreground">{entry.detail}</span>
        </button> : <div key={`${day.key}-${time}`} className="min-h-20 rounded-control border border-dashed border-border bg-surface" aria-hidden="true" />;
      })])}
    </div>
  </div>;
}
