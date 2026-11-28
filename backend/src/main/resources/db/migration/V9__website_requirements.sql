CREATE TABLE website_requirements (
 id BIGSERIAL PRIMARY KEY,
 website_id BIGINT NOT NULL REFERENCES websites(id) ON DELETE CASCADE,
 target_revision BIGINT NOT NULL,
 title VARCHAR(120) NOT NULL,
 description VARCHAR(4000) NOT NULL,
 task_path VARCHAR(1000) NOT NULL,
 scenario_id BIGINT REFERENCES website_scenarios(id) ON DELETE SET NULL,
 scenario_version BIGINT,
 step_numbers TEXT NOT NULL CHECK (jsonb_typeof(step_numbers::jsonb)='array'),
 version BIGINT NOT NULL DEFAULT 1 CHECK (version>0),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX website_requirements_site_idx ON website_requirements(website_id,id);
