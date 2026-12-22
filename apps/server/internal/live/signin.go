package live

import (
	"errors"
	"strings"

	"github.com/ty2huang/moneymap/apps/server/internal/member"
	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
)

// ErrBadToken means the token doesn't say who someone is.
var ErrBadToken = errors.New("bad access token")

// SignIn turns an access token into the member it was given to.
type SignIn interface {
	Member(token string) (member.Member, error)
}

// NoSignIn lets nobody in.
type NoSignIn struct{}

// Member always fails.
func (NoSignIn) Member(string) (member.Member, error) { return member.Member{}, ErrBadToken }

// LocalMember is someone who can use the server in local mode.
type LocalMember struct {
	UserID string `json:"userId"`
	Name   string `json:"name"`
	Role   string `json:"role"` // "owner", "editor" or "viewer"
}

// LocalSignIn stands in for the cloud's sign-in until there is one. A token is "local:" and a user id, so anyone who can
// reach the server can be anyone. It must only be used with made-up records.
type LocalSignIn struct {
	HouseholdID string
	Members     []LocalMember
}

// Member finds the person the token names.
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
