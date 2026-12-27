-- +goose Up

-- The steps in Getting Started that they marked as done themselves.
ALTER TABLE member_settings ADD COLUMN setup_steps_done TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(setup_steps_done));
