-- +goose Up

-- Who may open the household, besides what the cloud says about them. People who were removed keep a row, so that a
-- household that knows anyone never goes back to only asking the cloud.
CREATE TABLE people (
  user_id           TEXT PRIMARY KEY CHECK (user_id <> ''),
  identity          BLOB, -- moneymap.identity.v1.Identity, or NULL once removed
  removed_at_ms     INTEGER NOT NULL -- the last time, by the cloud's clock, or 0
) STRICT;

CREATE TABLE invites (
  key               BLOB PRIMARY KEY CHECK (length(key) = 32),
  made_at           INTEGER NOT NULL, -- in seconds since 1970
  used_by           TEXT -- a user_id
) STRICT;
