'use client';

import { useEffect, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { apiBlob } from '@/services/api';

export function PrescriptionPrintSettings() {
  const [x, setX] = useState('0'); const [y, setY] = useState('0');
  const [message, setMessage] = useState('');
  useEffect(() => { setX(localStorage.getItem('prescription-offset-x') ?? '0'); setY(localStorage.getItem('prescription-offset-y') ?? '0'); }, []);
  const valid = [x, y].every((value) => value.trim() !== '' && Number.isFinite(Number(value)) && Math.abs(Number(value)) <= 5);
  const testPrint = useMutation({ mutationFn: () => apiBlob(`/clinical/prescription-test-print?x=${encodeURIComponent(x)}&y=${encodeURIComponent(y)}`), onSuccess: (blob) => {
    const url = URL.createObjectURL(blob); const frame = document.createElement('iframe'); frame.style.display = 'none'; frame.src = url;
    frame.onload = () => { frame.contentWindow?.focus(); frame.contentWindow?.print(); window.setTimeout(() => { frame.remove(); URL.revokeObjectURL(url); }, 60_000); };
    document.body.appendChild(frame);
  } });
  return <Card className="space-y-4">
    <div><h2 className="text-lg font-semibold">Prescription Print Settings</h2><p className="text-sm text-muted-foreground">Alignment is saved on this device and applies to all prescription printing from this browser.</p></div>
    <div className="grid gap-4 sm:grid-cols-2"><label className="grid gap-1 text-sm font-semibold">Horizontal offset (mm)<Input type="number" min="-5" max="5" step="0.5" value={x} onChange={(e) => { setX(e.target.value); setMessage(''); }} /></label><label className="grid gap-1 text-sm font-semibold">Vertical offset (mm)<Input type="number" min="-5" max="5" step="0.5" value={y} onChange={(e) => { setY(e.target.value); setMessage(''); }} /></label></div>
    <p className="text-sm text-muted-foreground">Positive values move the text right or down. Use values from −5 to 5 mm. Load a pre-printed A4 sheet, choose A4 and actual size (100% scale), and disable fit to page. Test Print uses the values above without saving them.</p>
    {!valid ? <p role="alert" className="text-sm text-danger">Enter an offset from −5 to 5 mm in each field.</p> : null}
    {testPrint.isError ? <p role="alert" className="text-sm text-danger">{testPrint.error.message}</p> : null}{message ? <p role="status" className="text-sm text-success">{message}</p> : null}
    <div className="flex flex-wrap gap-2"><Button type="button" disabled={!valid} onClick={() => { localStorage.setItem('prescription-offset-x', x); localStorage.setItem('prescription-offset-y', y); setMessage('Settings saved on this device.'); }}>Save Settings</Button><Button type="button" variant="secondary" disabled={!valid || testPrint.isPending} onClick={() => testPrint.mutate()}>Test Print</Button><Button type="button" variant="secondary" onClick={() => { setX('0'); setY('0'); setMessage('Offsets reset. Save settings to apply.'); }}>Reset Alignment</Button></div>
  </Card>;
}
