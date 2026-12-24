package background

import (
	"errors"

	"golang.org/x/sys/windows"

	"github.com/ty2huang/moneymap/apps/server/internal/edition"
)

// withService opens a service with only the rights that it's asked for, unlike the mgr package, which needs an
// administrator's.
func withService(name string, rights uint32, use func(windows.Handle) error) error {
	manager, err := windows.OpenSCManager(nil, nil, windows.SC_MANAGER_CONNECT)
	if err != nil {
		return err
	}
	defer func() { _ = windows.CloseServiceHandle(manager) }()
	wanted, err := windows.UTF16PtrFromString(name)
	if err != nil {
		return err
	}
	service, err := windows.OpenService(manager, wanted, rights)
	if err != nil {
		return err
	}
	defer func() { _ = windows.CloseServiceHandle(service) }()
	return use(service)
}

// giveRights replaces who may do what with a service by what Windows gives every service, and more.
// The format: https://learn.microsoft.com/windows/win32/secauthz/security-descriptor-string-format
func giveRights(service windows.Handle, more string) error {
	rights, err := windows.SecurityDescriptorFromString("D:(A;;CCLCSWRPWPDTLOCRRC;;;SY)" +
		"(A;;CCDCLCSWRPWPDTLOCRSDRCWDWO;;;BA)(A;;CCLCSWLOCRRC;;;IU)(A;;CCLCSWLOCRRC;;;SU)" + more)
	if err != nil {
		return err
	}
	list, _, err := rights.DACL()
	if err != nil {
		return err
	}
	return windows.SetSecurityInfo(service, windows.SE_SERVICE, windows.DACL_SECURITY_INFORMATION, nil, nil, list, nil)
}

// letPeopleStart lets everyone who is signed in at this computer start the server, so that Windows doesn't ask them for an
// administrator. The worst they can do with it is to get in the way of an installation, for which taking the server's port
// would be enough. The server may stop itself, for the people that it lets do that.
func letPeopleStart(name string) error {
	server, err := ServiceAccount()
	if err != nil {
		return err
	}
	return withService(name, windows.READ_CONTROL|windows.WRITE_DAC, func(service windows.Handle) error {
		return giveRights(service, "(A;;RP;;;IU)(A;;WP;;;"+server.String()+")")
	})
}

// stopThisService goes through Windows, which would start a service again that ends without being told to.
func stopThisService() error {
	return withService(edition.Current.Service, windows.SERVICE_STOP, func(service windows.Handle) error {
		return windows.ControlService(service, windows.SERVICE_CONTROL_STOP, &windows.SERVICE_STATUS{})
	})
}

// Start starts the installed server, and returns before it answers.
func Start() error {
	err := withService(edition.Current.Service, windows.SERVICE_START, func(service windows.Handle) error {
		return windows.StartService(service, 0, nil)
	})
	if errors.Is(err, windows.ERROR_SERVICE_ALREADY_RUNNING) {
		return nil
	}
	return err
}

// InstalledState is for when the installed server doesn't answer.
func InstalledState() State {
	var status windows.SERVICE_STATUS
	err := withService(edition.Current.Service, windows.SERVICE_QUERY_STATUS, func(service windows.Handle) error {
		return windows.QueryServiceStatus(service, &status)
	})
	switch {
	case errors.Is(err, windows.ERROR_SERVICE_DOES_NOT_EXIST):
		return NotInstalled
	case err != nil:
		return Down
	case isUpdating():
		return Updating
	case status.CurrentState == windows.SERVICE_STOP_PENDING:
		return Stopping
	// Windows sets another code if the server crashed, or wasn't started yet since the computer was.
	case status.CurrentState == windows.SERVICE_STOPPED && status.Win32ExitCode == windows.NO_ERROR:
		return Stopped
	}
	return Down
}
