import type { IconType } from 'react-icons';
import { FiHome, FiCamera, FiMapPin, FiUsers, FiTrendingUp, FiSliders, FiShoppingCart, FiCheckSquare, FiDollarSign, FiTruck, FiTag } from 'react-icons/fi';

export type NavItem = { href: string; label: string; description?: string };
export type NavSection = { key: string; label: string; icon: IconType; href?: string; items?: NavItem[] };

const HOME: NavSection = { key: 'home', label: 'Home', icon: FiHome, href: '/admin/home' };
const BRANDS: NavSection = { key: 'brands', label: 'Brands', icon: FiTag, href: '/admin/brands' };
const TASKS: NavSection = { key: 'tasks', label: 'Tasks', icon: FiCheckSquare, href: '/admin/tasks' };
const RETAILERS: NavSection = { key: 'retailers', label: 'Retailers', icon: FiShoppingCart, href: '/admin/retailers' };
const DISTRIBUTORS: NavSection = { key: 'distributors', label: 'Distributors', icon: FiTruck, href: '/admin/distributors' };
const SALES_ITEMS: NavItem[] = [
  { href: '/admin/listings', label: 'Listings', description: 'Every item at every retailer, with its route to market' },
  { href: '/admin/category-reviews', label: 'Category reviews', description: 'What is coming up and what is due' },
  { href: '/admin/promotions', label: 'Promotions', description: 'Promo dates week by week' },
];
const SALES_KAM: NavSection = { key: 'sales', label: 'Sales', icon: FiDollarSign, items: SALES_ITEMS };
const SALES: NavSection = {
  ...SALES_KAM,
  items: [...SALES_ITEMS, { href: '/admin/products', label: 'Products', description: 'UPCs, case packs and costs' }],
};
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
  ADMIN: [HOME, TASKS, BRANDS, VISITS, RETAILERS, DISTRIBUTORS, SALES, STORES, CLIENTS, INSIGHTS, SETUP],
  KEY_ACCOUNT_MANAGER: [BRANDS, TASKS, RETAILERS, VISITS, DISTRIBUTORS, SALES_KAM],
  FIELD_SALES_REP: [VISITS, TASKS],
};

export const PAGE_TITLES: Record<string, string> = {
  '/admin/home': 'Home',
  '/admin/brands': 'Brands',
  '/admin/dashboard': 'Scorecards',
  '/admin/tasks': 'Tasks',
  '/admin/retailers': 'Retailers',
  '/admin/distributors': 'Distributors',
  '/admin/products': 'Products',
  '/admin/listings': 'Listings',
  '/admin/category-reviews': 'Category reviews',
  '/admin/promotions': 'Promotions',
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
  // Scorecards live under Brands.
  if (section.key === 'brands' && pathname.startsWith('/admin/dashboard')) return true;
  if (section.href) return pathname.startsWith(section.href);
  return !!section.items?.some(i => pathname.startsWith(i.href));
}
