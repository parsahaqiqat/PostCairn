ALTER TABLE api_keys
    ADD COLUMN allowed_networks inet[] NOT NULL DEFAULT '{}',
    ADD COLUMN recipient_domains text[] NOT NULL DEFAULT '{}',
    ADD COLUMN rotated_at timestamptz,
    ADD COLUMN last_used_at timestamptz,
    ADD CHECK (cardinality(allowed_networks) <= 16),
    ADD CHECK (cardinality(recipient_domains) <= 32);
