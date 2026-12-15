'use client';

import { X } from 'lucide-react';
import { useEffect, useId, useRef, type ReactNode, type RefObject } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export function Dialog({ open, title, description, onClose, children, footer, className, initialFocusRef }: { open: boolean; title: string; description?: string; onClose: () => void; children: ReactNode; footer?: ReactNode; className?: string; initialFocusRef?: RefObject<HTMLElement | null> }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (!open) {
      if (dialog.open) dialog.close();
      return;
    }
    const opener = document.activeElement;
    if (!dialog.open) dialog.showModal();
    initialFocusRef?.current?.focus();
    return () => {
      if (dialog.open) dialog.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, [open, initialFocusRef]);

  return <dialog ref={ref} aria-labelledby={titleId} aria-describedby={description ? descriptionId : undefined} onCancel={(event) => {
    event.preventDefault();
    event.stopPropagation();
    onClose();
  }} className={cn('w-[min(92vw,560px)] max-h-[calc(100dvh-2rem)] overflow-hidden rounded-dialog border border-border bg-surface p-0 text-foreground shadow-popover backdrop:bg-deep/50', className)}>
    <div className="flex max-h-[calc(100dvh-2rem)] flex-col">
      <div className="flex items-start justify-between gap-4 border-b border-border px-5 py-4 sm:px-6">
        <div><h2 id={titleId} className="text-lg font-semibold tracking-tight">{title}</h2>{description ? <p id={descriptionId} className="mt-1 text-sm text-muted-foreground">{description}</p> : null}</div>
        <Button type="button" variant="ghost" className="size-10 shrink-0 p-0" aria-label="Close dialog" onClick={onClose}><X className="size-4" /></Button>
      </div>
      <div className="min-h-0 overflow-y-auto px-5 py-5 sm:px-6">{children}</div>
      {footer ? <div className="flex flex-wrap justify-end gap-2 border-t border-border px-5 py-4 sm:px-6">{footer}</div> : null}
    </div>
  </dialog>;
}
