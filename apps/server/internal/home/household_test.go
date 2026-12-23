package home

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"
	"time"

	"github.com/ty2huang/moneymap/apps/server/internal/channel"
	"github.com/ty2huang/moneymap/apps/server/internal/live"
	"github.com/ty2huang/moneymap/apps/server/internal/store"
)

// A backup can be older than the latest rates.
func TestExchangeRatesAreCheckedAgainOnceTheRecordsAreReplaced(t *testing.T) {
	asked := make(chan struct{}, 2)
	bank := httptest.NewServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) { asked <- struct{}{} }))
	defer bank.Close()
	wait := func() {
		t.Helper()
		select {
		case <-asked:
		case <-time.After(5 * time.Second):
			t.Fatal("nobody asked the bank")
		}
	}
	h, err := OpenHousehold(t.Context(), HouseholdOptions{
		Path:      filepath.Join(t.TempDir(), "household.db"),
		Household: store.Household{ID: "h", Currency: "CAD", TimeZone: "America/Toronto"},
		SignIn:    live.LocalSignIn{HouseholdID: "h"}, Channel: channel.Unencrypted, Rates: bank.URL, Version: "test",
	})
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = h.Close() }()
	wait()
	_ = h.Replace(t.Context(), "unused", func() error { return errors.New("stop here") })
	wait()
}
