-- +goose Up

-- Prices that people type in. The prices table is for ones that are downloaded.
CREATE TABLE share_prices (
  id                TEXT PRIMARY KEY,
  symbol            TEXT NOT NULL CHECK (symbol <> ''),
  exchange          TEXT NOT NULL DEFAULT '', -- '' is unknown, as on trades
  currency          TEXT NOT NULL CHECK (currency IN ('CAD', 'USD')),
  priced_on         TEXT NOT NULL CHECK (priced_on IS date(priced_on)),
  price_e8          INTEGER NOT NULL CHECK (price_e8 > 0),
  version           INTEGER NOT NULL,
  UNIQUE (symbol, exchange, currency, priced_on)
) STRICT;
