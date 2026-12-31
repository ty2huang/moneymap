-- +goose Up

-- 1 once an app connected that can approve moves. The records then only go to another computer if an owner approves it, so
-- that the cloud can't have them sent by leaving the approval out. It never goes back to 0.
ALTER TABLE household ADD COLUMN moves_need_approval INTEGER NOT NULL DEFAULT 0 CHECK (moves_need_approval IN (0, 1));
