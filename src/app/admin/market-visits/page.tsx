'use client';

import { useCallback, useEffect, useState } from 'react';
import { Toaster } from 'sonner';
import { FiPlus } from 'react-icons/fi';
import MarketVisitUpload from '@/components/admin/MarketVisitUpload';
import MarketVisitGallery from '@/components/admin/MarketVisitGallery';
import AdminHeader from '@/components/admin/AdminHeader';
import { Drawer, PageHeader, btn } from '@/components/ui/kit';

export default function MarketVisitsPage() {
  const [refreshKey, setRefreshKey] = useState(0);
  const [uploadOpen, setUploadOpen] = useState(false);

  // Home's "Log a visit" links here with ?new=1.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('new') === '1') {
      setUploadOpen(true);
      window.history.replaceState(null, '', window.location.pathname);
    }
  }, []);

  const closeUpload = useCallback(() => setUploadOpen(false), []);

  return (
    <div className="min-h-screen bg-slate-50">
      <AdminHeader />
      <main className="mx-auto max-w-[1600px] space-y-5 px-4 py-6 sm:px-8 sm:py-8">
        <PageHeader
          eyebrow="Field"
          title="Market Visits"
          description="Shelf photos from store visits. Location and date are read from the photo automatically."
          actions={
            <button type="button" onClick={() => setUploadOpen(true)} className={btn.primary}>
              <FiPlus className="h-4 w-4" />
              New visit
            </button>
          }
        />
        <MarketVisitGallery refreshKey={refreshKey} />
      </main>

      {/* Phone: thumb-reachable primary action above the bottom tab bar. */}
      <button
        type="button"
        onClick={() => setUploadOpen(true)}
        aria-label="New visit"
        className="fixed right-4 z-50 grid h-14 w-14 place-items-center rounded-full bg-slate-900 text-white shadow-xl active:scale-95 sm:hidden"
        style={{ bottom: 'calc(72px + env(safe-area-inset-bottom))' }}
      >
        <FiPlus className="h-6 w-6" />
      </button>

      <Drawer open={uploadOpen} onClose={closeUpload} title="New market visit" subtitle="Drop a shelf photo; GPS and date fill in automatically." width={480}>
        <MarketVisitUpload
          bare
          onUploaded={() => {
            setRefreshKey(k => k + 1);
            setUploadOpen(false);
          }}
        />
      </Drawer>
      <Toaster position="top-right" richColors closeButton />
    </div>
  );
}
