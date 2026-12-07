import type { ElementType, ReactNode } from 'react';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';

export const patientSectionHeading = 'text-lg font-semibold leading-snug tracking-tight text-foreground';

export const patientActionAccent = {
  notes: 'border-violet-100 bg-violet-50 text-violet-900 hover:bg-violet-100',
  details: 'border-sky-100 bg-sky-50 text-sky-900 hover:bg-sky-100',
  treatment: 'border-emerald-100 bg-emerald-50 text-emerald-900 hover:bg-emerald-100',
} as const;

const patientIconAccent = {
  primary: 'bg-primary-soft text-primary',
  notes: 'bg-violet-100 text-violet-800',
  clinic: 'bg-sky-100 text-sky-800',
  consent: 'bg-emerald-100 text-emerald-800',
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
        {Icon ? <span className={cn('grid size-9 shrink-0 place-items-center rounded-xl', patientIconAccent[accent])}><Icon className="size-[18px]" aria-hidden /></span> : null}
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
  return (
    <div className="min-w-0">
      <dt className="text-xs font-medium leading-5 text-muted-foreground">{title}</dt>
      <dd className="mt-0.5 whitespace-pre-wrap text-sm font-medium leading-6 [overflow-wrap:anywhere]"><PatientValue value={value} /></dd>
    </div>
  );
}

export function PatientMetric({ title, value, warning, icon: Icon, hint }: {
  title: string;
  value?: string;
  warning?: boolean;
  icon?: ElementType;
  hint?: string;
}) {
  return (
    <Card className="flex flex-col gap-2.5 border-border/80 p-3.5 sm:p-4">
      <div className="flex items-center gap-2.5">
        {Icon ? <span className={cn('grid size-8 shrink-0 place-items-center rounded-lg', warning ? 'bg-danger-soft text-red-700' : 'bg-primary-soft text-primary')}><Icon className="size-4" aria-hidden /></span> : null}
        <div className="text-xs font-medium leading-5 text-muted-foreground">{title}</div>
      </div>
      <div className={cn('text-base font-semibold leading-snug tracking-tight tabular-nums [overflow-wrap:anywhere]', warning && 'text-red-700')}>
        <PatientValue value={value} />
      </div>
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </Card>
  );
}
