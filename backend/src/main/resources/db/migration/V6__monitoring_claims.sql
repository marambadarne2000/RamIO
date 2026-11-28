-- Short transactions claim work without holding a database connection during HTTP.
CREATE TABLE monitoring_claims (
    website_id BIGINT PRIMARY KEY REFERENCES websites(id) ON DELETE CASCADE,
    owner UUID NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL
);
