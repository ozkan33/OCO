'use client';

import { useEffect, useState, useRef, useCallback, useMemo, Fragment } from 'react';
import dynamic from 'next/dynamic';
import Image from 'next/image';
import Link from 'next/link';
import { toast, Toaster } from 'sonner';
import PortalNotificationBell from '@/components/portal/PortalNotificationBell';
import PortalInstallBanner from '@/components/pwa/PortalInstallBanner';
import { LogoMark } from '@/components/layout/Logo';
import PhotoLightbox from '@/components/admin/PhotoLightbox';
import MasterScorecard from '@/components/admin/MasterScorecard';
import ConfirmDialog from '@/components/portal/ConfirmDialog';
import WeeklySummaryCard from '@/components/portal/WeeklySummaryCard';
import { Capability, Role, hasCapability, isRole } from '../../../lib/rbac';
import { isStandalone } from '@/lib/pwa/deviceDetection';
import PortalCommentDrawer from './PortalCommentDrawer';
import BrandAvatar from '@/components/admin/BrandAvatar';
import { Drawer, FilterChip, KpiTile, Segmented } from '@/components/ui/kit';
import { FiHome, FiGrid, FiBarChart2, FiCamera, FiArrowRight, FiMapPin, FiMessageSquare, FiDownload, FiEdit2, FiTrash2, FiExternalLink } from 'react-icons/fi';

type PortalTab = 'home' | 'overview' | 'scorecard' | 'visits';

function relTime(dateStr: string): string {
  const mins = Math.floor((Date.now() - new Date(dateStr).getTime()) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(dateStr).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function cleanVisitComment(text: string): string {
  return text.replace(/^\[Market Visit[^\]]*\]\s*/, '');
}

// visit_date is a calendar date (YYYY-MM-DD); read and print it in UTC so
// US time zones don't shift it to the previous day.
function visitDay(dateStr: string): Date {
  return new Date(/^\d{4}-\d{2}-\d{2}$/.test(dateStr) ? `${dateStr}T00:00:00Z` : dateStr);
}

function formatVisitDay(dateStr: string, opts: Intl.DateTimeFormatOptions): string {
  return visitDay(dateStr).toLocaleDateString(undefined, { ...opts, timeZone: 'UTC' });
}

function weekLabel(dateStr: string): string {
  const d = visitDay(dateStr);
  if (Number.isNaN(d.getTime())) return 'Undated';
  const start = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - d.getUTCDay());
  const now = new Date();
  const thisWeek = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate() - now.getDay());
  const diffWeeks = Math.round((thisWeek - start) / (7 * 24 * 60 * 60 * 1000));
  if (diffWeeks === 0) return 'This week';
  if (diffWeeks === 1) return 'Last week';
  const s = new Date(start);
  return `Week of ${s.toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC', year: s.getUTCFullYear() === now.getFullYear() ? undefined : 'numeric' })}`;
}

function initialsOf(name: string): string {
  return name.trim().split(/\s+/).slice(0, 2).map(w => w.charAt(0).toUpperCase()).join('') || '?';
}

// Lazy-load the upload form — only roles with MARKET_VISITS_CREATE ever open
// it, and the form pulls EXIF + geolocation helpers that aren't worth shipping
// to read-only brand users on first paint.
const MarketVisitUpload = dynamic(() => import('@/components/admin/MarketVisitUpload'), { ssr: false });

interface Product { name: string; status: string; }
interface RetailerInfo { priority: string; buyer: string; storeCount: number; hqLocation: string; contact: string; }
interface Comment { id?: string; text: string; author: string; date: string; isOwn?: boolean; }
interface Retailer { rowId: string; retailerName: string; products: Product[]; retailerInfo: RetailerInfo; comments?: Comment[]; notes?: string; }
interface Scorecard { id: string; scorecardName: string; retailers: Retailer[]; }
interface Summary { totalRetailers: number; authorized: number; inProcess: number; buyerPassed: number; presented: number; other: number; otherBreakdown?: Record<string, number>; }
interface VisitAuthor { id: string; name: string; roleLabel: string | null; role: string | null; }
interface MarketVisit {
  id: string;
  photo_url: string;
  visit_date: string;
  store_name: string;
  address: string;
  note: string;
  brands?: string[];
  comments?: Comment[];
  author?: VisitAuthor;
  isOwn?: boolean;
  canEdit?: boolean;
}
interface DashboardData { brand: string; contactName: string; scorecards: Scorecard[]; summary: Summary; }
interface WeeklySummaryPayload { weekOf: string; markdown: string; stats: { visitCount?: number; storeCount?: number; statusChangeCount?: number; scorecardNoteCount?: number }; generatedAt: string; }

const statusStyles: Record<string, { bg: string; color: string; dot: string }> = {
  'Authorized':       { bg: '#e6f4ea', color: '#14532d', dot: '#16a34a' },
  'In Process':       { bg: '#e0e7ff', color: '#1e3a8a', dot: '#3b82f6' },
  'Buyer Passed':     { bg: '#fee2e2', color: '#991b1b', dot: '#ef4444' },
  'Presented':        { bg: '#ede9fe', color: '#6d28d9', dot: '#8b5cf6' },
  'Discontinued':     { bg: '#f3f4f6', color: '#374151', dot: '#6b7280' },
  'Meeting Secured':  { bg: '#fff7ed', color: '#b45309', dot: '#f59e0b' },
  'On Hold':          { bg: '#fdf2f8', color: '#be185d', dot: '#ec4899' },
  'Category Review':  { bg: '#f0fdfa', color: '#0f766e', dot: '#14b8a6' },
  'Open Review':      { bg: '#e0f2fe', color: '#0369a1', dot: '#0ea5e9' },
  'In/Out':           { bg: '#fef9c3', color: '#92400e', dot: '#eab308' },
};

function StatusBadge({ status }: { status: string }) {
  if (!status) return <span className="text-slate-300 text-xs">—</span>;
  const s = statusStyles[status] || { bg: '#f3f4f6', color: '#374151', dot: '#6b7280' };
  return (
    <span
      className="inline-flex items-center gap-1 sm:gap-1.5 px-1.5 sm:px-2.5 py-0.5 sm:py-1 rounded-full text-[10px] sm:text-xs font-medium whitespace-nowrap"
      style={{ background: s.bg, color: s.color }}
      title={status}
    >
      <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: s.dot }} />
      {status}
    </span>
  );
}

export default function PortalDashboard() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [visits, setVisits] = useState<MarketVisit[]>([]);
  const [weeklySummary, setWeeklySummary] = useState<WeeklySummaryPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [signedOut, setSignedOut] = useState(false);
  const [role, setRole] = useState<Role | null>(null);
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [editingVisit, setEditingVisit] = useState<MarketVisit | null>(null);
  const [editVisitForm, setEditVisitForm] = useState<{ store_name: string; address: string; visit_date: string; note: string } | null>(null);
  const [savingVisit, setSavingVisit] = useState(false);
  const canSeeScorecard = hasCapability(role, Capability.SCORECARD_READ);
  const canSeeMaster = hasCapability(role, Capability.MASTER_SCORECARD_READ);
  const canSeeVisits = hasCapability(role, Capability.MARKET_VISITS_READ);
  const canCreateVisits = hasCapability(role, Capability.MARKET_VISITS_CREATE);
  const [activeTab, setActiveTab] = useState<PortalTab>('home');
  const [lightbox, setLightbox] = useState<{ src: string; alt: string } | null>(null);
  const [savingCommentEdit, setSavingCommentEdit] = useState(false);
  const [savingVisitCommentEdit, setSavingVisitCommentEdit] = useState(false);
  const [editingComment, setEditingComment] = useState<{ id: string; scorecardId: string; rowId: string } | null>(null);
  const [editText, setEditText] = useState('');
  const [photoCommentText, setPhotoCommentText] = useState<Record<string, string>>({});
  const [submittingPhotoComment, setSubmittingPhotoComment] = useState<string | null>(null);
  const [editingVisitCommentId, setEditingVisitCommentId] = useState<string | null>(null);
  const [editVisitText, setEditVisitText] = useState('');
  const [confirmState, setConfirmState] = useState<{
    title: string;
    description?: string;
    confirmLabel?: string;
    onConfirm: () => void | Promise<void>;
  } | null>(null);
  const [highlight, setHighlight] = useState<
    | { kind: 'row'; scorecardId: string; rowId: string }
    | { kind: 'visit'; visitId: string }
    | null
  >(null);
  const [visitsQuery, setVisitsQuery] = useState('');
  const [visitsRange, setVisitsRange] = useState<'all' | '30' | '90'>('all');
  const [selectedVisitId, setSelectedVisitId] = useState<string | null>(null);
  const [chainSearch, setChainSearch] = useState('');
  const [activityFilter, setActivityFilter] = useState<'all' | '7d' | '30d' | 'unread'>('all');
  const [sortMode, setSortMode] = useState<'default' | 'recent'>('default');
  const [statusFilter, setStatusFilter] = useState<string | null>(null);
  // Notification state is lifted from PortalNotificationBell so the row-level
  // "Unread" filter can share a single DB-backed source of truth. This fixes a
  // bug where clearing the bell did not clear row badges, and where the badges
  // reappeared after logout because localStorage alone is evicted by iOS
  // Safari ITP after 7 days of inactivity.
  interface PortalNotification {
    id: string;
    actor_name: string;
    action_type: string;
    scorecard_id: string;
    scorecard_name: string;
    row_id: string;
    row_name: string;
    store_name?: string | null;
    message: string;
    is_read: boolean;
    created_at: string;
  }
  const [notifications, setNotifications] = useState<PortalNotification[]>([]);
  const [notificationsUnreadCount, setNotificationsUnreadCount] = useState(0);
  // Badge-level pulse cue when the drawer opens — keyed by
  // `${scorecardId}:${rowId}` and cleared after ~250ms. Purely decorative.
  const [badgePulse, setBadgePulse] = useState<string | null>(null);
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Portal comment drawer (Option C) — the inline preview strip on each row
  // stays, but the full-thread reading/composing surface lives in a right-side
  // drawer on desktop / bottom sheet on mobile. `openDrawerFor` tracks which
  // row is currently open; the other fields customize default filter & focus.
  type DrawerTypeFilter = 'all' | 'market' | 'note';
  type DrawerView = 'store' | 'all';
  const [openDrawerFor, setOpenDrawerFor] = useState<{
    scorecardId: string;
    rowId: string;
    typeFilter?: DrawerTypeFilter;
    view?: DrawerView;
    focusComposer?: boolean;
  } | null>(null);
  // If a notification arrives while the drawer is closed we keep the NEW dot
  // on the badge; if the drawer IS open for that row we scroll/highlight
  // inside the drawer using this id.
  const [drawerHighlightId, setDrawerHighlightId] = useState<string | null>(null);

  // Fetch portal notifications. Lifted out of PortalNotificationBell so the
  // row-level "Unread" filter and the bell stay in sync from the same source.
  const fetchNotifications = useCallback(async () => {
    try {
      const res = await fetch('/api/portal/notifications', { credentials: 'include' });
      if (!res.ok) return;
      const payload = await res.json();
      setNotifications(payload.notifications || []);
      setNotificationsUnreadCount(payload.unreadCount ?? 0);
    } catch {
      // silent — polling will retry
    }
  }, []);

  // Poll notifications the same cadence the bell used to, plus a visibility
  // refresh so coming back to the tab reflects fresh state immediately.
  useEffect(() => {
    fetchNotifications();
    const iv = setInterval(fetchNotifications, 15000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') fetchNotifications();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(iv);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [fetchNotifications]);

  // Set of `${scorecardId}:${rowId}` pairs with at least one unread DB
  // notification for the current user. Authoritative across devices.
  const unreadRowKeys = useMemo(() => {
    const set = new Set<string>();
    for (const n of notifications) {
      if (!n.is_read && n.scorecard_id && n.row_id) {
        set.add(`${n.scorecard_id}:${String(n.row_id)}`);
      }
    }
    return set;
  }, [notifications]);

  // Mark all unread notifications for a row as read. Called whenever the user
  // opens a thread, reveals a discussion section, or deep-links via a
  // notification. DB is authoritative (cross-device, survives storage clears);
  // the optimistic state update keeps the bell badge accurate until the next poll.
  const markRowSeen = useCallback((scorecardId: string, rowId: string) => {
    const clearedCount = notifications.reduce(
      (acc, n) =>
        acc + (!n.is_read && n.scorecard_id === scorecardId && String(n.row_id) === String(rowId) ? 1 : 0),
      0,
    );
    if (clearedCount > 0) {
      setNotifications(prev =>
        prev.map(n =>
          !n.is_read && n.scorecard_id === scorecardId && String(n.row_id) === String(rowId)
            ? { ...n, is_read: true }
            : n,
        ),
      );
      setNotificationsUnreadCount(c => Math.max(0, c - clearedCount));
    }
    fetch('/api/portal/notifications', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ scorecardId, rowId }),
    }).catch(() => { /* silent — next poll will reconcile */ });
  }, [notifications]);

  // Bell actions (mark one, mark all) need to update the shared notifications
  // state so the row badges and the bell stay consistent.
  const markNotificationIds = useCallback(async (ids: string[]) => {
    if (ids.length === 0) return;
    setNotifications(prev => prev.map(n => (ids.includes(n.id) ? { ...n, is_read: true } : n)));
    setNotificationsUnreadCount(prev => Math.max(0, prev - ids.length));
    try {
      await fetch('/api/portal/notifications', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ ids }),
      });
    } catch { /* silent */ }
  }, []);

  const markAllNotificationsRead = useCallback(async () => {
    setNotifications(prev => prev.map(n => ({ ...n, is_read: true })));
    setNotificationsUnreadCount(0);
    try {
      await fetch('/api/portal/notifications', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ markAllRead: true }),
      });
    } catch { /* silent */ }
  }, []);

  // When a notification deep-links to a row, clear unread and open the drawer.
  // The drawer (PortalCommentDrawer) now owns all thread reading/compose UX.
  useEffect(() => {
    if (highlight?.kind === 'visit') {
      setSelectedVisitId(highlight.visitId);
      return;
    }
    if (highlight?.kind !== 'row') return;
    markRowSeen(highlight.scorecardId, highlight.rowId);
    setOpenDrawerFor({
      scorecardId: highlight.scorecardId,
      rowId: highlight.rowId,
      typeFilter: 'all',
    });
  }, [highlight, markRowSeen]);

  const refreshData = useCallback(async (effectiveRole: Role | null) => {
    const canScore = hasCapability(effectiveRole, Capability.SCORECARD_READ);
    const canVisit = hasCapability(effectiveRole, Capability.MARKET_VISITS_READ);
    const [dashData, visitData, summaryData] = await Promise.all([
      canScore ? fetch('/api/portal/dashboard', { credentials: 'include' }).then(r => r.ok ? r.json() : null) : Promise.resolve(null),
      canVisit ? fetch('/api/portal/market-visits', { credentials: 'include' }).then(r => r.ok ? r.json() : []) : Promise.resolve([]),
      canScore ? fetch('/api/portal/weekly-summary', { credentials: 'include' }).then(r => r.ok ? r.json() : null) : Promise.resolve(null),
    ]);
    if (dashData) setData(dashData);
    const freshVisits = Array.isArray(visitData) ? visitData : [];
    setVisits(freshVisits);
    setWeeklySummary(summaryData?.summary || null);
    return { dashData, visits: freshVisits };
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const meRes = await fetch('/api/auth/me', { credentials: 'include' });
        const meData = meRes.ok ? await meRes.json() : null;
        const resolvedRole: Role | null = isRole(meData?.user?.role) ? meData.user.role : null;
        if (cancelled) return;
        setRole(resolvedRole);
        // Default tab: first one the role can see. Product Status (overview)
        // and Master Scorecard both require SCORECARD_READ, so a FIELD_SALES_REP
        // lands directly on the Market Visits tab.
        if (!hasCapability(resolvedRole, Capability.SCORECARD_READ)) {
          setActiveTab('visits');
        }
        await refreshData(resolvedRole);
      } catch { /* ignore */ }
      finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [refreshData]);

  // Latest comment timestamp on a row (any author). Returns 0 if none.
  const latestActivityTs = useCallback((comments?: Comment[]) => {
    if (!comments || comments.length === 0) return 0;
    let max = 0;
    for (const c of comments) {
      const t = new Date(c.date).getTime();
      if (!Number.isNaN(t) && t > max) max = t;
    }
    return max;
  }, []);

  // DB notifications are the single source of truth: admin comments create an
  // `is_read=false` row scoped to the brand user; drawer-open and bell
  // "Mark all read" flip them to true. No local fallback — a localStorage
  // last-seen map defaulted to 0, which made every row with any comment
  // permanently "unread" across sessions and devices.
  const isRowUnread = useCallback((scorecardId: string, rowId: string) => {
    return unreadRowKeys.has(`${scorecardId}:${String(rowId)}`);
  }, [unreadRowKeys]);

  const handleEditComment = async (commentId: string, scorecardId: string, rowId: string) => {
    if (savingCommentEdit) return;
    if (!editText.trim()) return;
    setSavingCommentEdit(true);
    try {
      const res = await fetch('/api/portal/comments', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ id: commentId, text: editText.trim() }),
      });
      if (!res.ok) throw new Error();
      setData(prev => {
        if (!prev) return prev;
        return {
          ...prev,
          scorecards: prev.scorecards.map(sc => {
            if (sc.id !== scorecardId) return sc;
            return { ...sc, retailers: sc.retailers.map(r => {
              if (r.rowId !== rowId) return r;
              return { ...r, comments: r.comments?.map(c => c.id === commentId ? { ...c, text: editText.trim() } : c) };
            })};
          }),
        };
      });
      setEditingComment(null);
      setEditText('');
    } catch { /* silent */ } finally {
      setSavingCommentEdit(false);
    }
  };

  const handleDeleteComment = (commentId: string, scorecardId: string, rowId: string) => {
    setConfirmState({
      title: 'Delete note?',
      description: 'This note will be permanently removed. This action cannot be undone.',
      confirmLabel: 'Delete',
      onConfirm: async () => {
        try {
          const res = await fetch(`/api/portal/comments?id=${commentId}`, {
            method: 'DELETE',
            credentials: 'include',
          });
          if (!res.ok) throw new Error();
          setData(prev => {
            if (!prev) return prev;
            return {
              ...prev,
              scorecards: prev.scorecards.map(sc => {
                if (sc.id !== scorecardId) return sc;
                return { ...sc, retailers: sc.retailers.map(r => {
                  if (r.rowId !== rowId) return r;
                  return { ...r, comments: r.comments?.filter(c => c.id !== commentId) };
                })};
              }),
            };
          });
        } catch { /* silent */ }
        setConfirmState(null);
      },
    });
  };

  // ─── Drawer helpers ────────────────────────────────────────────────────
  // Parent-side state patch for a created/updated/deleted comment so the
  // preview strip and badge counts stay in sync without a full refetch.
  const patchRowComments = useCallback((
    scorecardId: string,
    rowId: string,
    mutate: (prev: Comment[]) => Comment[],
  ) => {
    setData(prev => {
      if (!prev) return prev;
      return {
        ...prev,
        scorecards: prev.scorecards.map(sc => {
          if (sc.id !== scorecardId) return sc;
          return {
            ...sc,
            retailers: sc.retailers.map(r => {
              if (r.rowId !== rowId) return r;
              return { ...r, comments: mutate(r.comments || []) };
            }),
          };
        }),
      };
    });
  }, []);

  const handleDrawerCommentCreated = useCallback((c: Comment) => {
    if (!openDrawerFor) return;
    const { scorecardId, rowId } = openDrawerFor;
    patchRowComments(scorecardId, rowId, prev => [...prev, c]);
  }, [openDrawerFor, patchRowComments]);

  const handleDrawerCommentUpdated = useCallback((c: Comment) => {
    if (!openDrawerFor || !c.id) return;
    const { scorecardId, rowId } = openDrawerFor;
    patchRowComments(scorecardId, rowId, prev =>
      prev.map(x => (x.id === c.id ? { ...x, text: c.text } : x))
    );
  }, [openDrawerFor, patchRowComments]);

  const handleDrawerCommentDeleted = useCallback((id: string) => {
    if (!openDrawerFor) return;
    const { scorecardId, rowId } = openDrawerFor;
    patchRowComments(scorecardId, rowId, prev => prev.filter(x => x.id !== id));
  }, [openDrawerFor, patchRowComments]);

  const handleAddPhotoComment = async (visitId: string, storeName: string) => {
    const text = photoCommentText[visitId]?.trim();
    if (!text || submittingPhotoComment) return;
    setSubmittingPhotoComment(visitId);
    try {
      const scorecardId = data?.scorecards?.[0]?.id;
      if (!scorecardId) {
        toast.error('No scorecard available for comments');
        return;
      }
      const res = await fetch('/api/portal/comments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ scorecard_id: scorecardId, row_id: storeName, text, store_name: storeName }),
      });
      if (!res.ok) throw new Error('Failed to add comment');
      const newComment = await res.json();
      // Optimistically append to the visit's comment thread
      setVisits(prev => prev.map(v => {
        if (v.id !== visitId) return v;
        return {
          ...v,
          comments: [
            ...(v.comments || []),
            {
              id: newComment.id,
              text: newComment.text || text,
              author: newComment.author || 'You',
              date: newComment.created_at || new Date().toISOString(),
              isOwn: true,
            },
          ],
        };
      }));
      setPhotoCommentText(prev => ({ ...prev, [visitId]: '' }));
      toast.success('Comment sent');
    } catch {
      toast.error('Could not send comment. Please try again.');
    } finally {
      setSubmittingPhotoComment(null);
    }
  };

  const handleEditVisitComment = async (commentId: string, visitId: string) => {
    if (savingVisitCommentEdit) return;
    const trimmed = editVisitText.trim();
    if (!trimmed) return;
    setSavingVisitCommentEdit(true);
    try {
      const res = await fetch('/api/portal/comments', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ id: commentId, text: trimmed }),
      });
      if (!res.ok) throw new Error();
      setVisits(prev => prev.map(v => {
        if (v.id !== visitId) return v;
        return { ...v, comments: v.comments?.map(c => c.id === commentId ? { ...c, text: trimmed } : c) };
      }));
      setEditingVisitCommentId(null);
      setEditVisitText('');
      toast.success('Comment updated');
    } catch {
      toast.error('Could not update comment.');
    } finally {
      setSavingVisitCommentEdit(false);
    }
  };

  const handleDeleteVisitComment = (commentId: string, visitId: string) => {
    setConfirmState({
      title: 'Delete comment?',
      description: 'This comment will be permanently removed. This action cannot be undone.',
      confirmLabel: 'Delete',
      onConfirm: async () => {
        try {
          const res = await fetch(`/api/portal/comments?id=${commentId}`, {
            method: 'DELETE',
            credentials: 'include',
          });
          if (!res.ok) throw new Error();
          setVisits(prev => prev.map(v => {
            if (v.id !== visitId) return v;
            return { ...v, comments: v.comments?.filter(c => c.id !== commentId) };
          }));
          toast.success('Comment deleted');
        } catch {
          toast.error('Could not delete comment.');
        }
        setConfirmState(null);
      },
    });
  };

  const handleNotificationClick = async ({
    scorecardId,
    rowId,
    storeName,
    actionType,
  }: {
    scorecardId: string;
    rowId: string;
    storeName?: string | null;
    actionType: string;
  }) => {
    if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);

    // Refresh so the newly-added comment is in local state before we scroll to it.
    // Without this, the row's comments thread may not yet be rendered (initial
    // fetch happened at mount, possibly before the admin wrote the note).
    const fresh = await refreshData(role).catch(() => null);
    const visitList = fresh?.visits ?? visits;

    const isMarketVisit = actionType === 'market_visit_comment_added';
    const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const matchStore = storeName ? norm(storeName) : '';
    const matchingVisit = isMarketVisit
      ? visitList.find(v => v.store_name && norm(v.store_name) === matchStore)
        ?? visitList.find(v => v.store_name && matchStore && (norm(v.store_name).includes(matchStore) || matchStore.includes(norm(v.store_name))))
      : null;

    // Double rAF ensures the freshly-set state has rendered to the DOM before
    // we scroll — otherwise the comment row may not exist yet.
    const scrollTo = (id: string) => {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          document.getElementById(id)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
        });
      });
    };

    if (isMarketVisit && matchingVisit) {
      setActiveTab('visits');
      setHighlight({ kind: 'visit', visitId: matchingVisit.id });
      scrollTo(`visit-${matchingVisit.id}`);
    } else {
      setActiveTab('overview');
      setHighlight({ kind: 'row', scorecardId, rowId: String(rowId) });
      scrollTo(`row-${scorecardId}-${rowId}`);
    }

    highlightTimerRef.current = setTimeout(() => setHighlight(null), 3500);
  };

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    };
  }, []);

  const openEditVisit = (v: MarketVisit) => {
    setEditingVisit(v);
    setEditVisitForm({
      store_name: v.store_name || '',
      address: v.address || '',
      visit_date: v.visit_date || new Date().toISOString().split('T')[0],
      note: v.note || '',
    });
  };

  const handleSaveVisitEdit = async () => {
    if (!editingVisit || !editVisitForm || savingVisit) return;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(editVisitForm.visit_date)) {
      toast.error('Invalid visit date');
      return;
    }
    setSavingVisit(true);
    try {
      const res = await fetch(`/api/market-visits/${editingVisit.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          store_name: editVisitForm.store_name.trim(),
          address: editVisitForm.address.trim(),
          visit_date: editVisitForm.visit_date,
          note: editVisitForm.note.trim(),
        }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        toast.error(body.error || 'Failed to update visit');
        setSavingVisit(false);
        return;
      }
      setEditingVisit(null);
      setEditVisitForm(null);
      toast.success('Visit updated');
      await refreshData(role);
    } catch {
      toast.error('Failed to update visit');
    } finally {
      setSavingVisit(false);
    }
  };

  const handleDeleteVisit = (v: MarketVisit) => {
    setConfirmState({
      title: 'Delete this market visit?',
      description: 'The photo and note will be removed. This cannot be undone.',
      confirmLabel: 'Delete',
      onConfirm: async () => {
        try {
          const res = await fetch(`/api/market-visits/${v.id}`, {
            method: 'DELETE', credentials: 'include',
          });
          if (!res.ok) {
            const body = await res.json().catch(() => ({}));
            toast.error(body.error || 'Failed to delete visit');
            return;
          }
          toast.success('Visit deleted');
          await refreshData(role);
        } catch {
          toast.error('Failed to delete visit');
        } finally {
          setConfirmState(null);
        }
      },
    });
  };

  const handleLogout = async () => {
    // Capture standalone state BEFORE any fetch — a slow logout call can cause the
    // user to background the PWA, and some iOS builds flip navigator.standalone
    // during that transition.
    const inPWA = isStandalone();
    await fetch('/api/auth/log-session', { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include', body: JSON.stringify({ action: 'logout' }) }).catch(() => {});
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
    try { localStorage.removeItem('portal_last_activity_at'); } catch {}
    // The portal PWA manifest scopes to "/portal". Navigating to "/auth/login"
    // from standalone iOS opens Safari and leaves the PWA pinned to the stale
    // portal page — the user sees their old dashboard and thinks logout failed.
    // Show an in-scope "signed out" screen instead; the Sign-in button hands
    // off to Safari explicitly.
    if (inPWA) {
      setSignedOut(true);
      return;
    }
    window.location.href = '/auth/login';
  };

  if (signedOut) {
    return (
      <div
        className="min-h-screen min-h-[100dvh] bg-gradient-to-b from-slate-50 to-white flex items-center justify-center px-6"
        style={{
          paddingTop: 'env(safe-area-inset-top)',
          paddingBottom: 'env(safe-area-inset-bottom)',
        }}
      >
        <div className="w-full max-w-sm text-center">
          <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-full bg-blue-50">
            <LogoMark size={36} />
          </div>
          <h1 className="text-xl font-semibold text-slate-900 tracking-tight">You&apos;ve been signed out</h1>
          <p className="mt-2 text-sm text-slate-600">Sign in again to continue to your portal.</p>
          <a
            href="/auth/login"
            className="mt-6 inline-flex w-full items-center justify-center rounded-xl bg-blue-600 px-4 py-3 text-sm font-semibold text-white shadow-sm hover:bg-blue-700 active:bg-blue-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
          >
            Sign in
          </a>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="min-h-screen min-h-[100dvh] bg-slate-50">
        <header className="bg-white border-b border-slate-200">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-lg bg-slate-200 animate-pulse" />
              <div className="space-y-1.5">
                <div className="h-3.5 w-36 bg-slate-200 rounded animate-pulse" />
                <div className="h-3 w-24 bg-slate-100 rounded animate-pulse" />
              </div>
            </div>
            <div className="h-8 w-8 rounded-full bg-slate-100 animate-pulse" />
          </div>
        </header>
        <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
          <div className="h-28 rounded-2xl bg-white border border-slate-200 animate-pulse" />
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="rounded-xl bg-white border border-slate-200 px-4 py-3 space-y-2">
                <div className="h-6 w-10 bg-slate-200 rounded animate-pulse" />
                <div className="h-3 w-20 bg-slate-100 rounded animate-pulse" />
              </div>
            ))}
          </div>
          <div className="h-9 w-80 rounded-lg bg-slate-100 animate-pulse" />
          <div className="bg-white rounded-xl border border-slate-200 p-6 space-y-3">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-10 w-full bg-slate-50 rounded-lg animate-pulse" />
            ))}
          </div>
        </main>
      </div>
    );
  }

  // Users with scorecard access need `data` to render the overview; users
  // without it (e.g. FIELD_SALES_REP) see only market visits and use a stub.
  if (!data && canSeeScorecard) {
    return (
      <div className="min-h-screen min-h-[100dvh] flex items-center justify-center bg-slate-50 px-4 text-center">
        <p className="text-slate-500">Unable to load dashboard. Please try again.</p>
      </div>
    );
  }

  const { brand, contactName, scorecards, summary } = data ?? {
    brand: '',
    contactName: '',
    scorecards: [] as Scorecard[],
    summary: { totalRetailers: 0, authorized: 0, inProcess: 0, buyerPassed: 0, presented: 0, other: 0, otherBreakdown: {} },
  };

  const statusCounts: Record<string, number> = {};
  let placements = 0;
  for (const sc of scorecards) {
    for (const r of sc.retailers) {
      for (const p of r.products) {
        if (!p.status) continue;
        placements++;
        statusCounts[p.status] = (statusCounts[p.status] || 0) + 1;
      }
    }
  }
  const statusOrder = [
    ...Object.keys(statusStyles).filter(k => statusCounts[k]),
    ...Object.keys(statusCounts).filter(k => !statusStyles[k]),
  ];
  const authorizedCount = statusCounts['Authorized'] || 0;
  const authorizedPct = placements ? Math.round((authorizedCount / placements) * 100) : 0;
  const inMotion = ['In Process', 'Presented', 'Meeting Secured', 'Category Review', 'Open Review']
    .reduce((n, k) => n + (statusCounts[k] || 0), 0);
  const hour = new Date().getHours();
  const greetingText = hour < 5 ? 'Good evening' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const firstName = contactName.trim().split(/\s+/)[0] || '';

  const navItems: { key: PortalTab; label: string; short: string; icon: React.ReactNode; count?: number }[] = [
    ...(canSeeScorecard ? [
      { key: 'home' as const, label: 'Home', short: 'Home', icon: <FiHome className="h-4 w-4" /> },
      { key: 'overview' as const, label: 'Retailers', short: 'Retailers', icon: <FiGrid className="h-4 w-4" /> },
    ] : []),
    ...(canSeeMaster ? [{ key: 'scorecard' as const, label: 'Master Scorecard', short: 'Master', icon: <FiBarChart2 className="h-4 w-4" /> }] : []),
    ...(canSeeVisits ? [{ key: 'visits' as const, label: 'Market Visits', short: 'Visits', icon: <FiCamera className="h-4 w-4" />, count: visits.length }] : []),
  ];
  const tabMeta: Record<Exclude<PortalTab, 'home'>, { title: string; description: string }> = {
    overview: { title: 'Retailers', description: 'Every product at every chain, with notes from your broker.' },
    scorecard: { title: 'Master Scorecard', description: 'Authorization coverage across chains, expandable to stores.' },
    visits: { title: 'Market visits', description: 'Shelf photos and notes from recent store visits.' },
  };

  // Sort market visits by first brand tag A-Z, then by visit date descending
  const sortedVisits = [...visits].sort((a, b) => visitDay(b.visit_date).getTime() - visitDay(a.visit_date).getTime());

  const trimmedVisitsQuery = visitsQuery.trim().toLowerCase();
  const rangeCutoff = visitsRange === 'all' ? 0 : Date.now() - Number(visitsRange) * 24 * 60 * 60 * 1000;
  const filteredVisits = trimmedVisitsQuery || rangeCutoff
    ? sortedVisits.filter(v => {
        if (rangeCutoff && visitDay(v.visit_date).getTime() < rangeCutoff) return false;
        const haystack = [
          v.store_name,
          v.address,
          v.note,
          v.visit_date,
        ].filter(Boolean).join(' ').toLowerCase();
        return !trimmedVisitsQuery || haystack.includes(trimmedVisitsQuery);
      })
    : sortedVisits;
  const visitGroups: { label: string; items: MarketVisit[] }[] = [];
  for (const v of filteredVisits) {
    const label = weekLabel(v.visit_date);
    const last = visitGroups[visitGroups.length - 1];
    if (last && last.label === label) last.items.push(v);
    else visitGroups.push({ label, items: [v] });
  }
  const selectedVisit = selectedVisitId ? visits.find(v => v.id === selectedVisitId) ?? null : null;

  return (
    <div className="min-h-screen min-h-[100dvh] bg-gradient-to-b from-slate-50 to-white">
      <Toaster position="top-right" richColors closeButton />
      {/* Header */}
      <header
        className="bg-white/80 backdrop-blur-md border-b border-slate-200 sticky top-0 z-40"
        style={{
          paddingTop: 'env(safe-area-inset-top)',
          paddingLeft: 'env(safe-area-inset-left)',
          paddingRight: 'env(safe-area-inset-right)',
        }}
      >
        <div className="max-w-7xl mx-auto w-full px-3 sm:px-6 py-3 sm:py-3.5 flex items-center gap-2 sm:gap-3">
          <Link href="/" className="flex items-center gap-2 sm:gap-3 group min-w-0 flex-1 md:flex-none" title="Go to 3Brothers Marketing">
            <div className="p-1.5 rounded-lg bg-gradient-to-br from-slate-50 to-slate-100 border border-slate-200 group-hover:border-blue-200 transition-colors flex-shrink-0">
              <LogoMark size={28} />
            </div>
            <div className="leading-tight min-w-0">
              <h1 className="text-[15px] font-semibold text-slate-900 tracking-tight truncate">{brand}</h1>
              {/* Hide welcome line on mobile — narrow viewports would otherwise squeeze the right-side actions. */}
              <p className="hidden sm:block text-xs text-slate-500 truncate">Partner portal</p>
            </div>
          </Link>
          {navItems.length > 1 && (
            <nav aria-label="Portal sections" className="hidden md:flex items-center gap-1 rounded-xl bg-slate-100/80 p-1 mx-auto">
              {navItems.map(item => {
                const active = activeTab === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => { setActiveTab(item.key); window.scrollTo({ top: 0 }); }}
                    aria-current={active ? 'page' : undefined}
                    className={`inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${active ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}
                  >
                    {item.icon}
                    <span className="lg:hidden">{item.short}</span>
                    <span className="hidden lg:inline">{item.label}</span>
                    {!!item.count && (
                      <span className={`hidden lg:inline rounded-md px-1.5 py-0.5 text-[11px] font-semibold tabular-nums ${active ? 'bg-blue-50 text-blue-700' : 'bg-white/70 text-slate-500'}`}>{item.count}</span>
                    )}
                  </button>
                );
              })}
            </nav>
          )}
          <div className="flex items-center gap-0.5 sm:gap-3 flex-shrink-0 ml-auto pr-1 sm:pr-0">
            <PortalNotificationBell
              notifications={notifications}
              unreadCount={notificationsUnreadCount}
              onMarkIdsRead={markNotificationIds}
              onMarkAllRead={markAllNotificationsRead}
              onNotificationClick={handleNotificationClick}
            />
            <div className="h-5 w-px bg-slate-200 hidden sm:block" />
            <Link
              href="/portal/settings"
              aria-label="Settings"
              title="Settings"
              className="inline-flex items-center justify-center text-slate-600 hover:text-slate-900 rounded-lg [@media(hover:hover)]:hover:bg-slate-100 active:bg-slate-100 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 flex-shrink-0 w-11 h-11 sm:w-9 sm:h-9"
            >
              <svg className="w-5 h-5 sm:w-4 sm:h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M9.594 3.94c.09-.542.56-.94 1.11-.94h2.593c.55 0 1.02.398 1.11.94l.213 1.281c.063.374.313.686.645.87.074.04.147.083.22.127.324.196.72.257 1.075.124l1.217-.456a1.125 1.125 0 0 1 1.37.49l1.296 2.247a1.125 1.125 0 0 1-.26 1.431l-1.003.827c-.293.241-.438.613-.43.992a7.723 7.723 0 0 1 0 .255c-.008.378.137.75.43.991l1.004.827c.424.35.534.955.26 1.43l-1.298 2.247a1.125 1.125 0 0 1-1.369.491l-1.217-.456c-.355-.133-.75-.072-1.076.124a6.47 6.47 0 0 1-.22.128c-.331.183-.581.495-.644.869l-.213 1.281c-.09.543-.56.94-1.11.94h-2.594c-.55 0-1.019-.398-1.11-.94l-.213-1.281c-.062-.374-.312-.686-.644-.87a6.52 6.52 0 0 1-.22-.127c-.325-.196-.72-.257-1.076-.124l-1.217.456a1.125 1.125 0 0 1-1.369-.49l-1.297-2.247a1.125 1.125 0 0 1 .26-1.431l1.004-.827c.292-.24.437-.613.43-.991a6.932 6.932 0 0 1 0-.255c.007-.38-.138-.751-.43-.992l-1.004-.827a1.125 1.125 0 0 1-.26-1.43l1.297-2.247a1.125 1.125 0 0 1 1.37-.491l1.216.456c.356.133.751.072 1.076-.124.072-.044.146-.086.22-.128.332-.183.582-.495.644-.869l.214-1.28Z" />
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" />
              </svg>
            </Link>
            <button
              onClick={handleLogout}
              aria-label="Sign out"
              className="inline-flex items-center justify-center gap-1.5 text-sm text-slate-600 hover:text-slate-900 font-medium rounded-lg [@media(hover:hover)]:hover:bg-slate-100 active:bg-slate-100 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 flex-shrink-0 w-11 h-11 sm:w-auto sm:h-auto sm:px-2.5 sm:py-1.5"
            >
              <svg className="w-5 h-5 sm:w-4 sm:h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 9V5.25A2.25 2.25 0 0 0 13.5 3h-6a2.25 2.25 0 0 0-2.25 2.25v13.5A2.25 2.25 0 0 0 7.5 21h6a2.25 2.25 0 0 0 2.25-2.25V15M12 9l-3 3m0 0 3 3m-3-3h12.75" />
              </svg>
              <span className="hidden sm:inline md:hidden lg:inline">Sign out</span>
            </button>
          </div>
        </div>
      </header>

      <main
        className={`max-w-7xl mx-auto px-3 sm:px-6 pt-4 sm:pt-6 space-y-4 sm:space-y-6 ${navItems.length > 1 ? 'pb-[calc(5.5rem+env(safe-area-inset-bottom))] md:pb-8' : 'pb-[max(1.5rem,calc(1.5rem+env(safe-area-inset-bottom)))]'}`}
      >
        <PortalInstallBanner />
        {activeTab === 'home' && canSeeScorecard && (
          <section className="rounded-2xl border border-slate-200/80 bg-white p-4 sm:p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div className="flex items-center gap-3 sm:gap-4">
              {brand && <BrandAvatar name={brand} size={52} />}
              <div className="min-w-0">
                {brand && <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-blue-600 truncate">{brand}</p>}
                <h2 className="mt-0.5 text-xl sm:text-2xl font-semibold tracking-tight text-slate-900 truncate">
                  {greetingText}{firstName ? `, ${firstName}` : ''}
                </h2>
                <p className="text-sm text-slate-500">
                  {new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })} · Here is where your products stand.
                </p>
              </div>
            </div>
            {scorecards.length > 0 && (
            <div className="mt-5 grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-3">
              <KpiTile label="Retail chains" value={summary.totalRetailers} tone="violet" hint={`${scorecards.length} scorecard${scorecards.length === 1 ? '' : 's'}`} />
              <KpiTile label="Authorization rate" value={`${authorizedPct}%`} tone="green" hint={`${authorizedCount} of ${placements} placements`} />
              <KpiTile label="In motion" value={inMotion} tone="blue" hint="Presented, in process or in review" />
              <KpiTile label="Buyer passed" value={statusCounts['Buyer Passed'] || 0} tone="rose" hint="Worth a fresh pitch later" />
            </div>
            )}
            {placements > 0 && (
              <div className="mt-5">
                <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                  {statusOrder.map(st => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => { setStatusFilter(st); setActiveTab('overview'); }}
                      title={`${st}: ${statusCounts[st]}`}
                      aria-label={`Show chains with ${st}`}
                      className="h-full transition-opacity hover:opacity-80"
                      style={{ width: `${(statusCounts[st] / placements) * 100}%`, background: statusStyles[st]?.dot ?? '#cbd5e1' }}
                    />
                  ))}
                </div>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {statusOrder.map(st => {
                    const active = statusFilter === st;
                    return (
                      <button
                        key={st}
                        type="button"
                        onClick={() => { setStatusFilter(active ? null : st); setActiveTab('overview'); }}
                        aria-pressed={active}
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${active ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900'}`}
                      >
                        <span className="h-1.5 w-1.5 rounded-full" style={{ background: statusStyles[st]?.dot ?? '#94a3b8' }} />
                        {st}
                        <span className={`tabular-nums ${active ? 'text-white/70' : 'text-slate-400'}`}>{statusCounts[st]}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </section>
        )}

        {activeTab !== 'home' && (
          <div>
            {brand && <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-blue-600">{brand}</p>}
            <h2 className="mt-0.5 text-xl sm:text-2xl font-semibold tracking-tight text-slate-900">{tabMeta[activeTab].title}</h2>
            <p className="mt-1 text-sm text-slate-500">{tabMeta[activeTab].description}</p>
          </div>
        )}

        {activeTab === 'home' && canSeeScorecard && (() => {
          const chainCards = scorecards.flatMap(sc => sc.retailers.map(r => ({
            sc,
            r,
            auth: r.products.filter(p => p.status && p.status.toLowerCase() === 'authorized').length,
            unread: isRowUnread(sc.id, r.rowId),
            latest: latestActivityTs(r.comments),
          })));
          chainCards.sort((x, y) => Number(y.unread) - Number(x.unread) || y.latest - x.latest);
          const latestVisits = [...visits]
            .filter(v => v.photo_url)
            .sort((x, y) => (y.visit_date || '').localeCompare(x.visit_date || ''))
            .slice(0, 4);
          const openVisit = (id: string) => {
            if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
            setActiveTab('visits');
            setHighlight({ kind: 'visit', visitId: id });
            requestAnimationFrame(() => requestAnimationFrame(() => {
              document.getElementById(`visit-${id}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
            }));
            highlightTimerRef.current = setTimeout(() => setHighlight(null), 3500);
          };
          return (
            <div className="grid gap-4 sm:gap-6 lg:grid-cols-3">
              <div className="min-w-0 space-y-4 sm:space-y-6 lg:col-span-2">
                <section className="rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
                  <div className="flex items-center justify-between gap-3 px-4 sm:px-5 pt-4 sm:pt-5">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900">Your retailers</h3>
                      <p className="text-xs text-slate-500">New activity first. Each bar is one product.</p>
                    </div>
                    <button type="button" onClick={() => { setActiveTab('overview'); window.scrollTo({ top: 0 }); }} className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-900">
                      View all {chainCards.length} <FiArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  {chainCards.length === 0 ? (
                    <p className="px-5 py-10 text-center text-sm text-slate-500">No retailers on your scorecard yet. Your broker will set this up shortly.</p>
                  ) : (
                    <div className="grid gap-2 p-3 sm:p-4 sm:grid-cols-2">
                      {chainCards.slice(0, 12).map(({ sc, r, auth, unread }) => (
                        <button
                          key={`${sc.id}:${r.rowId}`}
                          type="button"
                          onClick={() => { setChainSearch(r.retailerName); setActiveTab('overview'); window.scrollTo({ top: 0 }); }}
                          className="group flex items-center gap-3 rounded-xl border border-slate-200/80 bg-white p-3 text-left transition-all hover:border-slate-300 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                        >
                          <BrandAvatar name={r.retailerName} size={36} />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <p className="truncate text-sm font-semibold text-slate-900">{r.retailerName}</p>
                              {unread && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-blue-500" title="New activity" />}
                            </div>
                            <div className="mt-1.5 flex items-center gap-1">
                              {r.products.map(p => (
                                <span
                                  key={p.name}
                                  title={`${p.name}: ${p.status || 'Not set'}`}
                                  className="h-1.5 w-6 rounded-full"
                                  style={{ background: p.status ? (statusStyles[p.status]?.dot ?? '#94a3b8') : '#e2e8f0' }}
                                />
                              ))}
                            </div>
                          </div>
                          <span className="shrink-0 text-xs tabular-nums text-slate-500">
                            <span className="font-semibold text-slate-900">{auth}</span>/{r.products.length}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </section>
                <WeeklySummaryCard summary={weeklySummary} />
              </div>

              <div className="min-w-0 space-y-4 sm:space-y-6">
                {canSeeVisits && (
                  <section className="rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
                    <div className="flex items-center justify-between gap-3 px-4 sm:px-5 pt-4 sm:pt-5">
                      <div>
                        <h3 className="text-sm font-semibold text-slate-900">Latest from the field</h3>
                        <p className="text-xs text-slate-500">Recent shelf photos</p>
                      </div>
                      {visits.length > 0 && (
                        <button type="button" onClick={() => { setActiveTab('visits'); window.scrollTo({ top: 0 }); }} className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-900">
                          All {visits.length} <FiArrowRight className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                    {latestVisits.length === 0 ? (
                      <p className="px-5 py-8 text-center text-sm text-slate-500">No store visits yet.</p>
                    ) : (
                      <div className="grid grid-cols-2 gap-2 p-3 sm:p-4">
                        {latestVisits.map(v => (
                          <button
                            key={v.id}
                            type="button"
                            onClick={() => openVisit(v.id)}
                            className="group relative aspect-square overflow-hidden rounded-xl bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                          >
                            <Image src={v.photo_url} alt={v.store_name || 'Market visit'} fill sizes="(max-width: 1024px) 50vw, 200px" className="object-cover transition-transform duration-300 group-hover:scale-[1.04]" />
                            <span className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" />
                            <span className="absolute bottom-1.5 left-2 right-2 text-left">
                              <span className="block truncate text-[11px] font-semibold text-white">{v.store_name || 'Store visit'}</span>
                              <span className="block text-[10px] text-white/80">{formatVisitDay(v.visit_date, { month: 'short', day: 'numeric' })}</span>
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </section>
                )}

                <section className="rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
                  <div className="px-4 sm:px-5 pt-4 sm:pt-5">
                    <h3 className="text-sm font-semibold text-slate-900">Recent activity</h3>
                    <p className="text-xs text-slate-500">Notes from your 3 Brothers team</p>
                  </div>
                  {notifications.length === 0 ? (
                    <p className="px-5 py-8 text-center text-sm text-slate-500">Nothing new yet.</p>
                  ) : (
                    <ul className="p-2">
                      {notifications.slice(0, 6).map(n => {
                        const isVisit = n.action_type === 'market_visit_comment_added' || n.action_type === 'market_visit_comment_updated';
                        const verb = n.action_type === 'market_visit_comment_added' ? 'added a visit note on'
                          : n.action_type === 'market_visit_comment_updated' ? 'edited a visit note on'
                          : n.action_type === 'comment_updated' ? 'edited a note on'
                          : 'added a note on';
                        return (
                          <li key={n.id}>
                            <button
                              type="button"
                              onClick={() => {
                                if (!n.is_read) markNotificationIds([n.id]);
                                handleNotificationClick({ scorecardId: n.scorecard_id, rowId: n.row_id, storeName: n.store_name, actionType: n.action_type });
                              }}
                              className="flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                            >
                              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-slate-100 text-[11px] font-semibold text-slate-600">{initialsOf(n.actor_name || '')}</span>
                              <span className="min-w-0 flex-1">
                                <span className="block text-sm leading-snug text-slate-700">
                                  <span className="font-semibold text-slate-900">{(n.actor_name || '').replace(/\b\p{L}/gu, c => c.toUpperCase())}</span> {verb}{' '}
                                  <span className="font-medium text-slate-800">{isVisit && n.store_name ? n.store_name : n.row_name}</span>
                                </span>
                                <span className="mt-0.5 block text-xs text-slate-400">{relTime(n.created_at)}</span>
                              </span>
                              {!n.is_read && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-blue-500" aria-label="Unread" />}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>
              </div>
            </div>
          );
        })()}

        {/* Product Status Tab */}
        {activeTab === 'overview' && (() => {
          // Aggregate unread count across every retailer in every scorecard.
          // Drives the badge inside the filter bar so the brand user can see
          // at a glance how many chains have new activity since they last looked.
          let totalUnread = 0;
          for (const sc of scorecards) {
            for (const r of sc.retailers) {
              if (isRowUnread(sc.id, r.rowId)) totalUnread++;
            }
          }
          const isFiltering = chainSearch.trim() !== '' || activityFilter !== 'all' || sortMode !== 'default' || statusFilter !== null;
          const resetFilters = () => {
            setChainSearch('');
            setActivityFilter('all');
            setSortMode('default');
            setStatusFilter(null);
          };
          return (
          <div className="space-y-6">
            {scorecards.length > 0 && (
              <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-3 flex flex-col lg:flex-row lg:items-center gap-3">
                {/* Search */}
                <div className="relative flex-1 min-w-0 lg:max-w-sm">
                  <svg className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z" />
                  </svg>
                  <input
                    type="search"
                    value={chainSearch}
                    onChange={e => setChainSearch(e.target.value)}
                    placeholder="Search chains…"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-9 pr-8 py-2 text-sm text-slate-700 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all"
                    aria-label="Search chains"
                  />
                  {chainSearch && (
                    <button
                      type="button"
                      onClick={() => setChainSearch('')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1 rounded-md"
                      aria-label="Clear search"
                    >
                      <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
                      </svg>
                    </button>
                  )}
                </div>
                {/* Activity filter pills */}
                <div className="inline-flex items-center bg-slate-100 rounded-xl p-0.5 shrink-0">
                  {([
                    { key: 'all',    label: 'All' },
                    { key: 'unread', label: 'Unread', count: totalUnread },
                    { key: '7d',     label: 'Last 7d' },
                    { key: '30d',    label: 'Last 30d' },
                  ] as const).map(opt => {
                    const active = activityFilter === opt.key;
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => setActivityFilter(opt.key)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-lg transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${active ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}
                        aria-pressed={active}
                      >
                        {opt.label}
                        {'count' in opt && opt.count !== undefined && opt.count > 0 && (
                          <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-md ${active ? 'bg-blue-50 text-blue-700' : 'bg-blue-600 text-white'}`}>{opt.count}</span>
                        )}
                      </button>
                    );
                  })}
                </div>
                {/* Sort */}
                <div className="flex items-center gap-2 shrink-0">
                  <label htmlFor="portal-sort" className="text-xs font-medium text-slate-500">Sort</label>
                  <select
                    id="portal-sort"
                    value={sortMode}
                    onChange={e => setSortMode(e.target.value as 'default' | 'recent')}
                    className="bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-700 px-2 py-1.5 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                  >
                    <option value="default">Default order</option>
                    <option value="recent">Most recent activity</option>
                  </select>
                </div>
                {statusFilter && (
                  <FilterChip label={`Status: ${statusFilter}`} onClear={() => setStatusFilter(null)} />
                )}
                {isFiltering && (
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="text-xs font-medium text-slate-500 hover:text-slate-800 px-2 py-1 rounded-md hover:bg-slate-100 transition-colors lg:ml-auto"
                  >
                    Reset
                  </button>
                )}
              </div>
            )}
            {scorecards.length === 0 ? (
              <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center">
                <div className="mx-auto w-14 h-14 rounded-full bg-gradient-to-br from-slate-50 to-slate-100 border border-slate-200 flex items-center justify-center mb-4">
                  <svg className="w-7 h-7 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h3.75M9 15h3.75M9 18h3.75m3 .75H18a2.25 2.25 0 0 0 2.25-2.25V6.108c0-1.135-.845-2.098-1.976-2.192a48.424 48.424 0 0 0-1.123-.08m-5.801 0c-.065.21-.1.433-.1.664 0 .414.336.75.75.75h4.5a.75.75 0 0 0 .75-.75 2.25 2.25 0 0 0-.1-.664m-5.8 0A2.251 2.251 0 0 1 13.5 2.25H15c1.012 0 1.867.668 2.15 1.586m-5.8 0c-.376.023-.75.05-1.124.08C9.095 4.01 8.25 4.973 8.25 6.108V8.25m0 0H4.875c-.621 0-1.125.504-1.125 1.125v11.25c0 .621.504 1.125 1.125 1.125h9.75c.621 0 1.125-.504 1.125-1.125V9.375c0-.621-.504-1.125-1.125-1.125H8.25ZM6.75 12h.008v.008H6.75V12Zm0 3h.008v.008H6.75V15Zm0 3h.008v.008H6.75V18Z" />
                  </svg>
                </div>
                <h3 className="text-sm font-semibold text-slate-800">No scorecards assigned yet</h3>
                <p className="text-xs text-slate-500 mt-1">Your broker will set this up shortly.</p>
              </div>
            ) : scorecards.map(sc => {
              // Apply search/activity filter and sort to this scorecard's retailers.
              const q = chainSearch.trim().toLowerCase();
              const now = Date.now();
              const windowMs = activityFilter === '7d' ? 7 * 24 * 60 * 60 * 1000
                : activityFilter === '30d' ? 30 * 24 * 60 * 60 * 1000
                : 0;
              const visibleRetailers = sc.retailers.filter(r => {
                if (q && !r.retailerName.toLowerCase().includes(q)) return false;
                if (activityFilter === 'unread' && !isRowUnread(sc.id, r.rowId)) return false;
                if (statusFilter && !r.products.some(p => p.status === statusFilter)) return false;
                if (windowMs > 0) {
                  const latest = latestActivityTs(r.comments);
                  if (latest === 0 || now - latest > windowMs) return false;
                }
                return true;
              });
              let scTotal = 0;
              let scAuth = 0;
              for (const r of sc.retailers) for (const p of r.products) {
                if (!p.status) continue;
                scTotal++;
                if (p.status.toLowerCase() === 'authorized') scAuth++;
              }
              const scPct = scTotal ? Math.round((scAuth / scTotal) * 100) : 0;
              if (sortMode === 'recent') {
                visibleRetailers.sort((a, b) => latestActivityTs(b.comments) - latestActivityTs(a.comments));
              }
              return (
              <div key={sc.id} className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
                <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 flex items-center gap-3">
                  <BrandAvatar name={sc.scorecardName} size={36} />
                  <div className="min-w-0 flex-1">
                    <h3 className="text-sm font-semibold text-slate-900 truncate">{sc.scorecardName}</h3>
                    <p className="text-xs text-slate-500">
                      {visibleRetailers.length === sc.retailers.length
                        ? `${sc.retailers.length} chain${sc.retailers.length !== 1 ? 's' : ''}`
                        : `${visibleRetailers.length} of ${sc.retailers.length} chain${sc.retailers.length !== 1 ? 's' : ''}`}
                    </p>
                  </div>
                  {scTotal > 0 && (
                    <div className="hidden sm:block w-40 shrink-0">
                      <div className="flex items-baseline justify-between text-xs">
                        <span className="text-slate-500">Authorized</span>
                        <span className="font-semibold tabular-nums text-slate-900">{scPct}%</span>
                      </div>
                      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100">
                        <div className="h-full rounded-full bg-emerald-500" style={{ width: `${scPct}%` }} />
                      </div>
                    </div>
                  )}
                </div>
                <div className="overflow-x-auto rounded-b-2xl">
                  {visibleRetailers.length === 0 ? (
                    <div className="px-5 py-10 text-center">
                      <p className="text-sm text-slate-500">No chains match your filters.</p>
                    </div>
                  ) : (
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-slate-100 bg-slate-50/60">
                        <th className="text-left px-3 sm:px-4 py-2.5 text-[10px] sm:text-xs font-semibold text-slate-500 uppercase tracking-wide">Chain</th>
                        {sc.retailers[0]?.products.map(p => (
                          <th key={p.name} className="text-left px-2 sm:px-4 py-2.5 text-[10px] sm:text-xs font-semibold text-slate-500 uppercase tracking-wide">{p.name}</th>
                        ))}
                        <th className="hidden sm:table-cell text-left px-4 py-2.5 text-xs font-semibold text-slate-500 uppercase tracking-wide">Priority</th>
                        <th className="hidden sm:table-cell text-left px-4 py-2.5 text-xs font-semibold text-slate-500 uppercase tracking-wide">Buyer</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibleRetailers.map((r, i) => {
                        // Split r.comments into chain-level vs store-visit-level to drive
                        // the per-badge counts. The drawer (PortalCommentDrawer) owns
                        // all reading + composing UX — the row only renders the badges.
                        const mvRegexRow = /^\[Market Visit\s+[\u2014\u2013-]\s+(\d{4}-\d{2}-\d{2})(?:\s+[·\u00B7]\s+([^\]]+))?\]\s*([\s\S]*)$/;
                        let chainNoteCount = 0;
                        let storeNoteCount = 0;
                        (r.comments || []).forEach(c => {
                          if (mvRegexRow.test(c.text)) storeNoteCount++;
                          else chainNoteCount++;
                        });
                        const rowKey = `${sc.id}:${r.rowId}`;
                        const rowUnread = isRowUnread(sc.id, r.rowId);
                        const isPulsing = badgePulse === rowKey;
                        const pulseBadge = () => {
                          setBadgePulse(rowKey);
                          window.setTimeout(() => {
                            setBadgePulse(curr => (curr === rowKey ? null : curr));
                          }, 220);
                        };
                        // Drawer openers — badges route here. The drawer is the single
                        // source of truth for thread UX; nothing is rendered inline.
                        const openChainDrawer = () => {
                          pulseBadge();
                          markRowSeen(sc.id, r.rowId);
                          setOpenDrawerFor({ scorecardId: sc.id, rowId: r.rowId, typeFilter: 'note' });
                        };
                        const openStoreDrawer = () => {
                          pulseBadge();
                          markRowSeen(sc.id, r.rowId);
                          setOpenDrawerFor({ scorecardId: sc.id, rowId: r.rowId, typeFilter: 'market', view: 'store' });
                        };
                        const openComposerDrawer = () => {
                          pulseBadge();
                          markRowSeen(sc.id, r.rowId);
                          setOpenDrawerFor({ scorecardId: sc.id, rowId: r.rowId, typeFilter: 'all', focusComposer: true });
                        };
                        return (
                        <Fragment key={i}>
                          <tr
                            id={`row-${sc.id}-${r.rowId}`}
                            className={`border-b border-slate-50 hover:bg-slate-50/50 transition-colors duration-500 ${
                              highlight?.kind === 'row' && highlight.scorecardId === sc.id && highlight.rowId === String(r.rowId)
                                ? 'bg-amber-50'
                                : ''
                            }`}
                          >
                            <td className="px-3 sm:px-4 py-3 align-top">
                              <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                                <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900 text-sm sm:text-base leading-tight">
                                  {rowUnread && (
                                    <span
                                      className="w-1.5 h-1.5 rounded-full bg-blue-500 shrink-0"
                                      aria-hidden="true"
                                      title="New activity"
                                    />
                                  )}
                                  <span className="hidden sm:inline-flex"><BrandAvatar name={r.retailerName} size={24} /></span>
                                  {r.retailerName}
                                </span>
                                {/* Badge cluster — consistent height, tight grouping, 32px min tap target. */}
                                <div className="inline-flex items-center gap-1.5 max-sm:ml-auto">
                                  {chainNoteCount > 0 && (
                                    <button
                                      type="button"
                                      onClick={openChainDrawer}
                                      aria-label={`Open chain discussion (${chainNoteCount} ${chainNoteCount === 1 ? 'note' : 'notes'})`}
                                      title={`Chain discussion · ${chainNoteCount} ${chainNoteCount === 1 ? 'note' : 'notes'}`}
                                      className={`relative inline-flex items-center gap-1 h-7 min-h-[32px] sm:h-6 sm:min-h-0 px-2 rounded-full text-[11px] font-medium tabular-nums text-blue-700 bg-blue-50 border border-blue-100 shadow-sm transition-all duration-150 [@media(hover:hover)]:hover:bg-blue-100 [@media(hover:hover)]:hover:border-blue-200 [@media(hover:hover)]:hover:shadow active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${isPulsing ? 'scale-[0.95] bg-blue-200' : ''}`}
                                    >
                                      <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M8.625 12a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Zm0 0H8.25m4.125 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Zm0 0H12m4.125 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Zm0 0h-.375M21 12c0 4.556-4.03 8.25-9 8.25a9.764 9.764 0 0 1-2.555-.337A5.972 5.972 0 0 1 5.41 20.97a5.969 5.969 0 0 1-.474-.065 4.48 4.48 0 0 0 .978-2.025c.09-.457-.133-.901-.467-1.226C3.93 16.178 3 14.189 3 12c0-4.556 4.03-8.25 9-8.25s9 3.694 9 8.25Z" />
                                      </svg>
                                      <span className="font-semibold">{chainNoteCount}</span>
                                      {rowUnread && (
                                        <span
                                          className="absolute -top-0.5 -right-0.5 flex h-2 w-2"
                                          aria-hidden="true"
                                        >
                                          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-75" />
                                          <span className="relative inline-flex rounded-full h-2 w-2 bg-blue-500 ring-2 ring-white" />
                                        </span>
                                      )}
                                    </button>
                                  )}
                                  {storeNoteCount > 0 && (
                                    <button
                                      type="button"
                                      onClick={openStoreDrawer}
                                      aria-label={`Open store visits (${storeNoteCount} ${storeNoteCount === 1 ? 'note' : 'notes'})`}
                                      title={`Store visits · ${storeNoteCount} ${storeNoteCount === 1 ? 'note' : 'notes'}`}
                                      className={`relative inline-flex items-center gap-1 h-7 min-h-[32px] sm:h-6 sm:min-h-0 px-2 rounded-full text-[11px] font-medium tabular-nums text-teal-700 bg-teal-50 border border-teal-100 shadow-sm transition-all duration-150 [@media(hover:hover)]:hover:bg-teal-100 [@media(hover:hover)]:hover:border-teal-200 [@media(hover:hover)]:hover:shadow active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 ${isPulsing ? 'scale-[0.95] bg-teal-200' : ''}`}
                                    >
                                      <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M15 10.5a3 3 0 11-6 0 3 3 0 016 0z" />
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 10.5c0 7.142-7.5 11.25-7.5 11.25S4.5 17.642 4.5 10.5a7.5 7.5 0 1115 0z" />
                                      </svg>
                                      <span className="font-semibold">{storeNoteCount}</span>
                                      {rowUnread && (
                                        <span
                                          className="absolute -top-0.5 -right-0.5 flex h-2 w-2"
                                          aria-hidden="true"
                                        >
                                          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-teal-400 opacity-75" />
                                          <span className="relative inline-flex rounded-full h-2 w-2 bg-teal-500 ring-2 ring-white" />
                                        </span>
                                      )}
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={openComposerDrawer}
                                    aria-label="Add a note"
                                    title="Add a note"
                                    className="inline-flex items-center justify-center h-7 min-h-[32px] sm:h-6 sm:min-h-0 w-7 sm:w-6 rounded-full text-slate-400 transition-all duration-150 [@media(hover:hover)]:hover:bg-slate-100 [@media(hover:hover)]:hover:text-slate-700 active:scale-[0.92] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                                  >
                                    <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.25}>
                                      <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
                                    </svg>
                                  </button>
                                </div>
                              </div>
                              {(r.retailerInfo.priority || r.retailerInfo.buyer) && (
                                <div className="sm:hidden mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500">
                                  {r.retailerInfo.priority && (
                                    <span className="inline-flex items-center gap-1">
                                      <span className="text-slate-400 uppercase tracking-wider text-[9px] font-semibold">Pri</span>
                                      <span className="text-slate-700 font-medium">{r.retailerInfo.priority}</span>
                                    </span>
                                  )}
                                  {r.retailerInfo.priority && r.retailerInfo.buyer && (
                                    <span className="text-slate-300" aria-hidden="true">·</span>
                                  )}
                                  {r.retailerInfo.buyer && (
                                    <span className="inline-flex items-center gap-1 min-w-0">
                                      <span className="text-slate-400 uppercase tracking-wider text-[9px] font-semibold shrink-0">Buyer</span>
                                      <span className="text-slate-700 font-medium truncate">{r.retailerInfo.buyer}</span>
                                    </span>
                                  )}
                                </div>
                              )}
                            </td>
                            {r.products.map(p => (
                              <td key={p.name} className="px-2 sm:px-4 py-3 align-top"><StatusBadge status={p.status} /></td>
                            ))}
                            <td className="hidden sm:table-cell px-4 py-3 text-slate-600 align-top">{r.retailerInfo.priority}</td>
                            <td className="hidden sm:table-cell px-4 py-3 text-slate-600 align-top">{r.retailerInfo.buyer}</td>
                          </tr>
                          {/* Broker Summary row — broker's chain-level note. Persistent
                              reference at the bottom. All Chain Discussion + Store Visit
                              threads now live in the PortalCommentDrawer. */}
                          {r.notes && (
                            <tr className="transition-colors duration-500 bg-slate-50/80">
                              <td colSpan={r.products.length + 3} className="pl-3 pr-2 sm:pl-10 sm:pr-4 pt-1.5 pb-4">
                                <div className="flex flex-col gap-1 max-w-2xl border-l-2 border-slate-200 pl-2 sm:pl-4 py-0.5">
                                  <div className="flex items-start gap-2">
                                    <div className="w-7 h-7 rounded-lg bg-amber-100 border border-amber-200 flex items-center justify-center shrink-0 mt-0.5">
                                      <svg className="w-3.5 h-3.5 text-amber-700" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L6.832 19.82a4.5 4.5 0 01-1.897 1.13l-2.685.8.8-2.685a4.5 4.5 0 011.13-1.897L16.863 4.487zm0 0L19.5 7.125" />
                                      </svg>
                                    </div>
                                    <div className="flex-1 bg-gradient-to-br from-amber-50 to-amber-50/40 border border-amber-200 rounded-xl px-3.5 py-2.5 shadow-sm">
                                      <div className="flex items-center gap-1.5 mb-1">
                                        <span className="text-[10px] font-bold text-amber-800 uppercase tracking-wide">Broker Note</span>
                                        <span className="text-[10px] text-amber-600/80">Chain summary</span>
                                      </div>
                                      <p className="text-sm text-slate-700 leading-relaxed">{r.notes}</p>
                                    </div>
                                  </div>
                                </div>
                              </td>
                            </tr>
                          )}
                        </Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                  )}
                </div>
              </div>
              );
            })}
          </div>
          );
        })()}

        {/* Master Scorecard Tab */}
        {activeTab === 'scorecard' && (
          <MasterScorecard apiUrl="/api/portal/master-scorecard" />
        )}

        {/* Market Visits Tab */}
        {activeTab === 'visits' && (
          <div>
            {canCreateVisits && (
              <div className="mb-4 flex justify-end">
                <button
                  type="button"
                  onClick={() => setShowUploadModal(true)}
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 transition-colors"
                >
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
                  </svg>
                  Add Market Visit
                </button>
              </div>
            )}
            {visits.length === 0 ? (
              <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center">
                <div className="mx-auto w-14 h-14 rounded-full bg-gradient-to-br from-slate-50 to-slate-100 border border-slate-200 flex items-center justify-center mb-4">
                  <svg className="w-7 h-7 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="m2.25 15.75 5.159-5.159a2.25 2.25 0 0 1 3.182 0l5.159 5.159m-1.5-1.5 1.409-1.409a2.25 2.25 0 0 1 3.182 0l2.909 2.909m-18 3.75h16.5a1.5 1.5 0 0 0 1.5-1.5V6a1.5 1.5 0 0 0-1.5-1.5H3.75A1.5 1.5 0 0 0 2.25 6v12a1.5 1.5 0 0 0 1.5 1.5Zm10.5-11.25h.008v.008h-.008V8.25Zm.375 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Z" />
                  </svg>
                </div>
                <h3 className="text-sm font-semibold text-slate-800">No market visits yet</h3>
                <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
                  {canCreateVisits
                    ? 'Tap "Add Market Visit" to upload a photo, location, and note from your store visit.'
                    : <>When your broker visits a store carrying <span className="font-medium text-slate-700">{brand}</span> products, photos and notes will show up here.</>}
                </p>
              </div>
            ) : (
              <>
                <div className="mb-4 flex flex-col sm:flex-row sm:items-center gap-3">
                  <div className="relative flex-1 max-w-md">
                    <svg className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z" />
                    </svg>
                    <input
                      type="search"
                      value={visitsQuery}
                      onChange={e => setVisitsQuery(e.target.value)}
                      placeholder="Filter by store name, address, or note…"
                      className="w-full bg-white border border-slate-200 rounded-xl pl-9 pr-8 py-2 text-sm text-slate-700 placeholder-slate-400 shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all"
                      aria-label="Filter market visits"
                    />
                    {visitsQuery && (
                      <button
                        type="button"
                        onClick={() => setVisitsQuery('')}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1 rounded-md hover:bg-slate-100 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                        aria-label="Clear filter"
                        title="Clear filter"
                      >
                        <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
                        </svg>
                      </button>
                    )}
                  </div>
                  <Segmented<'all' | '30' | '90'>
                    value={visitsRange}
                    onChange={setVisitsRange}
                    options={[
                      { value: 'all', label: 'All time' },
                      { value: '30', label: '30 days' },
                      { value: '90', label: '90 days' },
                    ]}
                  />
                  <p className="text-xs text-slate-500 sm:ml-auto tabular-nums">
                    {filteredVisits.length === sortedVisits.length
                      ? `${sortedVisits.length} ${sortedVisits.length === 1 ? 'visit' : 'visits'}`
                      : `${filteredVisits.length} of ${sortedVisits.length} visits`}
                  </p>
                </div>
                {filteredVisits.length === 0 ? (
                  <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center">
                    <h3 className="text-sm font-semibold text-slate-800">No visits match these filters</h3>
                    <p className="text-xs text-slate-500 mt-1">Try a different search term or a wider date range.</p>
                  </div>
                ) : (
              <div className="space-y-8">
                {visitGroups.map(group => (
                  <section key={`${group.label}-${group.items[0].id}`}>
                    <div className="mb-3 flex items-baseline gap-2">
                      <h3 className="text-sm font-semibold text-slate-900">{group.label}</h3>
                      <span className="text-xs text-slate-400">{group.items.length} {group.items.length === 1 ? 'visit' : 'visits'}</span>
                    </div>
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                      {group.items.map(v => {
                        const commentCount = (v.comments || []).length;
                        const highlighted = highlight?.kind === 'visit' && highlight.visitId === v.id;
                        return (
                          <button
                            key={v.id}
                            id={`visit-${v.id}`}
                            type="button"
                            onClick={() => setSelectedVisitId(v.id)}
                            className={`group flex flex-col overflow-hidden rounded-2xl border bg-white text-left shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-all active:scale-[0.99] [@media(hover:hover)]:hover:-translate-y-0.5 [@media(hover:hover)]:hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${highlighted ? 'border-amber-400 ring-2 ring-amber-300' : 'border-slate-200/80 hover:border-slate-300'}`}
                          >
                            <div className="relative aspect-[4/3] w-full overflow-hidden bg-slate-100">
                              {v.photo_url ? (
                                <Image
                                  src={v.photo_url}
                                  alt={v.store_name || 'Market visit'}
                                  fill
                                  sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, (max-width: 1280px) 33vw, 25vw"
                                  className="object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                                />
                              ) : (
                                <div className="grid h-full place-items-center text-slate-300"><FiCamera className="h-8 w-8" /></div>
                              )}
                              <span className="absolute left-2.5 top-2.5 rounded-full bg-white/90 px-2 py-0.5 text-[11px] font-semibold text-slate-700 shadow-sm backdrop-blur">
                                {formatVisitDay(v.visit_date, { month: 'short', day: 'numeric' })}
                              </span>
                              {commentCount > 0 && (
                                <span className="absolute right-2.5 top-2.5 inline-flex items-center gap-1 rounded-full bg-slate-900/70 px-2 py-0.5 text-[11px] font-semibold text-white backdrop-blur">
                                  <FiMessageSquare className="h-3 w-3" /> {commentCount}
                                </span>
                              )}
                            </div>
                            <div className="flex flex-1 flex-col gap-1.5 p-3.5">
                              <p className="truncate text-sm font-semibold text-slate-900">{v.store_name || 'Store visit'}</p>
                              {v.address && (
                                <p className="flex items-center gap-1 truncate text-xs text-slate-500">
                                  <FiMapPin className="h-3 w-3 shrink-0 text-slate-400" />
                                  <span className="truncate">{v.address}</span>
                                </p>
                              )}
                              <p className={`line-clamp-2 min-h-[2.5rem] text-[13px] leading-5 ${v.note ? 'text-slate-700' : 'italic text-slate-400'}`}>
                                {v.note || 'No note added'}
                              </p>
                              {v.author && (
                                <div className="mt-auto flex items-center gap-2 border-t border-slate-100 pt-2.5">
                                  <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-slate-100 text-[10px] font-semibold text-slate-600">{initialsOf(v.author.name)}</span>
                                  <span className="min-w-0 truncate text-xs text-slate-500">
                                    <span className="font-medium text-slate-700">{v.author.name}</span>
                                    {v.author.roleLabel && <> · {v.author.roleLabel}</>}
                                  </span>
                                  {v.isOwn && <span className="ml-auto shrink-0 text-[10px] font-semibold text-blue-600">You</span>}
                                </div>
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </section>
                ))}
              </div>
                )}
              </>
            )}
          </div>
        )}
      </main>

      {navItems.length > 1 && (
        <nav
          aria-label="Portal sections"
          className="md:hidden fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur-md"
          style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
        >
          <div className="grid" style={{ gridTemplateColumns: `repeat(${navItems.length}, minmax(0, 1fr))` }}>
            {navItems.map(item => {
              const active = activeTab === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => { setActiveTab(item.key); window.scrollTo({ top: 0 }); }}
                  aria-current={active ? 'page' : undefined}
                  className={`relative flex h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${active ? 'text-blue-700' : 'text-slate-500'}`}
                >
                  {active && <span className="absolute top-0 h-0.5 w-8 rounded-full bg-blue-600" />}
                  {item.icon}
                  {item.short}
                </button>
              );
            })}
          </div>
        </nav>
      )}

      <Drawer
        open={!!selectedVisit}
        onClose={() => setSelectedVisitId(null)}
        title={selectedVisit?.store_name || 'Store visit'}
        subtitle={selectedVisit ? formatVisitDay(selectedVisit.visit_date, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }) : undefined}
        width={540}
      >
        {selectedVisit && (() => {
          const v = selectedVisit;
          const visitComments = v.comments || [];
          const isSending = submittingPhotoComment === v.id;
          const pendingText = photoCommentText[v.id] || '';
          return (
            <div className="flex min-h-full flex-col gap-5">
              {v.photo_url && (
                <button
                  type="button"
                  onClick={() => setLightbox({ src: v.photo_url, alt: v.store_name || 'Market visit' })}
                  className="relative aspect-[4/3] w-full overflow-hidden rounded-xl bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                  aria-label="View full size photo"
                >
                  <Image src={v.photo_url} alt={v.store_name || 'Market visit'} fill sizes="540px" className="object-cover" />
                </button>
              )}
              <div className="flex flex-wrap gap-2">
                {v.photo_url && (
                  <a
                    href={v.photo_url}
                    download={`${(v.store_name || 'visit').replace(/[^a-zA-Z0-9_-]/g, '_')}_${v.visit_date}.jpg`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <FiDownload className="h-3.5 w-3.5" /> Download
                  </a>
                )}
                {v.address && (
                  <a
                    href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(v.address)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <FiExternalLink className="h-3.5 w-3.5" /> Open in Maps
                  </a>
                )}
                {v.canEdit && (
                  <>
                    <button
                      type="button"
                      onClick={() => { setSelectedVisitId(null); openEditVisit(v); }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <FiEdit2 className="h-3.5 w-3.5" /> Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteVisit(v)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50"
                    >
                      <FiTrash2 className="h-3.5 w-3.5" /> Delete
                    </button>
                  </>
                )}
              </div>
              <dl className="space-y-2.5 text-sm">
                {v.address && (
                  <div className="flex gap-2.5">
                    <FiMapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                    <dd className="text-slate-700">{v.address}</dd>
                  </div>
                )}
                {v.author && (
                  <div className="flex items-center gap-2.5">
                    <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-slate-100 text-[10px] font-semibold text-slate-600">{initialsOf(v.author.name)}</span>
                    <dd className="text-slate-700">
                      <span className="font-medium text-slate-900">{v.author.name}</span>
                      {v.author.roleLabel && <span className="text-slate-500"> · {v.author.roleLabel}</span>}
                    </dd>
                  </div>
                )}
              </dl>
              {v.note && (
                <div className="rounded-xl border border-amber-100 bg-amber-50/70 px-4 py-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-amber-700">Visit note</p>
                  <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-slate-800">{v.note}</p>
                </div>
              )}
              <div className="flex flex-1 flex-col">
                <h3 className="text-sm font-semibold text-slate-900">
                  Comments {visitComments.length > 0 && <span className="font-normal text-slate-400">· {visitComments.length}</span>}
                </h3>
                {visitComments.length === 0 ? (
                  <p className="mt-2 text-sm text-slate-500">No comments yet. Ask a question or leave a note for the team.</p>
                ) : (
                  <div className="mt-3 space-y-2.5">
                          {visitComments.map((c, ci) => {
                            const initial = (c.author || '?')[0].toUpperCase();
                            const isEditing = !!c.id && editingVisitCommentId === c.id;
                            return (
                              <div key={c.id || ci} className={`flex items-start gap-1.5 group/vcomment ${c.isOwn ? 'flex-row-reverse' : ''}`}>
                                <div className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 mt-0.5 text-[9px] font-bold ${c.isOwn ? 'bg-blue-600 text-white' : 'bg-slate-200 text-slate-600'}`}>
                                  {initial}
                                </div>
                                <div className={`max-w-[85%] flex flex-col ${c.isOwn ? 'items-end' : 'items-start'}`}>
                                  <div className={`rounded-xl px-2.5 py-1.5 text-xs leading-snug ${c.isOwn ? 'bg-blue-600 text-white rounded-tr-sm' : 'bg-slate-100 text-slate-700 rounded-tl-sm'}`}>
                                    <div className={`flex items-center gap-1.5 mb-0.5 ${c.isOwn ? 'justify-end' : ''}`}>
                                      <span className={`text-[10px] font-semibold ${c.isOwn ? 'text-blue-100' : 'text-slate-700'}`}>{c.author}</span>
                                      <span className={`text-[9px] ${c.isOwn ? 'text-blue-200' : 'text-slate-400'}`}>
                                        {new Date(c.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                                      </span>
                                    </div>
                                    {isEditing ? (
                                      <div className="flex flex-col gap-1.5 mt-0.5">
                                        <textarea
                                          ref={(el) => {
                                            if (el) {
                                              el.style.height = 'auto';
                                              el.style.height = Math.min(el.scrollHeight, 240) + 'px';
                                            }
                                          }}
                                          rows={2}
                                          value={editVisitText}
                                          onChange={e => {
                                            setEditVisitText(e.target.value);
                                            const el = e.currentTarget;
                                            el.style.height = 'auto';
                                            el.style.height = Math.min(el.scrollHeight, 240) + 'px';
                                          }}
                                          className="text-xs border border-slate-200 rounded-md px-2 py-1.5 text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500 w-full bg-white resize-none min-h-[44px] max-h-60 leading-snug"
                                          autoFocus
                                          onKeyDown={e => {
                                            if (e.key === 'Enter' && !e.shiftKey && !savingVisitCommentEdit) {
                                              e.preventDefault();
                                              handleEditVisitComment(c.id!, v.id);
                                            }
                                            if (e.key === 'Escape' && !savingVisitCommentEdit) { setEditingVisitCommentId(null); setEditVisitText(''); }
                                          }}
                                          disabled={savingVisitCommentEdit}
                                        />
                                        <div className="flex items-center gap-2 justify-end">
                                          <button
                                            onClick={() => { setEditingVisitCommentId(null); setEditVisitText(''); }}
                                            disabled={savingVisitCommentEdit}
                                            className="text-[11px] font-medium text-blue-100 hover:text-white px-3 py-1.5 min-h-[32px] rounded-md transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                                          >Cancel</button>
                                          <button
                                            onClick={() => handleEditVisitComment(c.id!, v.id)}
                                            disabled={savingVisitCommentEdit || !editVisitText.trim()}
                                            aria-busy={savingVisitCommentEdit}
                                            className="text-[11px] font-semibold text-white bg-blue-800/70 hover:bg-blue-900/80 px-3 py-1.5 min-h-[32px] rounded-md transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                                          >{savingVisitCommentEdit ? 'Saving…' : 'Save'}</button>
                                        </div>
                                      </div>
                                    ) : (
                                      <p className={`whitespace-pre-wrap ${c.isOwn ? 'text-white' : 'text-slate-700'}`}>{cleanVisitComment(c.text)}</p>
                                    )}
                                  </div>
                                  {c.isOwn && c.id && !isEditing && (
                                    <div className="flex gap-2 mt-1 opacity-60 group-hover/vcomment:opacity-100 [@media(hover:none)]:opacity-100 transition-opacity justify-end">
                                      <button
                                        onClick={() => { setEditingVisitCommentId(c.id!); setEditVisitText(c.text); }}
                                        className="text-slate-500 hover:text-blue-600 transition-colors p-1.5 -m-1.5 rounded min-h-[32px] min-w-[32px] inline-flex items-center justify-center"
                                        title="Edit comment"
                                        aria-label="Edit comment"
                                      >
                                        <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="m16.862 4.487 1.687-1.688a1.875 1.875 0 1 1 2.652 2.652L10.582 16.07a4.5 4.5 0 0 1-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 0 1 1.13-1.897l8.932-8.931Z" /></svg>
                                      </button>
                                      <button
                                        onClick={() => handleDeleteVisitComment(c.id!, v.id)}
                                        className="text-slate-500 hover:text-red-600 transition-colors p-1.5 -m-1.5 rounded min-h-[32px] min-w-[32px] inline-flex items-center justify-center"
                                        title="Delete comment"
                                        aria-label="Delete comment"
                                      >
                                        <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="m14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0" /></svg>
                                      </button>
                                    </div>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                  </div>
                )}
                      {/* Comment input */}
                      <div className="mt-auto pt-2">
                        <div className="flex items-end gap-2 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 focus-within:ring-2 focus-within:ring-blue-500 focus-within:border-transparent focus-within:bg-white transition-all">
                          <textarea
                            ref={(el) => {
                              if (el) {
                                el.style.height = 'auto';
                                el.style.height = Math.min(el.scrollHeight, 160) + 'px';
                              }
                            }}
                            rows={1}
                            value={pendingText}
                            onChange={(e) => {
                              setPhotoCommentText(prev => ({ ...prev, [v.id]: e.target.value }));
                              const el = e.currentTarget;
                              el.style.height = 'auto';
                              el.style.height = Math.min(el.scrollHeight, 160) + 'px';
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && !e.shiftKey) {
                                e.preventDefault();
                                handleAddPhotoComment(v.id, v.store_name || 'Store Visit');
                              }
                            }}
                            placeholder="Add a comment..."
                            className="flex-1 resize-none bg-transparent text-sm text-slate-700 placeholder-slate-400 focus:outline-none py-1.5 max-h-40 leading-snug"
                            disabled={isSending}
                            aria-label={`Add a comment to ${v.store_name || 'this visit'}`}
                          />
                          <button
                            onClick={() => handleAddPhotoComment(v.id, v.store_name || 'Store Visit')}
                            disabled={!pendingText.trim() || isSending}
                            className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] w-11 h-11 rounded-xl bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1 shrink-0"
                            title="Send comment"
                            aria-label="Send comment"
                          >
                            {isSending ? (
                              <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" /><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" /></svg>
                            ) : (
                              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.25}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M6 12 3.269 3.125A59.769 59.769 0 0 1 21.485 12 59.768 59.768 0 0 1 3.27 20.875L5.999 12Zm0 0h7.5" />
                              </svg>
                            )}
                          </button>
                        </div>
                      </div>
              </div>
            </div>
          );
        })()}
      </Drawer>
      {lightbox && <PhotoLightbox src={lightbox.src} alt={lightbox.alt} onClose={() => setLightbox(null)} />}
      {showUploadModal && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-start justify-center bg-black/40 backdrop-blur-sm sm:p-4 sm:overflow-y-auto"
          onClick={() => setShowUploadModal(false)}
        >
          <div
            className="bg-white shadow-xl w-full flex flex-col max-h-[100dvh] sm:max-h-[calc(100dvh-4rem)] sm:max-w-2xl sm:mt-8 sm:mb-8 sm:rounded-2xl rounded-t-2xl sheet-slide-up sm:animate-none"
            onClick={e => e.stopPropagation()}
          >
            <div className="sm:hidden flex justify-center pt-2.5 pb-1" aria-hidden="true">
              <span className="block w-10 h-1.5 rounded-full bg-slate-300" />
            </div>
            <div className="flex items-center justify-between px-4 sm:px-6 py-3 sm:py-4 border-b border-slate-100 sticky top-0 bg-white sm:rounded-t-2xl">
              <h3 className="text-base font-semibold text-slate-900">Add Market Visit</h3>
              <button
                type="button"
                onClick={() => setShowUploadModal(false)}
                className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] rounded-md text-slate-500 hover:text-slate-700 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                aria-label="Close"
              >
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" /></svg>
              </button>
            </div>
            <div
              className="p-4 sm:p-6 overflow-y-auto touch-scroll flex-1"
              style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}
            >
              <MarketVisitUpload
                onUploaded={() => {
                  setShowUploadModal(false);
                  refreshData(role).catch(() => {});
                }}
              />
            </div>
          </div>
        </div>
      )}
      {editingVisit && editVisitForm && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 backdrop-blur-sm sm:p-4"
          onClick={() => { setEditingVisit(null); setEditVisitForm(null); }}
        >
          <div
            className="bg-white shadow-xl w-full flex flex-col max-h-[100dvh] sm:max-h-[calc(100dvh-4rem)] sm:max-w-md sm:rounded-2xl rounded-t-2xl sheet-slide-up sm:animate-none"
            onClick={e => e.stopPropagation()}
          >
            <div className="sm:hidden flex justify-center pt-2.5 pb-1" aria-hidden="true">
              <span className="block w-10 h-1.5 rounded-full bg-slate-300" />
            </div>
            <div className="flex items-center justify-between px-4 sm:px-6 py-3 sm:py-4 border-b border-slate-100 sticky top-0 bg-white sm:rounded-t-2xl">
              <h3 className="text-base font-semibold text-slate-900">Edit Market Visit</h3>
              <button
                type="button"
                onClick={() => { setEditingVisit(null); setEditVisitForm(null); }}
                className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] rounded-md text-slate-500 hover:text-slate-700 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                aria-label="Close"
              >
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" /></svg>
              </button>
            </div>
            <div
              className="px-4 sm:px-6 py-5 space-y-4 overflow-y-auto touch-scroll flex-1"
              style={{ paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))' }}
            >
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Store name</label>
                <input type="text" value={editVisitForm.store_name} onChange={e => setEditVisitForm(f => f ? { ...f, store_name: e.target.value } : f)} className="w-full border border-slate-300 rounded-lg px-3 py-2.5 text-base sm:text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none" />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Address</label>
                <input type="text" value={editVisitForm.address} onChange={e => setEditVisitForm(f => f ? { ...f, address: e.target.value } : f)} className="w-full border border-slate-300 rounded-lg px-3 py-2.5 text-base sm:text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none" />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Visit date</label>
                <input type="date" value={editVisitForm.visit_date} onChange={e => setEditVisitForm(f => f ? { ...f, visit_date: e.target.value } : f)} className="w-full border border-slate-300 rounded-lg px-3 py-2.5 text-base sm:text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none" />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Note</label>
                <textarea rows={3} value={editVisitForm.note} onChange={e => setEditVisitForm(f => f ? { ...f, note: e.target.value } : f)} className="w-full border border-slate-300 rounded-lg px-3 py-2.5 text-base sm:text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none resize-none leading-snug" />
              </div>
              <div className="flex gap-3 pt-1 sticky bottom-0 bg-white -mx-4 sm:mx-0 px-4 sm:px-0 py-3 sm:py-0 border-t sm:border-0 border-slate-100">
                <button type="button" onClick={() => { setEditingVisit(null); setEditVisitForm(null); }} className="flex-1 py-3 sm:py-2.5 min-h-[44px] text-sm font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200">Cancel</button>
                <button type="button" onClick={handleSaveVisitEdit} disabled={savingVisit} className="flex-1 py-3 sm:py-2.5 min-h-[44px] text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50">
                  {savingVisit ? 'Saving…' : 'Save changes'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      <ConfirmDialog
        open={confirmState !== null}
        title={confirmState?.title ?? ''}
        description={confirmState?.description}
        confirmLabel={confirmState?.confirmLabel ?? 'Delete'}
        destructive
        onConfirm={() => { confirmState?.onConfirm(); }}
        onCancel={() => setConfirmState(null)}
      />
      {openDrawerFor && (() => {
        const sc = data?.scorecards.find(s => s.id === openDrawerFor.scorecardId);
        const r = sc?.retailers.find(x => x.rowId === openDrawerFor.rowId);
        if (!sc || !r) return null;
        return (
          <PortalCommentDrawer
            open={true}
            onClose={() => { setOpenDrawerFor(null); setDrawerHighlightId(null); }}
            scorecardId={openDrawerFor.scorecardId}
            rowId={openDrawerFor.rowId}
            retailerName={r.retailerName}
            scorecardName={sc.scorecardName}
            comments={r.comments ?? []}
            initialTypeFilter={openDrawerFor.typeFilter}
            initialView={openDrawerFor.view}
            focusComposer={openDrawerFor.focusComposer}
            highlightCommentId={drawerHighlightId}
            onCommentCreated={handleDrawerCommentCreated}
            onCommentUpdated={handleDrawerCommentUpdated}
            onCommentDeleted={handleDrawerCommentDeleted}
            onMarkRead={() => markRowSeen(openDrawerFor.scorecardId, openDrawerFor.rowId)}
            currentUserName={data?.contactName}
          />
        );
      })()}
    </div>
  );
}

