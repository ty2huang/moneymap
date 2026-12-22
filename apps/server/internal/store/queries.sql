-- name: GetHousehold :one
SELECT * FROM household WHERE only_row = 1;

-- name: InsertHousehold :exec
INSERT INTO household (only_row, household_id, currency, time_zone, epoch) VALUES (1, ?, ?, ?, ?);

-- name: SetLastSeq :exec
UPDATE household SET last_seq = ? WHERE only_row = 1;

-- name: SetEpoch :exec
UPDATE household SET epoch = ? WHERE only_row = 1;

-- name: ListMemberSettings :many
SELECT * FROM member_settings WHERE user_id = ?;

-- name: ListAccounts :many
SELECT * FROM accounts ORDER BY id;

-- name: GetAccountCurrency :one
SELECT currency FROM accounts WHERE id = ?;

-- name: InsertAccount :exec
INSERT INTO accounts (id, name, type, currency, institution, last4, owner_user_id, start_on, start_balance_cents,
  credit_limit_cents, interest_rate_e3, disabled_on, version)
VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);

-- name: ListCategories :many
SELECT * FROM categories ORDER BY default_position, id;

-- name: GetCategoryType :one
SELECT type FROM categories WHERE id = ?;

-- name: AddBuiltinCategory :execrows
INSERT INTO categories (id, type, parent_id, name, icon, builtin, default_position, version)
VALUES (?, ?, ?, ?, ?, 1, ?, 0)
ON CONFLICT (id) DO NOTHING;

-- name: ListTransactions :many
SELECT * FROM transactions ORDER BY happened_on, id;

-- name: GetTransaction :one
SELECT * FROM transactions WHERE id = ?;

-- name: InsertTransaction :exec
INSERT INTO transactions (id, happened_on, type, account_id, amount_cents, payee, category_id, description,
  reimbursable_cents, version)
VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?);

-- name: UpdateTransaction :exec
UPDATE transactions SET happened_on = ?, type = ?, account_id = ?, amount_cents = ?, payee = ?, category_id = ?,
  description = ?, reimbursable_cents = ?, version = ?
WHERE id = ?;

-- name: DeleteTransaction :exec
DELETE FROM transactions WHERE id = ?;

-- name: ListReimbursements :many
SELECT * FROM reimbursements ORDER BY id;

-- name: ListLinksOf :many
SELECT * FROM reimbursements WHERE expense_id = sqlc.arg(transaction_id) OR deposit_id = sqlc.arg(transaction_id) ORDER BY id;

-- name: GetReimbursement :one
SELECT * FROM reimbursements WHERE id = ?;

-- name: InsertReimbursement :exec
INSERT INTO reimbursements (id, expense_id, deposit_id, amount_cents, version) VALUES (?, ?, ?, ?, ?);

-- name: UpdateReimbursement :exec
UPDATE reimbursements SET amount_cents = ?, version = ? WHERE id = ?;

-- name: DeleteReimbursement :exec
DELETE FROM reimbursements WHERE id = ?;

-- name: InsertChangeSet :exec
INSERT INTO change_sets (seq, commit_id, saved_at) VALUES (?, ?, ?);

-- name: InsertCommit :exec
INSERT INTO commits (commit_id, user_id, results) VALUES (?, ?, ?);

-- name: GetCommit :one
SELECT * FROM commits WHERE commit_id = ?;

-- name: GetChangeSetOfCommit :one
SELECT change_sets.seq, change_sets.commit_id, commits.user_id, change_sets.saved_at
FROM change_sets JOIN commits ON commits.commit_id = change_sets.commit_id
WHERE change_sets.commit_id = ?;

-- name: ListChangeSetsSince :many
SELECT change_sets.seq, change_sets.commit_id, commits.user_id, change_sets.saved_at
FROM change_sets JOIN commits ON commits.commit_id = change_sets.commit_id
WHERE change_sets.seq > ? ORDER BY change_sets.seq;

-- name: InsertChange :exec
INSERT INTO changes (seq, position, record_type, record_id, operation, before, after) VALUES (?, ?, ?, ?, ?, ?, ?);

-- name: CountChangesSince :one
SELECT count(*) FROM changes WHERE seq > ?;

-- name: ListChangesSinceNewestFirst :many
SELECT * FROM changes WHERE seq > ? ORDER BY seq DESC, position DESC;

-- name: ListLaterChangesToSameRecords :many
SELECT changes.*
FROM (SELECT DISTINCT record_type, record_id FROM changes AS own WHERE own.seq = sqlc.arg(seq)) AS touched
JOIN changes ON changes.record_type = touched.record_type AND changes.record_id = touched.record_id
WHERE changes.seq >= sqlc.arg(seq)
ORDER BY changes.seq DESC, changes.position DESC;

-- name: GetLatestActivity :one
SELECT * FROM activity ORDER BY id DESC LIMIT 1;

-- name: InsertActivity :exec
INSERT INTO activity (user_id, last_at, action, record_type, record_count) VALUES (?, ?, ?, ?, ?);

-- name: AddToActivity :exec
UPDATE activity SET record_count = record_count + sqlc.arg(more), last_at = sqlc.arg(last_at) WHERE id = sqlc.arg(id);
