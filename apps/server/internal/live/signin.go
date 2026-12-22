package live

import (
	"errors"
	"strings"

	"github.com/ty2huang/moneymap/apps/server/internal/member"
	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
)

var ErrBadToken = errors.New("bad access token")

type SignIn interface {
	Member(token string) (member.Member, error)
}

type NoSignIn struct{}

func (NoSignIn) Member(string) (member.Member, error) { return member.Member{}, ErrBadToken }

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

func (l LocalSignIn) Member(token string) (member.Member, error) {
	id, ok := strings.CutPrefix(token, "local:")
	if !ok {
		return member.Member{}, ErrBadToken
	}
	for _, m := range l.Members {
		if m.UserID == id {
			return member.Member{UserID: id, HouseholdID: l.HouseholdID, Role: roles[m.Role]}, nil
		}
	}
	return member.Member{}, ErrBadToken
}

var roles = map[string]homev1.Role{
	"viewer": homev1.Role_ROLE_VIEWER,
	"editor": homev1.Role_ROLE_EDITOR,
	"owner":  homev1.Role_ROLE_OWNER,
}
