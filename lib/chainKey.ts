// Client-safe: shared by Home, the retailer pages and their APIs.
export const chainKey = (name: string) => name.toUpperCase().replace(/[^A-Z0-9]/g, '');

export const SCORECARD_SYSTEM_KEYS = new Set([
  'name', 'priority', 'retail_price', 'category_review_date', 'buyer', 'store_count',
  'route_to_market', 'hq_location', 'cmg', 'brand_lead', 'comments', '_delete_row', 'notes',
]);

export const STATUS_COLOR: Record<string, string> = {
  Authorized: '#10b981',
  'In Process': '#6366f1',
  Presented: '#8b5cf6',
  'Meeting Secured': '#f59e0b',
  'Category Review': '#14b8a6',
  'Open Review': '#0ea5e9',
  'In/Out': '#eab308',
  'On Hold': '#ec4899',
  'Buyer Passed': '#ef4444',
  Discontinued: '#94a3b8',
};
