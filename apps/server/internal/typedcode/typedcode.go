// Package typedcode is for codes that one screen shows and a person types somewhere else. The two sides then show each
// other that they have the same one. That's CPace. Someone in between, or in place of one side, can make one guess in each
// exchange and learns if it was right, so limit how many there can be.
package typedcode

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"errors"
	"strings"

	"filippo.io/cpace"
)

const (
	// Without letters and digits that look alike. 32 of them divide 256 evenly, so each is as likely as the others.
	alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"
	length   = 6
)

var ErrWrong = errors.New("the other side has another code")

func New() (code string) {
	random := make([]byte, length)
	_, _ = rand.Read(random) // it never fails
	for _, b := range random {
		code += string(alphabet[int(b)%len(alphabet)])
	}
	return code
}

// IsCode is whether New could have made it.
func IsCode(typed string) bool {
	return len(typed) == length && strings.Trim(typed, alphabet) == ""
}

// Exchange is one use of codes. Both sides have to describe it in the same way.
type Exchange struct {
	// Starter and Answerer name the sides.
	Starter, Answerer string
	// Purpose keeps the messages of one use from working in another.
	Purpose string
}

// binding is the connection's channel.Conn.Binding, so that the messages only work on that one.
func (e Exchange) context(binding []byte) *cpace.ContextInfo {
	return cpace.NewContextInfo(e.Starter, e.Answerer, append([]byte(e.Purpose), binding...))
}

type Started struct {
	exchange Exchange
	state    *cpace.State
	// CPace is what to send to the other side.
	CPace []byte
}

func (e Exchange) Start(code string, binding []byte) (*Started, error) {
	message, state, err := cpace.Start(code, e.context(binding))
	return &Started{exchange: e, state: state, CPace: message}, err
}

// Finish checks what the other side answered, and gives what shows it that this side has the code too. It fails with
// ErrWrong if the other side has another one.
func (s *Started) Finish(answer, confirmation []byte) ([]byte, error) {
	key, err := s.state.Finish(answer)
	if err != nil {
		return nil, errors.Join(ErrWrong, err)
	}
	if !hmac.Equal(confirmation, confirm(key, s.exchange.Answerer)) {
		return nil, ErrWrong
	}
	return confirm(key, s.exchange.Starter), nil
}

// Answered is the answer to a side that started. That side can tell from it whether it had the right code, so each one
// gives away a guess.
type Answered struct {
	expected []byte

	// What to send to the other side.
	CPace, Confirmation []byte
}

func (e Exchange) Answer(code string, binding, message []byte) (*Answered, error) {
	answer, key, err := cpace.Exchange(code, e.context(binding), message)
	if err != nil {
		return nil, errors.Join(ErrWrong, err)
	}
	return &Answered{expected: confirm(key, e.Starter), CPace: answer, Confirmation: confirm(key, e.Answerer)}, nil
}

// Check fails with ErrWrong unless the confirmation shows that the other side has the code.
func (a *Answered) Check(confirmation []byte) error {
	if !hmac.Equal(confirmation, a.expected) {
		return ErrWrong
	}
	return nil
}

func confirm(key []byte, side string) []byte {
	mac := hmac.New(sha256.New, key)
	mac.Write([]byte(side))
	return mac.Sum(nil)
}
