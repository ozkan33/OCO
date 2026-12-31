-- Sellable items (one per UPC) for each brand. Scorecard columns are broader
-- product lines, so column_key optionally says which one an item belongs to.
-- Case cost and margin are computed from unit_cost, never stored.
-- No client policies: all access goes through /api/products with the service role.
CREATE TABLE IF NOT EXISTS products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  scorecard_id UUID NOT NULL REFERENCES user_scorecards(id) ON DELETE CASCADE,
  column_key TEXT,
  name TEXT NOT NULL,
  size TEXT NOT NULL DEFAULT '',
  upc TEXT,
  sku TEXT,
  units_per_case INTEGER CHECK (units_per_case > 0),
  unit_cost NUMERIC(12, 6) CHECK (unit_cost >= 0),
  srp NUMERIC(10, 2) CHECK (srp >= 0),
  active BOOLEAN NOT NULL DEFAULT true,
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_products_brand_upc ON products (scorecard_id, upc) WHERE upc IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_products_brand_name_size ON products (scorecard_id, lower(name), lower(size));

ALTER TABLE products ENABLE ROW LEVEL SECURITY;
