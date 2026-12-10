import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export function FormField({ label, hint, error, required, className, children }: { label: string; hint?: string; error?: string; required?: boolean; className?: string; children: ReactNode }) {
  return <label className={cn('grid min-w-0 gap-1.5 text-sm', className)}>
    <span className="font-medium text-foreground">{label}{required ? <span className="ml-1 text-danger" aria-hidden="true">*</span> : null}</span>
    {children}
    {hint && !error ? <span className="text-xs leading-5 text-muted-foreground">{hint}</span> : null}
    {error ? <span role="alert" className="text-xs leading-5 text-danger">{error}</span> : null}
  </label>;
}
