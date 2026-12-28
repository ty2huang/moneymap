package live

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/coder/websocket"
	"github.com/google/uuid"
	"google.golang.org/protobuf/proto"
	"google.golang.org/protobuf/types/known/fieldmaskpb"

	"github.com/ty2huang/moneymap/apps/server/internal/backup"
	"github.com/ty2huang/moneymap/apps/server/internal/channel"
	"github.com/ty2huang/moneymap/apps/server/internal/member"
	"github.com/ty2huang/moneymap/apps/server/internal/store"
	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
)

var signIn = LocalSignIn{HouseholdID: "h_test", Members: []LocalMember{
	{UserID: "jordan", Name: "Jordan", Role: "owner"},
	{UserID: "sam", Name: "Sam", Role: "editor"},
	{UserID: "dev", Name: "Dev", Role: "viewer"},
}}

func startServer(t *testing.T, configure ...func(*Hub)) string {
	t.Helper()
	records, err := store.Open(t.Context(), filepath.Join(t.TempDir(), "household.db"),
		store.Household{ID: "h_test", Currency: "CAD", TimeZone: "America/Toronto"})
	if err != nil {
		t.Fatal(err)
	}
	jordan, err := signIn.Check("local:jordan")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := records.AddSample(t.Context(), jordan.Member); err != nil {
		t.Fatal(err)
	}
	backups, err := backup.New(t.Context(), t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	hub := NewHub(records, signIn, channel.Unencrypted, backups, &fakeMarket{}, nil, "test")
	for _, change := range configure {
		change(hub)
	}
	server := httptest.NewServer(hub)
	t.Cleanup(func() {
		hub.Close()
		server.Close()
		_ = records.Close()
	})
	return server.URL
}

type app struct {
	t       *testing.T
	ctx     context.Context
	conn    *websocket.Conn
	last    uint32
	epoch   string
	seq     uint64
	records map[string]*homev1.Record
}

func connect(t *testing.T, url string) *app {
	t.Helper()
	// Saving 200 edits one by one took more than 20 seconds on a slow Windows runner.
	ctx, cancel := context.WithTimeout(t.Context(), time.Minute)
	t.Cleanup(cancel)
	conn, _, err := websocket.Dial(ctx, url, nil)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = conn.CloseNow() })
	conn.SetReadLimit(maxMessage)
	return &app{t: t, ctx: ctx, conn: conn, records: map[string]*homev1.Record{}}
}

func (a *app) send(msg *homev1.ClientMessage) uint32 {
	a.t.Helper()
	a.last++
	msg.RequestId = a.last
	data, err := proto.Marshal(msg)
	if err != nil {
		a.t.Fatal(err)
	}
	if err := a.conn.Write(a.ctx, websocket.MessageBinary, data); err != nil {
		a.t.Fatal(err)
	}
	return a.last
}

func (a *app) next() *homev1.ServerMessage {
	a.t.Helper()
	_, data, err := a.conn.Read(a.ctx)
	if err != nil {
		a.t.Fatal(err)
	}
	msg := &homev1.ServerMessage{}
	if err := proto.Unmarshal(data, msg); err != nil {
		a.t.Fatal(err)
	}
	return msg
}

func (a *app) hello(token string) *homev1.ServerMessage {
	a.t.Helper()
	return a.helloWith(token, 1)
}

func (a *app) helloWith(token string, protocol uint32) *homev1.ServerMessage {
	a.t.Helper()
	a.send(&homev1.ClientMessage{Message: &homev1.ClientMessage_Hello{Hello: &homev1.Hello{AccessToken: token, Protocol: protocol}}})
	return a.next()
}

func (a *app) load() (everything bool) {
	a.t.Helper()
	id := a.send(&homev1.ClientMessage{Message: &homev1.ClientMessage_Load{Load: &homev1.LoadRequest{SinceSeq: a.seq, Epoch: a.epoch}}})
	for {
		msg := a.next()
		if msg.GetReportsChanged() != nil {
			continue
		}
		page := msg.GetLoadPage()
		if page == nil || msg.GetRequestId() != id {
			a.t.Fatalf("got %v, want a page", msg)
		}
		if page.GetReplacesAll() {
			everything = true
			a.records = map[string]*homev1.Record{}
		}
		for _, record := range page.GetRecords() {
			a.records[record.GetId()] = record
		}
		for _, set := range page.GetChangeSets() {
			a.apply(set)
		}
		if page.GetDone() {
			a.seq = page.GetSeq()
			return everything
		}
	}
}

func (a *app) apply(set *homev1.ChangeSet) {
	a.t.Helper()
	if set.GetSeq() <= a.seq {
		return
	}
	if set.GetSeq() != a.seq+1 {
		a.t.Fatalf("got change %d after %d", set.GetSeq(), a.seq)
	}
	for _, change := range set.GetChanges() {
		if change.GetOperation() == homev1.Operation_OPERATION_DELETE {
			delete(a.records, change.GetRecord().GetId())
		} else {
			a.records[change.GetRecord().GetId()] = change.GetRecord()
		}
	}
	a.seq = set.GetSeq()
}

func (a *app) signInAndLoad(user string) *app {
	a.t.Helper()
	welcome := a.hello("local:" + user).GetWelcome()
	if welcome == nil {
		a.t.Fatalf("%s wasn't welcomed", user)
	}
	a.epoch = welcome.GetEpoch()
	a.load()
	return a
}

func (a *app) until(seq uint64) {
	a.t.Helper()
	for a.seq < seq {
		msg := a.next()
		a.apply(msg.GetCommit().GetChangeSet())
		a.apply(msg.GetChangeSet())
	}
}

func (a *app) anyTransaction() *homev1.Record {
	for _, record := range a.records {
		if record.GetTransaction() != nil {
			return record
		}
	}
	a.t.Fatal("no transactions")
	return nil
}

func setPayee(id, payee string) *homev1.ClientMessage {
	return &homev1.ClientMessage{Message: &homev1.ClientMessage_Commit{Commit: &homev1.CommitRequest{
		CommitId: uuid.NewString(),
		Changes: []*homev1.Change{{
			Operation: homev1.Operation_OPERATION_UPDATE,
			Record:    &homev1.Record{Id: id, Kind: &homev1.Record_Transaction{Transaction: &homev1.Transaction{Payee: payee}}},
			Fields:    &fieldmaskpb.FieldMask{Paths: []string{"payee"}},
		}},
	}}}
}

func same(t *testing.T, a, b *app) {
	t.Helper()
	if a.seq != b.seq || len(a.records) != len(b.records) {
		t.Fatalf("one has %d records at %d, the other %d at %d", len(a.records), a.seq, len(b.records), b.seq)
	}
	for id, record := range a.records {
		if !proto.Equal(record, b.records[id]) {
			t.Fatalf("got %v and %v", record, b.records[id])
		}
	}
}

func TestAnEditReachesTheOtherApp(t *testing.T) {
	url := startServer(t)
	jordan, sam := connect(t, url).signInAndLoad("jordan"), connect(t, url).signInAndLoad("sam")
	id := jordan.anyTransaction().GetId()

	request := jordan.send(setPayee(id, "New payee"))
	answer := jordan.next()
	if answer.GetRequestId() != request || !answer.GetCommit().GetResults()[0].GetSaved() {
		t.Fatalf("got %v", answer)
	}
	jordan.apply(answer.GetCommit().GetChangeSet())

	update := sam.next()
	if update.GetRequestId() != 0 || update.GetChangeSet().GetUserId() != "jordan" {
		t.Fatalf("got %v", update)
	}
	sam.apply(update.GetChangeSet())
	if got := sam.records[id].GetTransaction().GetPayee(); got != "New payee" {
		t.Errorf("Sam sees %q", got)
	}
	same(t, jordan, sam)
}

func TestEveryoneEndsUpWithTheSameRecords(t *testing.T) {
	const edits = 100
	url := startServer(t)
	jordan, sam := connect(t, url).signInAndLoad("jordan"), connect(t, url).signInAndLoad("sam")
	id, start := jordan.anyTransaction().GetId(), jordan.seq

	var sending sync.WaitGroup
	for i, a := range []*app{jordan, sam} {
		sending.Go(func() {
			for n := range edits {
				a.send(setPayee(id, fmt.Sprintf("%d-%d", i, n)))
			}
		})
	}
	late := connect(t, url).signInAndLoad("dev")
	var receiving sync.WaitGroup
	for _, a := range []*app{jordan, sam, late} {
		receiving.Go(func() { a.until(start + 2*edits) })
	}
	sending.Wait()
	receiving.Wait()
	same(t, jordan, sam)
	same(t, jordan, late)
}

func TestReconnectingOnlySendsWhatWasMissed(t *testing.T) {
	url := startServer(t)
	jordan, sam := connect(t, url).signInAndLoad("jordan"), connect(t, url).signInAndLoad("sam")
	_ = sam.conn.CloseNow()
	jordan.send(setPayee(jordan.anyTransaction().GetId(), "While Sam was away"))
	jordan.until(jordan.seq + 1)

	back := connect(t, url)
	back.epoch, back.seq, back.records = sam.epoch, sam.seq, sam.records
	back.hello("local:sam")
	if back.load() {
		t.Error("everything was sent again")
	}
	same(t, jordan, back)
}

func TestWhoIsLetIn(t *testing.T) {
	url := startServer(t)
	for name, test := range map[string]struct {
		hello *homev1.Hello
		want  homev1.Refused_Reason
	}{
		"unknown person": {&homev1.Hello{AccessToken: "local:nobody", Protocol: 1}, homev1.Refused_REASON_BAD_TOKEN},
		"no token":       {&homev1.Hello{Protocol: 1}, homev1.Refused_REASON_BAD_TOKEN},
		"old app":        {&homev1.Hello{AccessToken: "local:sam"}, homev1.Refused_REASON_APP_TOO_OLD},
	} {
		t.Run(name, func(t *testing.T) {
			a := connect(t, url)
			a.send(&homev1.ClientMessage{Message: &homev1.ClientMessage_Hello{Hello: test.hello}})
			if got := a.next().GetRefused(); got.GetReason() != test.want {
				t.Errorf("got %v, want %v", got, test.want)
			}
		})
	}

	t.Run("no hello", func(t *testing.T) {
		a := connect(t, url)
		a.send(&homev1.ClientMessage{Message: &homev1.ClientMessage_Load{Load: &homev1.LoadRequest{}}})
		if _, _, err := a.conn.Read(a.ctx); websocket.CloseStatus(err) != websocket.StatusPolicyViolation {
			t.Errorf("got %v", err)
		}
	})
	t.Run("page on another website", func(t *testing.T) {
		_, res, err := websocket.Dial(t.Context(), url, &websocket.DialOptions{HTTPHeader: http.Header{"Origin": {"https://evil.example"}}})
		if err == nil || res.StatusCode != http.StatusForbidden {
			t.Errorf("got %v", err)
		}
	})
	t.Run("web app on an allowed website", func(t *testing.T) {
		url := startServer(t, func(h *Hub) { h.origins = []string{"https://app.example"} })
		conn, _, err := websocket.Dial(t.Context(), url, &websocket.DialOptions{HTTPHeader: http.Header{"Origin": {"https://app.example"}}})
		if err != nil {
			t.Fatal(err)
		}
		_ = conn.CloseNow()
	})
}

type briefSignIn struct{ lasts time.Duration }

func (briefSignIn) StillAllows(Access) bool                                 { return true }
func (briefSignIn) CheckMove(*homev1.DownloadDatabaseRequest, []byte) error { return nil }

func (b briefSignIn) Check(token string) (Access, error) {
	access, err := signIn.Check(token)
	access.Ends = time.Now().Add(b.lasts)
	return access, err
}

func TestAccessEndsUnlessItsRenewed(t *testing.T) {
	const lasts = time.Second
	url := startServer(t, func(h *Hub) { h.signIn = briefSignIn{lasts} })
	renews, forgets := connect(t, url).signInAndLoad("jordan"), connect(t, url).signInAndLoad("sam")
	for range 3 {
		time.Sleep(lasts / 2)
		renews.send(&homev1.ClientMessage{Message: &homev1.ClientMessage_RenewToken{RenewToken: &homev1.RenewToken{AccessToken: "local:jordan"}}})
		if msg := renews.next(); msg.GetWelcome() == nil {
			t.Fatalf("got %v", msg)
		}
	}
	if _, _, err := forgets.conn.Read(forgets.ctx); websocket.CloseStatus(err) != websocket.StatusPolicyViolation {
		t.Errorf("got %v", err)
	}
}

func TestViewersSeeButDontChange(t *testing.T) {
	a := connect(t, startServer(t)).signInAndLoad("dev")
	a.send(setPayee(a.anyTransaction().GetId(), "Nope"))
	if got := a.next().GetError(); got.GetCode() != homev1.Error_CODE_NOT_ALLOWED {
		t.Errorf("got %v", got)
	}
}

func TestUnknownRequestsAreAnswered(t *testing.T) {
	a := connect(t, startServer(t)).signInAndLoad("dev")
	id := a.send(&homev1.ClientMessage{})
	if msg := a.next(); msg.GetRequestId() != id || msg.GetError() == nil {
		t.Errorf("got %v", msg)
	}
}

func TestViewersCanSeeEveryReport(t *testing.T) {
	a := connect(t, startServer(t)).signInAndLoad("dev")
	for name, test := range map[string]struct {
		request *homev1.ClientMessage
		size    func(*homev1.ServerMessage) int
	}{
		"balances": {
			&homev1.ClientMessage{Message: &homev1.ClientMessage_GetBalances{GetBalances: &homev1.GetBalancesRequest{}}},
			func(m *homev1.ServerMessage) int { return len(m.GetBalances().GetAccounts()) },
		},
		"income and expenses": {
			&homev1.ClientMessage{Message: &homev1.ClientMessage_GetIncomeExpenses{GetIncomeExpenses: &homev1.GetIncomeExpensesRequest{}}},
			func(m *homev1.ServerMessage) int { return len(m.GetIncomeExpenses().GetCells()) },
		},
		"net worth": {
			&homev1.ClientMessage{Message: &homev1.ClientMessage_GetNetWorth{GetNetWorth: &homev1.GetNetWorthRequest{}}},
			func(m *homev1.ServerMessage) int { return len(m.GetNetWorth().GetPoints()) },
		},
		"net worth by day": {
			&homev1.ClientMessage{Message: &homev1.ClientMessage_GetNetWorth{GetNetWorth: &homev1.GetNetWorthRequest{Daily: true}}},
			// The sample has far fewer month ends than this.
			func(m *homev1.ServerMessage) int { return max(len(m.GetNetWorth().GetPoints())-100, 0) },
		},
		"holdings": {
			&homev1.ClientMessage{Message: &homev1.ClientMessage_GetHoldings{GetHoldings: &homev1.GetHoldingsRequest{}}},
			func(m *homev1.ServerMessage) int { return len(m.GetHoldings().GetHoldings()) },
		},
		"contribution room": {
			&homev1.ClientMessage{Message: &homev1.ClientMessage_GetContributionRoom{GetContributionRoom: &homev1.GetContributionRoomRequest{}}},
			func(m *homev1.ServerMessage) int { return len(m.GetContributionRoom().GetPeople()) },
		},
		"activity": {
			&homev1.ClientMessage{Message: &homev1.ClientMessage_ListActivity{ListActivity: &homev1.ListActivityRequest{Limit: 5}}},
			func(m *homev1.ServerMessage) int { return len(m.GetActivity().GetItems()) },
		},
		"history": {
			&homev1.ClientMessage{Message: &homev1.ClientMessage_GetRecordHistory{
				GetRecordHistory: &homev1.GetRecordHistoryRequest{RecordId: a.anyTransaction().GetId()},
			}},
			func(m *homev1.ServerMessage) int { return len(m.GetRecordHistory().GetEntries()) },
		},
	} {
		id := a.send(test.request)
		if msg := a.next(); msg.GetRequestId() != id || test.size(msg) == 0 {
			t.Errorf("%s: got %v", name, msg)
		}
	}
}

func TestOnlyNewAppsHaveToSayWhoOwnsATFSA(t *testing.T) {
	url := startServer(t)
	for protocol, want := range map[uint32]int{ownerProtocol - 1: 0, ownerProtocol: 1} {
		a := connect(t, url)
		a.helloWith("local:jordan", protocol)
		a.load()
		a.send(&homev1.ClientMessage{Message: &homev1.ClientMessage_Commit{Commit: &homev1.CommitRequest{
			CommitId: uuid.NewString(),
			Changes: []*homev1.Change{{Operation: homev1.Operation_OPERATION_CREATE, Record: &homev1.Record{
				Id: uuid.NewString(), Kind: &homev1.Record_Account{Account: &homev1.Account{
					Name: "TFSA", Type: homev1.AccountType_ACCOUNT_TYPE_TFSA, Currency: homev1.Currency_CURRENCY_CAD, StartOn: "2026-01-01",
				}},
			}}},
		}}})
		answer := a.next().GetCommit()
		if errs := answer.GetResults()[0].GetErrors(); len(errs) != want {
			t.Errorf("with protocol %d, got %v", protocol, errs)
		}
	}
}

func TestAppsAreToldWhatTheHouseholdsClockShows(t *testing.T) {
	url := startServer(t, func(h *Hub) {
		if err := h.store.SetTimeZone(t.Context(), "-03:30"); err != nil {
			t.Fatal(err)
		}
	})
	welcome := connect(t, url).hello("local:sam").GetWelcome()
	clock := welcome.GetClock()
	if welcome.GetTimeZone() != "-03:30" || len(clock) != 1 || clock[0].GetUtcOffsetSeconds() != -3.5*3600 || !clock[0].GetSince().AsTime().Before(time.Now()) {
		t.Errorf("got %q, %v", welcome.GetTimeZone(), clock)
	}
}

func TestOnlyTheMemberGetsTheirOwnSettings(t *testing.T) {
	url := startServer(t)
	dev, sam := connect(t, url).signInAndLoad("dev"), connect(t, url).signInAndLoad("sam")
	other := connect(t, url).signInAndLoad("dev")
	missed := connect(t, url).signInAndLoad("sam")
	_ = missed.conn.CloseNow()

	dev.send(&homev1.ClientMessage{Message: &homev1.ClientMessage_Commit{Commit: &homev1.CommitRequest{
		CommitId: uuid.NewString(),
		Changes: []*homev1.Change{{
			Operation: homev1.Operation_OPERATION_UPDATE,
			Record: &homev1.Record{Id: "dev", Kind: &homev1.Record_MemberSettings{MemberSettings: &homev1.MemberSettings{
				CategorySort: homev1.CategorySort_CATEGORY_SORT_NAME,
			}}},
			Fields: &fieldmaskpb.FieldMask{Paths: []string{"category_sort"}},
		}},
	}}})
	for _, a := range []*app{dev, other, sam} {
		a.until(a.seq + 1)
	}
	same(t, dev, other)
	if dev.records["dev"].GetMemberSettings().GetCategorySort() != homev1.CategorySort_CATEGORY_SORT_NAME {
		t.Errorf("Dev got %v", dev.records["dev"])
	}
	back := connect(t, url)
	back.epoch, back.seq, back.records = missed.epoch, missed.seq, missed.records
	back.hello("local:sam")
	if back.load() || back.seq != dev.seq {
		t.Errorf("caught up to %d, want %d without loading everything", back.seq, dev.seq)
	}
	for name, a := range map[string]*app{"live": sam, "catching up": back, "loading": connect(t, url).signInAndLoad("sam")} {
		if a.records["dev"] != nil {
			t.Errorf("%s: Sam got Dev's settings", name)
		}
	}
}

func TestReportsChangedIsLimitedButNeverMissesTheLastEdit(t *testing.T) {
	const edits = 20
	url := startServer(t, func(h *Hub) { h.reportsEvery = 300 * time.Millisecond })
	jordan, sam := connect(t, url).signInAndLoad("jordan"), connect(t, url).signInAndLoad("sam")
	id, last := jordan.anyTransaction().GetId(), jordan.seq+edits
	for n := range edits {
		jordan.send(setPayee(id, fmt.Sprint(n)))
	}
	reports := 0
	for seq := uint64(0); seq < last; {
		if changed := sam.next().GetReportsChanged(); changed != nil {
			reports, seq = reports+1, changed.GetSeq()
		}
	}
	if reports >= edits/2 {
		t.Errorf("%d reports for %d quick edits", reports, edits)
	}
}

func TestLoadingManyTransactions(t *testing.T) {
	const count = 20_000
	a := connect(t, startServer(t)).signInAndLoad("jordan")
	account := a.anyTransaction().GetTransaction().GetAccountId()
	changes := make([]*homev1.Change, count)
	for i := range changes {
		changes[i] = &homev1.Change{Operation: homev1.Operation_OPERATION_CREATE, Record: &homev1.Record{
			Id: uuid.NewString(), Kind: &homev1.Record_Transaction{Transaction: &homev1.Transaction{
				HappenedOn: "2026-01-02", Type: homev1.Flow_FLOW_EXPENSE, AccountId: account, AmountCents: proto.Int64(int64(i + 1)),
				Payee: "Greenleaf Market",
			}},
		}}
	}
	began := time.Now()
	a.send(&homev1.ClientMessage{Message: &homev1.ClientMessage_Commit{Commit: &homev1.CommitRequest{CommitId: uuid.NewString(), Changes: changes}}})
	a.until(a.seq + 1)
	saved := time.Now()
	had := len(a.records)
	a.next()
	a.seq = 0
	if !a.load() || len(a.records) != had || had < count {
		t.Errorf("loaded %d records, had %d", len(a.records), had)
	}
	t.Logf("saved in %v, loaded in %v", saved.Sub(began), time.Since(saved))
}

func TestALoadBiggerThanTheQueueArrives(t *testing.T) {
	url := startServer(t, func(h *Hub) { h.maxPage, h.maxQueued = 1<<10, 4<<10 })
	slow, sam := connect(t, url), connect(t, url).signInAndLoad("sam")
	slow.epoch = slow.hello("local:jordan").GetWelcome().GetEpoch()
	load := slow.send(&homev1.ClientMessage{Message: &homev1.ClientMessage_Load{Load: &homev1.LoadRequest{}}})
	first := slow.next()
	if first.GetRequestId() != load || !first.GetLoadPage().GetReplacesAll() || first.GetLoadPage().GetDone() {
		t.Fatalf("got %v, want the first of several pages", first)
	}
	sam.send(setPayee(sam.anyTransaction().GetId(), "During the load"))
	sam.until(sam.seq + 1)

	pages := 1
	for page := first.GetLoadPage(); ; page = slow.next().GetLoadPage() {
		if page == nil {
			t.Fatal("something else arrived during the load")
		}
		for _, record := range page.GetRecords() {
			slow.records[record.GetId()] = record
		}
		if page.GetDone() {
			slow.seq = page.GetSeq()
			break
		}
		pages++
	}
	if pages < 10 {
		t.Errorf("got %d pages, want many", pages)
	}
	slow.until(sam.seq)
	same(t, slow, sam)
}

func TestOwnersSetTheBackupSchedule(t *testing.T) {
	url := startServer(t)
	ask := func(token string, msg *homev1.ClientMessage) *homev1.ServerMessage {
		a := connect(t, url)
		a.hello(token)
		a.send(msg)
		return a.next()
	}
	set := func(schedule *homev1.BackupSchedule) *homev1.ClientMessage {
		return &homev1.ClientMessage{Message: &homev1.ClientMessage_SetBackupSchedule{
			SetBackupSchedule: &homev1.SetBackupScheduleRequest{Schedule: schedule},
		}}
	}
	fridays := &homev1.BackupSchedule{Weekly: true, Weekday: 5, Hour: 22}

	if answer := ask("local:sam", set(fridays)); answer.GetError().GetCode() != homev1.Error_CODE_NOT_ALLOWED {
		t.Errorf("an editor got %v", answer)
	}
	if answer := ask("local:jordan", set(&homev1.BackupSchedule{Hour: 24})); answer.GetError().GetCode() != homev1.Error_CODE_INVALID {
		t.Errorf("a day of 25 hours got %v", answer)
	}
	status := ask("local:jordan", set(fridays)).GetServerStatus()
	if !proto.Equal(status.GetBackupSchedule(), fridays) || status.GetBackupFolder() == "" || status.GetTimeZone() != "America/Toronto" {
		t.Errorf("the owner got %v", status)
	}

	status = ask("local:dev", &homev1.ClientMessage{Message: &homev1.ClientMessage_GetServerStatus{
		GetServerStatus: &homev1.GetServerStatusRequest{},
	}}).GetServerStatus()
	if !proto.Equal(status.GetBackupSchedule(), fridays) || status.GetBackupFolder() != "" {
		t.Errorf("a viewer got %v", status)
	}
}

func TestOnlyOwnersCanBackUpAndRestore(t *testing.T) {
	url := startServer(t)
	task := uuid.NewString()
	requests := []*homev1.ClientMessage{
		{Message: &homev1.ClientMessage_ListBackups{ListBackups: &homev1.ListBackupsRequest{}}},
		{Message: &homev1.ClientMessage_StartBackup{StartBackup: &homev1.StartBackupRequest{TaskId: task}}},
		{Message: &homev1.ClientMessage_StartRestore{StartRestore: &homev1.StartRestoreRequest{TaskId: task, BackupId: "one"}}},
	}
	status := &homev1.ClientMessage{Message: &homev1.ClientMessage_GetServerStatus{}}
	for _, name := range []string{"sam", "dev"} {
		a := connect(t, url)
		a.hello("local:" + name)
		for _, request := range requests {
			a.send(request)
			if answer := a.next(); answer.GetError().GetCode() != homev1.Error_CODE_NOT_ALLOWED {
				t.Errorf("%s got %v for %v", name, answer, request)
			}
		}
	}

	jordan, dev := connect(t, url), connect(t, url)
	jordan.hello("local:jordan")
	dev.hello("local:dev")
	want := func(request *homev1.ClientMessage, code homev1.Error_Code) {
		t.Helper()
		jordan.send(request)
		if answer := jordan.next(); answer.GetError().GetCode() != code {
			t.Errorf("the owner got %v for %v", answer, request)
		}
	}
	want(requests[0], homev1.Error_CODE_UNSPECIFIED)
	want(&homev1.ClientMessage{Message: &homev1.ClientMessage_StartBackup{StartBackup: &homev1.StartBackupRequest{TaskId: "1"}}},
		homev1.Error_CODE_INVALID)
	want(&homev1.ClientMessage{Message: &homev1.ClientMessage_StartRestore{StartRestore: &homev1.StartRestoreRequest{TaskId: task}}},
		homev1.Error_CODE_INVALID)
	want(requests[1], homev1.Error_CODE_UNSPECIFIED)
	want(&homev1.ClientMessage{Message: &homev1.ClientMessage_StartBackup{StartBackup: &homev1.StartBackupRequest{TaskId: uuid.NewString()}}},
		homev1.Error_CODE_BUSY)
	jordan.send(status)
	if got := jordan.next().GetServerStatus(); !got.GetCanManageBackups() || got.GetBackupTask().GetId() != task {
		t.Errorf("the owner got %v", got)
	}
	dev.send(status)
	if got := dev.next().GetServerStatus(); got.GetCanManageBackups() || got.GetBackupTask() != nil {
		t.Errorf("a viewer got %v", got)
	}
}

// changedSignIn stops allowing everyone after a number of checks.
type changedSignIn struct {
	LocalSignIn
	checksLeft *atomic.Int32
}

func (c changedSignIn) StillAllows(Access) bool { return c.checksLeft.Add(-1) >= 0 }

func TestAnEditIsntSavedOnceAccessHasChanged(t *testing.T) {
	checksLeft := &atomic.Int32{}
	checksLeft.Store(1000)
	var hub *Hub
	url := startServer(t, func(h *Hub) { h.signIn, hub = changedSignIn{signIn, checksLeft}, h })
	sam := connect(t, url).signInAndLoad("sam")
	before, err := hub.store.State(t.Context(), member.Member{UserID: "jordan", HouseholdID: "h_test"})
	if err != nil {
		t.Fatal(err)
	}
	checksLeft.Store(1) // as if it changed just after the message was let through
	sam.send(setPayee(sam.anyTransaction().GetId(), "Greenleaf Market"))
	if _, _, err := sam.conn.Read(sam.ctx); err == nil {
		t.Error("the edit was answered")
	}
	after, err := hub.store.State(t.Context(), member.Member{UserID: "jordan", HouseholdID: "h_test"})
	if err != nil || after.Seq != before.Seq {
		t.Errorf("got seq %d and %v, want %d", after.Seq, err, before.Seq)
	}
}
