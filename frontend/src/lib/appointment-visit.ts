import type { Appointment } from '@/types/appointment';

export const consultationVisitTypes = {
  CLINIC_VISIT: 'In-clinic consultation',
  VIDEO_CONSULTATION: 'Video consultation',
  TREATMENT: 'Treatment',
  FOLLOW_UP: 'Follow-up',
} satisfies Record<Appointment['appointmentType'], string>;

export function visitTypeLabel({ appointmentType, resourceType }: Partial<Pick<Appointment, 'appointmentType' | 'resourceType'>>) {
  if (resourceType === 'TREATMENT_ROOM') return 'Treatment';
  return appointmentType ? consultationVisitTypes[appointmentType] : 'Consultation';
}
