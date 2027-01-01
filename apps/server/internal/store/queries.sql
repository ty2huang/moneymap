-- name: GetHousehold :one
SELECT * FROM household WHERE only_row = 1;

-- name: InsertHousehold :exec
INSERT INTO household (only_row, household_id, currency, time_zone, epoch) VALUES (1, ?, ?, ?, ?);

-- name: SetLastSeq :exec
UPDATE household SET last_seq = ? WHERE only_row = 1;

-- name: SetEpoch :exec
UPDATE household SET epoch = ? WHERE only_row = 1;

-- name: SetTimeZone :exec
UPDATE household SET time_zone = ?, version = ? WHERE only_row = 1;

-- name: HaveMovesApproved :exec
UPDATE household SET moves_need_approval = 1 WHERE only_row = 1;

-- name: UpdateHouseholdSettings :exec
UPDATE household SET start_from = ?, start_skips = ?, category_suggestion = ?, version = ? WHERE only_row = 1;

-- name: GetMemberSettings :one
SELECT * FROM member_settings WHERE user_id = ?;

-- name: PutMemberSettings :exec
INSERT INTO member_settings (user_id, category_sort, report_hidden, version, setup_steps_done) VALUES (?, ?, ?, ?, ?)
ON CONFLICT (user_id) DO UPDATE SET category_sort = excluded.category_sort, report_hidden = excluded.report_hidden,
  version = excluded.version, setup_steps_done = excluded.setup_steps_done;

-- name: ListAccounts :many
SELECT * FROM accounts ORDER BY id;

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

-- name: WasInAccount :one
SELECT CAST(EXISTS (
  SELECT 1 FROM changes WHERE record_type = sqlc.arg(record_type) AND record_id = sqlc.arg(id)
    AND (json_extract(before, '$.account_id') = CAST(sqlc.arg(account_id) AS TEXT)
      OR json_extract(before, '$.from_account_id') = CAST(sqlc.arg(account_id) AS TEXT)
      OR json_extract(before, '$.to_account_id') = CAST(sqlc.arg(account_id) AS TEXT))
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

-- name: ListTransfers :many
SELECT * FROM transfers ORDER BY sent_on, id;

-- name: ListTransfersOfAccount :many
SELECT * FROM transfers WHERE from_account_id = sqlc.arg(account_id) OR to_account_id = sqlc.arg(account_id)
ORDER BY sent_on, id;

-- name: GetTransfer :one
SELECT * FROM transfers WHERE id = ?;

-- name: InsertTransfer :exec
INSERT INTO transfers (id, sent_on, received_on, from_account_id, to_account_id, sent_cents, received_cents, description,
  version)
VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);

-- name: UpdateTransfer :exec
UPDATE transfers SET sent_on = ?, received_on = ?, from_account_id = ?, to_account_id = ?, sent_cents = ?,
  received_cents = ?, description = ?, version = ?
WHERE id = ?;

-- name: DeleteTransfer :exec
DELETE FROM transfers WHERE id = ?;

-- name: ListTrades :many
SELECT * FROM trades ORDER BY traded_on, id;

-- name: ListTradesOfAccount :many
SELECT * FROM trades WHERE account_id = ? ORDER BY traded_on, id;

-- name: GetTrade :one
SELECT * FROM trades WHERE id = ?;

-- name: InsertTrade :exec
INSERT INTO trades (id, traded_on, side, account_id, symbol, exchange, shares_e8, price_e8, fee_cents, description, version)
VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);

-- name: UpdateTrade :exec
UPDATE trades SET traded_on = ?, side = ?, account_id = ?, symbol = ?, exchange = ?, shares_e8 = ?, price_e8 = ?,
  fee_cents = ?, description = ?, version = ?
WHERE id = ?;

-- name: DeleteTrade :exec
DELETE FROM trades WHERE id = ?;

-- name: ListSharePrices :many
SELECT * FROM share_prices ORDER BY priced_on, id;

-- name: GetSharePrice :one
SELECT * FROM share_prices WHERE id = ?;

-- name: GetSharePriceOn :one
SELECT * FROM share_prices WHERE symbol = ? AND exchange = ? AND currency = ? AND priced_on = ?;

-- name: InsertSharePrice :exec
INSERT INTO share_prices (id, symbol, exchange, currency, priced_on, price_e8, version) VALUES (?, ?, ?, ?, ?, ?, ?);

-- name: UpdateSharePrice :exec
UPDATE share_prices SET price_e8 = ?, version = ? WHERE id = ?;

-- name: DeleteSharePrice :exec
DELETE FROM share_prices WHERE id = ?;

-- name: ListAssets :many
SELECT * FROM assets ORDER BY id;

-- name: ListAssetsOfAccount :many
SELECT * FROM assets WHERE linked_account_id = ? ORDER BY id;

-- name: GetAsset :one
SELECT * FROM assets WHERE id = ?;

-- name: InsertAsset :exec
INSERT INTO assets (id, name, type, owner_user_id, purchased_on, purchase_price_cents, linked_account_id, sold_on,
  sold_price_cents, notes, version)
VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);

-- name: UpdateAsset :exec
UPDATE assets SET name = ?, type = ?, owner_user_id = ?, purchased_on = ?, purchase_price_cents = ?,
  linked_account_id = ?, sold_on = ?, sold_price_cents = ?, notes = ?, version = ?
WHERE id = ?;

-- name: DeleteAsset :exec
DELETE FROM assets WHERE id = ?;

-- name: ListAssetValues :many
SELECT * FROM asset_values ORDER BY valued_on, id;

-- name: ListValuesOfAsset :many
SELECT * FROM asset_values WHERE asset_id = ? ORDER BY valued_on, id;

-- name: GetAssetValue :one
SELECT * FROM asset_values WHERE id = ?;

-- name: GetAssetValueOn :one
SELECT * FROM asset_values WHERE asset_id = ? AND valued_on = ?;

-- name: InsertAssetValue :exec
INSERT INTO asset_values (id, asset_id, valued_on, value_cents, method, version) VALUES (?, ?, ?, ?, ?, ?);

-- name: UpdateAssetValue :exec
UPDATE asset_values SET valued_on = ?, value_cents = ?, method = ?, version = ? WHERE id = ?;

-- name: DeleteAssetValue :exec
DELETE FROM asset_values WHERE id = ?;

-- name: ListRoomEntries :many
SELECT * FROM room_entries ORDER BY as_of, id;

-- name: GetRoomEntry :one
SELECT * FROM room_entries WHERE id = ?;

-- name: GetRoomEntryOn :one
SELECT * FROM room_entries WHERE plan = ? AND user_id = ? AND as_of = ?;

-- name: InsertRoomEntry :exec
INSERT INTO room_entries (id, plan, user_id, as_of, amount_cents, lifetime_left_cents, entered_by_user_id, entered_at,
  version)
VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);

-- name: UpdateRoomEntry :exec
UPDATE room_entries SET as_of = ?, amount_cents = ?, lifetime_left_cents = ?, entered_by_user_id = ?, entered_at = ?,
  version = ?
WHERE id = ?;

-- name: DeleteRoomEntry :exec
DELETE FROM room_entries WHERE id = ?;

-- name: ListActivity :many
SELECT * FROM activity ORDER BY id DESC LIMIT ?;

-- name: ListRates :many
SELECT * FROM fx_rates ORDER BY currency, rate_on;

-- name: GetLatestRateOn :one
SELECT rate_on FROM fx_rates WHERE currency = ? ORDER BY rate_on DESC LIMIT 1;

-- name: PutRate :exec
INSERT INTO fx_rates (currency, rate_on, cad_e8) VALUES (?, ?, ?)
ON CONFLICT (currency, rate_on) DO UPDATE SET cad_e8 = excluded.cad_e8;

-- name: ListSecurities :many
SELECT * FROM securities ORDER BY symbol, exchange;

-- name: PutSecurity :execrows
INSERT INTO securities (symbol, exchange, name, currency) VALUES (?, ?, ?, ?)
ON CONFLICT (symbol, exchange) DO UPDATE SET name = excluded.name, currency = excluded.currency
WHERE name <> excluded.name OR currency <> excluded.currency;

-- name: ListPrices :many
SELECT * FROM prices ORDER BY symbol, exchange, priced_on;

-- name: ListPricedDays :many
SELECT symbol, exchange, CAST(min(priced_on) AS TEXT) AS first_on, CAST(max(priced_on) AS TEXT) AS last_on
FROM prices GROUP BY symbol, exchange;

-- name: PutPrice :execrows
INSERT INTO prices (symbol, exchange, priced_on, close_e8) VALUES (?, ?, ?, ?)
ON CONFLICT (symbol, exchange, priced_on) DO UPDATE SET close_e8 = excluded.close_e8
WHERE close_e8 <> excluded.close_e8;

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

-- name: ListChangesOfRecords :many
SELECT sqlc.embed(changes), commits.user_id, change_sets.saved_at
FROM changes
JOIN change_sets ON change_sets.seq = changes.seq
JOIN commits ON commits.commit_id = change_sets.commit_id
WHERE changes.record_type IN (sqlc.slice(record_types)) AND changes.record_id IN (sqlc.slice(record_ids))
ORDER BY changes.seq DESC, changes.position DESC
LIMIT ?;

-- name: ListValuesEverOfAsset :many
SELECT DISTINCT record_id FROM changes
WHERE record_type = 'asset_value' AND operation = 'create' AND json_extract(after, '$.asset_id') = CAST(sqlc.arg(asset_id) AS TEXT);

-- name: ListReimbursementsEverOfTransaction :many
SELECT DISTINCT record_id FROM changes
WHERE record_type = 'reimbursement' AND operation = 'create'
  AND (json_extract(after, '$.expense_id') = CAST(sqlc.arg(transaction_id) AS TEXT)
    OR json_extract(after, '$.deposit_id') = CAST(sqlc.arg(transaction_id) AS TEXT));

-- name: GetLatestActivity :one
SELECT * FROM activity ORDER BY id DESC LIMIT 1;

-- name: InsertActivity :exec
INSERT INTO activity (user_id, last_at, action, record_type, record_count, name, detail) VALUES (?, ?, ?, ?, ?, ?, ?);

-- name: AddToActivity :exec
UPDATE activity SET record_count = record_count + sqlc.arg(more), last_at = sqlc.arg(last_at) WHERE id = sqlc.arg(id);

-- name: GetLastCommitID :one
SELECT CAST(ifnull((SELECT commit_id FROM change_sets ORDER BY seq DESC LIMIT 1), '') AS TEXT) AS commit_id;

-- name: GetLastChangeByPerson :one
SELECT CAST(ifnull((
  SELECT change_sets.saved_at FROM change_sets JOIN commits ON commits.commit_id = change_sets.commit_id
  WHERE commits.user_id != '' ORDER BY change_sets.seq DESC LIMIT 1
), '') AS TEXT) AS saved_at;

-- name: DescribeRecords :one
SELECT (SELECT count(*) FROM accounts) AS accounts, (SELECT count(*) FROM transactions) AS transactions;

-- name: ListPeople :many
SELECT * FROM people;

-- name: PutPerson :exec
INSERT INTO people (user_id, identity, known_since_ms, removed_at_ms) VALUES (?, ?, ?, ?)
ON CONFLICT (user_id) DO UPDATE SET identity = excluded.identity, known_since_ms = excluded.known_since_ms,
  removed_at_ms = excluded.removed_at_ms;

-- name: DeletePeople :exec
DELETE FROM people;

-- name: PutInvite :exec
INSERT INTO invites (key, made_at) VALUES (?, ?) ON CONFLICT (key) DO NOTHING;

-- name: GetInvite :one
SELECT * FROM invites WHERE key = ?;

-- name: SetInviteUsed :exec
UPDATE invites SET used_by = ? WHERE key = ?;

-- name: DeleteOldInvites :exec
DELETE FROM invites WHERE made_at < ?;

-- name: ListInvites :many
SELECT * FROM invites;

-- name: MergeInvite :exec
INSERT INTO invites (key, made_at, used_by) VALUES (?, ?, ?)
ON CONFLICT (key) DO UPDATE SET used_by = excluded.used_by WHERE used_by IS NULL;

-- name: DeleteInvites :exec
DELETE FROM invites;
