import type { ElementType, ReactNode } from 'react';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';

/** KPI tile. `highlight` adds a periwinkle emphasis; use it for at most one metric per view. */
export function MetricCard({ label, value, icon: Icon, hint, highlight = false }: { label: string; value: ReactNode; icon?: ElementType; hint?: ReactNode; highlight?: boolean }) {
  return (
    <Card className={cn('flex flex-col gap-3 p-4', highlight && 'border-primary/15 bg-event-blue text-foreground')}>
      <div className="flex items-center gap-2.5">
        {Icon ? (
          <span className={cn('grid size-8 shrink-0 place-items-center rounded-control', highlight ? 'bg-surface text-primary' : 'bg-primary-soft text-primary')}>
            <Icon className="size-4" aria-hidden />
          </span>
        ) : null}
        <span className="min-w-0 text-xs font-medium leading-5 text-foreground">{label}</span>
      </div>
      <div>
        <div className="text-[28px] font-semibold leading-none tracking-tight tabular-nums">{value}</div>
        {hint ? <div className="mt-1.5 text-xs text-muted-foreground">{hint}</div> : null}
      </div>
    </Card>
  );
}
