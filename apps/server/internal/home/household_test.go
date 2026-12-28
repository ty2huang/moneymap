package home

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"
	"time"

	"github.com/coder/websocket"

	"github.com/ty2huang/moneymap/apps/server/internal/channel"
	"github.com/ty2huang/moneymap/apps/server/internal/live"
	"github.com/ty2huang/moneymap/apps/server/internal/member"
	"github.com/ty2huang/moneymap/apps/server/internal/store"
	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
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

func TestTheHouseholdKeepsTheComputersTimeZone(t *testing.T) {
	zone := "Europe/London"
	path := filepath.Join(t.TempDir(), "household.db")
	open := func() *Household {
		h, err := OpenHousehold(t.Context(), HouseholdOptions{
			Path: path, Household: store.Household{ID: "h", Currency: "CAD", TimeZone: "America/Toronto"},
			SignIn:  live.LocalSignIn{HouseholdID: "h", Members: []live.LocalMember{{UserID: "jordan", Name: "Jordan", Role: "owner"}}},
			Channel: channel.Unencrypted, Version: "test",
			TimeZone: func(string) string { return zone },
		})
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { _ = h.Close() })
		return h
	}
	check := func(h *Household, when, want string) {
		t.Helper()
		if records, err := h.Describe(t.Context()); err != nil || records.TimeZone.String() != want {
			t.Errorf("%s, it's in %v (%v), not %s", when, records.TimeZone, err, want)
		}
	}

	h := open()
	check(h, "with new records", "Europe/London")
	server := httptest.NewServer(h)
	defer server.Close()
	connect := func() {
		t.Helper()
		socket, _, err := websocket.Dial(t.Context(), server.URL, nil)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { _ = socket.CloseNow() })
		app, err := channel.Unencrypted(t.Context(), socket)
		if err != nil {
			t.Fatal(err)
		}
		hello := &homev1.Hello{Protocol: live.Protocol, AccessToken: "local:jordan"}
		if answer := ask(t, app, &homev1.ClientMessage{Message: &homev1.ClientMessage_Hello{Hello: hello}}); answer.GetWelcome() == nil {
			t.Fatalf("got %v", answer)
		}
		ask(t, app, &homev1.ClientMessage{Message: &homev1.ClientMessage_Load{Load: &homev1.LoadRequest{}}})
		go func() {
			for {
				if _, err := app.Read(t.Context()); err != nil {
					return
				}
			}
		}()
	}
	connect()
	if err := h.followTimeZone(t.Context()); err != nil {
		t.Fatal(err)
	}
	if !h.IsInUse() {
		t.Error("the app was disconnected although nothing changed")
	}
	h.clock = h.clock[:1]
	if err := h.followTimeZone(t.Context()); err != nil {
		t.Fatal(err)
	}
	if h.IsInUse() {
		t.Error("the app still has the old rules of the time zone")
	}
	connect()
	zone = "Asia/Tokyo"
	if err := h.followTimeZone(t.Context()); err != nil {
		t.Fatal(err)
	}
	check(h, "after a change", "Asia/Tokyo")
	if h.IsInUse() {
		t.Error("the app still has the old time zone")
	}
	zone = ""
	if err := h.followTimeZone(t.Context()); err != nil {
		t.Fatal(err)
	}
	check(h, "when nobody can tell", "Asia/Tokyo")

	if err := h.Close(); err != nil {
		t.Fatal(err)
	}
	zone = "America/Vancouver"
	h = open()
	check(h, "after a restart", "America/Vancouver")

	backup := func() string {
		t.Helper()
		copied := filepath.Join(t.TempDir(), "backup.db")
		if err := h.Snapshot(t.Context(), copied); err != nil {
			t.Fatal(err)
		}
		return copied
	}
	restore := func(path string) {
		t.Helper()
		if err := h.Replace(t.Context(), path, func() error { return nil }); err != nil {
			t.Fatal(err)
		}
	}
	jordan := member.Member{HouseholdID: "h", UserID: "jordan", Role: homev1.Role_ROLE_OWNER}
	if added, err := h.records.AddSample(t.Context(), jordan); err != nil || !added {
		t.Fatalf("the sample was added: %v (%v)", added, err)
	}
	old, copied := backup(), backup()
	zone = "Asia/Tokyo"
	if err := h.followTimeZone(t.Context()); err != nil {
		t.Fatal(err)
	}
	zone = ""
	restore(old)
	check(h, "after restoring a backup from another time zone", "Asia/Tokyo")
	h.options.TimeZone = nil
	restore(copied)
	check(h, "after restoring it without asking for the computer's time zone", "Asia/Tokyo")

	inTokyo := backup()
	if err := h.Close(); err != nil {
		t.Fatal(err)
	}
	path = filepath.Join(t.TempDir(), "new.db")
	zone = "America/Vancouver"
	h = open()
	zone = ""
	restore(inTokyo)
	check(h, "after restoring a backup before anyone saved a record", "America/Vancouver")
}
