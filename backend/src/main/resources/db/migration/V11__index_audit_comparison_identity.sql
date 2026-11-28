-- Compare immutable scan identities without repeatedly parsing screenshot-heavy reports.
CREATE INDEX website_audits_comparison_identity_idx ON website_audits (
    website_id, mode, target_revision,
    (COALESCE(report::jsonb->>'scanKind', 'DISCOVERY')),
    (COALESCE(report::jsonb#>>'{scenarioSnapshot,id}', '')),
    (COALESCE(report::jsonb#>>'{scenarioSnapshot,version}', '')),
    id DESC
) WHERE state = 'COMPLETED';
