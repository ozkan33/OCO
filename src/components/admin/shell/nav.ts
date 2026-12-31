import type { IconType } from 'react-icons';
import { FiHome, FiGrid, FiCamera, FiMapPin, FiUsers, FiTrendingUp, FiSliders, FiShoppingCart, FiCheckSquare } from 'react-icons/fi';

export type NavItem = { href: string; label: string; description?: string };
export type NavSection = { key: string; label: string; icon: IconType; href?: string; items?: NavItem[] };

const HOME: NavSection = { key: 'home', label: 'Home', icon: FiHome, href: '/admin/home' };
const SCORECARDS: NavSection = { key: 'scorecards', label: 'Scorecards', icon: FiGrid, href: '/admin/dashboard' };
const TASKS: NavSection = { key: 'tasks', label: 'Tasks', icon: FiCheckSquare, href: '/admin/tasks' };
const RETAILERS: NavSection = { key: 'retailers', label: 'Retailers', icon: FiShoppingCart, href: '/admin/retailers' };
const VISITS: NavSection = { key: 'visits', label: 'Visits', icon: FiCamera, href: '/admin/market-visits' };
const STORES: NavSection = { key: 'stores', label: 'Stores', icon: FiMapPin, href: '/admin/stores' };
const CLIENTS: NavSection = { key: 'clients', label: 'Clients', icon: FiUsers, href: '/admin/clients' };
const INSIGHTS: NavSection = {
  key: 'insights',
  label: 'Insights',
  icon: FiTrendingUp,
  items: [
    { href: '/admin/activity', label: 'Activity', description: 'Sign-ins and time spent in the app' },
    { href: '/admin/visitors', label: 'Visitors', description: 'Traffic to the public website' },
  ],
};
const SETUP: NavSection = {
  key: 'setup',
  label: 'Setup',
  icon: FiSliders,
  items: [
    { href: '/admin/client-logos', label: 'Logos', description: 'Brand and retailer logos on the public site' },
    { href: '/admin/config', label: 'Config', description: 'Choices in scorecard dropdowns, like 3B Contact' },
  ],
};

// Middleware enforces the same per-role restriction; hiding links avoids dead UI.
export const NAV_BY_ROLE: Record<string, NavSection[]> = {
  ADMIN: [HOME, TASKS, SCORECARDS, RETAILERS, VISITS, STORES, CLIENTS, INSIGHTS, SETUP],
  KEY_ACCOUNT_MANAGER: [SCORECARDS, TASKS, RETAILERS, VISITS],
  FIELD_SALES_REP: [VISITS, TASKS],
};

export const PAGE_TITLES: Record<string, string> = {
  '/admin/home': 'Home',
  '/admin/dashboard': 'Scorecards',
  '/admin/tasks': 'Tasks',
  '/admin/retailers': 'Retailers',
  '/admin/market-visits': 'Market Visits',
  '/admin/stores': 'Store Directory',
  '/admin/clients': 'Clients and team',
  '/admin/activity': 'Activity',
  '/admin/visitors': 'Visitors',
  '/admin/client-logos': 'Logos',
  '/admin/config': 'Config',
  '/admin/settings': 'Settings',
};

export function isSectionActive(section: NavSection, pathname: string): boolean {
  if (section.href) return pathname.startsWith(section.href);
  return !!section.items?.some(i => pathname.startsWith(i.href));
}
