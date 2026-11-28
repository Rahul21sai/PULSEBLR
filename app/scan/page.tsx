import { Suspense } from 'react';
import { canonicalOrigin } from '@/lib/canonical-origin';
import ScanScreen from './ScanScreen';

export const dynamic = 'force-dynamic';

export default function ScanPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-black" />}>
      <ScanScreen trustedOrigin={canonicalOrigin()} />
    </Suspense>
  );
}
