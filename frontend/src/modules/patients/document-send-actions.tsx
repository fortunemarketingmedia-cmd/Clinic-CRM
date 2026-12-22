'use client';

import { useMutation } from '@tanstack/react-query';
import { Mail, MessageCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { documentMessage, emailUrl, whatsappNumber, whatsappUrl } from '@/lib/document-message';
import { apiRequest } from '@/services/api';

type Channel = 'WHATSAPP' | 'EMAIL';

/** Opens WhatsApp or email with the message, a private PDF link and the patient's contact already filled in. */
export function DocumentSendActions({ sharePath, document: documentName, patient, buttonClassName }: {
  sharePath: string;
  document: string;
  patient: { fullName: string; mobile: string; email?: string | null };
  buttonClassName?: string;
}) {
  const send = useMutation({
    mutationFn: async (channel: Channel) => {
      if (channel === 'WHATSAPP' && whatsappNumber(patient.mobile).length < 11) throw new Error('Check the patient’s mobile number before sending on WhatsApp.');
      const phone = window.matchMedia('(pointer: coarse)').matches;
      const mailApp = channel === 'EMAIL' && phone;
      // The tab must open during the click, or the browser blocks it as a pop-up.
      const tab = mailApp ? null : window.open('', '_blank');
      if (!mailApp && !tab) throw new Error('Your browser blocked the new tab. Allow pop-ups for this site and try again.');
      try {
        if (tab) {
          tab.opener = null;
          tab.document.title = channel === 'WHATSAPP' ? 'Opening WhatsApp…' : 'Opening email…';
        }
        const { data } = await apiRequest<{ data: { url: string; expiresAt: string; clinicName: string } }>(sharePath, { method: 'POST', body: JSON.stringify({ channel }) });
        const text = documentMessage({ patientName: patient.fullName, document: documentName, ...data });
        const target = channel === 'WHATSAPP'
          ? whatsappUrl(patient.mobile, text, phone)
          : emailUrl(patient.email ?? '', `Your ${documentName} from ${data.clinicName}`, text, phone);
        (tab ?? window).location.href = target;
      } catch (error) {
        tab?.close();
        throw error;
      }
    },
  });

  return <>
    <Button type="button" variant="secondary" className={buttonClassName} disabled={send.isPending} loading={send.isPending && send.variables === 'WHATSAPP'} onClick={() => send.mutate('WHATSAPP')}>
      <MessageCircle className="size-4 text-success" aria-hidden />Send via WhatsApp
    </Button>
    <Button type="button" variant="secondary" className={buttonClassName} disabled={send.isPending} loading={send.isPending && send.variables === 'EMAIL'} onClick={() => send.mutate('EMAIL')}>
      <Mail className="size-4 text-primary" aria-hidden />Send via email
    </Button>
    {send.isError ? <p role="alert" className="w-full text-sm text-danger">{send.error.message}</p> : null}
  </>;
}
