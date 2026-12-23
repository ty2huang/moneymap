-- name: GetHousehold :one
SELECT * FROM household WHERE only_row = 1;

-- name: InsertHousehold :exec
INSERT INTO household (only_row, household_id, currency, time_zone, epoch) VALUES (1, ?, ?, ?, ?);

-- name: SetLastSeq :exec
UPDATE household SET last_seq = ? WHERE only_row = 1;

-- name: SetEpoch :exec
UPDATE household SET epoch = ? WHERE only_row = 1;

-- name: UpdateHouseholdSettings :exec
UPDATE household SET time_zone = ?, start_from = ?, start_skips = ?, version = ? WHERE only_row = 1;

-- name: GetMemberSettings :one
SELECT * FROM member_settings WHERE user_id = ?;

-- name: PutMemberSettings :exec
INSERT INTO member_settings (user_id, category_sort, report_hidden, version) VALUES (?, ?, ?, ?)
ON CONFLICT (user_id) DO UPDATE SET category_sort = excluded.category_sort, report_hidden = excluded.report_hidden,
  version = excluded.version;

-- name: ListAccounts :many
SELECT * FROM accounts ORDER BY id;

-- name: ListAccountChanges :many
SELECT accounts.id, accounts.type, accounts.start_balance_cents,
  CAST(ifnull(sum(iif(transactions.type = 'income', 1, -1) * transactions.amount_cents), 0) AS INTEGER) AS change_cents
FROM accounts LEFT JOIN transactions ON transactions.account_id = accounts.id
  AND transactions.happened_on >= accounts.start_on AND transactions.happened_on <= sqlc.arg(today)
GROUP BY accounts.id ORDER BY accounts.id;

-- name: GetAccount :one
SELECT * FROM accounts WHERE id = ?;

-- name: GetAccountCurrency :one
SELECT currency FROM accounts WHERE id = ?;

-- name: InsertAccount :exec
INSERT INTO accounts (id, name, type, currency, institution, last4, owner_user_id, start_on, start_balance_cents,
  credit_limit_cents, interest_rate_e3, disabled_on, version)
VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);

-- name: UpdateAccount :exec
UPDATE accounts SET name = ?, type = ?, institution = ?, last4 = ?, owner_user_id = ?, start_on = ?,
  start_balance_cents = ?, credit_limit_cents = ?, interest_rate_e3 = ?, disabled_on = ?, version = ?
WHERE id = ?;

-- name: DeleteAccount :exec
DELETE FROM accounts WHERE id = ?;

-- name: ListCategories :many
SELECT * FROM categories ORDER BY default_position, id;

-- name: GetCategory :one
SELECT * FROM categories WHERE id = ?;

-- name: ListSiblingCategories :many
SELECT * FROM categories WHERE type = ? AND ifnull(parent_id, '') = CAST(sqlc.arg(parent_id) AS TEXT)
ORDER BY default_position, id;

-- name: InsertCategory :exec
INSERT INTO categories (id, type, parent_id, name, icon, builtin, default_position, custom_position, hidden, version)
VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?);

-- name: UpdateCategory :exec
UPDATE categories SET name = ?, icon = ?, custom_position = ?, hidden = ?, version = ? WHERE id = ?;

-- name: DeleteCategory :exec
DELETE FROM categories WHERE id = ?;

-- name: GetCategoryType :one
SELECT type FROM categories WHERE id = ?;

-- name: AddBuiltinCategory :execrows
INSERT INTO categories (id, type, parent_id, name, icon, builtin, default_position, version)
VALUES (?, ?, ?, ?, ?, 1, ?, 0)
ON CONFLICT DO NOTHING;

-- name: ListTransactions :many
SELECT * FROM transactions ORDER BY happened_on, id;

-- name: ListTransactionsOfAccount :many
SELECT * FROM transactions WHERE account_id = ? ORDER BY happened_on, id;

-- name: ListTransactionsOfCategory :many
SELECT * FROM transactions WHERE category_id = ? ORDER BY happened_on, id;

-- name: GetTransaction :one
SELECT * FROM transactions WHERE id = ?;

-- name: WasTransactionInAccount :one
SELECT CAST(EXISTS (
  SELECT 1 FROM changes WHERE record_type = 'transaction' AND record_id = sqlc.arg(id)
    AND json_extract(before, '$.account_id') = CAST(sqlc.arg(account_id) AS TEXT)
) AS INTEGER);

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
INSERT INTO activity (user_id, last_at, action, record_type, record_count, name, detail) VALUES (?, ?, ?, ?, ?, ?, ?);

-- name: AddToActivity :exec
UPDATE activity SET record_count = record_count + sqlc.arg(more), last_at = sqlc.arg(last_at) WHERE id = sqlc.arg(id);

-- name: DescribeRecords :one
SELECT CAST(ifnull((SELECT max(saved_at) FROM change_sets), '') AS TEXT) AS last_change_at,
  (SELECT count(*) FROM accounts) AS accounts, (SELECT count(*) FROM transactions) AS transactions;
