package cloud

import (
	"bytes"
	"context"
	"crypto/ed25519"
	"encoding/base64"
	"errors"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/coder/websocket"
	"github.com/golang-jwt/jwt/v5"
	"google.golang.org/protobuf/proto"

	cloudv1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/cloud/v1"
	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
)

func TestIdentityIsKept(t *testing.T) {
	path := filepath.Join(t.TempDir(), "key.pem")
	first, err := LoadIdentity(path)
	if err != nil {
		t.Fatal(err)
	}
	second, err := LoadIdentity(path)
	if err != nil {
		t.Fatal(err)
	}
	if first.ID() != second.ID() || len(first.ID()) != 43 {
		t.Errorf("got %q, then %q", first.ID(), second.ID())
	}
}

func TestServersStartedTogetherShareAnIdentity(t *testing.T) {
	path := filepath.Join(t.TempDir(), "key.pem")
	ids := make(chan string)
	const servers = 8
	for range servers {
		go func() {
			identity, err := LoadIdentity(path)
			if err != nil {
				t.Error(err)
				ids <- ""
				return
			}
			ids <- identity.ID()
		}()
	}
	first := <-ids
	for range servers - 1 {
		if id := <-ids; id != first {
			t.Errorf("got %q and %q", first, id)
		}
	}
}

func TestCheckOrigin(t *testing.T) {
	for origin, ok := range map[string]bool{
		"https://example.com":      true,
		"http://localhost:5173":    true,
		"http://127.0.0.1:5173":    true,
		"http://example.com":       false,
		"https://example.com/":     false,
		"https://example.com/path": false,
		"example.com":              false,
		"http://localhost.evil.eg": false,
	} {
		if err := CheckOrigin(origin); (err == nil) != ok {
			t.Errorf("%s: got %v", origin, err)
		}
	}
}

func TestCheckAccess(t *testing.T) {
	public, private, _ := ed25519.GenerateKey(nil)
	otherPublic, otherPrivate, _ := ed25519.GenerateKey(nil)
	sign := func(key ed25519.PrivateKey, change func(jwt.MapClaims)) string {
		claims := jwt.MapClaims{
			"sub": "jordan", "hid": "household", "aud": "server", "role": "editor",
			"role_at": time.Now().UnixMilli(), "iat": time.Now().Unix(), "exp": time.Now().Add(10 * time.Minute).Unix(),
		}
		change(claims)
		token, err := jwt.NewWithClaims(jwt.SigningMethodEdDSA, claims).SignedString(key)
		if err != nil {
			t.Fatal(err)
		}
		return token
	}
	set := func(name string, value any) func(jwt.MapClaims) {
		return func(claims jwt.MapClaims) { claims[name] = value }
	}
	same := func(jwt.MapClaims) {}
	unsigned, _ := jwt.NewWithClaims(jwt.SigningMethodNone, jwt.MapClaims{
		"sub": "jordan", "hid": "household", "aud": "server", "role": "owner", "exp": time.Now().Add(time.Minute).Unix(),
	}).SignedString(jwt.UnsafeAllowNoneSignatureType)
	withPublicKey, _ := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{
		"sub": "jordan", "hid": "household", "aud": "server", "role": "owner", "exp": time.Now().Add(time.Minute).Unix(),
	}).SignedString([]byte(public))

	keys := [][]byte{otherPublic, public}
	access, err := CheckAccess(sign(private, same), keys, "server", "household")
	if err != nil {
		t.Fatal(err)
	}
	if access.Member.UserID != "jordan" || access.Member.HouseholdID != "household" || access.Member.Role != homev1.Role_ROLE_EDITOR {
		t.Errorf("got %+v", access.Member)
	}
	if left := time.Until(access.Ends); left < 10*time.Minute || left > 12*time.Minute {
		t.Errorf("ends in %v", left)
	}
	if access.Device != nil {
		t.Errorf("a token for any device was only for %x", access.Device)
	}
	if access, err := CheckAccess(sign(private, set("device", "AQL/")), keys, "server", "household"); err != nil || !bytes.Equal(access.Device, []byte{1, 2, 255}) {
		t.Errorf("got %x, %v for a device's token", access.Device, err)
	}
	if _, err := CheckAccess(sign(otherPrivate, same), keys, "server", "household"); err != nil {
		t.Errorf("refused the other key: %v", err)
	}

	for name, token := range map[string]string{
		"nothing":            "",
		"local":              "local:jordan",
		"unsigned":           unsigned,
		"public key as HMAC": withPublicKey,
		"another server":     sign(private, set("aud", "other")),
		"another household":  sign(private, set("hid", "other")),
		"unknown role":       sign(private, set("role", "admin")),
		"nobody":             sign(private, set("sub", "")),
		"old":                sign(private, set("exp", time.Now().Add(-2*time.Minute).Unix())),
		"from the future":    sign(private, set("iat", time.Now().Add(5*time.Minute).Unix())),
		"no role time":       sign(private, func(claims jwt.MapClaims) { delete(claims, "role_at") }),
		"never ends":         sign(private, func(claims jwt.MapClaims) { delete(claims, "exp") }),
	} {
		if _, err := CheckAccess(token, keys, "server", "household"); err == nil {
			t.Errorf("%s: let in", name)
		}
	}
	if _, err := CheckAccess(sign(private, same), [][]byte{otherPublic}, "server", "household"); err == nil {
		t.Error("let in with a removed key")
	}
	if _, err := CheckAccess(sign(private, same), nil, "server", "household"); err == nil {
		t.Error("let in without keys")
	}
}

// fakeCloud accepts one server at a time, checks its proof and hands over the connection.
type fakeCloud struct {
	origin  string
	conns   chan *cloudConn
	refuses atomic.Bool
}

type cloudConn struct {
	t       *testing.T
	conn    *websocket.Conn
	proof   *cloudv1.Proof
	hungUp  chan struct{}
	pinged  chan struct{}
	inbox   chan *cloudv1.FromServer
	context context.Context
}

func startCloud(t *testing.T) *fakeCloud {
	cloud := &fakeCloud{conns: make(chan *cloudConn, 10)}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		id, ok := strings.CutPrefix(r.URL.Path, "/api/home-servers/")
		key, err := base64.RawURLEncoding.DecodeString(id)
		if !ok || err != nil {
			http.NotFound(w, r)
			return
		}
		conn, err := websocket.Accept(w, r, nil)
		if err != nil {
			return
		}
		c := &cloudConn{
			t: t, conn: conn, hungUp: make(chan struct{}), pinged: make(chan struct{}, 100),
			inbox: make(chan *cloudv1.FromServer, 100), context: r.Context(),
		}
		defer close(c.hungUp)
		nonce := []byte("a new nonce each time")
		c.send(&cloudv1.ToServer{Message: &cloudv1.ToServer_Challenge{Challenge: &cloudv1.Challenge{Nonce: nonce}}})
		_, data, err := conn.Read(r.Context())
		first := &cloudv1.FromServer{}
		if err != nil || proto.Unmarshal(data, first) != nil {
			return
		}
		if cloud.refuses.Load() {
			_ = conn.Close(websocket.StatusPolicyViolation, "prove who you are first")
			return
		}
		c.proof = first.GetProof()
		signed := append([]byte("moneymap-home-server\n"+cloud.origin+"\n"), nonce...)
		signed = append(signed, c.proof.GetChannelKey()...)
		if !ed25519.Verify(key, signed, c.proof.GetSignature()) {
			t.Error("the proof is wrong")
		}
		cloud.conns <- c
		for {
			kind, data, err := conn.Read(r.Context())
			if err != nil {
				return
			}
			if kind == websocket.MessageText {
				_ = conn.Write(r.Context(), websocket.MessageText, []byte("pong"))
				c.pinged <- struct{}{}
				continue
			}
			message := &cloudv1.FromServer{}
			if err := proto.Unmarshal(data, message); err != nil {
				t.Error(err)
			}
			c.inbox <- message
		}
	}))
	t.Cleanup(server.Close)
	cloud.origin = server.URL
	return cloud
}

func (c *cloudConn) send(message *cloudv1.ToServer) {
	data, err := proto.Marshal(message)
	if err != nil {
		c.t.Error(err)
	}
	_ = c.conn.Write(c.context, websocket.MessageBinary, data)
}

func (c *cloudConn) assign(assignment *cloudv1.Assignment) {
	c.send(&cloudv1.ToServer{Message: &cloudv1.ToServer_Assignment{Assignment: assignment}})
}

func next[T any](t *testing.T, from <-chan T) T {
	t.Helper()
	select {
	case value := <-from:
		return value
	case <-time.After(10 * time.Second):
		t.Fatal("nothing came")
		panic("unreachable")
	}
}

func startLink(t *testing.T, cloud *fakeCloud, onAssignment func(*cloudv1.Assignment) error, change ...func(*Options)) (*Link, <-chan error) {
	t.Helper()
	identity, err := LoadIdentity(filepath.Join(t.TempDir(), "key.pem"))
	if err != nil {
		t.Fatal(err)
	}
	options := Options{
		Origins: []string{cloud.origin}, Identity: identity, ComputerName: "Den PC", Version: "test", ChannelKey: []byte("the public key that apps encrypt")[:32],
		OnAssignment: func(_ context.Context, a *cloudv1.Assignment) error { return onAssignment(a) },
	}
	for _, do := range change {
		do(&options)
	}
	link := NewLink(options)
	link.timing = timing{
		answer: 5 * time.Second, ping: 50 * time.Millisecond, silence: 5 * time.Second,
		firstRetry: 10 * time.Millisecond, maxRetry: 50 * time.Millisecond, askAgain: 0,
	}
	ctx, stop := context.WithCancel(t.Context())
	ended := make(chan error, 1)
	go func() { ended <- link.Run(ctx) }()
	t.Cleanup(stop)
	return link, ended
}

func TestTheAddressIsReportedOnEachConnection(t *testing.T) {
	cloud := startCloud(t)
	assigned := make(chan *cloudv1.Assignment, 10)
	link, _ := startLink(t, cloud, func(a *cloudv1.Assignment) error { assigned <- a; return nil })

	link.SetAddress("https://one.example")
	first := next(t, cloud.conns)
	if first.proof.GetComputerName() != "Den PC" || first.proof.GetVersion() != "test" {
		t.Errorf("got %v", first.proof)
	}
	next(t, first.pinged)
	if len(first.inbox) > 0 {
		t.Fatal("spoke before the assignment")
	}
	first.assign(&cloudv1.Assignment{TokenKeys: [][]byte{{1}}})
	if got := next(t, assigned); len(got.GetTokenKeys()) != 1 {
		t.Errorf("got %v", got)
	}
	if got := next(t, first.inbox).GetAddress().GetUrl(); got != "https://one.example" {
		t.Errorf("got %q", got)
	}
	link.SetAddress("https://two.example")
	if got := next(t, first.inbox).GetAddress().GetUrl(); got != "https://two.example" {
		t.Errorf("got %q", got)
	}

	_ = first.conn.CloseNow()
	second := next(t, cloud.conns)
	second.assign(&cloudv1.Assignment{})
	if got := next(t, second.inbox).GetAddress().GetUrl(); got != "https://two.example" {
		t.Errorf("got %q", got)
	}
}

func TestTheCloudCanMoveToItsFirstAddress(t *testing.T) {
	first, second := startCloud(t), startCloud(t)
	first.refuses.Store(true)
	link, _ := startLink(t, first, func(*cloudv1.Assignment) error { return nil }, func(o *Options) {
		o.Origins = []string{first.origin, second.origin}
	})
	if got := link.Origin(); got != first.origin {
		t.Errorf("got %q before connecting, want %q", got, first.origin)
	}
	before := next(t, second.conns)
	before.assign(&cloudv1.Assignment{})
	next(t, before.inbox) // the address
	if got := link.Origin(); got != second.origin {
		t.Errorf("got %q, want %q", got, second.origin)
	}

	first.refuses.Store(false)
	_ = before.conn.CloseNow()
	after := next(t, first.conns)
	after.assign(&cloudv1.Assignment{})
	next(t, after.inbox) // the address
	if got := link.Origin(); got != first.origin {
		t.Errorf("got %q after the cloud moved, want %q", got, first.origin)
	}
}

func TestMoveSource(t *testing.T) {
	cloud := startCloud(t)
	assigned := make(chan struct{}, 10)
	link, _ := startLink(t, cloud, func(*cloudv1.Assignment) error { assigned <- struct{}{}; return nil })
	conn := next(t, cloud.conns)
	if !conn.proof.GetCanMove() {
		t.Error("the cloud wasn't told that this server can move households")
	}
	answer := func(moveID string) {
		conn.send(&cloudv1.ToServer{Message: &cloudv1.ToServer_MoveSource{MoveSource: &cloudv1.MoveSource{MoveId: moveID}}})
	}
	// The assignment after them is there to know when they have been read.
	answer("earlier")
	answer("early")
	conn.assign(&cloudv1.Assignment{})
	next(t, assigned)
	next(t, conn.inbox) // the address
	if source, err := link.MoveSource(t.Context(), "early"); err != nil || source.GetMoveId() != "early" {
		t.Errorf("got %v, %v", source, err)
	}
	next(t, conn.inbox)

	go func() {
		<-conn.inbox
		answer("earlier")
		answer("current")
	}()
	if source, err := link.MoveSource(t.Context(), "current"); err != nil || source.GetMoveId() != "current" {
		t.Errorf("got %v, %v", source, err)
	}
	_ = conn.conn.CloseNow()
}

func TestPairingCode(t *testing.T) {
	cloud := startCloud(t)
	assigned := make(chan struct{}, 10)
	link, _ := startLink(t, cloud, func(*cloudv1.Assignment) error { assigned <- struct{}{}; return nil })
	if status := link.WatchPairing(); status.Connected || status.PairingCode != "" {
		t.Errorf("got %+v", status)
	}
	conn := next(t, cloud.conns)
	conn.assign(&cloudv1.Assignment{})
	next(t, conn.inbox) // the address

	until := func(want Status) {
		t.Helper()
		for deadline := time.Now().Add(10 * time.Second); link.WatchPairing() != want; time.Sleep(5 * time.Millisecond) {
			if time.Now().After(deadline) {
				t.Fatalf("got %+v, want %+v", link.WatchPairing(), want)
			}
		}
	}
	until(Status{Connected: true})
	if next(t, conn.inbox).GetPairingCodeRequest() == nil {
		t.Fatal("didn't ask for a code")
	}
	conn.send(&cloudv1.ToServer{Message: &cloudv1.ToServer_PairingCode{PairingCode: &cloudv1.PairingCode{Code: "ABC234"}}})
	until(Status{Connected: true, PairingCode: "ABC234"})
	conn.assign(&cloudv1.Assignment{Household: &cloudv1.AssignedHousehold{Id: "h"}})
	until(Status{Connected: true})
}

func TestAnAssignmentThatFailsEndsRun(t *testing.T) {
	cloud := startCloud(t)
	broken := errors.New("the disk is full")
	_, ended := startLink(t, cloud, func(*cloudv1.Assignment) error { return broken })
	next(t, cloud.conns).assign(&cloudv1.Assignment{})
	if err := next(t, ended); !errors.Is(err, broken) {
		t.Errorf("got %v", err)
	}
}

func TestUpdates(t *testing.T) {
	cloud := startCloud(t)
	asked := make(chan struct{}, 10)
	link, _ := startLink(t, cloud, func(*cloudv1.Assignment) error { return nil }, func(o *Options) {
		o.Protocol = 7
		o.OnUpdateRequest = func() { asked <- struct{}{} }
	})
	report := func(conn *cloudConn) *cloudv1.UpdateReport {
		t.Helper()
		for {
			if update := next(t, conn.inbox).GetUpdateReport(); update != nil {
				return update
			}
		}
	}

	first := next(t, cloud.conns)
	if !first.proof.GetCanUpdate() || first.proof.GetProtocol() != 7 {
		t.Errorf("got %v", first.proof)
	}
	first.assign(&cloudv1.Assignment{})
	report(first)
	first.send(&cloudv1.ToServer{Message: &cloudv1.ToServer_UpdateRequest{UpdateRequest: &cloudv1.UpdateRequest{}}})
	next(t, asked)
	link.SetUpdate(&cloudv1.UpdateReport{LatestVersion: "1.1.0", State: cloudv1.UpdateState_UPDATE_STATE_FAILED})
	if got := report(first); got.GetLatestVersion() != "1.1.0" {
		t.Errorf("got %v", got)
	}

	people := &cloudv1.PeopleReport{HouseholdId: "h_1", People: []*cloudv1.KnownPerson{{UserId: "sam", IdentityId: []byte("id")}}}
	link.SetPeople(people)
	_ = first.conn.CloseNow()
	second := next(t, cloud.conns)
	second.assign(&cloudv1.Assignment{})
	if got := report(second); got.GetState() != cloudv1.UpdateState_UPDATE_STATE_FAILED {
		t.Errorf("got %v", got)
	}
	if got := next(t, second.inbox).GetPeopleReport(); !proto.Equal(got, people) {
		t.Errorf("got %v", got)
	}
}
