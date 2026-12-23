package background

import "testing"

func TestSearchPath(t *testing.T) {
	const dir = `C:\Program Files\MoneyMap`
	for _, test := range []struct{ name, before, added, removed string }{
		{"new", `%SystemRoot%;C:\Go`, `%SystemRoot%;C:\Go;` + dir, `%SystemRoot%;C:\Go`},
		{"ends with a separator", `C:\Go;`, `C:\Go;` + dir, `C:\Go;`},
		{"already there, in other capitals", `C:\Go;c:\program files\moneymap;C:\Git`, `C:\Go;c:\program files\moneymap;C:\Git`, `C:\Go;C:\Git`},
	} {
		if got := withFolder(test.before, dir); got != test.added {
			t.Errorf("%s: added = %q, want %q", test.name, got, test.added)
		}
		if got := withoutFolder(test.before, dir); got != test.removed {
			t.Errorf("%s: removed = %q, want %q", test.name, got, test.removed)
		}
	}
}
