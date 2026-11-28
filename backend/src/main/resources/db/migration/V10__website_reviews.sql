CREATE TABLE website_reviews (
 id BIGSERIAL PRIMARY KEY,
 website_id BIGINT NOT NULL REFERENCES websites(id) ON DELETE CASCADE,
 target_revision BIGINT NOT NULL,
 kind VARCHAR(16) NOT NULL CHECK (kind IN ('CODE','REQUIREMENTS')),
 report TEXT NOT NULL CHECK (jsonb_typeof(report::jsonb)='object'),
 imports TEXT NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(imports::jsonb)='object'),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX website_reviews_latest ON website_reviews(website_id,kind,id DESC);
