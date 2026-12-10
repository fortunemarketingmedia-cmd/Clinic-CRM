import { cn } from '@/lib/utils';

/** The source artwork is wide and has generous white margins. These windows keep its artwork in view. */
export function BrandMark({ className, compact = false }: { className?: string; compact?: boolean }) {
  return (
    <span aria-hidden className={cn('relative block shrink-0 overflow-hidden', compact ? 'size-10' : 'h-[54px] w-[160px]', className)}>
      <img
        src="/revive-logo.png"
        alt=""
        className={cn('pointer-events-none absolute max-w-none mix-blend-multiply', compact ? '-left-[11px] -top-[13px] h-[63px] w-[126px]' : '-left-[22px] -top-[24px] h-[102px] w-[204px]')}
      />
    </span>
  );
}
