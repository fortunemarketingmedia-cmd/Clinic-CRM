import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '@/lib/utils';

export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn('min-w-0 self-start rounded-card border border-border/70 bg-surface p-4 shadow-card sm:p-5', className)}
      {...props}
    />
  );
}

/** Standard card heading: title + optional description on the left, action (link, select) on the right. */
export function CardHeader({ title, description, action, className }: { title: ReactNode; description?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn('mb-4 flex flex-wrap items-start justify-between gap-3', className)}>
      <div className="min-w-0">
        <h2 className="text-base font-semibold leading-6 tracking-tight text-foreground">{title}</h2>
        {description ? <p className="mt-0.5 text-sm leading-5 text-muted-foreground">{description}</p> : null}
      </div>
      {action ? <div className="text-sm">{action}</div> : null}
    </div>
  );
}
