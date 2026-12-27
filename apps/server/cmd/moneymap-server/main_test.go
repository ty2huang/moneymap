package main

import "testing"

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
