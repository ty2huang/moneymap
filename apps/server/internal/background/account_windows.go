package background

import (
	"fmt"

	"golang.org/x/sys/windows"
)

// ServiceAccount fails unless the service is installed, because Windows only knows its account then.
func ServiceAccount() (*windows.SID, error) {
	sid, _, _, err := windows.LookupSID("", account)
	if err != nil {
		return nil, fmt.Errorf("finding the account %s: %w", account, err)
	}
	return sid, nil
}
