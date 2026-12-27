-- +goose Up

-- Fast food replaces Coffee shops as a built-in category, and gets what was in it. A household's own Fast food is used
-- instead if it has one. It isn't hidden where Coffee shops was, because it's for other spending.
INSERT INTO categories (id, type, parent_id, name, builtin, default_position, custom_position, version)
SELECT 'food-and-drink.fast-food', type, parent_id, 'Fast food', 1, default_position, custom_position, 0
FROM categories WHERE id = 'food-and-drink.coffee-shops'
  AND NOT EXISTS (SELECT 1 FROM categories WHERE parent_id = 'food-and-drink' AND name = 'Fast food' COLLATE NOCASE);

UPDATE transactions
SET category_id = (SELECT id FROM categories WHERE parent_id = 'food-and-drink' AND name = 'Fast food' COLLATE NOCASE)
WHERE category_id = 'food-and-drink.coffee-shops';

UPDATE member_settings
SET report_hidden = (
  SELECT json_group_array(DISTINCT CASE hidden.value
    WHEN 'food-and-drink.coffee-shops'
    THEN (SELECT id FROM categories WHERE parent_id = 'food-and-drink' AND name = 'Fast food' COLLATE NOCASE)
    ELSE hidden.value END)
  FROM json_each(member_settings.report_hidden) AS hidden)
WHERE report_hidden LIKE '%"food-and-drink.coffee-shops"%';

-- The history of a transaction shows the name of the category with this id.
UPDATE changes
SET before = json_set(before, '$.category_id',
  (SELECT id FROM categories WHERE parent_id = 'food-and-drink' AND name = 'Fast food' COLLATE NOCASE))
WHERE record_type = 'transaction' AND before ->> '$.category_id' = 'food-and-drink.coffee-shops';
UPDATE changes
SET after = json_set(after, '$.category_id',
  (SELECT id FROM categories WHERE parent_id = 'food-and-drink' AND name = 'Fast food' COLLATE NOCASE))
WHERE record_type = 'transaction' AND after ->> '$.category_id' = 'food-and-drink.coffee-shops';

-- Without its row, the history can't tell how the old category was.
DELETE FROM changes WHERE record_type = 'category' AND record_id = 'food-and-drink.coffee-shops';
DELETE FROM categories WHERE id = 'food-and-drink.coffee-shops';

-- None of this is in the history, so apps must load everything again.
UPDATE household SET epoch = lower(hex(randomblob(16)));
