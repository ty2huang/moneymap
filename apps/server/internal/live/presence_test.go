package live

import (
	"strings"
	"testing"

	"google.golang.org/protobuf/proto"

	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
)

const (
	transactions = homev1.Page_PAGE_TRANSACTIONS
	nowhere      = homev1.Page_PAGE_UNSPECIFIED
)

func (a *app) goTo(page homev1.Page, recordID, field string) {
	a.t.Helper()
	a.send(&homev1.ClientMessage{Message: &homev1.ClientMessage_Presence{Presence: &homev1.Presence{
		Page: page, RecordId: recordID, Field: field,
	}}})
}

func (a *app) sees(user string, want *homev1.Presence) (sessionID string) {
	a.t.Helper()
	msg := a.next()
	got := msg.GetPresence()
	if got == nil || msg.GetRequestId() != 0 || got.GetUserId() != user || !proto.Equal(got.GetPresence(), want) {
		a.t.Fatalf("got %v, want %s at %v", msg, user, want)
	}
	return got.GetSessionId()
}

func TestAppsSeeWhereOthersAre(t *testing.T) {
	url := startServer(t)
	jordan, dev := connect(t, url).signInAndLoad("jordan"), connect(t, url).signInAndLoad("dev")

	dev.goTo(transactions, "t_1", "amount")
	at := &homev1.Presence{Page: transactions, RecordId: "t_1", Field: "amount"}
	id := jordan.sees("dev", at)

	sam := connect(t, url).signInAndLoad("sam")
	if got := sam.sees("dev", at); got != id {
		t.Errorf("Dev is %q to Sam and %q to Jordan", got, id)
	}

	// The second is the same as the first, so nobody is told twice.
	dev.goTo(homev1.Page_PAGE_ACCOUNTS, "", "")
	dev.goTo(homev1.Page_PAGE_ACCOUNTS, "", "")
	dev.goTo(nowhere, "t_1", "")
	for _, a := range []*app{jordan, sam} {
		a.sees("dev", &homev1.Presence{Page: homev1.Page_PAGE_ACCOUNTS})
		a.sees("dev", nil)
	}

	dev.goTo(transactions, "", "")
	for _, a := range []*app{jordan, sam} {
		a.sees("dev", &homev1.Presence{Page: transactions})
	}
	_ = dev.conn.CloseNow()
	for _, a := range []*app{jordan, sam} {
		if got := a.sees("dev", nil); got != id {
			t.Errorf("%q left, want %q", got, id)
		}
	}
}

func TestSomeoneNowhereIsntShownToNewApps(t *testing.T) {
	url := startServer(t)
	jordan, dev := connect(t, url).signInAndLoad("jordan"), connect(t, url).signInAndLoad("dev")
	dev.goTo(transactions, "", "")
	dev.goTo(nowhere, "", "")
	jordan.sees("dev", &homev1.Presence{Page: transactions})
	jordan.sees("dev", nil)

	sam := connect(t, url).signInAndLoad("sam")
	jordan.goTo(transactions, "", "")
	sam.sees("jordan", &homev1.Presence{Page: transactions})
}

func TestALongPlaceIsCutDown(t *testing.T) {
	url := startServer(t)
	jordan, dev := connect(t, url).signInAndLoad("jordan"), connect(t, url).signInAndLoad("dev")
	dev.goTo(transactions, strings.Repeat("x", maxPlaceName+1), "amount")
	jordan.sees("dev", &homev1.Presence{Page: transactions})
}
