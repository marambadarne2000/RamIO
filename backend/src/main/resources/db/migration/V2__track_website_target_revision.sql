ALTER TABLE websites
    ADD COLUMN target_revision BIGINT NOT NULL DEFAULT 0 CHECK (target_revision >= 0);
