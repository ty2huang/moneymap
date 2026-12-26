// Package recovery lets an owner back in who lost all their devices, with a code that only the home computer shows.
package recovery

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"errors"
	"sync"
	"time"

	"filippo.io/cpace"
)

const (
	Lasts = 10 * time.Minute
	tries = 5

	// Without letters and digits that look alike. 32 of them divide 256 evenly, so each is as likely as the others.
	alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"
	length   = 6

	purpose = "moneymap-recover\n"
)

var (
	ErrNoCode    = errors.New("there's no code now")
	ErrWrongCode = errors.New("they typed another code")
)

// Recovery has the last code that was made. The zero value has none.
type Recovery struct {
	mu        sync.Mutex
	code      string
	triesLeft int
	attempts  map[*Attempt]struct{} // with this code, and not closed yet
	ends      time.Time
	recovered string // whoever the code let in, after which it no longer works
}

// Start makes a new code, in place of the last one.
func (r *Recovery) Start() (code string) {
	random := make([]byte, length)
	_, _ = rand.Read(random) // it never fails
	for _, b := range random {
		code += string(alphabet[int(b)%len(alphabet)])
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	r.code, r.triesLeft, r.ends, r.recovered = code, tries, time.Now().Add(Lasts), ""
	r.attempts = map[*Attempt]struct{}{}
	return code
}

// Status is the last code while it works or an attempt with it is open, or if it let someone in, with their name.
func (r *Recovery) Status() (code, recovered string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.recovered != "" {
		return r.code, r.recovered
	}
	if r.triesLeft == 0 && len(r.attempts) == 0 {
		return "", ""
	}
	return r.current(), ""
}

// current is the code while it works. It needs mu.
func (r *Recovery) current() string {
	if r.recovered != "" || !time.Now().Before(r.ends) {
		return ""
	}
	return r.code
}

// Attempt is one person's try, once the server has answered it. Close it afterwards.
type Attempt struct {
	recovery  *Recovery
	code      string
	confirmed []byte

	// For RecoverResponse.
	CPace, Confirmation []byte
}

// Try answers what an app sent to start with. Each one uses up a try, because the app can tell from the answer whether
// it had the right code. binding is the connection's channel.Conn.Binding.
func (r *Recovery) Try(message, binding []byte) (*Attempt, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	code := r.current()
	if code == "" || r.triesLeft == 0 {
		return nil, ErrNoCode
	}
	r.triesLeft--
	answer, key, err := cpace.Exchange(code, cpace.NewContextInfo("app", "server", append([]byte(purpose), binding...)), message)
	if err != nil {
		return nil, errors.Join(ErrWrongCode, err)
	}
	attempt := &Attempt{
		recovery: r, code: code, confirmed: confirmation(key, "app"),
		CPace: answer, Confirmation: confirmation(key, "server"),
	}
	r.attempts[attempt] = struct{}{}
	return attempt, nil
}

func (a *Attempt) Close() {
	a.recovery.mu.Lock()
	defer a.recovery.mu.Unlock()
	delete(a.recovery.attempts, a)
}

func confirmation(key []byte, side string) []byte {
	mac := hmac.New(sha256.New, key)
	mac.Write([]byte(side))
	return mac.Sum(nil)
}

// Finish runs letIn if the app had the right code, which nobody can use again if that works.
func (a *Attempt) Finish(confirmation []byte, person string, letIn func() error) error {
	if !hmac.Equal(confirmation, a.confirmed) {
		return ErrWrongCode
	}
	r := a.recovery
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.current() != a.code {
		return ErrNoCode
	}
	if err := letIn(); err != nil {
		return err
	}
	r.recovered = person
	return nil
}
