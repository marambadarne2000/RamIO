ALTER TABLE website_audits ADD COLUMN mode VARCHAR(16) NOT NULL DEFAULT 'STATIC' CHECK (mode IN ('STATIC','BROWSER'));
CREATE INDEX idx_audit_mode_latest ON website_audits(website_id,mode,id DESC);
