package member

import (
	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
)

type Member struct {
	UserID      string
	HouseholdID string
	Role        homev1.Role
}

func (m Member) CanEdit() bool {
	return m.Role == homev1.Role_ROLE_EDITOR || m.Role == homev1.Role_ROLE_OWNER
}
