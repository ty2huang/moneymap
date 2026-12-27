package timezone

import "testing"

func TestTheNamesOfWindowsZones(t *testing.T) {
	for _, test := range []struct{ zone, country, want string }{
		{"Eastern Standard Time", "CA", "America/Toronto"},
		{"Eastern Standard Time", "US", "America/New_York"},
		{"Eastern Standard Time", "JP", "America/New_York"},
		{"Eastern Standard Time", "", "America/New_York"},
		{"Canada Central Standard Time", "CA", "America/Regina"},
		{"No Such Time", "CA", ""},
		{"", "CA", ""},
	} {
		if got := inIANA(test.zone, test.country); got != test.want {
			t.Errorf("%s in %q is %q, not %q", test.zone, test.country, got, test.want)
		}
	}
	for iana, want := range map[string]string{
		"America/Toronto": "Eastern Standard Time", "America/Vancouver": "Pacific Standard Time", "": "", "Nowhere": "",
	} {
		if got := inWindows(iana); got != want {
			t.Errorf("%q is in %q, not %q", iana, got, want)
		}
	}
}

func TestTheLastNameOfTheSameZoneIsKept(t *testing.T) {
	zone := setting()
	for _, country := range []string{"CA", "US", "MX", "GB", "FR", "AU", ""} {
		if last := inIANA(zone, country); last == "" || read(last) != last {
			t.Errorf("%q became %q", last, read(last))
		}
	}
	if got := read("Asia/Kathmandu"); got == "Asia/Kathmandu" {
		t.Errorf("%s stayed in Nepal", zone)
	}
}
