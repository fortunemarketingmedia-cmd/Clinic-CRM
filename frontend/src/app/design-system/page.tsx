import { notFound } from 'next/navigation';
import { DesignSystemPreview } from '@/modules/design-system/design-system-preview';

export const metadata = { title: 'Design system preview · REVIVE CRM', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

export default function DesignSystemPage() {
  if (process.env.NODE_ENV !== 'development') notFound();
  return <DesignSystemPreview />;
}
