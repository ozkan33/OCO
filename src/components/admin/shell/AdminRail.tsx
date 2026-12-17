'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { FiMoreHorizontal } from 'react-icons/fi';
import { LogoMark } from '@/components/layout/Logo';
import { NAV_BY_ROLE, isSectionActive, type NavSection } from './nav';

function Flyout({ section, pathname, onClose }: { section: NavSection; pathname: string; onClose: () => void }) {
  return (
    <div role="menu" aria-label={section.label} className="absolute left-full top-0 ml-2 w-64 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl">
      <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400">{section.label}</p>
      {section.items!.map(item => {
        const active = pathname.startsWith(item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            role="menuitem"
            onClick={onClose}
            className={`block rounded-xl px-3 py-2 transition-colors ${active ? 'bg-blue-50' : 'hover:bg-slate-50'}`}
            {...(active ? { 'aria-current': 'page' as const } : {})}
          >
            <span className={`block text-sm font-medium ${active ? 'text-blue-700' : 'text-slate-800'}`}>{item.label}</span>
            {item.description && <span className="mt-0.5 block text-xs text-slate-500">{item.description}</span>}
          </Link>
        );
      })}
    </div>
  );
}

function RailButtonInner({ section, active }: { section: NavSection; active: boolean }) {
  const Icon = section.icon;
  return (
    <>
      <span className={`grid h-9 w-11 place-items-center rounded-xl transition-colors ${active ? 'bg-blue-50 text-blue-600' : 'text-slate-500 group-hover:bg-slate-100 group-hover:text-slate-800'}`}>
        <Icon className="h-[18px] w-[18px]" />
      </span>
      <span className={`text-[10.5px] font-medium leading-none ${active ? 'text-blue-700' : 'text-slate-500 group-hover:text-slate-800'}`}>{section.label}</span>
    </>
  );
}

export default function AdminRail({ role, pathname }: { role: string | null; pathname: string }) {
  const sections = role ? NAV_BY_ROLE[role] ?? [] : [];
  const [open, setOpen] = useState<string | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const railRef = useRef<HTMLElement>(null);

  useEffect(() => { setOpen(null); setMoreOpen(false); }, [pathname]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => { if (!railRef.current?.contains(e.target as Node)) setOpen(null); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(null); };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  // Phones can't use the scorecard grid (the dashboard bounces them), so it's
  // left out of the bottom bar; grouped pages collapse into a "More" sheet.
  const phoneTabs = sections.filter(s => s.href && s.href !== '/admin/dashboard').slice(0, 4);
  const phoneMore = sections.flatMap(s => s.items ?? []).concat(
    sections.filter(s => s.href && s.href !== '/admin/dashboard').slice(4).map(s => ({ href: s.href!, label: s.label })),
  );

  return (
    <>
      <nav
        ref={railRef}
        aria-label="Main"
        className="fixed inset-y-0 left-0 z-[60] hidden w-[76px] flex-col items-center border-r border-slate-200/80 bg-white sm:flex"
        style={{ paddingTop: 'env(safe-area-inset-top)' }}
      >
        <Link href="/" aria-label="3Brothers Marketing home" className="mt-3 mb-4 grid h-11 w-11 place-items-center rounded-xl hover:bg-slate-50">
          <LogoMark size={30} />
        </Link>
        <div className="flex w-full flex-1 flex-col items-center gap-1.5">
          {sections.map(section => {
            const active = isSectionActive(section, pathname) || open === section.key;
            if (section.href) {
              return (
                <Link
                  key={section.key}
                  href={section.href}
                  prefetch
                  className="group flex w-full flex-col items-center gap-1 py-1"
                  {...(active ? { 'aria-current': 'page' as const } : {})}
                >
                  <RailButtonInner section={section} active={active} />
                </Link>
              );
            }
            return (
              <div key={section.key} className="relative w-full">
                <button
                  type="button"
                  onClick={() => setOpen(open === section.key ? null : section.key)}
                  aria-haspopup="menu"
                  aria-expanded={open === section.key}
                  className="group flex w-full flex-col items-center gap-1 py-1"
                >
                  <RailButtonInner section={section} active={active} />
                </button>
                {open === section.key && <Flyout section={section} pathname={pathname} onClose={() => setOpen(null)} />}
              </div>
            );
          })}
        </div>
      </nav>

      {phoneTabs.length > 1 && (
        <nav
          aria-label="Main"
          className="fixed inset-x-0 bottom-0 z-[60] border-t border-slate-200 bg-white/95 backdrop-blur-md sm:hidden"
          style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
        >
          <div className="flex items-stretch justify-around">
            {phoneTabs.map(section => {
              const active = isSectionActive(section, pathname);
              const Icon = section.icon;
              return (
                <Link key={section.key} href={section.href!} className="flex min-h-[56px] flex-1 flex-col items-center justify-center gap-1">
                  <Icon className={`h-5 w-5 ${active ? 'text-blue-600' : 'text-slate-400'}`} />
                  <span className={`text-[10.5px] font-medium ${active ? 'text-blue-700' : 'text-slate-500'}`}>{section.label}</span>
                </Link>
              );
            })}
            {phoneMore.length > 0 && (
              <button type="button" onClick={() => setMoreOpen(true)} className="flex min-h-[56px] flex-1 flex-col items-center justify-center gap-1">
                <FiMoreHorizontal className="h-5 w-5 text-slate-400" />
                <span className="text-[10.5px] font-medium text-slate-500">More</span>
              </button>
            )}
          </div>
        </nav>
      )}

      {moreOpen && (
        <div className="fixed inset-0 z-[70] sm:hidden" onClick={() => setMoreOpen(false)}>
          <div className="absolute inset-0 bg-slate-900/30" />
          <div
            className="absolute inset-x-0 bottom-0 rounded-t-3xl bg-white p-3 shadow-2xl"
            style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 12px)' }}
            onClick={e => e.stopPropagation()}
          >
            <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-slate-200" />
            {phoneMore.map(item => (
              <Link key={item.href} href={item.href} className="flex min-h-[48px] items-center rounded-xl px-4 text-[15px] font-medium text-slate-800 active:bg-slate-50">
                {item.label}
              </Link>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
