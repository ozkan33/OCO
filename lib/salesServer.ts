import { z } from 'zod';
import { PROMO_TYPES, type CategoryReview, type Promotion } from './sales';

const day = z.string().date('Choose a date');
const optionalDay = z.string().nullable().transform(v => v || null).pipe(day.nullable());
const retailer = z.string().trim().min(1, 'Retailer is required').max(200);

export const reviewSchema = z.object({
  retailer,
  category: z.string().trim().min(1, 'Category is required').max(120),
  submission: optionalDay, meeting: optionalDay, reset: optionalDay,
  submitted: z.boolean(), done: z.boolean(),
  scorecardIds: z.array(z.string().uuid()).max(100),
  notes: z.string().trim().max(5000),
}).refine(r => r.submission || r.meeting || r.reset, 'Add at least one date')
  .transform(r => ({
    retailer: r.retailer, category: r.category, submission_date: r.submission, meeting_date: r.meeting, reset_date: r.reset,
    submitted: r.submitted, done: r.done, scorecard_ids: r.scorecardIds, notes: r.notes,
  }));
export const mapReview = (r: any): CategoryReview => ({
  id: r.id, retailer: r.retailer, category: r.category, submission: r.submission_date, meeting: r.meeting_date, reset: r.reset_date,
  submitted: r.submitted, done: r.done, scorecardIds: r.scorecard_ids ?? [], notes: r.notes,
});

export const promoSchema = z.object({
  scorecardId: z.string().uuid('Choose a brand'),
  retailer,
  type: z.enum(PROMO_TYPES as [string, ...string[]]),
  items: z.string().trim().max(500), offer: z.string().trim().max(200),
  start: day, end: day,
  notes: z.string().trim().max(5000),
}).refine(p => p.end >= p.start, 'The end date is before the start date')
  .transform(p => ({ scorecard_id: p.scorecardId, retailer: p.retailer, type: p.type, items: p.items, offer: p.offer, start_date: p.start, end_date: p.end, notes: p.notes }));
export const mapPromo = (r: any): Promotion => ({
  id: r.id, scorecardId: r.scorecard_id, retailer: r.retailer, type: r.type, items: r.items, offer: r.offer, start: r.start_date, end: r.end_date, notes: r.notes,
});
