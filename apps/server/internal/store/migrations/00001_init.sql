-- +goose Up
-- MoneyMap Server database (SQLite). One file per household.
--
-- Conventions
--   *_cents          whole cents of the currency named beside it, or of the account's currency
--   *_e8             hundred-millionths: 1 share = 100000000
--   *_on             a calendar date, YYYY-MM-DD, in the household's time zone
--   *_at             an instant, RFC 3339 in UTC
--   *_user_id        a MoneyMap user. Names and emails stay in the cloud, so there is nothing to join to here.
--   version          the change number (change_sets.seq) that last touched the row
--   id               UUIDv7 made by whoever creates the row, except built-in categories
--
-- The server turns on foreign_keys, WAL and synchronous=FULL for every connection.
-- Deletes never cascade on their own: the server deletes each dependent row itself, so every deletion is recorded.

CREATE TABLE household (
  only_row          INTEGER PRIMARY KEY CHECK (only_row = 1),
  household_id      TEXT NOT NULL,
  currency          TEXT NOT NULL CHECK (currency IN ('CAD', 'USD')),
  time_zone         TEXT NOT NULL,              -- IANA name. Decides what "today" is for everyone.
  epoch             TEXT NOT NULL,              -- new after every restore, so apps know to reload
  last_seq          INTEGER NOT NULL DEFAULT 0,
  start_from        TEXT CHECK (start_from IN ('this-year', 'last-12') OR start_from GLOB '[12][0-9][0-9][0-9]'
                                OR start_from GLOB '[12][0-9][0-9][0-9]-[01][0-9]'),
  start_skips       TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(start_skips)), -- pages that open with all dates
  backup_every      TEXT NOT NULL DEFAULT 'day' CHECK (backup_every IN ('day', 'week')),
  backup_weekday    INTEGER NOT NULL DEFAULT 0 CHECK (backup_weekday BETWEEN 0 AND 6), -- Sunday is 0
  backup_hour       INTEGER NOT NULL DEFAULT 3 CHECK (backup_hour BETWEEN 0 AND 23),
  backup_folder     TEXT NOT NULL DEFAULT '',   -- any folder this computer can write to. '' is the standard one on its own drive.
  version           INTEGER NOT NULL DEFAULT 0
) STRICT;

-- What each member chose for themselves. Viewers have these too.
CREATE TABLE member_settings (
  user_id           TEXT PRIMARY KEY,
  category_sort     TEXT CHECK (category_sort IN ('default', 'name', 'custom')), -- NULL until they choose
  report_hidden     TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(report_hidden)), -- category ids
  version           INTEGER NOT NULL
) STRICT;

CREATE TABLE accounts (
  id                TEXT PRIMARY KEY,
  name              TEXT NOT NULL CHECK (trim(name) <> ''),
  type              TEXT NOT NULL CHECK (type IN ('chequing', 'savings', 'cash', 'tfsa', 'rrsp', 'fhsa', 'non_registered',
                      'credit_card', 'mortgage', 'line_of_credit', 'auto_loan', 'student_loan', 'personal_loan')),
  currency          TEXT NOT NULL CHECK (currency IN ('CAD', 'USD')), -- never changes
  institution       TEXT NOT NULL DEFAULT '',
  last4             TEXT NOT NULL DEFAULT '' CHECK (last4 = '' OR last4 GLOB '[0-9][0-9][0-9][0-9]'),
  owner_user_id     TEXT,                       -- NULL is joint
  start_on          TEXT NOT NULL CHECK (start_on IS date(start_on)),
  start_balance_cents INTEGER NOT NULL,         -- at the start of start_on. On cards and loans, what was owed.
  credit_limit_cents INTEGER CHECK (credit_limit_cents >= 0),
  interest_rate_e3  INTEGER CHECK (interest_rate_e3 BETWEEN 0 AND 100000), -- thousandths of a percent: 4.89% is 4890
  disabled_on       TEXT CHECK (disabled_on IS date(disabled_on)), -- NULL is active
  version           INTEGER NOT NULL
) STRICT;

-- Built-in categories are rows too, so every category_id is checked. The server adds new ones when it updates.
CREATE TABLE categories (
  id                TEXT PRIMARY KEY,           -- built-in ones keep the mockup's ids, such as 'housing.rent'
  type              TEXT NOT NULL CHECK (type IN ('expense', 'income')),
  parent_id         TEXT,                       -- NULL for a category, set for a subcategory
  name              TEXT NOT NULL CHECK (trim(name) <> ''),
  icon              TEXT NOT NULL DEFAULT '',
  builtin           INTEGER NOT NULL DEFAULT 0 CHECK (builtin IN (0, 1)),
  default_position  INTEGER NOT NULL,
  custom_position   INTEGER,                    -- the household's own order. NULL goes last.
  hidden            INTEGER NOT NULL DEFAULT 0 CHECK (hidden IN (0, 1)),
  version           INTEGER NOT NULL,
  UNIQUE (id, type),
  FOREIGN KEY (parent_id, type) REFERENCES categories (id, type) -- a subcategory has its category's type
) STRICT;
CREATE UNIQUE INDEX categories_name ON categories (type, ifnull(parent_id, ''), name COLLATE NOCASE);
-- +goose StatementBegin
CREATE TRIGGER categories_two_levels BEFORE INSERT ON categories
  WHEN (SELECT parent_id FROM categories WHERE id = NEW.parent_id) IS NOT NULL
  BEGIN SELECT RAISE(ABORT, 'subcategories cannot have subcategories'); END;
-- +goose StatementEnd

CREATE TABLE transactions (
  id                TEXT PRIMARY KEY,
  happened_on       TEXT NOT NULL CHECK (happened_on IS date(happened_on)),
  type              TEXT NOT NULL CHECK (type IN ('expense', 'income')),
  account_id        TEXT NOT NULL REFERENCES accounts (id),
  amount_cents      INTEGER CHECK (amount_cents > 0), -- never signed: type says which way. NULL is not filled in yet.
  payee             TEXT NOT NULL DEFAULT '',
  category_id       TEXT,                       -- the subcategory if one is chosen, otherwise the category
  description       TEXT NOT NULL DEFAULT '',
  reimbursable_cents INTEGER NOT NULL DEFAULT 0,
  version           INTEGER NOT NULL,
  FOREIGN KEY (category_id, type) REFERENCES categories (id, type), -- an expense can't have an income category
  CHECK (reimbursable_cents = 0 OR (type = 'expense' AND reimbursable_cents BETWEEN 1 AND ifnull(amount_cents, 0)))
) STRICT;
CREATE INDEX transactions_date ON transactions (happened_on);
CREATE INDEX transactions_account ON transactions (account_id, happened_on);
CREATE INDEX transactions_category ON transactions (category_id);

-- How much of a deposit pays back an expense.
CREATE TABLE reimbursements (
  id                TEXT PRIMARY KEY,
  expense_id        TEXT NOT NULL REFERENCES transactions (id),
  deposit_id        TEXT NOT NULL REFERENCES transactions (id),
  amount_cents      INTEGER NOT NULL CHECK (amount_cents > 0),
  version           INTEGER NOT NULL,
  UNIQUE (expense_id, deposit_id)
) STRICT;
CREATE INDEX reimbursements_deposit ON reimbursements (deposit_id);

CREATE TABLE transfers (
  id                TEXT PRIMARY KEY,
  sent_on           TEXT NOT NULL CHECK (sent_on IS date(sent_on)),
  received_on       TEXT NOT NULL CHECK (received_on IS date(received_on)),
  from_account_id   TEXT REFERENCES accounts (id), -- either can be blank while a row is being filled in
  to_account_id     TEXT REFERENCES accounts (id),
  sent_cents        INTEGER CHECK (sent_cents > 0),      -- in the from account's currency
  received_cents    INTEGER CHECK (received_cents >= 0), -- in the to account's currency. NULL: same as sent, or estimated.
  description       TEXT NOT NULL DEFAULT '',
  version           INTEGER NOT NULL,
  CHECK (received_on >= sent_on),
  CHECK (from_account_id <> to_account_id)
) STRICT;
CREATE INDEX transfers_from ON transfers (from_account_id, sent_on);
CREATE INDEX transfers_to ON transfers (to_account_id, received_on);

CREATE TABLE trades (
  id                TEXT PRIMARY KEY,
  traded_on         TEXT NOT NULL CHECK (traded_on IS date(traded_on)),
  side              TEXT NOT NULL CHECK (side IN ('buy', 'sell')),
  account_id        TEXT NOT NULL REFERENCES accounts (id),
  symbol            TEXT NOT NULL DEFAULT '',
  exchange          TEXT NOT NULL DEFAULT '',   -- 'TSX', 'NYSE', ... T is Telus on one and AT&T on the other. '' is unknown.
  shares_e8         INTEGER CHECK (shares_e8 > 0),
  price_e8          INTEGER CHECK (price_e8 >= 0), -- per share, in the account's currency
  fee_cents         INTEGER NOT NULL DEFAULT 0 CHECK (fee_cents >= 0),
  description       TEXT NOT NULL DEFAULT '',
  version           INTEGER NOT NULL
) STRICT;
CREATE INDEX trades_position ON trades (account_id, symbol, exchange, traded_on);

CREATE TABLE assets (
  id                TEXT PRIMARY KEY,
  name              TEXT NOT NULL CHECK (trim(name) <> ''),
  type              TEXT NOT NULL CHECK (type IN ('real_estate', 'vehicle', 'valuables', 'business', 'other')),
  owner_user_id     TEXT,                       -- NULL is joint
  purchased_on      TEXT CHECK (purchased_on IS date(purchased_on)),
  purchase_price_cents INTEGER CHECK (purchase_price_cents >= 0), -- assets are in the household's currency
  linked_account_id TEXT REFERENCES accounts (id), -- the mortgage or loan on it
  sold_on           TEXT CHECK (sold_on IS date(sold_on)), -- NULL is still owned
  sold_price_cents  INTEGER CHECK (sold_price_cents >= 0),
  notes             TEXT NOT NULL DEFAULT '',
  version           INTEGER NOT NULL,
  CHECK ((sold_on IS NULL) = (sold_price_cents IS NULL))
) STRICT;

-- Every value recorded. The current one is the latest.
CREATE TABLE asset_values (
  id                TEXT PRIMARY KEY,
  asset_id          TEXT NOT NULL REFERENCES assets (id),
  valued_on         TEXT NOT NULL CHECK (valued_on IS date(valued_on)),
  value_cents       INTEGER NOT NULL CHECK (value_cents >= 0),
  method            TEXT NOT NULL CHECK (method IN ('estimate', 'appraisal', 'property_assessment', 'market_comparison', 'purchase_price')),
  version           INTEGER NOT NULL,
  UNIQUE (asset_id, valued_on)
) STRICT;

-- Contribution room someone entered. Everything else about room is worked out from transfers.
CREATE TABLE room_entries (
  id                TEXT PRIMARY KEY,
  plan              TEXT NOT NULL CHECK (plan IN ('tfsa', 'rrsp', 'fhsa')),
  user_id           TEXT NOT NULL,
  as_of             TEXT NOT NULL CHECK (as_of IS date(as_of)),
  amount_cents      INTEGER NOT NULL,           -- CAD
  lifetime_left_cents INTEGER,                  -- FHSA only: what was left of the $40,000
  entered_by_user_id TEXT NOT NULL,
  entered_at        TEXT NOT NULL,
  version           INTEGER NOT NULL,
  UNIQUE (plan, user_id, as_of),
  CHECK ((plan = 'fhsa') = (lifetime_left_cents IS NOT NULL))
) STRICT;

-- ---------- History ----------

-- One row per saved edit, however many records it touched. Apps catch up by asking for everything after a seq.
CREATE TABLE change_sets (
  seq               INTEGER PRIMARY KEY,
  commit_id         TEXT NOT NULL UNIQUE,       -- made by the app. Sending the same edit twice saves it once.
  user_id           TEXT NOT NULL,
  saved_at          TEXT NOT NULL,
  results           BLOB NOT NULL               -- what the app was told, to repeat if it asks again
) STRICT;

CREATE TABLE changes (
  seq               INTEGER NOT NULL REFERENCES change_sets (seq),
  position          INTEGER NOT NULL,
  record_type       TEXT NOT NULL,
  record_id         TEXT NOT NULL,
  operation         TEXT NOT NULL CHECK (operation IN ('create', 'update', 'delete')),
  before            TEXT CHECK (json_valid(before)), -- the fields that changed, or the whole row for a delete
  after             TEXT CHECK (json_valid(after)),
  PRIMARY KEY (seq, position)
) STRICT, WITHOUT ROWID;
CREATE INDEX changes_record ON changes (record_type, record_id, seq);

-- "Jordan added 12 transactions". Kept as parts, so apps can word and translate it.
CREATE TABLE activity (
  id                INTEGER PRIMARY KEY,
  user_id           TEXT NOT NULL,
  last_at           TEXT NOT NULL,
  action            TEXT NOT NULL,              -- 'added', 'deleted', 'renamed', 'value_updated', ...
  record_type       TEXT NOT NULL,
  record_count      INTEGER NOT NULL DEFAULT 1,
  name              TEXT NOT NULL DEFAULT '',   -- the account, asset or category, as it was called then
  detail            TEXT NOT NULL DEFAULT ''
) STRICT;
CREATE INDEX activity_recent ON activity (last_at);

-- ---------- Reference data, downloaded in bulk. Not synced to apps or recorded as changes. ----------

CREATE TABLE securities (
  symbol            TEXT NOT NULL,
  exchange          TEXT NOT NULL,
  name              TEXT NOT NULL,
  currency          TEXT NOT NULL,
  PRIMARY KEY (symbol, exchange)
) STRICT, WITHOUT ROWID;

CREATE TABLE prices (                           -- daily closes, only for symbols this household has traded
  symbol            TEXT NOT NULL,
  exchange          TEXT NOT NULL,
  priced_on         TEXT NOT NULL,
  close_e8          INTEGER NOT NULL CHECK (close_e8 >= 0),
  PRIMARY KEY (symbol, exchange, priced_on)
) STRICT, WITHOUT ROWID;

CREATE TABLE fx_rates (
  currency          TEXT NOT NULL,
  rate_on           TEXT NOT NULL,
  cad_e8            INTEGER NOT NULL CHECK (cad_e8 > 0), -- what one unit is worth in CAD
  PRIMARY KEY (currency, rate_on)
) STRICT, WITHOUT ROWID;

CREATE TABLE tfsa_limits (
  year              INTEGER PRIMARY KEY,
  amount_cents      INTEGER NOT NULL
) STRICT;
