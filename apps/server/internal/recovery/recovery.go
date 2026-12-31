// Package recovery lets an owner back in who lost all their devices, with a code that only the home computer shows.
package recovery

import (
	"errors"
	"sync"
	"time"

	"github.com/ty2huang/moneymap/apps/server/internal/typedcode"
)

const (
	Lasts = 10 * time.Minute
	tries = 5
)

var ErrNoCode = errors.New("there's no code now")

var exchange = typedcode.Exchange{Starter: "app", Answerer: "server", Purpose: "moneymap-recover\n"}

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
	code = typedcode.New()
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
	recovery *Recovery
	code     string

	// Answered is for RecoverResponse.
	*typedcode.Answered
}

// Try answers what an app sent to start with. Each one uses up a try, because the app can tell from the answer whether
// it had the right code. It fails with typedcode.ErrWrong for a message that isn't one. binding is the connection's channel.Conn.Binding.
func (r *Recovery) Try(message, binding []byte) (*Attempt, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	code := r.current()
	if code == "" || r.triesLeft == 0 {
		return nil, ErrNoCode
	}
	r.triesLeft--
	answered, err := exchange.Answer(code, binding, message)
	if err != nil {
		return nil, err
	}
	attempt := &Attempt{recovery: r, code: code, Answered: answered}
	r.attempts[attempt] = struct{}{}
	return attempt, nil
}

func (a *Attempt) Close() {
	a.recovery.mu.Lock()
	defer a.recovery.mu.Unlock()
	delete(a.recovery.attempts, a)
}

// Finish runs letIn if the app had the right code, which nobody can use again if that works. It fails with
// typedcode.ErrWrong if it had another one.
func (a *Attempt) Finish(confirmation []byte, person string, letIn func() error) error {
	if err := a.Check(confirmation); err != nil {
		return err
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
