package live

import (
	"errors"
	"strings"
	"time"

	"github.com/ty2huang/moneymap/apps/server/internal/member"
	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
)

// ClockLeeway is how far this computer's clock can be behind the cloud's. Beyond that, nobody's token works.
const ClockLeeway = time.Minute

var ErrBadToken = errors.New("bad access token")

type Access struct {
	Member member.Member
	// Ends is when the app is disconnected, unless it renews its token first. The zero time means never.
	Ends time.Time
	// RoleAt is when the member had this role, by the clock of whoever issued the token.
	RoleAt time.Time
	// Device is the public key of the one that showed whose it is. It's nil if it didn't, which is only allowed while the
	// household has nobody's identity. From Check, it's the only one that the token is for, or nil for any.
	Device []byte
	// Identity is the id of the identity that Device showed. It's nil whenever Device is, and also from Check if the cloud
	// is from before tokens said it.
	Identity []byte
}

func (a Access) hasEnded() bool { return !a.Ends.IsZero() && time.Now().After(a.Ends) }

type SignIn interface {
	Check(token string) (Access, error)
	// StillAllows is false once an access that Check gave no longer counts, although it hasn't ended yet.
	StillAllows(Access) bool
	// CheckMove checks that the server that asks may copy the records. binding is its channel.Conn.Binding.
	CheckMove(request *homev1.DownloadDatabaseRequest, binding []byte) error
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
func (l LocalSignIn) CheckMove(*homev1.DownloadDatabaseRequest, []byte) error {
	return ErrBadToken
}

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
