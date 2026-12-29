package main

import (
	"slices"
	"testing"
)

func TestInstalledServicesStartTheServerWithoutACommand(t *testing.T) {
	want, err := parse([]string{"run", "-local", "-data", "records"})
	if err != nil {
		t.Fatal(err)
	}
	if want.dataDir != "records" {
		t.Errorf("run ignores its options: %+v", want)
	}
	if got, err := parse([]string{"-local", "-data", "records"}); err != nil || got != want {
		t.Errorf("got %+v, %v; want %+v", got, err, want)
	}
}

func TestOnlyTheDefaultCloudHasAFormerAddress(t *testing.T) {
	defaultCloud, formerCloud = "https://new.example", "https://former.example"
	t.Cleanup(func() { defaultCloud, formerCloud = "", "" })
	for _, test := range []struct{ args, want []string }{
		{[]string{"run"}, []string{"https://new.example", "https://former.example"}},
		{[]string{"run", "-cloud", "https://staging.example"}, []string{"https://staging.example"}},
	} {
		if c, err := parse(test.args); err != nil || !slices.Equal(c.origins(), test.want) {
			t.Errorf("%q: got %q, %v; want %q", test.args, c.origins(), err, test.want)
		}
	}
}

func TestOnlyRunOrOptionsStartTheServer(t *testing.T) {
	for _, args := range [][]string{nil, {"help"}, {"-h"}, {"-help"}, {"--help"}} {
		if !wantsCommandList(args) {
			t.Errorf("%q doesn't list the commands", args)
		}
	}
	for _, args := range [][]string{{"run"}, {"-data", "records"}} {
		if wantsCommandList(args) {
			t.Errorf("%q doesn't start the server", args)
		}
	}
}
