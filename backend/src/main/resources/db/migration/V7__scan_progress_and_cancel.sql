ALTER TABLE website_audits ADD COLUMN progress TEXT;
ALTER TABLE website_audits DROP CONSTRAINT website_audits_state_check;
ALTER TABLE website_audits ADD CONSTRAINT website_audits_state_check CHECK (state IN ('RUNNING','COMPLETED','FAILED','CANCELLED'));
