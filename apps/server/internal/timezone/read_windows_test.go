package timezone

import (
	"testing"

	"golang.org/x/sys/windows"
)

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

func TestOlderWindowsKnowsTheZonesToo(t *testing.T) {
	newer := icu
	t.Cleanup(func() { icu = newer })
	icu = windows.NewLazySystemDLL("no-such-icu.dll")
	if got := inIANA("Eastern Standard Time", "CA"); got != "America/Toronto" {
		t.Errorf("got %q", got)
	}
	if got := inWindows("America/Toronto"); got != "Eastern Standard Time" {
		t.Errorf("got %q", got)
	}
}

func TestTheNameForWhatWindowsIsSetTo(t *testing.T) {
	eastern := zoneSetting{zone: "Eastern Standard Time"}
	fixed := zoneSetting{zone: "Eastern Standard Time", isFixed: true, offset: -5 * 3600}
	newfoundland := zoneSetting{zone: "Newfoundland Standard Time", isFixed: true, offset: -3.5 * 3600}
	for _, test := range []struct {
		setting    zoneSetting
		last, want string
	}{
		{eastern, "", "America/Toronto"},
		{eastern, "America/New_York", "America/New_York"},
		{eastern, "Asia/Kathmandu", "America/Toronto"},
		{eastern, "Etc/GMT+5", "America/Toronto"},
		{fixed, "America/New_York", "Etc/GMT+5"},
		{fixed, "Etc/GMT+5", "Etc/GMT+5"},
		{newfoundland, "", "-03:30"},
		{newfoundland, "-03:30", "-03:30"},
		{zoneSetting{}, "America/Toronto", ""},
	} {
		if got := test.setting.name(test.last, "CA"); got != test.want {
			t.Errorf("%+v after %q is %q, not %q", test.setting, test.last, got, test.want)
		}
	}
	if s := setting(); inIANA(s.zone, "") == "" {
		t.Errorf("this computer is set to %+v", s)
	}
}
