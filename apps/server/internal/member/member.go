package member

import (
	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
)

type Member struct {
	UserID      string
	HouseholdID string
	Role        homev1.Role
}

// RoleNamed is ROLE_UNSPECIFIED for a name it doesn't know.
func RoleNamed(name string) homev1.Role { return roles[name] }

var roles = map[string]homev1.Role{
	"viewer": homev1.Role_ROLE_VIEWER,
	"editor": homev1.Role_ROLE_EDITOR,
	"owner":  homev1.Role_ROLE_OWNER,
}

func (m Member) CanEdit() bool {
	return m.Role == homev1.Role_ROLE_EDITOR || m.Role == homev1.Role_ROLE_OWNER
}
