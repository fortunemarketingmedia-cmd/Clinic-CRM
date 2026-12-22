/** WhatsApp needs the country code; clinic numbers are Indian unless one is already present. */
export function whatsappNumber(mobile: string) {
  const digits = mobile.replace(/\D/g, '').replace(/^0+/, '');
  return digits.length === 10 ? `91${digits}` : digits;
}

type DocumentMessage = { patientName: string; document: string; clinicName: string; url: string; expiresAt: string };

export function documentMessage({ patientName, document, clinicName, url, expiresAt }: DocumentMessage) {
  const validTill = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'Asia/Kolkata' }).format(new Date(expiresAt));
  return `Hello ${patientName},\n\nHere is your ${document} from ${clinicName}:\n${url}\n\nPlease download it before ${validTill}, when this private link stops working.\n\nThank you,\n${clinicName}`;
}

/** Phones open the installed app; computers go straight to WhatsApp Web. */
export function whatsappUrl(mobile: string, text: string, phone: boolean) {
  const number = whatsappNumber(mobile);
  return phone
    ? `https://wa.me/${number}?text=${encodeURIComponent(text)}`
    : `https://web.whatsapp.com/send?phone=${number}&text=${encodeURIComponent(text)}`;
}

/** Phones open the installed mail app; computers open a ready-to-send Gmail message in the browser. */
export function emailUrl(email: string, subject: string, body: string, phone: boolean) {
  return phone
    ? `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
    : `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(email)}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
