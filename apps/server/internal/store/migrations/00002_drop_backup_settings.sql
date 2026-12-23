-- +goose Up

-- They belong to the computer, not to the records, which can move to another one. See internal/backup.
ALTER TABLE household DROP COLUMN backup_every;
ALTER TABLE household DROP COLUMN backup_weekday;
ALTER TABLE household DROP COLUMN backup_hour;
ALTER TABLE household DROP COLUMN backup_folder;
