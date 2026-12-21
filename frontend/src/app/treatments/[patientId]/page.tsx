import { TreatmentWorkspace } from '@/modules/patients/treatments-view';

export default async function PatientTreatmentsPage({ params, searchParams }: {
  params: Promise<{ patientId: string }>;
  searchParams: Promise<{ course?: string | string[]; start?: string | string[]; view?: string | string[] }>;
}) {
  const [{ patientId }, { course, start, view }] = await Promise.all([params, searchParams]);
  return <TreatmentWorkspace patientId={patientId} course={typeof course === 'string' ? course : undefined} startTreatment={start === '1'} history={view === 'history'} />;
}
