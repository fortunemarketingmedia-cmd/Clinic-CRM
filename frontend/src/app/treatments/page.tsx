import { TreatmentsView } from '@/modules/patients/treatments-view';

export default async function TreatmentsPage({ searchParams }: {
  searchParams: Promise<{ view?: string | string[] }>;
}) {
  const { view } = await searchParams;
  return <TreatmentsView view={view === 'catalogue' || view === 'history' ? view : 'ongoing'} />;
}
