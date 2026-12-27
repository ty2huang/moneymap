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
