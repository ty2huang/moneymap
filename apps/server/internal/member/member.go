// Package member says who a request comes from. Everything that touches records takes a Member, so nothing can be read
// or changed without knowing the person, their household and their role.
package member

import (
	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
)

// Member is a person in one household, checked by whoever made it.
type Member struct {
	UserID      string
	HouseholdID string
	Role        homev1.Role
}

// CanEdit is true for editors and owners.
func (m Member) CanEdit() bool {
	return m.Role == homev1.Role_ROLE_EDITOR || m.Role == homev1.Role_ROLE_OWNER
}
