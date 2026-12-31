package home

import (
	"context"
	"crypto/ed25519"
	"database/sql"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"testing"
	"time"

	"github.com/coder/websocket"
	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"github.com/pressly/goose/v3"
	"google.golang.org/protobuf/proto"
	"google.golang.org/protobuf/types/known/timestamppb"

	"github.com/ty2huang/moneymap/apps/server/internal/backup"
	"github.com/ty2huang/moneymap/apps/server/internal/channel"
	"github.com/ty2huang/moneymap/apps/server/internal/member"
	"github.com/ty2huang/moneymap/apps/server/internal/recovery"
	"github.com/ty2huang/moneymap/apps/server/internal/tunnel"
	cloudv1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/cloud/v1"
	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
)

const (
	oneHousehold     = "0b9f3c52-5a0e-4a3e-9a43-0f3f5a3c7d11"
	anotherHousehold = "7c1d2c1c-3f0b-4d55-8a0a-2f1b8f1e9a22"
)

func open(t *testing.T, dir string) *Home {
	t.Helper()
	h, _ := openWithBackups(t, dir)
	return h
}

func openWithBackups(t *testing.T, dir string) (*Home, *backup.Backups) {
	t.Helper()
	key, err := channel.LoadKey(filepath.Join(dir, "channel-key.pem"))
	if err != nil {
		t.Fatal(err)
	}
	backups, err := backup.New(t.Context(), dir)
	if err != nil {
		t.Fatal(err)
	}
	h, err := Open(t.Context(), Options{
		Dir: dir, ServerID: "server", ChannelKey: key, Version: "test", WebOrigins: []string{"https://app.example"}, Backups: backups,
		Recovery: &recovery.Recovery{}, TimeZone: func(string) string { return "America/Toronto" },
	})
	if err != nil {
		t.Fatal(err)
	}
	backups.Use(h)
	t.Cleanup(func() { _ = h.Close() })
	return h, backups
}

func assignment(key ed25519.PublicKey, household string) *cloudv1.Assignment {
	return &cloudv1.Assignment{
		TokenKeys: [][]byte{key},
		Household: &cloudv1.AssignedHousehold{Id: household, Currency: "CAD", TimeZone: "UTC"},
	}
}

func assign(t *testing.T, h *Home, a *cloudv1.Assignment) {
	t.Helper()
	if err := h.Assign(t.Context(), a); err != nil {
		t.Fatal(err)
	}
}

func signInTo(t *testing.T, h *Home, url string, key ed25519.PrivateKey, household string) (channel.Conn, *homev1.ServerMessage) {
	t.Helper()
	return signInWith(t, h, url, issue(t, key, household, time.Now()))
}

func issue(t *testing.T, key ed25519.PrivateKey, household string, at time.Time) string {
	t.Helper()
	return issueTo(t, key, "jordan", "owner", household, at)
}

func issueFor(t *testing.T, key ed25519.PrivateKey, device, identityID []byte) string {
	t.Helper()
	return signClaims(t, key, jwt.MapClaims{
		"sub": "jordan", "hid": oneHousehold, "role": "owner", "device": device, "identity": identityID,
	}, time.Now())
}

func issueTo(t *testing.T, key ed25519.PrivateKey, user, role, household string, at time.Time) string {
	t.Helper()
	return signClaims(t, key, jwt.MapClaims{"sub": user, "hid": household, "role": role}, at)
}

func signClaims(t *testing.T, key ed25519.PrivateKey, claims jwt.MapClaims, at time.Time) string {
	t.Helper()
	claims["aud"], claims["role_at"], claims["iat"], claims["exp"] = "server", at.UnixMilli(), at.Unix(), at.Add(time.Minute).Unix()
	token, err := jwt.NewWithClaims(jwt.SigningMethodEdDSA, claims).SignedString(key)
	if err != nil {
		t.Fatal(err)
	}
	return token
}

func signInWith(t *testing.T, h *Home, url, token string) (channel.Conn, *homev1.ServerMessage) {
	t.Helper()
	return greet(t, h, url, func(channel.Conn) *homev1.Hello { return &homev1.Hello{Protocol: 1, AccessToken: token} })
}

func dialHome(t *testing.T, h *Home, url string) channel.Conn {
	t.Helper()
	ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
	defer cancel()
	socket, _, err := websocket.Dial(ctx, url+"/ws", &websocket.DialOptions{HTTPHeader: http.Header{"Origin": {"https://app.example"}}})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = socket.CloseNow() })
	conn, err := channel.Dial(ctx, socket, h.options.ChannelKey.Public())
	if err != nil {
		t.Fatal(err)
	}
	return conn
}

func greet(t *testing.T, h *Home, url string, hello func(channel.Conn) *homev1.Hello) (channel.Conn, *homev1.ServerMessage) {
	t.Helper()
	conn := dialHome(t, h, url)
	return conn, ask(t, conn, &homev1.ClientMessage{Message: &homev1.ClientMessage_Hello{Hello: hello(conn)}})
}

func TestAHouseholdIsServedOnceItsAssigned(t *testing.T) {
	public, private, _ := ed25519.GenerateKey(nil)
	h := open(t, t.TempDir())
	server := httptest.NewServer(h)
	defer server.Close()

	if _, _, err := websocket.Dial(t.Context(), server.URL+"/ws", nil); err == nil || h.IsPaired() || h.Route() != (tunnel.Route{}) {
		t.Fatal("served before pairing")
	}
	assign(t, h, assignment(public, oneHousehold))
	if h.Route() != (tunnel.Route{Quick: true}) {
		t.Errorf("got route %+v", h.Route())
	}
	conn, answer := signInTo(t, h, server.URL, private, oneHousehold)
	if answer.GetWelcome().GetRole() != homev1.Role_ROLE_OWNER {
		t.Fatalf("got %v", answer)
	}
	if _, answer := signInTo(t, h, server.URL, private, anotherHousehold); answer.GetRefused() == nil {
		t.Errorf("got %v", answer)
	}

	withTunnel := assignment(public, oneHousehold)
	withTunnel.Tunnel = &cloudv1.Tunnel{Token: "secret", Hostname: "home.example.com"}
	assign(t, h, withTunnel)
	if h.Route() != (tunnel.Route{Token: "secret", Hostname: "home.example.com"}) {
		t.Errorf("got route %+v", h.Route())
	}

	hungUp := make(chan error, 1)
	go func() {
		_, err := conn.Read(t.Context())
		hungUp <- err
	}()
	assign(t, h, &cloudv1.Assignment{TokenKeys: [][]byte{public}})
	if err := <-hungUp; err == nil {
		t.Error("the app is still connected")
	}
	if h.IsPaired() || h.Route() != (tunnel.Route{}) {
		t.Error("still paired")
	}
	if _, err := os.Stat(filepath.Join(h.options.Dir, "household-"+oneHousehold+".db")); err != nil {
		t.Errorf("the records are gone: %v", err)
	}
}

func TestNewRecordsStartInTheComputersTimeZone(t *testing.T) {
	public, _, _ := ed25519.GenerateKey(nil)
	owner := member.Member{HouseholdID: oneHousehold, UserID: "jordan", Role: homev1.Role_ROLE_OWNER}
	for _, test := range []struct{ zone, want string }{{"Asia/Tokyo", "Asia/Tokyo"}, {"", "UTC"}} {
		h := open(t, t.TempDir())
		h.options.TimeZone = func(string) string { return test.zone }
		assign(t, h, assignment(public, oneHousehold))
		records := h.current().records
		zone, err := records.TimeZone(t.Context())
		if err != nil {
			t.Fatal(err)
		}
		loaded, err := records.Load(t.Context(), owner, "", 0)
		if err != nil {
			t.Fatal(err)
		}
		if zone != test.want || len(loaded.ChangeSets) != 0 {
			t.Errorf("on a computer in %q, they're in %s after %d changes", test.zone, zone, len(loaded.ChangeSets))
		}
	}
}

func TestTheHouseholdIsServedAgainWithoutTheCloud(t *testing.T) {
	public, private, _ := ed25519.GenerateKey(nil)
	dir := t.TempDir()
	first := open(t, dir)
	assign(t, first, assignment(public, oneHousehold))
	if err := first.Close(); err != nil {
		t.Fatal(err)
	}
	h := open(t, dir)
	server := httptest.NewServer(h)
	defer server.Close()
	if _, answer := signInTo(t, h, server.URL, private, oneHousehold); answer.GetWelcome() == nil {
		t.Errorf("got %v", answer)
	}
}

func TestOnlyTheLiveConnectionIsServed(t *testing.T) {
	public, _, _ := ed25519.GenerateKey(nil)
	h := open(t, t.TempDir())
	assign(t, h, assignment(public, oneHousehold))
	for _, path := range []string{"/", "/healthz", "/api/setup", "/api/local/members"} {
		res := httptest.NewRecorder()
		h.ServeHTTP(res, httptest.NewRequest(http.MethodGet, path, nil))
		if res.Code != http.StatusNotFound {
			t.Errorf("%s: got %d", path, res.Code)
		}
	}
}

func TestAHouseholdIDThatIsAPathIsRefused(t *testing.T) {
	public, _, _ := ed25519.GenerateKey(nil)
	if err := open(t, t.TempDir()).Assign(t.Context(), assignment(public, "../../elsewhere")); err == nil {
		t.Error("accepted it")
	}
}

func addAccount(t *testing.T, conn channel.Conn, name string) {
	t.Helper()
	answer := ask(t, conn, &homev1.ClientMessage{Message: &homev1.ClientMessage_Commit{Commit: &homev1.CommitRequest{
		CommitId: uuid.NewString(),
		Changes: []*homev1.Change{{Operation: homev1.Operation_OPERATION_CREATE, Record: &homev1.Record{
			Id: uuid.NewString(), Kind: &homev1.Record_Account{Account: &homev1.Account{
				Name: name, Type: homev1.AccountType_ACCOUNT_TYPE_CHEQUING, Currency: homev1.Currency_CURRENCY_CAD, StartOn: "2026-01-01",
			}},
		}}},
	}}})
	if results := answer.GetCommit().GetResults(); len(results) != 1 || !results[0].GetSaved() {
		t.Fatalf("got %v", answer)
	}
}

func accountNames(t *testing.T, conn channel.Conn) []string {
	t.Helper()
	var names []string
	answer := ask(t, conn, &homev1.ClientMessage{Message: &homev1.ClientMessage_Load{Load: &homev1.LoadRequest{}}})
	for _, record := range answer.GetLoadPage().GetRecords() {
		if account := record.GetAccount(); account != nil {
			names = append(names, account.GetName())
		}
	}
	return names
}

func ask(t *testing.T, conn channel.Conn, msg *homev1.ClientMessage) *homev1.ServerMessage {
	t.Helper()
	ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
	defer cancel()
	data, err := proto.Marshal(msg)
	if err != nil {
		t.Fatal(err)
	}
	if err := conn.Write(ctx, data); err != nil {
		t.Fatal(err)
	}
	if data, err = conn.Read(ctx); err != nil {
		t.Fatal(err)
	}
	answer := &homev1.ServerMessage{}
	if err := proto.Unmarshal(data, answer); err != nil {
		t.Fatal(err)
	}
	return answer
}

func TestRestoringPutsBackTheRecordsAndMakesAppsLoadThemAgain(t *testing.T) {
	public, private, _ := ed25519.GenerateKey(nil)
	h, backups := openWithBackups(t, t.TempDir())
	server := httptest.NewServer(h)
	defer server.Close()
	assign(t, h, assignment(public, oneHousehold))
	conn, before := signInTo(t, h, server.URL, private, oneHousehold)
	addAccount(t, conn, "Backed up")
	if _, err := backups.BackUp(t.Context()); err != nil {
		t.Fatal(err)
	}
	made, err := backups.List()
	if err != nil || len(made) != 1 {
		t.Fatalf("got %v, %v", made, err)
	}
	conn, _ = signInTo(t, h, server.URL, private, oneHousehold)
	addAccount(t, conn, "Added later")

	if err := backups.Restore(t.Context(), made[0].Path, ""); err != nil {
		t.Fatal(err)
	}
	if _, err := conn.Read(t.Context()); err == nil {
		t.Error("the app is still connected")
	}
	conn, after := signInTo(t, h, server.URL, private, oneHousehold)
	if after.GetWelcome().GetEpoch() == before.GetWelcome().GetEpoch() {
		t.Error("the epoch is the same, so apps would keep what they had")
	}
	if names := accountNames(t, conn); !slices.Equal(names, []string{"Backed up"}) {
		t.Errorf("got accounts %v", names)
	}
}

func TestAFailedReplacementKeepsTheRecords(t *testing.T) {
	public, private, _ := ed25519.GenerateKey(nil)
	h := open(t, t.TempDir())
	server := httptest.NewServer(h)
	defer server.Close()
	assign(t, h, assignment(public, oneHousehold))
	conn, _ := signInTo(t, h, server.URL, private, oneHousehold)
	addAccount(t, conn, "Mine")

	junk := filepath.Join(t.TempDir(), "junk.db")
	if err := os.WriteFile(junk, []byte("not a database, but long enough to look at"), 0o600); err != nil {
		t.Fatal(err)
	}
	for _, path := range []string{junk, filepath.Join(t.TempDir(), "missing.db")} {
		if err := h.Replace(t.Context(), path, func() error { return nil }); err == nil {
			t.Error("no error")
		}
		conn, _ = signInTo(t, h, server.URL, private, oneHousehold)
		if names := accountNames(t, conn); !slices.Equal(names, []string{"Mine"}) {
			t.Errorf("got accounts %v", names)
		}
	}
}

func TestAppsCantSaveOnceTheOldRecordsAreBeingKept(t *testing.T) {
	public, private, _ := ed25519.GenerateKey(nil)
	h := open(t, t.TempDir())
	server := httptest.NewServer(h)
	defer server.Close()
	assign(t, h, assignment(public, oneHousehold))
	conn, _ := signInTo(t, h, server.URL, private, oneHousehold)
	addAccount(t, conn, "Mine")

	failed := errors.New("the drive is full")
	err := h.Replace(t.Context(), "unused", func() error {
		if _, err := conn.Read(t.Context()); err == nil {
			t.Error("the app is still connected")
		}
		if _, _, err := websocket.Dial(t.Context(), server.URL+"/ws", nil); err == nil {
			t.Error("an app got in")
		}
		if err := h.Snapshot(t.Context(), filepath.Join(t.TempDir(), "copy.db")); err != nil {
			t.Errorf("the old records can't be copied: %v", err)
		}
		return failed
	})
	if !errors.Is(err, failed) {
		t.Errorf("got %v", err)
	}
	conn, _ = signInTo(t, h, server.URL, private, oneHousehold)
	if names := accountNames(t, conn); !slices.Equal(names, []string{"Mine"}) {
		t.Errorf("got accounts %v", names)
	}
}

func TestAMemberChangesWhileTheRecordsAreBeingReplaced(t *testing.T) {
	public, private, _ := ed25519.GenerateKey(nil)
	h := open(t, t.TempDir())
	server := httptest.NewServer(h)
	defer server.Close()
	assign(t, h, assignment(public, oneHousehold))
	oldToken := issue(t, private, oneHousehold, time.Now().Add(-10*time.Millisecond))

	_ = h.Replace(t.Context(), "unused", func() error {
		changed := assignment(public, oneHousehold)
		changed.MemberChanges = []*cloudv1.MemberChange{{UserId: "jordan", ChangedAt: timestamppb.Now()}}
		assign(t, h, changed)
		return errors.New("stop here")
	})
	if _, answer := signInWith(t, h, server.URL, oldToken); answer.GetRefused().GetReason() != homev1.Refused_REASON_BAD_TOKEN {
		t.Errorf("got %v for the old token", answer)
	}
}

// An app that asks about backups must not wait for the household to close, because closing waits for the app.
func TestAskingAboutBackupsWhileClosing(t *testing.T) {
	public, private, _ := ed25519.GenerateKey(nil)
	h := open(t, t.TempDir())
	server := httptest.NewServer(h)
	defer server.Close()
	assign(t, h, assignment(public, oneHousehold))
	conn, _ := signInTo(t, h, server.URL, private, oneHousehold)
	status, _ := proto.Marshal(&homev1.ClientMessage{Message: &homev1.ClientMessage_GetServerStatus{}})
	go func() {
		for conn.Write(context.Background(), status) == nil {
			if _, err := conn.Read(context.Background()); err != nil {
				return
			}
		}
	}()
	time.Sleep(50 * time.Millisecond)
	closed := make(chan error, 1)
	go func() { closed <- h.Close() }()
	select {
	case err := <-closed:
		if err != nil {
			t.Error(err)
		}
	case <-time.After(10 * time.Second):
		t.Fatal("still closing")
	}
}

func TestAnAppWithoutEncryptionIsToldToUpdate(t *testing.T) {
	public, _, _ := ed25519.GenerateKey(nil)
	h := open(t, t.TempDir())
	assign(t, h, assignment(public, oneHousehold))
	server := httptest.NewServer(h)
	defer server.Close()
	say := func(message []byte) ([]byte, error) {
		socket, _, err := websocket.Dial(t.Context(), server.URL+"/ws", nil)
		if err != nil {
			t.Fatal(err)
		}
		defer func() { _ = socket.CloseNow() }()
		if err := socket.Write(t.Context(), websocket.MessageBinary, message); err != nil {
			t.Fatal(err)
		}
		_, data, err := socket.Read(t.Context())
		return data, err
	}

	hello, _ := proto.Marshal(&homev1.ClientMessage{Message: &homev1.ClientMessage_Hello{Hello: &homev1.Hello{Protocol: 1}}})
	data, err := say(hello)
	answer := &homev1.ServerMessage{}
	if err != nil || proto.Unmarshal(data, answer) != nil || answer.GetRefused().GetReason() != homev1.Refused_REASON_APP_TOO_OLD {
		t.Errorf("got %v, %v", answer, err)
	}
	if data, err := say(make([]byte, 48)); websocket.CloseStatus(err) != websocket.StatusPolicyViolation {
		t.Errorf("got %x, %v", data, err)
	}
}

func TestAChangedMemberHasToSignInAgain(t *testing.T) {
	public, private, _ := ed25519.GenerateKey(nil)
	h := open(t, t.TempDir())
	assign(t, h, assignment(public, oneHousehold))
	server := httptest.NewServer(h)
	defer server.Close()

	oldToken := issue(t, private, oneHousehold, time.Now().Add(-10*time.Millisecond))
	load, _ := proto.Marshal(&homev1.ClientMessage{Message: &homev1.ClientMessage_Load{Load: &homev1.LoadRequest{}}})
	watching, _ := signInWith(t, h, server.URL, oldToken)
	if err := watching.Write(t.Context(), load); err != nil {
		t.Fatal(err)
	}
	if _, err := watching.Read(t.Context()); err != nil {
		t.Fatal(err)
	}
	asking, _ := signInWith(t, h, server.URL, oldToken)

	changed := assignment(public, oneHousehold)
	changed.MemberChanges = []*cloudv1.MemberChange{
		{UserId: "someone else", ChangedAt: timestamppb.New(time.Now().Add(time.Hour))},
		{UserId: "jordan", ChangedAt: timestamppb.New(time.Now().Add(-5 * time.Millisecond))},
	}
	assign(t, h, changed)
	if data, err := watching.Read(t.Context()); err == nil {
		t.Errorf("still connected, and got %q", data)
	}
	_ = asking.Write(t.Context(), load)
	if data, err := asking.Read(t.Context()); err == nil {
		t.Errorf("still answered with %q", data)
	}
	if _, answer := signInWith(t, h, server.URL, oldToken); answer.GetRefused().GetReason() != homev1.Refused_REASON_BAD_TOKEN {
		t.Errorf("got %v for the old token", answer)
	}
	if _, answer := signInTo(t, h, server.URL, private, oneHousehold); answer.GetWelcome() == nil {
		t.Errorf("got %v for a new token", answer)
	}
}

// putOldDatabase puts an empty database from before the newest migration at path.
func putOldDatabase(t *testing.T, path string) {
	t.Helper()
	if err := os.Remove(path); err != nil {
		t.Fatal(err)
	}
	conn, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = conn.Close() }()
	provider, err := goose.NewProvider(goose.DialectSQLite3, conn, os.DirFS("../store/migrations"))
	if err != nil {
		t.Fatal(err)
	}
	all := provider.ListSources()
	if _, err := provider.UpTo(t.Context(), all[len(all)-2].Version); err != nil {
		t.Fatal(err)
	}
}

func TestNoAppGetsInUntilAnUpdateHasSettled(t *testing.T) {
	public, _, _ := ed25519.GenerateKey(nil)
	dir := t.TempDir()
	h := open(t, dir)
	assign(t, h, assignment(public, oneHousehold))
	path, err := h.recordsPath(oneHousehold)
	if err != nil {
		t.Fatal(err)
	}
	if err := h.Close(); err != nil {
		t.Fatal(err)
	}
	putOldDatabase(t, path)
	h = open(t, dir)
	kept := path + ".before-update"
	if _, err := os.Stat(kept); err != nil {
		t.Fatal("there's no copy to go back to:", err)
	}
	if err := h.Replace(t.Context(), "unused", func() error { return nil }); err == nil {
		t.Fatal("a backup was restored, which going back would undo")
	}
	server := httptest.NewServer(h)
	t.Cleanup(server.Close)
	connect := func() int {
		t.Helper()
		socket, response, err := websocket.Dial(t.Context(), server.URL+"/ws", &websocket.DialOptions{HTTPHeader: http.Header{"Origin": {"https://app.example"}}})
		if err == nil {
			_ = socket.CloseNow()
		}
		if response == nil {
			t.Fatal(err)
		}
		return response.StatusCode
	}

	if got := connect(); got != http.StatusServiceUnavailable {
		t.Fatalf("got %d", got)
	}
	if err := os.Rename(kept, kept+".missing"); err != nil {
		t.Fatal(err)
	}
	if err := h.Settle(t.Context()); err == nil {
		t.Fatal("settled without retiring the copy")
	}
	if got := connect(); got != http.StatusServiceUnavailable {
		t.Fatalf("got %d after settlement failed", got)
	}
	if err := os.Rename(kept+".missing", kept); err != nil {
		t.Fatal(err)
	}
	if err := h.Settle(t.Context()); err != nil {
		t.Fatal(err)
	}
	if got := connect(); got != http.StatusSwitchingProtocols {
		t.Fatalf("got %d", got)
	}
	if _, err := os.Stat(kept); !errors.Is(err, os.ErrNotExist) {
		t.Fatal("the copy is still there")
	}
}
