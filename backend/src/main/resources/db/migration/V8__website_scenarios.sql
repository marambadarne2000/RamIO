CREATE TABLE website_scenarios (
    id BIGSERIAL PRIMARY KEY,
    website_id BIGINT NOT NULL REFERENCES websites(id) ON DELETE CASCADE,
    target_revision BIGINT NOT NULL,
    name VARCHAR(80) NOT NULL,
    definition TEXT NOT NULL CHECK (jsonb_typeof(definition::jsonb) = 'object'),
    version BIGINT NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX website_scenario_name_unique ON website_scenarios(website_id,lower(name));
CREATE INDEX website_scenarios_site_idx ON website_scenarios(website_id,updated_at DESC,id DESC);
ALTER TABLE website_audits ADD COLUMN scenario_request TEXT CHECK (scenario_request IS NULL OR jsonb_typeof(scenario_request::jsonb)='object');
