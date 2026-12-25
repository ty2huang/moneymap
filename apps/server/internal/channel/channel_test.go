package channel

import (
	"bytes"
	"crypto/ecdh"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	"github.com/coder/websocket"
)

func newKey(t *testing.T) Key {
	t.Helper()
	key, err := LoadKey(filepath.Join(t.TempDir(), "key.pem"))
	if err != nil {
		t.Fatal(err)
	}
	return key
}

// sockets gives the two ends of a WebSocket: the app's and the server's.
func sockets(t *testing.T) (app, server *websocket.Conn) {
	t.Helper()
	accepted, done := make(chan *websocket.Conn), make(chan struct{})
	listener := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		socket, err := websocket.Accept(w, r, nil)
		if err != nil {
			t.Error(err)
			return
		}
		accepted <- socket
		<-done
	}))
	app, _, err := websocket.Dial(t.Context(), listener.URL, nil)
	if err != nil {
		t.Fatal(err)
	}
	server = <-accepted
	app.SetReadLimit(-1)
	server.SetReadLimit(-1)
	t.Cleanup(func() {
		_ = app.CloseNow()
		_ = server.CloseNow()
		close(done)
		listener.Close()
	})
	return app, server
}

func pair(t *testing.T, app, server *websocket.Conn, key Key) (fromApp, fromServer Conn) {
	t.Helper()
	opened := make(chan Conn, 1)
	go func() {
		conn, err := Encrypted(key)(t.Context(), server)
		if err != nil {
			t.Error(err)
		}
		opened <- conn
	}()
	fromApp, err := Dial(t.Context(), app, key.Public())
	if err != nil {
		t.Fatal(err)
	}
	return fromApp, <-opened
}

func TestMessagesArriveWhole(t *testing.T) {
	appSocket, serverSocket := sockets(t)
	app, server := pair(t, appSocket, serverSocket, newKey(t))
	for _, size := range []int{0, 1, maxPiece - 1, maxPiece, maxPiece + 1, 2 * maxPiece, 3*maxPiece + 7} {
		sent := bytes.Repeat([]byte{1}, size)
		for _, way := range []struct{ from, to Conn }{{app, server}, {server, app}} {
			failed := make(chan error, 1)
			go func() { failed <- way.from.Write(t.Context(), sent) }()
			got, err := way.to.Read(t.Context())
			if err := errors.Join(err, <-failed); err != nil {
				t.Fatal(err)
			}
			if !bytes.Equal(got, sent) {
				t.Errorf("sent %d bytes, got %d others", size, len(got))
			}
		}
	}
}

func TestOnlyTheServerWithTheKeyCanAnswer(t *testing.T) {
	appSocket, serverSocket := sockets(t)
	refused := make(chan error, 1)
	go func() {
		_, err := Encrypted(newKey(t))(t.Context(), serverSocket)
		_ = serverSocket.CloseNow()
		refused <- err
	}()
	if _, err := Dial(t.Context(), appSocket, newKey(t).Public()); err == nil {
		t.Error("the app went on without the right key")
	}
	if <-refused == nil {
		t.Error("the server went on with an app that wanted another")
	}
}

func TestChangesOnTheWayAreRefused(t *testing.T) {
	big := bytes.Repeat([]byte{1}, 2*maxPiece)
	for name, change := range map[string]func(sealed []byte) []byte{
		"one bit":           func(sealed []byte) []byte { sealed[3] ^= 1; return sealed },
		"the end cut off":   func(sealed []byte) []byte { return sealed[:maxFrame] },
		"the start cut off": func(sealed []byte) []byte { return sealed[maxFrame:] },
		"frames swapped": func(sealed []byte) []byte {
			return append(sealed[maxFrame:2*maxFrame:2*maxFrame], sealed[:maxFrame]...)
		},
		"nothing left":        func([]byte) []byte { return nil },
		"sent again after it": func(sealed []byte) []byte { return append(sealed, sealed...) },
	} {
		t.Run(name, func(t *testing.T) {
			appSocket, serverSocket := sockets(t)
			app, server := pair(t, appSocket, serverSocket, newKey(t))
			go func() { _ = app.Write(t.Context(), big) }()
			sealed, err := plain{serverSocket}.Read(t.Context())
			if err != nil {
				t.Fatal(err)
			}
			go func() { _ = plain{appSocket}.Write(t.Context(), change(sealed)) }()
			if _, err := server.Read(t.Context()); !errors.Is(err, errBadFrame) {
				t.Errorf("got %v", err)
			}
		})
	}
}

// example is a whole conversation with fixed keys. Each app's own tests use the same file, so that they all agree.
type example struct {
	ServerPrivateKey   string `json:"serverPrivateKey"`
	ServerPublicKey    string `json:"serverPublicKey"`
	SecurityCode       string `json:"securityCode"`
	AppEphemeralKey    string `json:"appEphemeralKey"`
	ServerEphemeralKey string `json:"serverEphemeralKey"`
	AppHandshake       string `json:"appHandshake"`
	ServerHandshake    string `json:"serverHandshake"`
	Binding            string `json:"binding"`
	Sent               string `json:"sent"`
	SentSealed         string `json:"sentSealed"`
	Answer             string `json:"answer"`
	AnswerSealed       string `json:"answerSealed"`
	BigSentZeros       int    `json:"bigSentZeros"`
	BigSentSealedHash  string `json:"bigSentSealedSha256"`
}

const examplePath = "../../../../packages/contract/testdata/channel.json"

func TestTheExampleInTheContract(t *testing.T) {
	file, err := os.ReadFile(examplePath)
	if err != nil {
		t.Fatal(err)
	}
	var want example
	if err := json.Unmarshal(file, &want); err != nil {
		t.Fatal(err)
	}
	unhex := func(text string) []byte {
		data, err := hex.DecodeString(text)
		if err != nil {
			t.Fatal(err)
		}
		return data
	}
	private, err := ecdh.X25519().NewPrivateKey(unhex(want.ServerPrivateKey))
	if err != nil {
		t.Fatal(err)
	}
	key := Key{private}

	appSocket, betweenApp := sockets(t)
	betweenServer, serverSocket := sockets(t)
	pass := func(from, to *websocket.Conn) []byte {
		data, err := plain{from}.Read(t.Context())
		if err := errors.Join(err, plain{to}.Write(t.Context(), data)); err != nil {
			t.Error(err)
		}
		return data
	}
	toServer := func() []byte { return pass(betweenApp, betweenServer) }
	toApp := func() []byte { return pass(betweenServer, betweenApp) }

	ends := make(chan Conn, 2)
	start := func(open func() (Conn, error)) {
		conn, err := open()
		if err != nil {
			t.Error(err)
		}
		ends <- conn
	}
	got := want
	got.ServerPublicKey = hex.EncodeToString(key.Public())
	got.SecurityCode = SecurityCode(key.Public())
	go start(func() (Conn, error) {
		return dialWith(t.Context(), appSocket, key.Public(), bytes.NewReader(unhex(want.AppEphemeralKey)))
	})
	got.AppHandshake = hex.EncodeToString(toServer())
	go start(func() (Conn, error) {
		return encryptedWith(key, bytes.NewReader(unhex(want.ServerEphemeralKey)))(t.Context(), serverSocket)
	})
	server := <-ends
	got.ServerHandshake = hex.EncodeToString(toApp())
	app := <-ends
	got.Binding = hex.EncodeToString(app.Binding())
	if !bytes.Equal(app.Binding(), server.Binding()) {
		t.Error("the two ends have different bindings")
	}

	say := func(from, to Conn, pass func() []byte, message []byte) []byte {
		go func() { _ = from.Write(t.Context(), message) }()
		sealed := make(chan []byte, 1)
		go func() { sealed <- pass() }()
		read, err := to.Read(t.Context())
		if err != nil || !bytes.Equal(read, message) {
			t.Errorf("got %x, %v", read, err)
		}
		return <-sealed
	}
	got.SentSealed = hex.EncodeToString(say(app, server, toServer, []byte(want.Sent)))
	got.AnswerSealed = hex.EncodeToString(say(server, app, toApp, []byte(want.Answer)))
	hash := sha256.Sum256(say(app, server, toServer, make([]byte, want.BigSentZeros)))
	got.BigSentSealedHash = hex.EncodeToString(hash[:])
	if got != want {
		fresh, _ := json.MarshalIndent(got, "", "  ")
		t.Errorf("got %s", fresh)
	}
}

func TestTheBindingIsForOneConnection(t *testing.T) {
	key := newKey(t)
	var bindings [][]byte
	for range 2 {
		appSocket, serverSocket := sockets(t)
		app, server := pair(t, appSocket, serverSocket, key)
		if !bytes.Equal(app.Binding(), server.Binding()) || len(app.Binding()) != sha256.Size {
			t.Errorf("got %x and %x", app.Binding(), server.Binding())
		}
		bindings = append(bindings, app.Binding())
	}
	if bytes.Equal(bindings[0], bindings[1]) {
		t.Error("two connections have the same binding")
	}
}
