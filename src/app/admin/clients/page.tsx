'use client';

import { useEffect, useState } from 'react';
import { useBrands } from '@/hooks/useBrands';
import AdminHeader from '@/components/admin/AdminHeader';
import { FiPlus, FiEdit2, FiTrash2, FiCopy, FiCheck, FiEye, FiEyeOff, FiClock, FiUserX, FiUserCheck, FiRefreshCw, FiX, FiMail, FiBell, FiBellOff } from 'react-icons/fi';
import { Fragment } from 'react';
import WeeklySummaryCard from '@/components/portal/WeeklySummaryCard';
import { PageHeader, Segmented, btn } from '@/components/ui/kit';
import { ALL_ROLES, Role, ROLE_LABELS } from '../../../../lib/rbac';

// Admins are provisioned out-of-band; the admin UI only creates portal users.
const ROLE_BADGE: Record<Role, string> = {
  ADMIN: 'bg-slate-900 text-white',
  KEY_ACCOUNT_MANAGER: 'bg-violet-50 text-violet-700',
  FIELD_SALES_REP: 'bg-amber-50 text-amber-700',
  BRAND: 'bg-blue-50 text-blue-700',
};
const ASSIGNABLE_ROLES = ALL_ROLES.filter(r => r !== Role.ADMIN);

interface Assignment { scorecardId: string; productColumns: string[]; }
interface LatestSummary {
  week_of: string;
  generated_at: string;
  generated_by: 'cron' | 'manual';
}
interface BrandUser {
  id: string; brand_name: string; contact_name: string; email: string; role: Role | null;
  is_active: boolean; must_change_password: boolean; created_at: string; last_login: string | null;
  assignments: { scorecard_id: string; product_columns: string[]; brand_name: string }[];
  latest_summary: LatestSummary | null;
  last_email_sent_at: string | null;
  weekly_email_enabled: boolean;
}
interface Scorecard { id: string; title: string; columns: any[]; rowCount: number; }

export default function ClientsPage() {
  const { brands } = useBrands();
  const [user, setUser] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [brandUsers, setBrandUsers] = useState<BrandUser[]>([]);
  const [audience, setAudience] = useState<'clients' | 'team'>('clients');
  const isTeam = (u: BrandUser) => (u.role ? u.role !== Role.BRAND : !u.brand_name);
  const teamUsers = brandUsers.filter(isTeam);
  const clientUsers = brandUsers.filter(u => !isTeam(u));
  const visibleUsers = audience === 'team' ? teamUsers : clientUsers;
  const [scorecards, setScorecards] = useState<Scorecard[]>([]);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState<string | null>(null);
  const [twoFaReset, setTwoFaReset] = useState<'idle' | 'confirm' | 'working' | 'done' | 'error'>('idle');
  const [error, setError] = useState<string | null>(null);

  // Form state (shared between create and edit)
  const [formEmail, setFormEmail] = useState('');
  const [formName, setFormName] = useState('');
  const [formBrand, setFormBrand] = useState('');
  const [formPassword, setFormPassword] = useState('');
  const [formRole, setFormRole] = useState<Role>(Role.BRAND);
  const [formAssignments, setFormAssignments] = useState<Assignment[]>([]);
  const [showPassword, setShowPassword] = useState(false);
  const [createdUser, setCreatedUser] = useState<{ email: string; tempPassword: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Password confirmation state
  const [confirmAction, setConfirmAction] = useState<{ type: 'create' | 'delete' | 'permanent-delete'; id?: string; name?: string } | null>(null);
  const [confirmPassword, setConfirmPassword] = useState('');
  const [confirmError, setConfirmError] = useState('');
  const [confirmLoading, setConfirmLoading] = useState(false);

  // Login sessions state
  const [selectedUserSessions, setSelectedUserSessions] = useState<string | null>(null);
  const [sessions, setSessions] = useState<any[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(false);

  // Weekly summary regeneration state
  // Keyed on brand_name because the summary is brand-scoped — so sibling
  // rows of the same brand can reflect the shared "updating" state in a
  // subtle way (muted hint) while only the clicked anchor row spins.
  const [regeneratingBrand, setRegeneratingBrand] = useState<string | null>(null);
  const [regenPickerFor, setRegenPickerFor] = useState<string | null>(null);
  const [regenResult, setRegenResult] = useState<{
    brand: string;
    weekOf: string;
    stats: { visitCount?: number; storeCount?: number; statusChangeCount?: number; scorecardNoteCount?: number };
    summary: string;
  } | null>(null);
  const [regenError, setRegenError] = useState<string | null>(null);

  // Returns the Monday on or before the given date, as YYYY-MM-DD (UTC).
  const mondayOfISO = (date: Date): string => {
    const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
    const day = d.getUTCDay();
    const diff = (day + 6) % 7;
    d.setUTCDate(d.getUTCDate() - diff);
    return d.toISOString().slice(0, 10);
  };
  const thisWeekMonday = mondayOfISO(new Date());
  const lastWeekMonday = (() => {
    const d = new Date();
    d.setUTCDate(d.getUTCDate() - 7);
    return mondayOfISO(d);
  })();

  const runRegenerate = async (brandName: string, weekOf: string) => {
    if (regeneratingBrand) return;
    setRegeneratingBrand(brandName);
    setRegenError(null);
    setRegenPickerFor(null);
    try {
      const res = await fetch('/api/admin/weekly-summary/regenerate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ brand_name: brandName, week_of: weekOf }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body?.error || 'Failed to regenerate');
      setRegenResult({
        brand: body.brand,
        weekOf: body.week_of,
        stats: body.stats || {},
        summary: body.summary || '',
      });
      // Optimistically update the latest-summary indicator for every user of
      // this brand. The server has already persisted it as "manual" — this
      // just avoids a refetch so the pill flips to "Manual · today" instantly.
      const nowISO = new Date().toISOString();
      setBrandUsers(prev => prev.map(u => u.brand_name === brandName
        ? { ...u, latest_summary: { week_of: body.week_of, generated_at: nowISO, generated_by: 'manual' } }
        : u));
    } catch (err) {
      setRegenError(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setRegeneratingBrand(null);
    }
  };

  const handleRegenerateSummary = (brandName: string) => {
    setRegenPickerFor(brandName);
  };

  // Weekly email state — per-user. Each row has its own send button so the
  // admin can email a specific contact without spamming the rest of the brand.
  interface EmailTarget { userId: string; brand: string; email: string; name: string }
  const [emailingUserId, setEmailingUserId] = useState<string | null>(null);
  const [emailPickerFor, setEmailPickerFor] = useState<EmailTarget | null>(null);
  const [emailResult, setEmailResult] = useState<{
    brand: string;
    weekOf: string;
    sent: number;
    recipients?: Array<{ email: string; name: string }>;
    skipped?: boolean;
    reason?: string;
    partialError?: string;
  } | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);

  const runSendEmail = async (target: EmailTarget, weekOf: string) => {
    if (emailingUserId) return;
    setEmailingUserId(target.userId);
    setEmailError(null);
    setEmailPickerFor(null);
    try {
      const res = await fetch('/api/admin/weekly-summary/send-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          brand_name: target.brand,
          week_of: weekOf,
          recipient_email: target.email,
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body?.error || 'Failed to send email');
      setEmailResult({
        brand: body.brand,
        weekOf: body.week_of,
        sent: body.sent || 0,
        recipients: body.recipients,
        skipped: body.skipped,
        reason: body.reason,
        partialError: body.partial_error,
      });
      // Optimistic per-user indicator update — only flip the row we sent to.
      if (!body.skipped && (body.sent || 0) > 0) {
        const nowISO = new Date().toISOString();
        setBrandUsers(prev => prev.map(u => u.id === target.userId
          ? { ...u, last_email_sent_at: nowISO }
          : u));
      }
    } catch (err) {
      setEmailError(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setEmailingUserId(null);
    }
  };

  const handleSendEmail = (target: EmailTarget) => {
    setEmailPickerFor(target);
  };

  // Per-brand weekly-email opt-out. Turning a brand off blocks BOTH the Monday
  // cron auto-send and the manual per-contact send (enforced server-side in
  // sendWeeklySummaryEmail); the toggle here just drives the DB flag + UI.
  const [togglingBrand, setTogglingBrand] = useState<string | null>(null);
  const toggleBrandEmails = async (brandName: string, enabled: boolean) => {
    if (togglingBrand) return;
    setTogglingBrand(brandName);
    setEmailError(null);
    // Optimistic: flip every row of this brand.
    setBrandUsers(prev => prev.map(u => u.brand_name === brandName ? { ...u, weekly_email_enabled: enabled } : u));
    try {
      const res = await fetch('/api/admin/brand-email-prefs', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ brand_name: brandName, enabled }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body?.error || 'Failed to update email setting');
      }
    } catch (err) {
      // Roll back on failure.
      setBrandUsers(prev => prev.map(u => u.brand_name === brandName ? { ...u, weekly_email_enabled: !enabled } : u));
      setEmailError(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setTogglingBrand(null);
    }
  };

  // Edit-specific state
  const [editResetPassword, setEditResetPassword] = useState(false);
  const [editNewPassword, setEditNewPassword] = useState('');
  const [editIsActive, setEditIsActive] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const [userRes, usersRes, scRes] = await Promise.all([
          fetch('/api/auth/me', { credentials: 'include' }),
          fetch('/api/admin/brand-users', { credentials: 'include' }),
          fetch('/api/scorecards', { credentials: 'include' }),
        ]);
        if (userRes.ok) { const d = await userRes.json(); setUser(d.user); }
        if (usersRes.ok) setBrandUsers(await usersRes.json());
        // Always use API as primary source for scorecard IDs (needed for portal).
        // Enrich with localStorage titles if available (localStorage has
        // user-friendly names that match the dashboard sidebar).
        if (scRes.ok) {
          const apiData = await scRes.json();
          let localNames = new Map<string, string>();
          try {
            const local = JSON.parse(localStorage.getItem('scorecards') || '[]');
            local.forEach((s: any) => { if (s.id && (s.name || s.title)) localNames.set(s.id, s.name || s.title); });
          } catch { /* */ }

          const all = apiData.map((s: any) => ({
            id: s.id,
            title: localNames.get(s.id) || s.title || 'Untitled',
            columns: s.data?.columns || [],
            rowCount: s.data?.rows?.length || 0,
          }));

          // Filter out ghost scorecards (auto-save artifacts with no real data)
          const filtered = all.filter((sc: Scorecard) => {
            const t = sc.title.toLowerCase().trim();
            if (/^\d+\s*retailers?$/i.test(t)) return false;
            if (t === 'untitled' || t === 'untitled scorecard') return false;
            return true;
          });

          setScorecards(filtered.sort((a: Scorecard, b: Scorecard) => a.title.localeCompare(b.title)));
        }
      } catch { /* silent */ }
      setLoading(false);
    })();
  }, []);

  const resetForm = () => {
    setFormEmail(''); setFormName(''); setFormBrand(''); setFormPassword('');
    setFormRole(Role.BRAND); setFormAssignments([]); setShowPassword(false); setError(null);
  };

  const handleCreateWithConfirm = () => {
    setError(null);
    // Brand name is only required for BRAND users. Internal roles (KAM/FSR) are
    // not scoped to a single brand.
    const missingBrand = formRole === Role.BRAND && !formBrand;
    if (!formEmail || !formName || !formPassword || missingBrand) {
      setError('All required fields must be filled.'); return;
    }
    if (formPassword.length < 8) {
      setError('Password must be at least 8 characters.'); return;
    }
    setConfirmAction({ type: 'create' });
    setConfirmPassword('');
    setConfirmError('');
  };

  const handleCreate = async () => {
    setSubmitting(true);
    try {
      const res = await fetch('/api/admin/brand-users', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
        body: JSON.stringify({
          email: formEmail, contactName: formName, brandName: formBrand,
          tempPassword: formPassword, role: formRole, scorecardAssignments: formRole === Role.BRAND ? formAssignments : [],
        }),
      });
      if (!res.ok) { const d = await res.json(); setError(d.error || 'Failed'); setSubmitting(false); return; }
      const created = await res.json();
      setCreatedUser({ email: created.email, tempPassword: created.tempPassword });
      // Refresh list
      const listRes = await fetch('/api/admin/brand-users', { credentials: 'include' });
      if (listRes.ok) setBrandUsers(await listRes.json());
    } catch { setError('Failed to create user.'); }
    setSubmitting(false);
  };

  const editingUser = brandUsers.find(u => u.id === showEditModal);
  const editingTeam = !!editingUser && isTeam(editingUser);

  const openEditModal = (bu: BrandUser) => {
    setFormName(bu.contact_name);
    setFormBrand(bu.brand_name);
    setFormEmail(bu.email);
    setFormAssignments((bu.assignments || []).map(a => ({ scorecardId: a.scorecard_id, productColumns: a.product_columns || [] })));
    setEditIsActive(bu.is_active);
    setEditResetPassword(false);
    setEditNewPassword('');
    setShowPassword(false);
    setTwoFaReset('idle');
    setError(null);
    setShowEditModal(bu.id);
  };

  const handleEdit = async () => {
    if (!showEditModal) return;
    setError(null);
    if (!formName.trim()) { setError('Contact name is required.'); return; }
    if (!editingTeam && !formBrand) { setError('Choose a brand for this client.'); return; }
    if (editResetPassword && editNewPassword.length < 8) { setError('New password must be at least 8 characters.'); return; }
    setSubmitting(true);
    try {
      // Update profile and assignments
      const res = await fetch(`/api/admin/brand-users/${showEditModal}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
        body: JSON.stringify({
          contactName: formName, brandName: formBrand, isActive: editIsActive,
          scorecardAssignments: editingTeam ? undefined : formAssignments,
        }),
      });
      if (!res.ok) { const d = await res.json(); setError(d.error || 'Update failed'); setSubmitting(false); return; }

      // Reset password if requested
      if (editResetPassword && editNewPassword) {
        const pwRes = await fetch(`/api/admin/brand-users/${showEditModal}/reset-password`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
          body: JSON.stringify({ newPassword: editNewPassword }),
        });
        if (!pwRes.ok) { setError('The other changes were saved, but the password was not reset. Please try again.'); setSubmitting(false); return; }
      }

      // Refresh list
      const listRes = await fetch('/api/admin/brand-users', { credentials: 'include' });
      if (listRes.ok) setBrandUsers(await listRes.json());
      setShowEditModal(null); resetForm();
    } catch { setError('Update failed.'); }
    setSubmitting(false);
  };

  const handleReset2FA = async () => {
    if (!showEditModal) return;
    if (twoFaReset !== 'confirm') { setTwoFaReset('confirm'); return; }
    setTwoFaReset('working');
    try {
      const res = await fetch(`/api/admin/brand-users/${showEditModal}/reset-2fa`, { method: 'POST', credentials: 'include' });
      setTwoFaReset(res.ok ? 'done' : 'error');
    } catch { setTwoFaReset('error'); }
  };

  const handleDelete = async (id: string) => {
    setConfirmAction({ type: 'delete', id });
    setConfirmPassword('');
    setConfirmError('');
  };

  const executeDelete = async (id: string) => {
    const res = await fetch(`/api/admin/brand-users/${id}`, { method: 'DELETE', credentials: 'include' });
    if (res.ok) {
      setBrandUsers(prev => prev.map(u => u.id === id ? { ...u, is_active: false } : u));
    }
  };

  const viewSessions = async (userId: string) => {
    if (selectedUserSessions === userId) { setSelectedUserSessions(null); return; }
    setSelectedUserSessions(userId);
    setLoadingSessions(true);
    try {
      const res = await fetch(`/api/admin/login-sessions?user_id=${userId}&limit=20`, { credentials: 'include' });
      if (res.ok) setSessions(await res.json());
    } catch { /* silent */ }
    setLoadingSessions(false);
  };

  const handlePermanentDelete = (bu: BrandUser) => {
    setConfirmAction({ type: 'permanent-delete', id: bu.id, name: `${bu.contact_name} (${bu.brand_name})` });
    setConfirmPassword('');
    setConfirmError('');
  };

  const executePermanentDelete = async (id: string) => {
    const res = await fetch(`/api/admin/brand-users/${id}`, { method: 'DELETE', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ permanent: true }) });
    if (res.ok) setBrandUsers(prev => prev.filter(u => u.id !== id));
  };

  const [reactivatingId, setReactivatingId] = useState<string | null>(null);
  const handleReactivate = async (id: string) => {
    if (reactivatingId) return;
    setReactivatingId(id);
    try {
      const res = await fetch(`/api/admin/brand-users/${id}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
        body: JSON.stringify({ isActive: true }),
      });
      if (res.ok) setBrandUsers(prev => prev.map(u => u.id === id ? { ...u, is_active: true } : u));
    } finally {
      setReactivatingId(null);
    }
  };

  const handleConfirmAction = async () => {
    if (!confirmPassword.trim()) { setConfirmError('Please enter your password.'); return; }
    setConfirmLoading(true);
    setConfirmError('');
    try {
      const res = await fetch('/api/auth/verify-password', {
        method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: confirmPassword }),
      });
      if (!res.ok) { setConfirmError('Incorrect password.'); setConfirmLoading(false); return; }

      // Password verified — execute the action
      if (confirmAction?.type === 'create') {
        await handleCreate();
      } else if (confirmAction?.type === 'delete' && confirmAction.id) {
        await executeDelete(confirmAction.id);
      } else if (confirmAction?.type === 'permanent-delete' && confirmAction.id) {
        await executePermanentDelete(confirmAction.id);
      }
      setConfirmAction(null);
      setConfirmPassword('');
    } catch {
      setConfirmError('Verification failed.');
    }
    setConfirmLoading(false);
  };

  const getProductColumns = (scorecardId: string) => {
    const sc = scorecards.find(s => s.id === scorecardId);
    if (!sc) return [];
    return sc.columns.filter((c: any) => c.isDefault !== true && c.key !== 'comments' && c.key !== '_delete_row');
  };

  const toggleScorecardAssignment = (scorecardId: string) => {
    setFormAssignments(prev => {
      const exists = prev.find(a => a.scorecardId === scorecardId);
      if (exists) return prev.filter(a => a.scorecardId !== scorecardId);
      return [...prev, { scorecardId, productColumns: getProductColumns(scorecardId).map((c: any) => c.key) }];
    });
  };

  const toggleProductColumn = (scorecardId: string, colKey: string) => {
    setFormAssignments(prev => prev.map(a => {
      if (a.scorecardId !== scorecardId) return a;
      const has = a.productColumns.includes(colKey);
      return { ...a, productColumns: has ? a.productColumns.filter(k => k !== colKey) : [...a.productColumns, colKey] };
    }));
  };

  if (loading) return <div className="min-h-screen flex items-center justify-center bg-slate-50"><div className="animate-spin rounded-full h-10 w-10 border-2 border-slate-200 border-t-blue-600" /></div>;
  if (!user) return <div className="min-h-screen flex items-center justify-center bg-slate-50"><p className="text-slate-500">Unauthorized</p></div>;

  return (
    <div className="min-h-screen bg-slate-50">
      <AdminHeader />

      <main className="mx-auto max-w-[1600px] px-4 py-6 sm:px-8 sm:py-8">
        <div className="mb-6 space-y-5">
          <PageHeader
            eyebrow="Directory"
            title="Clients and team"
            description="Brand client logins for the portal, and 3B team accounts."
            actions={
              <button onClick={() => { resetForm(); if (audience === 'team') setFormRole(Role.KEY_ACCOUNT_MANAGER); setCreatedUser(null); setShowCreateModal(true); }} className={btn.primary}>
                <FiPlus className="w-4 h-4" /> {audience === 'team' ? 'Add team member' : 'Add client'}
              </button>
            }
          />
          <Segmented
            value={audience}
            onChange={setAudience}
            options={[
              { value: 'clients', label: 'Brand clients', count: clientUsers.length },
              { value: 'team', label: '3B team', count: teamUsers.length },
            ]}
          />
        </div>

        {/* Users table */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-100 bg-slate-50 whitespace-nowrap">
                <th className="text-left px-4 py-3 text-xs font-semibold text-slate-500 uppercase">Brand</th>
                <th className="text-left px-4 py-3 text-xs font-semibold text-slate-500 uppercase">Contact</th>
                <th className="text-left px-4 py-3 text-xs font-semibold text-slate-500 uppercase">Account type</th>
                <th className="text-left px-4 py-3 text-xs font-semibold text-slate-500 uppercase">Scorecards</th>
                <th className="text-left px-4 py-3 text-xs font-semibold text-slate-500 uppercase">Status</th>
                <th className="text-left px-4 py-3 text-xs font-semibold text-slate-500 uppercase">Last Login</th>
                {audience === 'clients' && <th className="text-left px-4 py-3 text-xs font-semibold text-slate-500 uppercase">Weekly Summary</th>}
                <th className="text-right px-4 py-3 text-xs font-semibold text-slate-500 uppercase">Actions</th>
              </tr>
            </thead>
            <tbody>
              {visibleUsers.length === 0 ? (
                <tr><td colSpan={8} className="px-4 py-12 text-center text-slate-400">{audience === 'team' ? 'No team accounts yet.' : 'No brand clients yet. Click \u201cAdd client\u201d to create one.'}</td></tr>
              ) : (() => {
                // Sort so same-brand users are adjacent, then contact name.
                // The summary is brand-scoped in the DB, so every row of the
                // same brand shares the same `latest_summary` indicator and
                // regenerating from any row updates it for everyone. The
                // email button still uses anchor semantics to avoid sending
                // duplicate emails per row of the same brand.
                const sorted = [...visibleUsers].sort((a, b) => {
                  const brandCmp = a.brand_name.localeCompare(b.brand_name);
                  return brandCmp !== 0 ? brandCmp : a.contact_name.localeCompare(b.contact_name);
                });
                const brandCounts = new Map<string, number>();
                sorted.forEach(u => brandCounts.set(u.brand_name, (brandCounts.get(u.brand_name) || 0) + 1));
                const fmtRelative = (iso: string) => {
                  const then = new Date(iso).getTime();
                  const now = Date.now();
                  const diffMs = Math.max(0, now - then);
                  const mins = Math.floor(diffMs / 60000);
                  if (mins < 1) return 'just now';
                  if (mins < 60) return `${mins}m ago`;
                  const hrs = Math.floor(mins / 60);
                  if (hrs < 24) return `${hrs}h ago`;
                  const days = Math.floor(hrs / 24);
                  if (days < 7) return `${days}d ago`;
                  const weeks = Math.floor(days / 7);
                  if (weeks < 5) return `${weeks}w ago`;
                  const months = Math.floor(days / 30);
                  return `${months}mo ago`;
                };
                return sorted.map(bu => {
                  const brandUserCount = brandCounts.get(bu.brand_name) || 1;
                  const isShared = brandUserCount > 1;
                  const isThisBrandRegenerating = regeneratingBrand === bu.brand_name;
                  const ls = bu.latest_summary;
                  // Encode the AI-summary provenance into the regenerate button
                  // (dot overlay) and a brand-anchor-only relative-time label
                  // beneath the actions row. This dedupes the signal across
                  // same-brand rows and removes the floating pill that was
                  // competing with the icon group.
                  const summaryStatus: 'manual' | 'cron' | 'never' = ls
                    ? (ls.generated_by === 'manual' ? 'manual' : 'cron')
                    : 'never';
                  const summaryDotCls =
                    summaryStatus === 'manual' ? 'bg-purple-500 ring-white'
                    : summaryStatus === 'cron' ? 'bg-slate-300 ring-white'
                    : 'bg-white border border-amber-400 ring-white';
                  const summaryRelative = ls ? fmtRelative(ls.generated_at) : 'Never generated';
                  const summaryTooltip = ls
                    ? `Last AI summary: ${new Date(ls.generated_at).toLocaleString()}\n${ls.generated_by === 'manual' ? 'Manually regenerated by an admin' : 'Generated automatically by Monday cron'}\nWeek of ${ls.week_of}\n\nClick to regenerate now${isShared ? ` (shared across ${brandUserCount} ${bu.brand_name} users)` : ''}.`
                    : `No AI summary has been generated yet for this brand.\n\nClick to generate now${isShared ? ` (shared across ${brandUserCount} ${bu.brand_name} users)` : ''}.`;
                  return (
                <Fragment key={bu.id}>
                  <tr className="border-b border-slate-50 hover:bg-slate-50/50">
                    <td className="px-4 py-3 font-semibold text-slate-900 whitespace-nowrap">{bu.brand_name || <span className="font-normal text-slate-300">—</span>}</td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className="font-medium text-slate-800">{bu.contact_name}</div>
                      <div className="text-xs text-slate-500">{bu.email}</div>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${bu.role ? ROLE_BADGE[bu.role] : 'bg-rose-50 text-rose-700'}`}>
                        {bu.role ? ROLE_LABELS[bu.role] : 'No role'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-500">{bu.role === Role.KEY_ACCOUNT_MANAGER || bu.role === Role.ADMIN ? 'All' : bu.role === Role.FIELD_SALES_REP ? 'None' : bu.assignments?.length || 0}</td>
                    <td className="px-4 py-3">
                      {bu.is_active
                        ? bu.must_change_password
                          ? <span className="text-xs font-medium text-amber-600 bg-amber-50 px-2 py-0.5 rounded-full">Pending</span>
                          : <span className="text-xs font-medium text-green-700 bg-green-50 px-2 py-0.5 rounded-full">Active</span>
                        : <span className="text-xs font-medium text-slate-400 bg-slate-100 px-2 py-0.5 rounded-full">Inactive</span>}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-400 whitespace-nowrap">{bu.last_login ? new Date(bu.last_login).toLocaleDateString() : 'Never'}</td>
                    {audience === 'clients' && (
                    <td className="px-4 py-3 whitespace-nowrap">
                        <div className="flex flex-col items-start gap-1.5">
                          <span
                            className={`text-xs ${
                              summaryStatus === 'manual' ? 'text-purple-600 font-medium'
                              : summaryStatus === 'never' ? 'text-amber-600 font-medium'
                              : 'text-slate-500'
                            }`}
                            title={summaryTooltip}
                          >
                            {summaryRelative}
                            {summaryStatus === 'manual' ? ' (manual)' : ''}
                          </span>
                          <button
                            onClick={() => toggleBrandEmails(bu.brand_name, bu.weekly_email_enabled === false)}
                            disabled={togglingBrand === bu.brand_name}
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium transition-colors disabled:opacity-50 ${
                              bu.weekly_email_enabled === false ? 'bg-rose-50 text-rose-600 hover:bg-rose-100' : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                            }`}
                            title={bu.weekly_email_enabled === false
                              ? `Weekly "Week in Review" emails are OFF for ${bu.brand_name}. No Monday auto-send or manual send will go out to this brand. Click to turn on.`
                              : `Weekly "Week in Review" emails are ON for ${bu.brand_name} (Monday auto-send). Click to turn off.`}
                            aria-label={`Weekly emails for ${bu.brand_name} are ${bu.weekly_email_enabled === false ? 'off' : 'on'}. Click to turn ${bu.weekly_email_enabled === false ? 'on' : 'off'}.`}
                          >
                            {togglingBrand === bu.brand_name
                              ? <FiRefreshCw className="w-3 h-3 animate-spin" />
                              : bu.weekly_email_enabled === false ? <FiBellOff className="w-3 h-3" /> : <FiBell className="w-3 h-3" />}
                            {bu.weekly_email_enabled === false ? 'Emails off' : 'Emails on'}
                          </button>
                        </div>
                    </td>
                    )}
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1">
                        <button onClick={() => viewSessions(bu.id)} className={`transition-colors p-1.5 rounded-md ${selectedUserSessions === bu.id ? 'text-blue-600 bg-blue-50' : 'text-slate-400 hover:text-blue-600 hover:bg-slate-100'}`} title="Login History"><FiClock className="w-4 h-4" /></button>
                        {audience === 'clients' && (<>
                        <button
                          onClick={() => handleRegenerateSummary(bu.brand_name)}
                          disabled={isThisBrandRegenerating}
                          className="relative text-slate-400 hover:text-purple-600 hover:bg-purple-50 transition-colors p-1.5 rounded-md disabled:opacity-50"
                          title={summaryTooltip}
                          aria-label={`Regenerate AI summary. ${summaryRelative}, ${summaryStatus === 'manual' ? 'manual' : summaryStatus === 'cron' ? 'automatic' : 'never generated'}.`}
                        >
                          <FiRefreshCw className={`w-4 h-4 ${isThisBrandRegenerating ? 'animate-spin' : ''}`} />
                          {!isThisBrandRegenerating && (
                            <span
                              className={`absolute top-0.5 right-0.5 h-2 w-2 rounded-full ring-2 ${summaryDotCls}`}
                              aria-hidden="true"
                            />
                          )}
                        </button>
                        <button
                          onClick={() => handleSendEmail({ userId: bu.id, brand: bu.brand_name, email: bu.email, name: bu.contact_name })}
                          disabled={emailingUserId === bu.id || !bu.is_active || bu.weekly_email_enabled === false}
                          className={`transition-colors p-1.5 rounded-md disabled:opacity-40 disabled:cursor-not-allowed hover:text-emerald-700 hover:bg-emerald-50 ${
                            bu.last_email_sent_at ? 'text-emerald-600' : 'text-slate-400'
                          }`}
                          title={bu.weekly_email_enabled === false
                            ? `Weekly emails are turned OFF for ${bu.brand_name}. Turn them on (bell icon) to email this contact.`
                            : !bu.is_active
                            ? 'Reactivate this contact to email them'
                            : bu.last_email_sent_at
                              ? `Re-email this week's AI summary to ${bu.contact_name} (last sent ${new Date(bu.last_email_sent_at).toLocaleString()})`
                              : `Email this week's AI summary to ${bu.contact_name} (not sent yet)`}
                        >
                          {emailingUserId === bu.id ? (
                            <FiRefreshCw className="w-4 h-4 animate-spin" />
                          ) : (
                            <FiMail className="w-4 h-4" />
                          )}
                        </button>
                        </>)}
                        <button onClick={() => openEditModal(bu)} className="text-slate-400 hover:text-blue-600 hover:bg-slate-100 transition-colors p-1.5 rounded-md" title="Edit"><FiEdit2 className="w-4 h-4" /></button>
                        <span className="mx-1 h-5 w-px bg-slate-200" aria-hidden="true" />
                        {bu.is_active
                          ? <button onClick={() => handleDelete(bu.id)} className="text-slate-400 hover:text-amber-600 hover:bg-amber-50 transition-colors p-1.5 rounded-md" title="Deactivate (user can't log in)"><FiUserX className="w-4 h-4" /></button>
                          : <button onClick={() => handleReactivate(bu.id)} disabled={reactivatingId === bu.id} aria-busy={reactivatingId === bu.id} className="text-slate-400 hover:text-green-600 hover:bg-green-50 transition-colors p-1.5 rounded-md disabled:opacity-50 disabled:cursor-not-allowed" title="Reactivate user"><FiUserCheck className={`w-4 h-4 ${reactivatingId === bu.id ? 'animate-pulse' : ''}`} /></button>
                        }
                        <button onClick={() => handlePermanentDelete(bu)} className="text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors p-1.5 rounded-md" title="Delete permanently"><FiTrash2 className="w-4 h-4" /></button>
                        </div>
                    </td>
                  </tr>
                  {selectedUserSessions === bu.id && (
                    <tr>
                      <td colSpan={8} className="px-4 py-3 bg-slate-50">
                        <div className="border border-slate-200 rounded-lg overflow-hidden">
                          <div className="px-4 py-2 bg-slate-100 border-b border-slate-200 flex items-center justify-between">
                            <h4 className="text-xs font-semibold text-slate-600 uppercase tracking-wide">Login History — {bu.contact_name}</h4>
                            <button onClick={() => setSelectedUserSessions(null)} className="text-xs text-slate-400 hover:text-slate-600">&times; Close</button>
                          </div>
                          {loadingSessions ? (
                            <div className="px-4 py-6 text-center"><div className="animate-spin rounded-full h-5 w-5 border-2 border-slate-200 border-t-blue-600 mx-auto" /></div>
                          ) : sessions.length === 0 ? (
                            <div className="px-4 py-6 text-center text-xs text-slate-400">No login sessions recorded yet.</div>
                          ) : (
                            <table className="w-full text-xs">
                              <thead>
                                <tr className="border-b border-slate-100">
                                  <th className="text-left px-3 py-2 font-semibold text-slate-500">Login Time</th>
                                  <th className="text-left px-3 py-2 font-semibold text-slate-500">Logout Time</th>
                                  <th className="text-left px-3 py-2 font-semibold text-slate-500">Duration</th>
                                  <th className="text-left px-3 py-2 font-semibold text-slate-500">IP</th>
                                  <th className="text-left px-3 py-2 font-semibold text-slate-500">2FA</th>
                                  <th className="text-left px-3 py-2 font-semibold text-slate-500">Trusted</th>
                                </tr>
                              </thead>
                              <tbody>
                                {sessions.map((s: any) => (
                                  <tr key={s.id} className="border-b border-slate-50">
                                    <td className="px-3 py-2 text-slate-700">{new Date(s.login_at).toLocaleString()}</td>
                                    <td className="px-3 py-2 text-slate-500">{s.logout_at ? new Date(s.logout_at).toLocaleString() : <span className="text-green-600 font-medium">Active</span>}</td>
                                    <td className="px-3 py-2 text-slate-500">{s.duration_minutes != null ? `${Math.round(s.duration_minutes)} min` : '—'}</td>
                                    <td className="px-3 py-2 text-slate-400 font-mono">{s.ip_address || '—'}</td>
                                    <td className="px-3 py-2">{s.two_factor_used ? <span className="text-green-600">Yes</span> : <span className="text-slate-300">No</span>}</td>
                                    <td className="px-3 py-2">{s.device_trusted ? <span className="text-blue-600">Yes</span> : <span className="text-slate-300">No</span>}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          )}
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
                  );
                });
              })()}
            </tbody>
          </table>
        </div>
      </main>

      {/* Regenerate Summary — Week Picker */}
      {regenPickerFor && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4" role="dialog" aria-modal="true">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md">
            <div className="px-6 py-4 border-b border-slate-200">
              <h3 className="text-base font-semibold text-slate-900">Regenerate weekly summary</h3>
              <p className="text-xs text-slate-500 mt-0.5">Pick the week to summarize for <span className="font-medium text-slate-700">{regenPickerFor}</span>.</p>
            </div>
            <div className="p-4 space-y-2">
              <button
                onClick={() => runRegenerate(regenPickerFor, thisWeekMonday)}
                disabled={regeneratingBrand === regenPickerFor}
                aria-busy={regeneratingBrand === regenPickerFor}
                className="w-full text-left px-4 py-3 rounded-lg border border-slate-200 hover:border-purple-300 hover:bg-purple-50/40 transition-colors disabled:opacity-60 disabled:cursor-not-allowed disabled:hover:border-slate-200 disabled:hover:bg-transparent"
              >
                <div className="text-sm font-semibold text-slate-900">This week</div>
                <div className="text-xs text-slate-500 mt-0.5">
                  {regeneratingBrand === regenPickerFor
                    ? 'Generating…'
                    : `Monday ${thisWeekMonday} onwards (in progress)`}
                </div>
              </button>
              <button
                onClick={() => runRegenerate(regenPickerFor, lastWeekMonday)}
                disabled={regeneratingBrand === regenPickerFor}
                aria-busy={regeneratingBrand === regenPickerFor}
                className="w-full text-left px-4 py-3 rounded-lg border border-slate-200 hover:border-purple-300 hover:bg-purple-50/40 transition-colors disabled:opacity-60 disabled:cursor-not-allowed disabled:hover:border-slate-200 disabled:hover:bg-transparent"
              >
                <div className="text-sm font-semibold text-slate-900">Last completed week</div>
                <div className="text-xs text-slate-500 mt-0.5">
                  {regeneratingBrand === regenPickerFor
                    ? 'Generating…'
                    : `Monday ${lastWeekMonday} — what the Monday cron would generate`}
                </div>
              </button>
            </div>
            <div className="px-6 py-3 border-t border-slate-200 flex justify-end">
              <button
                onClick={() => setRegenPickerFor(null)}
                className="px-4 py-2 text-sm font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-50 rounded-lg"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Regenerate Summary — Error Toast */}
      {regenError && (
        <div className="fixed bottom-6 right-6 z-50 max-w-md bg-red-50 border border-red-200 rounded-xl shadow-lg p-4 flex items-start gap-3">
          <div className="flex-1">
            <h4 className="text-sm font-semibold text-red-900">Summary regeneration failed</h4>
            <p className="text-xs text-red-700 mt-0.5">{regenError}</p>
          </div>
          <button onClick={() => setRegenError(null)} className="text-red-400 hover:text-red-600 p-1 rounded-md">
            <FiX className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Regenerate Summary — Preview Modal */}
      {regenResult && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4" role="dialog" aria-modal="true">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-2xl max-h-[90vh] flex flex-col">
            <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4">
              <div>
                <h3 className="text-base font-semibold text-slate-900">Summary regenerated</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {regenResult.brand} · week of {regenResult.weekOf} · this is what your client will see on their portal
                </p>
              </div>
              <button
                onClick={() => setRegenResult(null)}
                className="text-slate-400 hover:text-slate-600 p-1.5 rounded-md hover:bg-slate-100"
                title="Close"
              >
                <FiX className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-6 bg-slate-50">
              <WeeklySummaryCard
                summary={{
                  weekOf: regenResult.weekOf,
                  markdown: regenResult.summary,
                  stats: regenResult.stats,
                  generatedAt: new Date().toISOString(),
                }}
              />
            </div>
            <div className="px-6 py-3 border-t border-slate-200 flex justify-end">
              <button
                onClick={() => setRegenResult(null)}
                className="px-4 py-2 text-sm font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 transition-colors"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Send Weekly Email — Week Picker (per recipient) */}
      {emailPickerFor && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4" role="dialog" aria-modal="true">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md">
            <div className="px-6 py-4 border-b border-slate-200">
              <h3 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                <FiMail className="w-4 h-4 text-emerald-600" /> Email weekly AI summary
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Sends the existing AI-generated recap to <span className="font-medium text-slate-700">{emailPickerFor.name}</span> only — <span className="font-mono text-slate-600">{emailPickerFor.email}</span>. Other {emailPickerFor.brand} contacts won&apos;t receive this send.
              </p>
            </div>
            <div className="p-4 space-y-2">
              <button
                onClick={() => runSendEmail(emailPickerFor, lastWeekMonday)}
                disabled={emailingUserId === emailPickerFor.userId}
                aria-busy={emailingUserId === emailPickerFor.userId}
                className="w-full text-left px-4 py-3 rounded-lg border border-slate-200 hover:border-emerald-300 hover:bg-emerald-50/40 transition-colors disabled:opacity-60 disabled:cursor-not-allowed disabled:hover:border-slate-200 disabled:hover:bg-transparent"
              >
                <div className="text-sm font-semibold text-slate-900">Last completed week</div>
                <div className="text-xs text-slate-500 mt-0.5">
                  {emailingUserId === emailPickerFor.userId
                    ? 'Sending…'
                    : `Week of ${lastWeekMonday} — matches the Monday cron`}
                </div>
              </button>
              <button
                onClick={() => runSendEmail(emailPickerFor, thisWeekMonday)}
                disabled={emailingUserId === emailPickerFor.userId}
                aria-busy={emailingUserId === emailPickerFor.userId}
                className="w-full text-left px-4 py-3 rounded-lg border border-slate-200 hover:border-emerald-300 hover:bg-emerald-50/40 transition-colors disabled:opacity-60 disabled:cursor-not-allowed disabled:hover:border-slate-200 disabled:hover:bg-transparent"
              >
                <div className="text-sm font-semibold text-slate-900">This week (in progress)</div>
                <div className="text-xs text-slate-500 mt-0.5">
                  {emailingUserId === emailPickerFor.userId
                    ? 'Sending…'
                    : `Week of ${thisWeekMonday} — only if already generated`}
                </div>
              </button>
              <div className="text-[11px] text-slate-400 px-1 pt-1">
                No summary exists? Regenerate it first from the purple refresh icon.
              </div>
            </div>
            <div className="px-6 py-3 border-t border-slate-200 flex justify-end">
              <button
                onClick={() => setEmailPickerFor(null)}
                className="px-4 py-2 text-sm font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-50 rounded-lg"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Send Weekly Email — Error Toast */}
      {emailError && (
        <div className="fixed bottom-6 right-6 z-50 max-w-md bg-red-50 border border-red-200 rounded-xl shadow-lg p-4 flex items-start gap-3">
          <div className="flex-1">
            <h4 className="text-sm font-semibold text-red-900">Weekly email failed</h4>
            <p className="text-xs text-red-700 mt-0.5">{emailError}</p>
          </div>
          <button onClick={() => setEmailError(null)} className="text-red-400 hover:text-red-600 p-1 rounded-md">
            <FiX className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Send Weekly Email — Result Toast */}
      {emailResult && (
        <div className="fixed bottom-6 right-6 z-50 max-w-md bg-white border border-emerald-200 rounded-xl shadow-lg p-4 flex items-start gap-3">
          <div className="flex-1">
            <h4 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <FiMail className="w-4 h-4 text-emerald-600" />
              {emailResult.skipped
                ? 'Nothing to send'
                : emailResult.sent === 0
                  ? 'Sent to 0 contacts'
                  : `Sent to ${emailResult.sent} contact${emailResult.sent === 1 ? '' : 's'}`}
            </h4>
            <p className="text-xs text-slate-500 mt-0.5">
              {emailResult.brand} · week of {emailResult.weekOf}
              {emailResult.skipped && emailResult.reason ? ` — ${emailResult.reason}` : ''}
            </p>
            {emailResult.recipients && emailResult.recipients.length > 0 && (
              <ul className="mt-2 space-y-0.5 text-xs text-slate-600">
                {emailResult.recipients.map((r) => (
                  <li key={r.email}>• {r.email}</li>
                ))}
              </ul>
            )}
            {emailResult.partialError && (
              <p className="text-xs text-amber-700 mt-2">Some sends failed: {emailResult.partialError}</p>
            )}
          </div>
          <button onClick={() => setEmailResult(null)} className="text-slate-400 hover:text-slate-600 p-1 rounded-md">
            <FiX className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Create Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-lg max-h-[90vh] overflow-y-auto" role="dialog" aria-modal="true">
            <div className="px-6 py-4 border-b border-slate-200">
              <h2 className="text-lg font-bold text-slate-900">{createdUser ? 'Client Created' : 'Add New Client'}</h2>
            </div>

            {createdUser ? (
              <div className="px-6 py-6 space-y-4">
                <div className="bg-green-50 border border-green-200 rounded-lg p-4">
                  <p className="text-sm font-semibold text-green-800 mb-2">Account created successfully!</p>
                  <p className="text-sm text-green-700">Share these credentials with your client:</p>
                </div>
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-500 mb-1">Email</label>
                    <p className="text-sm font-mono text-slate-900 bg-slate-50 rounded px-3 py-2">{createdUser.email}</p>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-500 mb-1">Temporary Password</label>
                    <div className="flex items-center gap-2">
                      <p className="flex-1 text-sm font-mono text-slate-900 bg-slate-50 rounded px-3 py-2">{createdUser.tempPassword}</p>
                      <button onClick={() => { navigator.clipboard.writeText(createdUser.tempPassword); setCopied(true); setTimeout(() => setCopied(false), 2000); }} className="p-2 text-slate-500 hover:text-blue-600 transition-colors">
                        {copied ? <FiCheck className="w-4 h-4 text-green-600" /> : <FiCopy className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                  <p className="text-xs text-amber-600 bg-amber-50 rounded-lg p-3">The user will be asked to change this password on first login. This is the only time the password will be shown.</p>
                </div>
                <button onClick={() => { setShowCreateModal(false); setCreatedUser(null); resetForm(); }} className="w-full py-2.5 bg-blue-600 text-white font-semibold rounded-lg hover:bg-blue-700">Done</button>
              </div>
            ) : (
              <div className="px-6 py-5 space-y-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Role *</label>
                  <select value={formRole} onChange={e => setFormRole(e.target.value as Role)} className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none">
                    {ASSIGNABLE_ROLES.map(r => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
                  </select>
                  <p className="mt-1 text-xs text-slate-500">
                    {formRole === Role.BRAND && 'External brand client — sees their brand\'s scorecard, master scorecard, and market visits.'}
                    {formRole === Role.KEY_ACCOUNT_MANAGER && 'Internal employee — sees scorecard, master scorecard, and market visits.'}
                    {formRole === Role.FIELD_SALES_REP && 'Internal employee — sees only market visits.'}
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">
                      Brand {formRole === Role.BRAND ? '*' : <span className="text-slate-400 font-normal">(optional)</span>}
                    </label>
                    <select value={formBrand} onChange={e => setFormBrand(e.target.value)} className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none">
                      <option value="">{formRole === Role.BRAND ? 'Select brand...' : 'None'}</option>
                      {brands.map(b => <option key={b} value={b}>{b}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">Contact Name *</label>
                    <input type="text" value={formName} onChange={e => setFormName(e.target.value)} placeholder="Jane Doe" className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none" />
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Email *</label>
                  <input type="email" value={formEmail} onChange={e => setFormEmail(e.target.value)} placeholder="jane@brand.com" className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Temporary Password *</label>
                  <div className="relative">
                    <input type={showPassword ? 'text' : 'password'} value={formPassword} onChange={e => setFormPassword(e.target.value)} placeholder="Min 8 characters" className="w-full border border-slate-300 rounded-lg px-3 py-2 pr-10 text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none" />
                    <button type="button" onClick={() => setShowPassword(!showPassword)} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600">
                      {showPassword ? <FiEyeOff className="w-4 h-4" /> : <FiEye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {formRole === Role.BRAND && (
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-2">Assign Scorecards</label>
                  {scorecards.length === 0 ? (
                    <p className="text-xs text-slate-400">No scorecards available. Create one in the Dashboard first.</p>
                  ) : (
                    <div className="space-y-2 max-h-48 overflow-y-auto border border-slate-200 rounded-lg p-3">
                      {scorecards.map(sc => {
                        const isAssigned = formAssignments.some(a => a.scorecardId === sc.id);
                        const productCols = getProductColumns(sc.id);
                        return (
                          <div key={sc.id} className="border-b border-slate-100 pb-2 last:border-0 last:pb-0">
                            <label className="flex items-center gap-2 cursor-pointer">
                              <input type="checkbox" checked={isAssigned} onChange={() => toggleScorecardAssignment(sc.id)} className="rounded border-slate-300 text-blue-600 focus:ring-blue-500" />
                              <div className="flex-1 min-w-0">
                                <span className="text-sm font-medium text-slate-700">{sc.title}</span>
                                <span className="text-xs text-slate-400 ml-1">({sc.rowCount} retailers, {productCols.length} products)</span>
                              </div>
                            </label>
                            {isAssigned && productCols.length > 0 && (
                              <div className="ml-6 mt-1 flex flex-wrap gap-1">
                                {productCols.map((col: any) => {
                                  const assignment = formAssignments.find(a => a.scorecardId === sc.id);
                                  const isSelected = assignment?.productColumns.includes(col.key);
                                  return (
                                    <button key={col.key} type="button" onClick={() => toggleProductColumn(sc.id, col.key)}
                                      className={`px-2 py-0.5 text-xs rounded-full border transition-colors ${isSelected ? 'bg-blue-100 text-blue-700 border-blue-300' : 'bg-white text-slate-500 border-slate-200 hover:border-blue-300'}`}>
                                      {col.name}
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
                )}

                {error && <p className="text-sm text-red-600 font-medium">{error}</p>}

                <div className="flex gap-3 pt-2">
                  <button onClick={() => { setShowCreateModal(false); resetForm(); }} className="flex-1 py-2.5 text-sm font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200">Cancel</button>
                  <button onClick={handleCreateWithConfirm} disabled={submitting} className="flex-1 py-2.5 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50">
                    {submitting ? 'Creating...' : 'Create Client'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Edit Modal */}
      {showEditModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-lg max-h-[90vh] overflow-y-auto" role="dialog" aria-modal="true">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">{editingTeam ? 'Edit team member' : 'Edit client'}</h2>
              <button onClick={() => { setShowEditModal(null); resetForm(); }} className="text-slate-400 hover:text-slate-600 text-xl">&times;</button>
            </div>
            <div className="px-6 py-5 space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Brand{editingTeam && <span className="font-normal text-slate-400"> (optional)</span>}</label>
                  <select value={formBrand} onChange={e => setFormBrand(e.target.value)} className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none">
                    <option value="">{editingTeam ? 'No brand' : 'Select brand...'}</option>
                    {brands.map(b => <option key={b} value={b}>{b}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Contact Name</label>
                  <input type="text" value={formName} onChange={e => setFormName(e.target.value)} className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none" />
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Email</label>
                <p className="text-sm text-slate-500 bg-slate-50 rounded-lg px-3 py-2">{formEmail}</p>
              </div>

              {/* Status toggle */}
              <div className="flex items-center justify-between bg-slate-50 rounded-lg px-4 py-3">
                <div>
                  <p className="text-sm font-medium text-slate-700">Account Status</p>
                  <p className="text-xs text-slate-400">{editIsActive ? 'User can log in' : 'User is blocked from logging in'}</p>
                </div>
                <button onClick={() => setEditIsActive(!editIsActive)}
                  className={`relative w-11 h-6 rounded-full transition-colors ${editIsActive ? 'bg-green-500' : 'bg-slate-300'}`}>
                  <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${editIsActive ? 'translate-x-5' : ''}`} />
                </button>
              </div>

              {/* Reset Password */}
              <div className="border border-slate-200 rounded-lg overflow-hidden">
                <button onClick={() => setEditResetPassword(!editResetPassword)}
                  className="w-full flex items-center justify-between px-4 py-3 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors">
                  <span>Reset Password</span>
                  <svg className={`w-4 h-4 text-slate-400 transition-transform ${editResetPassword ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5" /></svg>
                </button>
                {editResetPassword && (
                  <div className="px-4 pb-3 pt-1 border-t border-slate-100">
                    <div className="relative">
                      <input type={showPassword ? 'text' : 'password'} value={editNewPassword} onChange={e => setEditNewPassword(e.target.value)} placeholder="New password (min 8 chars)" className="w-full border border-slate-300 rounded-lg px-3 py-2 pr-10 text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none" />
                      <button type="button" onClick={() => setShowPassword(!showPassword)} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600">
                        {showPassword ? <FiEyeOff className="w-4 h-4" /> : <FiEye className="w-4 h-4" />}
                      </button>
                    </div>
                    <p className="text-xs text-amber-600 mt-2">User will be forced to change this password on next login.</p>
                  </div>
                )}
              </div>

              {/* Reset 2FA */}
              <div className="border border-slate-200 rounded-lg px-4 py-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-700">Reset two-factor authentication</p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {twoFaReset === 'done'
                      ? 'Done. The user is signed out everywhere and must set up a new authenticator at next sign-in.'
                      : twoFaReset === 'error'
                      ? 'Reset failed. Please try again.'
                      : 'For a lost phone with no recovery codes. Removes their authenticator, recovery codes, trusted devices and passkeys.'}
                  </p>
                </div>
                {twoFaReset !== 'done' && (
                  <button type="button" onClick={handleReset2FA} disabled={twoFaReset === 'working'}
                    className="flex-shrink-0 px-3 py-1.5 text-xs font-medium text-red-600 bg-red-50 rounded-lg hover:bg-red-100 transition-colors disabled:opacity-50">
                    {twoFaReset === 'confirm' ? 'Confirm reset' : twoFaReset === 'working' ? 'Resetting...' : 'Reset 2FA'}
                  </button>
                )}
              </div>

              {!editingTeam && (
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-2">Scorecard Access</label>
                <div className="space-y-2 max-h-48 overflow-y-auto border border-slate-200 rounded-lg p-3">
                  {scorecards.map(sc => {
                    const isAssigned = formAssignments.some(a => a.scorecardId === sc.id);
                    const productCols = getProductColumns(sc.id);
                    return (
                      <div key={sc.id} className="border-b border-slate-100 pb-2 last:border-0 last:pb-0">
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input type="checkbox" checked={isAssigned} onChange={() => toggleScorecardAssignment(sc.id)} className="rounded border-slate-300 text-blue-600 focus:ring-blue-500" />
                          <div className="flex-1 min-w-0">
                            <span className="text-sm font-medium text-slate-700">{sc.title}</span>
                            {productCols.length > 0 && (
                              <span className="text-xs text-slate-400 ml-1">— {productCols.slice(0, 3).map((c: any) => c.name).join(', ')}{productCols.length > 3 ? ` +${productCols.length - 3} more` : ''}</span>
                            )}
                          </div>
                          <span className="text-xs text-slate-400 shrink-0">({productCols.length} products)</span>
                        </label>
                        {isAssigned && productCols.length > 0 && (
                          <div className="ml-6 mt-1 flex flex-wrap gap-1">
                            {productCols.map((col: any) => {
                              const assignment = formAssignments.find(a => a.scorecardId === sc.id);
                              const isSelected = assignment?.productColumns.includes(col.key);
                              return (
                                <button key={col.key} type="button" onClick={() => toggleProductColumn(sc.id, col.key)}
                                  className={`px-2 py-0.5 text-xs rounded-full border transition-colors ${isSelected ? 'bg-blue-100 text-blue-700 border-blue-300' : 'bg-white text-slate-500 border-slate-200 hover:border-blue-300'}`}>
                                  {col.name}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
              )}

              {error && <p className="text-sm text-red-600 font-medium">{error}</p>}

              <div className="flex gap-3 pt-2">
                <button onClick={() => { setShowEditModal(null); resetForm(); }} className="flex-1 py-2.5 text-sm font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200">Cancel</button>
                <button onClick={handleEdit} disabled={submitting} className="flex-1 py-2.5 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50">
                  {submitting ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Password Confirmation Modal */}
      {confirmAction && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm flex items-center justify-center z-50">
          <div className="bg-white rounded-2xl shadow-xl p-6 w-full max-w-sm border border-slate-200">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 rounded-full bg-amber-50 flex items-center justify-center flex-shrink-0">
                <svg className="w-5 h-5 text-amber-600" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M16.5 10.5V6.75a4.5 4.5 0 1 0-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 0 0 2.25-2.25v-6.75a2.25 2.25 0 0 0-2.25-2.25H6.75a2.25 2.25 0 0 0-2.25 2.25v6.75a2.25 2.25 0 0 0 2.25 2.25Z" /></svg>
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">Confirm with Password</h3>
                <p className="text-xs text-slate-500">
                  {confirmAction.type === 'create' && 'Enter your password to create this user.'}
                  {confirmAction.type === 'delete' && 'Enter your password to deactivate this user.'}
                  {confirmAction.type === 'permanent-delete' && `Enter your password to permanently delete ${confirmAction.name}.`}
                </p>
              </div>
            </div>
            <input
              type="password"
              value={confirmPassword}
              onChange={e => { setConfirmPassword(e.target.value); setConfirmError(''); }}
              placeholder="Your admin password"
              className="w-full border border-slate-200 rounded-lg px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent mb-2"
              autoFocus
              onKeyDown={e => e.key === 'Enter' && handleConfirmAction()}
            />
            {confirmError && <p className="text-xs text-red-500 mb-2">{confirmError}</p>}
            <div className="flex gap-3 mt-3">
              <button
                onClick={() => { setConfirmAction(null); setConfirmPassword(''); setConfirmError(''); }}
                className="flex-1 py-2.5 text-sm font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200"
              >Cancel</button>
              <button
                onClick={handleConfirmAction}
                disabled={confirmLoading || !confirmPassword.trim()}
                className={`flex-1 py-2.5 text-sm font-semibold text-white rounded-lg disabled:opacity-50 ${
                  confirmAction.type === 'permanent-delete' ? 'bg-red-600 hover:bg-red-700' : 'bg-blue-600 hover:bg-blue-700'
                }`}
              >
                {confirmLoading ? 'Verifying...' : 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
