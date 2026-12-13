import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export function DetailField({ label, value, className }: {
  label: string;
  value?: ReactNode;
  className?: string;
}) {
  const empty = value == null || (typeof value === 'string' && !value.trim());

  return (
    <div className={cn('min-w-0 rounded-card border border-border bg-surface-raised px-4 py-3.5', className)}>
      <dt className="w-fit rounded-md bg-primary-soft px-2 py-0.5 text-[11px] font-semibold uppercase leading-4 tracking-[0.08em] text-primary-hover">{label}</dt>
      <dd className={cn('mt-1.5 min-w-0 whitespace-pre-wrap text-[15px] font-semibold leading-6 text-foreground [overflow-wrap:anywhere]', empty && 'font-normal text-muted-foreground')}>
        {empty ? 'Not recorded' : value}
      </dd>
    </div>
  );
}
