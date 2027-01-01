-- +goose Up

ALTER TABLE household ADD COLUMN category_suggestion TEXT NOT NULL DEFAULT 'most_recent'
  CHECK (category_suggestion IN ('most_recent', 'most_common'));
