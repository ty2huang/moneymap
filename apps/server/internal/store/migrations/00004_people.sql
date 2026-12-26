-- +goose Up

-- Who may open the household, besides what the cloud says about them. People who were removed have a row too, even if
-- nobody knew their identity: the cloud repeats a removal, and that mustn't undo a later invite.
CREATE TABLE people (
  user_id           TEXT PRIMARY KEY CHECK (user_id <> ''),
  identity          BLOB, -- moneymap.identity.v1.Identity, or NULL if they were removed
  known_since_ms    INTEGER NOT NULL, -- when it first got this identity, or the last one if they were removed. 0 for none
  removed_at_ms     INTEGER NOT NULL -- the last time, by the cloud's clock, or 0
) STRICT;

CREATE TABLE invites (
  key               BLOB PRIMARY KEY CHECK (length(key) = 32),
  made_at           INTEGER NOT NULL, -- in seconds since 1970
  used_by           TEXT, -- a user_id
  used_identity     BLOB, -- the id of the identity that they used it with
  CHECK ((used_by IS NULL) = (used_identity IS NULL))
) STRICT;
