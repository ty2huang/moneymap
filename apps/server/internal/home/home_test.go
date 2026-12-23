package home

import (
	"context"
	"crypto/ed25519"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/coder/websocket"
	"github.com/golang-jwt/jwt/v5"
	"google.golang.org/protobuf/proto"
	"google.golang.org/protobuf/types/known/timestamppb"

	"github.com/ty2huang/moneymap/apps/server/internal/channel"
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
	key, err := channel.LoadKey(filepath.Join(dir, "channel-key.pem"))
	if err != nil {
		t.Fatal(err)
	}
	h, err := Open(t.Context(), Options{Dir: dir, ServerID: "server", ChannelKey: key, Version: "test", WebOrigin: "https://app.example"})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = h.Close() })
	return h
}

func assignment(key ed25519.PublicKey, household string) *cloudv1.Assignment {
	return &cloudv1.Assignment{
		TokenKeys: [][]byte{key},
		Household: &cloudv1.AssignedHousehold{Id: household, Currency: "CAD", TimeZone: "America/Toronto"},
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
	token, err := jwt.NewWithClaims(jwt.SigningMethodEdDSA, jwt.MapClaims{
		"sub": "jordan", "hid": household, "aud": "server", "role": "owner", "role_at": at.UnixMilli(), "iat": at.Unix(), "exp": at.Add(time.Minute).Unix(),
	}).SignedString(key)
	if err != nil {
		t.Fatal(err)
	}
	return token
}

func signInWith(t *testing.T, h *Home, url, token string) (channel.Conn, *homev1.ServerMessage) {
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
	hello, _ := proto.Marshal(&homev1.ClientMessage{Message: &homev1.ClientMessage_Hello{Hello: &homev1.Hello{Protocol: 1, AccessToken: token}}})
	if err := conn.Write(ctx, hello); err != nil {
		t.Fatal(err)
	}
	data, err := conn.Read(ctx)
	if err != nil {
		t.Fatal(err)
	}
	answer := &homev1.ServerMessage{}
	if err := proto.Unmarshal(data, answer); err != nil {
		t.Fatal(err)
	}
	return conn, answer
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
