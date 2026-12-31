package recovery

import (
	"bytes"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"os"
	"testing"
	"time"

	"filippo.io/cpace"

	"github.com/ty2huang/moneymap/apps/server/internal/typedcode"
)

const purpose = "moneymap-recover\n"

var binding = []byte("this connection")

// The app's side is written out here, so that these also test what typedcode does.
func confirmation(key []byte, side string) []byte {
	mac := hmac.New(sha256.New, key)
	mac.Write([]byte(side))
	return mac.Sum(nil)
}

func start(t *testing.T, code string) ([]byte, *cpace.State) {
	t.Helper()
	message, state, err := cpace.Start(code, cpace.NewContextInfo("app", "server", append([]byte(purpose), binding...)))
	if err != nil {
		t.Fatal(err)
	}
	return message, state
}

func finish(t *testing.T, state *cpace.State, attempt *Attempt) (key []byte, isRight bool) {
	t.Helper()
	key, err := state.Finish(attempt.CPace)
	if err != nil {
		t.Fatal(err)
	}
	return key, bytes.Equal(attempt.Confirmation, confirmation(key, "server"))
}

func TestTheCodeLetsOnePersonIn(t *testing.T) {
	r := &Recovery{}
	if _, err := r.Try(make([]byte, 48), binding); !errors.Is(err, ErrNoCode) {
		t.Errorf("got %v before there was a code", err)
	}
	code := r.Start()
	message, state := start(t, code)
	attempt, err := r.Try(message, binding)
	if err != nil {
		t.Fatal(err)
	}
	key, isRight := finish(t, state, attempt)
	if !isRight {
		t.Fatal("the app can't tell that the code was right")
	}
	if err := attempt.Finish(confirmation(key, "app"), "Sam", func() error { return io.EOF }); !errors.Is(err, io.EOF) {
		t.Errorf("got %v", err)
	}
	if now, _ := r.Status(); now != code {
		t.Error("the code was used up although it let nobody in")
	}
	letIn := 0
	for range 2 {
		_ = attempt.Finish(confirmation(key, "app"), "Sam", func() error { letIn++; return nil })
	}
	if now, person := r.Status(); letIn != 1 || now != code || person != "Sam" {
		t.Errorf("let in %d times, code %q, person %q", letIn, now, person)
	}
	if r.Start() == "" {
		t.Error("no new code")
	}
	if _, person := r.Status(); person != "" {
		t.Errorf("%q is still there with a new code", person)
	}
}

func TestWrongCodesRunOut(t *testing.T) {
	r := &Recovery{}
	code := r.Start()
	for range tries {
		message, state := start(t, "WRONG2")
		attempt, err := r.Try(message, binding)
		if err != nil {
			t.Fatal(err)
		}
		key, isRight := finish(t, state, attempt)
		if isRight {
			t.Fatal("a wrong code looks right")
		}
		if now, _ := r.Status(); now != code {
			t.Error("the code is gone before the last attempt is over")
		}
		err = attempt.Finish(confirmation(key, "app"), "Thief", func() error { t.Error("let in with a wrong code"); return nil })
		if !errors.Is(err, typedcode.ErrWrong) {
			t.Errorf("got %v", err)
		}
		attempt.Close()
	}
	message, _ := start(t, code)
	if _, err := r.Try(message, binding); !errors.Is(err, ErrNoCode) {
		t.Errorf("got %v after too many tries", err)
	}
	if now, _ := r.Status(); now != "" {
		t.Error("still shows a code that no longer works")
	}
}

func TestACodeRunsOutAndIsReplaced(t *testing.T) {
	r := &Recovery{}
	old := r.Start()
	message, state := start(t, old)
	attempt, err := r.Try(message, binding)
	if err != nil {
		t.Fatal(err)
	}
	key, _ := finish(t, state, attempt)
	r.Start()
	never := func() error { t.Error("let in with an old code"); return nil }
	if err := attempt.Finish(confirmation(key, "app"), "Sam", never); !errors.Is(err, ErrNoCode) {
		t.Errorf("got %v", err)
	}
	r.ends = time.Now()
	if _, err := r.Try(message, binding); !errors.Is(err, ErrNoCode) {
		t.Errorf("got %v", err)
	}
}

func TestACodeOnlyWorksOnItsConnection(t *testing.T) {
	r := &Recovery{}
	message, state := start(t, r.Start())
	attempt, err := r.Try(message, []byte("one that someone in between made"))
	if err != nil {
		t.Fatal(err)
	}
	if _, isRight := finish(t, state, attempt); isRight {
		t.Error("someone in between could pass the messages on")
	}
}

type example struct {
	Code               string `json:"code"`
	Binding            string `json:"binding"`
	AppRandom          string `json:"appRandom"`
	ServerRandom       string `json:"serverRandom"`
	AppMessage         string `json:"appMessage"`
	ServerMessage      string `json:"serverMessage"`
	ServerConfirmation string `json:"serverConfirmation"`
	AppConfirmation    string `json:"appConfirmation"`
}

// Each app's own tests read the same file, so that they all agree. The random bytes are the salt and scalar of the app, and
// the scalar of the server, each in the 64 bytes that it's reduced from.
func TestTheExampleInTheContract(t *testing.T) {
	file, err := os.ReadFile("../../../../packages/contract/testdata/recovery.json")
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
	r := &Recovery{}
	r.Start()
	r.code = want.Code
	real := rand.Reader
	t.Cleanup(func() { rand.Reader = real })
	rand.Reader = bytes.NewReader(append(unhex(want.AppRandom), unhex(want.ServerRandom)...))

	connection := unhex(want.Binding)
	message, state, err := cpace.Start(want.Code, cpace.NewContextInfo("app", "server", append([]byte(purpose), connection...)))
	if err != nil {
		t.Fatal(err)
	}
	attempt, err := r.Try(message, connection)
	if err != nil {
		t.Fatal(err)
	}
	key, isRight := finish(t, state, attempt)
	got := want
	got.AppMessage, got.ServerMessage = hex.EncodeToString(message), hex.EncodeToString(attempt.CPace)
	got.ServerConfirmation, got.AppConfirmation = hex.EncodeToString(attempt.Confirmation), hex.EncodeToString(confirmation(key, "app"))
	if !isRight || got != want {
		fresh, _ := json.MarshalIndent(got, "", "  ")
		t.Errorf("got %s", fresh)
	}
}
