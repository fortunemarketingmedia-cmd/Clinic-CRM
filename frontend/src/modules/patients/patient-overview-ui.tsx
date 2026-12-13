import type { ElementType, ReactNode } from 'react';
import { Card } from '@/components/ui/card';
import { DetailField } from '@/components/ui/detail-field';
import { cn } from '@/lib/utils';

export const patientSectionHeading = 'text-base font-semibold leading-snug tracking-tight text-foreground';

export const patientActionAccent = {
  notes: 'border-border bg-event-blue text-foreground hover:bg-event-blue/70',
  details: 'border-border bg-event-cyan text-foreground hover:bg-event-cyan/70',
  treatment: 'border-border bg-event-green text-foreground hover:bg-event-green/70',
} as const;

const patientIconAccent = {
  primary: 'bg-primary-soft text-primary',
  notes: 'bg-event-blue text-foreground',
  clinic: 'bg-event-cyan text-foreground',
  consent: 'bg-success-soft text-success',
} as const;

export function PatientSectionHeader({ title, description, icon: Icon, action, accent = 'primary' }: {
  title: string;
  description?: string;
  icon?: ElementType;
  action?: ReactNode;
  accent?: keyof typeof patientIconAccent;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="flex min-w-0 items-start gap-3">
        {Icon ? <span className={cn('grid size-9 shrink-0 place-items-center rounded-card', patientIconAccent[accent])}><Icon className="size-[18px]" aria-hidden /></span> : null}
        <div className={cn(Icon && 'self-center')}>
          <h2 className={patientSectionHeading}>{title}</h2>
          {description ? <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{description}</p> : null}
        </div>
      </div>
      {action}
    </div>
  );
}

export function PatientValue({ value }: { value?: ReactNode }) {
  if (value == null || (typeof value === 'string' && !value.trim())) {
    return <span className="font-normal text-muted-foreground">Not recorded</span>;
  }
  return value;
}

export function PatientDetail({ title, value }: { title: string; value?: ReactNode }) {
  return <DetailField label={title} value={value} />;
}

const metricAccent = {
  blue: 'bg-event-blue text-foreground',
  cyan: 'bg-event-cyan text-foreground',
  green: 'bg-event-green text-foreground',
  teal: 'bg-event-teal text-foreground',
  lime: 'bg-event-lime text-foreground',
} as const;

export function PatientMetric({ title, value, warning, icon: Icon, hint, accent }: {
  title: string;
  value?: string;
  warning?: boolean;
  icon?: ElementType;
  hint?: string;
  accent?: keyof typeof metricAccent;
}) {
  return (
    <Card className="flex flex-col gap-2.5 border-border/80 p-3.5 sm:p-4">
      <div className="flex items-center gap-2.5">
        {Icon ? <span className={cn('grid size-8 shrink-0 place-items-center rounded-control', warning ? 'bg-danger-soft text-danger' : accent ? metricAccent[accent] : 'bg-primary-soft text-primary')}><Icon className="size-4" aria-hidden /></span> : null}
        <div className="text-xs font-medium leading-5 text-muted-foreground">{title}</div>
      </div>
      <div className={cn('text-xl font-semibold leading-snug tracking-tight tabular-nums [overflow-wrap:anywhere]', warning && 'text-danger')}>
        <PatientValue value={value} />
      </div>
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </Card>
  );
}
