-- Brand pages: the brand's story, its attachments, and the shopper-facing
-- product details (photo, tags). A brand is a scorecard, so everything hangs
-- off user_scorecards.
-- No client policies: all access goes through /api/admin/brands with the service role.
CREATE TABLE IF NOT EXISTS brand_profiles (
  scorecard_id UUID PRIMARY KEY REFERENCES user_scorecards(id) ON DELETE CASCADE,
  about TEXT NOT NULL DEFAULT '',
  story TEXT NOT NULL DEFAULT '',
  mission TEXT NOT NULL DEFAULT '',
  website TEXT NOT NULL DEFAULT '',
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE brand_profiles ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS brand_files (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  scorecard_id UUID NOT NULL REFERENCES user_scorecards(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  storage_path TEXT NOT NULL UNIQUE,
  size_bytes BIGINT NOT NULL DEFAULT 0,
  uploaded_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_brand_files_scorecard ON brand_files (scorecard_id, created_at DESC);
ALTER TABLE brand_files ENABLE ROW LEVEL SECURITY;

ALTER TABLE products ADD COLUMN IF NOT EXISTS description TEXT NOT NULL DEFAULT '';
ALTER TABLE products ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT '';
ALTER TABLE products ADD COLUMN IF NOT EXISTS tags TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE products ADD COLUMN IF NOT EXISTS photo_path TEXT;

-- "What's new" posts by the team. Everything else in that feed is worked out.
CREATE TABLE IF NOT EXISTS brand_updates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  scorecard_id UUID NOT NULL REFERENCES user_scorecards(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_brand_updates_scorecard ON brand_updates (scorecard_id, created_at DESC);
ALTER TABLE brand_updates ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS category_reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  retailer TEXT NOT NULL,
  category TEXT NOT NULL,
  submission_date DATE,
  meeting_date DATE,
  reset_date DATE,
  submitted BOOLEAN NOT NULL DEFAULT false,
  done BOOLEAN NOT NULL DEFAULT false,
  scorecard_ids UUID[] NOT NULL DEFAULT '{}',
  notes TEXT NOT NULL DEFAULT '',
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE category_reviews ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS promotions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  scorecard_id UUID NOT NULL REFERENCES user_scorecards(id) ON DELETE CASCADE,
  retailer TEXT NOT NULL,
  type TEXT NOT NULL,
  items TEXT NOT NULL DEFAULT '',
  offer TEXT NOT NULL DEFAULT '',
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (end_date >= start_date)
);
CREATE INDEX IF NOT EXISTS idx_promotions_dates ON promotions (start_date, end_date);
ALTER TABLE promotions ENABLE ROW LEVEL SECURITY;

-- Item numbers a distributor or retailer uses. item_key is a product id, or the
-- scorecard column when the item has no product record.
CREATE TABLE IF NOT EXISTS listing_codes (
  scorecard_id UUID NOT NULL REFERENCES user_scorecards(id) ON DELETE CASCADE,
  row_id TEXT NOT NULL,
  item_key TEXT NOT NULL,
  dist_code TEXT NOT NULL DEFAULT '',
  retailer_code TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (scorecard_id, row_id, item_key)
);
ALTER TABLE listing_codes ENABLE ROW LEVEL SECURITY;

INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('brand-files', 'brand-files', false, 26214400)
ON CONFLICT (id) DO NOTHING;
