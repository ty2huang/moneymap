package rates

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"
	"testing/synctest"

	"github.com/ty2huang/moneymap/apps/server/internal/member"
	"github.com/ty2huang/moneymap/apps/server/internal/store"
	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
)

const twoDays = `{"seriesDetail":{},"observations":[
	{"d":"2026-12-21","FXUSDCAD":{"v":"1.3701"}},
	{"d":"2026-12-22","FXUSDCAD":{"v":"1.3725"}},
	{"d":"2026-12-25","FXUSDCAD":{}}
]}`

func openRecords(t *testing.T) *store.Store {
	records, err := store.Open(t.Context(), filepath.Join(t.TempDir(), "household.db"), store.Household{
		ID: "h", Currency: "CAD", TimeZone: "America/Toronto",
	})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = records.Close() })
	return records
}

func TestDownloadsOnlyWhatIsNew(t *testing.T) {
	records := openRecords(t)
	var asked []string
	bank := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		asked = append(asked, r.URL.String())
		_, _ = io.WriteString(w, twoDays)
	}))
	defer bank.Close()

	for i, want := range []struct {
		added int
		asked string
	}{
		{2, "/observations/FXUSDCAD/json?start_date=2017-01-03"},
		{0, "/observations/FXUSDCAD/json?start_date=2026-12-23"},
	} {
		added, err := update(t.Context(), bank.URL, records)
		if err != nil || added != want.added || asked[i] != want.asked {
			t.Errorf("round %d: got %d, %v, asked for %q", i, added, err, asked[i])
		}
	}
	if on, err := records.LatestRateOn(t.Context(), "USD"); err != nil || on != "2026-12-22" {
		t.Errorf("got %q, %v", on, err)
	}
	if _, err := records.Balances(t.Context(), member.Member{UserID: "u", HouseholdID: "h", Role: homev1.Role_ROLE_VIEWER}); err != nil {
		t.Error(err)
	}
}

func TestRefusesNonsense(t *testing.T) {
	for _, answer := range []string{
		`<html>`,
		`{"observations":[{"d":"yesterday","FXUSDCAD":{"v":"1.37"}}]}`,
		`{"observations":[{"FXUSDCAD":{"v":"1.37"}}]}`,
		`{"observations":[{"d":"2026-12-22","FXUSDCAD":{"v":"0"}}]}`,
		`{"observations":[{"d":"2026-12-22","FXUSDCAD":{"v":"-1.37"}}]}`,
		`{"observations":[{"d":"2026-12-22","FXUSDCAD":{"v":"n/a"}}]}`,
	} {
		bank := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { _, _ = io.WriteString(w, answer) }))
		if list, err := download(t.Context(), bank.URL, firstDay); err == nil {
			t.Errorf("took %s as %v", answer, list)
		}
		bank.Close()
	}
}

func TestStopsWhenAsked(t *testing.T) {
	records := openRecords(t)
	synctest.Test(t, func(t *testing.T) {
		ctx, stop := context.WithCancel(t.Context())
		done := make(chan struct{})
		go func() {
			defer close(done)
			Keep(ctx, "bad address", records, func() { t.Error("nothing changed") })
		}()
		synctest.Wait()
		stop()
		<-done
	})
}
