package live

import (
	"errors"
	"strings"
	"time"

	"github.com/ty2huang/moneymap/apps/server/internal/member"
)

var ErrBadToken = errors.New("bad access token")

type Access struct {
	Member member.Member
	// Ends is when the app is disconnected, unless it renews its token first. The zero time means never.
	Ends time.Time
	// RoleAt is when the member had this role, by the clock of whoever issued the token.
	RoleAt time.Time
}

type SignIn interface {
	Check(token string) (Access, error)
	// StillAllows is false once an access that Check gave no longer counts, although it hasn't ended yet.
	StillAllows(Access) bool
	// CheckMove checks a token that another server copies the records with.
	CheckMove(token string) error
}

type LocalMember struct {
	UserID string `json:"userId"`
	Name   string `json:"name"`
	Role   string `json:"role"`
}

// LocalSignIn trusts whatever user id it is given, so it must only be used with made-up records.
type LocalSignIn struct {
	HouseholdID string
	Members     []LocalMember
}

func (l LocalSignIn) StillAllows(Access) bool { return true }
func (l LocalSignIn) CheckMove(string) error  { return ErrBadToken }

func (l LocalSignIn) Check(token string) (Access, error) {
	id, ok := strings.CutPrefix(token, "local:")
	if !ok {
		return Access{}, ErrBadToken
	}
	for _, m := range l.Members {
		if m.UserID == id {
			return Access{Member: member.Member{UserID: id, HouseholdID: l.HouseholdID, Role: member.RoleNamed(m.Role)}}, nil
		}
	}
	return Access{}, ErrBadToken
}
