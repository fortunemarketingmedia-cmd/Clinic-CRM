'use client';

import { cn } from '@/lib/utils';

export function SegmentedControl<T extends string>({ label, options, value, onChange, className }: { label: string; options: ReadonlyArray<{ label: string; value: T }>; value: T; onChange: (value: T) => void; className?: string }) {
  return <div role="group" aria-label={label} className={cn('inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-control border border-border bg-muted p-1', className)}>
    {options.map((option) => <button key={option.value} type="button" aria-pressed={value === option.value} onClick={() => onChange(option.value)} className={cn('min-h-8 whitespace-nowrap rounded-control px-3 text-xs font-semibold text-muted-foreground transition-colors hover:text-foreground', value === option.value && 'bg-surface text-foreground shadow-card')}>
      {option.label}
    </button>)}
  </div>;
}
