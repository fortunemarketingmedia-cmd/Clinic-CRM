'use client';

import { Printer } from 'lucide-react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { PDFDocumentLoadingTask } from 'pdfjs-dist';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { apiBlob } from '@/services/api';

function usePrescriptionPages(path: string, scale: number) {
  const [result, setResult] = useState<{ pages?: string[]; failed?: boolean }>({});

  useEffect(() => {
    const controller = new AbortController();
    let loadingTask: PDFDocumentLoadingTask | undefined;
    const destroy = () => {
      const task = loadingTask;
      loadingTask = undefined;
      if (task) void task.destroy().catch(() => undefined);
    };

    async function load() {
      const [pdfjs, blob] = await Promise.all([import('pdfjs-dist'), apiBlob(path, controller.signal)]);
      const data = new Uint8Array(await blob.arrayBuffer());
      if (controller.signal.aborted) return;
      pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
      loadingTask = pdfjs.getDocument({ data, useWasm: false });
      const pdf = await loadingTask.promise;
      const pages: string[] = [];
      for (let number = 1; number <= pdf.numPages && !controller.signal.aborted; number += 1) {
        const page = await pdf.getPage(number);
        const viewport = page.getViewport({ scale });
        const canvas = document.createElement('canvas');
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        await page.render({ canvas, viewport }).promise;
        pages.push(canvas.toDataURL('image/png'));
        canvas.width = 0;
        canvas.height = 0;
        page.cleanup();
      }
      if (!controller.signal.aborted) setResult({ pages });
    }

    void load().catch(() => {
      if (!controller.signal.aborted) setResult({ failed: true });
    }).finally(destroy);

    return () => {
      controller.abort();
      destroy();
    };
  }, [path, scale]);

  return result;
}

const printStyles = `
  @page { size: A4 portrait; margin: 0; }
  html, body { margin: 0 !important; padding: 0 !important; overflow: visible !important; background: white !important; }
  body > :not([data-prescription-print]) { display: none !important; }
  [data-prescription-print] { display: block !important; }
  [data-prescription-print] img { display: block; width: 595pt; height: 841pt; max-width: none; break-after: page; }
  [data-prescription-print] img:last-child { break-after: auto; }
`;

export function PrescriptionPreviewDialog({ title, previewPath, printPath, onClose, onPrint, printing, printFailed }: {
  title: string;
  previewPath: string;
  printPath: string;
  onClose: () => void;
  onPrint: () => void;
  printing: boolean;
  printFailed: boolean;
}) {
  const preview = usePrescriptionPages(previewPath, 1.6);
  const print = usePrescriptionPages(printPath, 2.5);

  return <>
    <Dialog open title={title} description="Preview with letterhead. Print uses preprinted A4 paper." onClose={onClose}
      className="w-[min(94vw,52rem)] print:hidden" footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          {printFailed ? <p role="alert" className="text-sm text-danger">Could not prepare the prescription for printing. Try again.</p> : null}
          <Button type="button" className="ml-auto" loading={printing} onClick={onPrint}>
            <Printer className="size-4" aria-hidden />Print on preprinted paper
          </Button>
        </div>
      }>
      {preview.failed ? <p role="alert" className="text-sm text-danger">Could not load the prescription preview. Close it and try again.</p> : null}
      {!preview.pages && !preview.failed ? <p role="status" className="py-6 text-center text-sm text-muted-foreground">Loading prescription preview…</p> : null}
      <div className="space-y-4">
        {preview.pages?.map((source, index) => (
          <img key={index} src={source} alt={`Prescription preview, page ${index + 1}`} className="mx-auto block h-auto w-full max-w-[42rem] border border-border" />
        ))}
      </div>
    </Dialog>
    {createPortal(<div data-prescription-print className="hidden" aria-hidden>
      <style media="print">{printStyles}</style>
      {print.pages?.map((source, index) => (
        <img key={index} src={source} alt="" />
      ))}
    </div>, document.body)}
  </>;
}
