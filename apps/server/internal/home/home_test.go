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
	h, err := Open(t.Context(), Options{Dir: dir, ServerID: "server", Version: "test", WebOrigin: "https://app.example"})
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

func signInTo(t *testing.T, url string, key ed25519.PrivateKey, household string) (*websocket.Conn, *homev1.ServerMessage) {
	t.Helper()
	token, err := jwt.NewWithClaims(jwt.SigningMethodEdDSA, jwt.MapClaims{
		"sub": "jordan", "hid": household, "aud": "server", "role": "owner", "exp": time.Now().Add(time.Minute).Unix(),
	}).SignedString(key)
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
	defer cancel()
	conn, _, err := websocket.Dial(ctx, url+"/ws", &websocket.DialOptions{HTTPHeader: http.Header{"Origin": {"https://app.example"}}})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = conn.CloseNow() })
	hello, _ := proto.Marshal(&homev1.ClientMessage{Message: &homev1.ClientMessage_Hello{Hello: &homev1.Hello{Protocol: 1, AccessToken: token}}})
	if err := conn.Write(ctx, websocket.MessageBinary, hello); err != nil {
		t.Fatal(err)
	}
	_, data, err := conn.Read(ctx)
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
	conn, answer := signInTo(t, server.URL, private, oneHousehold)
	if answer.GetWelcome().GetRole() != homev1.Role_ROLE_OWNER {
		t.Fatalf("got %v", answer)
	}
	if _, answer := signInTo(t, server.URL, private, anotherHousehold); answer.GetRefused() == nil {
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
		_, _, err := conn.Read(t.Context())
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
	server := httptest.NewServer(open(t, dir))
	defer server.Close()
	if _, answer := signInTo(t, server.URL, private, oneHousehold); answer.GetWelcome() == nil {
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
