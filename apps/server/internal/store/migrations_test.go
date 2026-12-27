package store

import "testing"

// The household had 'food-and-drink.coffee-shops' in use everywhere that a category can be.
const usedCoffeeShops = `
INSERT INTO categories (id, type, parent_id, name, builtin, default_position, custom_position, hidden, version) VALUES
  ('food-and-drink', 'expense', NULL, 'Food & drink', 1, 2, NULL, 0, 0),
  ('food-and-drink.groceries', 'expense', 'food-and-drink', 'Groceries', 1, 0, 1, 0, 1),
  ('food-and-drink.coffee-shops', 'expense', 'food-and-drink', 'Coffee shops', 1, 3, 0, 1, 1);
INSERT INTO accounts (id, name, type, currency, start_on, start_balance_cents, version)
VALUES ('visa', 'Visa', 'credit_card', 'CAD', '2026-01-01', 0, 1);
INSERT INTO transactions (id, happened_on, type, account_id, amount_cents, category_id, version) VALUES
  ('latte', '2026-02-01', 'expense', 'visa', 500, 'food-and-drink.coffee-shops', 2),
  ('bread', '2026-02-02', 'expense', 'visa', 400, 'food-and-drink.groceries', 3);
INSERT INTO member_settings (user_id, report_hidden, version)
VALUES ('u_2', '["food-and-drink.coffee-shops","food-and-drink.groceries"]', 1);
INSERT INTO commits (commit_id, user_id, results) VALUES ('1', 'u_2', x''), ('2', 'u_2', x''), ('3', 'u_2', x'');
INSERT INTO change_sets (seq, commit_id, saved_at) VALUES
  (1, '1', '2026-02-01T00:00:00.000Z'), (2, '2', '2026-02-01T00:00:00.000Z'), (3, '3', '2026-02-02T00:00:00.000Z');
INSERT INTO changes (seq, position, record_type, record_id, operation, before, after) VALUES
  (1, 0, 'category', 'food-and-drink.coffee-shops', 'update', '{"hidden":0}', '{"hidden":1}'),
  (2, 0, 'transaction', 'latte', 'create', NULL, '{"id":"latte","category_id":"food-and-drink.coffee-shops"}'),
  (3, 0, 'transaction', 'bread', 'update',
    '{"category_id":"food-and-drink.coffee-shops"}', '{"category_id":"food-and-drink.groceries"}');
UPDATE household SET last_seq = 3;
`

func TestFastFoodReplacesCoffeeShops(t *testing.T) {
	for _, test := range []struct{ name, own, id, position string }{
		{"with the built-in one", "", "food-and-drink.fast-food", "0"},
		{"with the household's own", `INSERT INTO categories (id, type, parent_id, name, default_position, custom_position, version)
			VALUES ('own', 'expense', 'food-and-drink', 'FAST FOOD', 9, 7, 1)`, "own", "7"},
	} {
		t.Run(test.name, func(t *testing.T) {
			path := databaseAt(t, 4)
			run(t, path, usedCoffeeShops+test.own)
			s, err := Open(t.Context(), path, home)
			if err != nil {
				t.Fatal(err)
			}
			t.Cleanup(func() { _ = s.Close() })
			f := &fixture{Store: s, t: t}

			if got := f.transaction("latte").GetCategoryId(); got != test.id {
				t.Errorf("the transaction is in %q", got)
			}
			history := f.historyOf(editor, "bread").GetEntries()
			if len(history) != 1 || history[0].GetBefore().GetTransaction().GetCategoryId() != test.id {
				t.Errorf("the history is %v", history)
			}
			if err := s.Close(); err != nil {
				t.Fatal(err)
			}

			for query, want := range map[string]string{
				"SELECT count(*) FROM categories WHERE parent_id = 'food-and-drink' AND name = 'fast food' COLLATE NOCASE": "1",
				"SELECT count(*) FROM categories WHERE id = 'food-and-drink.coffee-shops'":                                 "0",
				"SELECT custom_position FROM categories WHERE id = '" + test.id + "'":                                      test.position,
				"SELECT hidden FROM categories WHERE id = '" + test.id + "'":                                               "0",
				"SELECT category_id FROM transactions WHERE id = 'bread'":                                                  "food-and-drink.groceries",
				"SELECT report_hidden FROM member_settings":                                                                `["` + test.id + `","food-and-drink.groceries"]`,
				"SELECT epoch <> 'first' FROM household":                                                                   "1",
			} {
				if got := ask(t, path, query); got != want {
					t.Errorf("%s gave %q, not %q", query, got, want)
				}
			}
		})
	}
}

func run(t *testing.T, path, script string) {
	t.Helper()
	conn, err := connect(path)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = conn.Close() }()
	if _, err := conn.ExecContext(t.Context(), script); err != nil {
		t.Fatal(err)
	}
}
