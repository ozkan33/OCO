import type { ReactNode } from 'react';
import { Toaster } from 'sonner';
import AdminInstallBanner from '@/components/pwa/AdminInstallBanner';

/**
 * Admin layout wrapper. Hosts the PWA install banner and reserves room for
 * the shell's fixed left rail (tablet+) and bottom tab bar (phones), which
 * AdminHeader renders on every admin page.
 *
 * Server component. Keep it that way unless a future phase requires
 * client-side state at the layout level.
 */
export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <Toaster position="top-right" richColors closeButton />
      <AdminInstallBanner />
      <div className="pb-[calc(56px+env(safe-area-inset-bottom))] sm:pb-0 sm:pl-[76px]">{children}</div>
    </>
  );
}
