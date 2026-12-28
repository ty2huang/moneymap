// Package edition is which MoneyMap Server this program is. The staging one gets every merge, and can be installed on the
// same computer as the real one. So they share nothing on it, and neither takes the other's updates.
package edition

import "fmt"

type Edition struct {
	// Title is what people see. The desktop app's folders on Windows are named after it too.
	Title string
	// Folder is the name of its folders in Program Files and ProgramData.
	Folder string
	// LinuxFolder is the name of its folders in /usr/lib and ~/.local/share. installers/edition.sh has it too.
	LinuxFolder string
	// Service is the name of its Windows service and, with NT SERVICE\ before it, that service's account.
	Service string
	// Command is the name of its program, without .exe. Terminals find both editions by it. On Linux, its package, services
	// and updater are named after it too, which installers/edition.sh also does.
	Command string
	// Address is where the installed server listens. Only this computer can reach it.
	Address string
	// AppID is how the system tells its desktop app from other programs. On Linux, the app's folders are named after it.
	AppID string
	// SetupFile is the name of its setup program for Windows, and DesktopFile of the desktop app that this installs.
	// installers/windows/setup.iss has them too.
	SetupFile, DesktopFile string
	// UpdateKeys are the public keys that its releases can be signed with, in base64, with commas between them.
	UpdateKeys string
	// NewestRelease is where the newest release's manifest is on GitHub, after the address of the releases.
	NewestRelease string
	IsStaging     bool
}

var Real = Edition{
	Title:       "MoneyMap Server",
	Folder:      "MoneyMap",
	LinuxFolder: "moneymap",
	Service:     "MoneyMap",
	Command:     "moneymap-server",
	Address:     "127.0.0.1:47821",
	AppID:       "io.github.ty2huang.moneymap.server",
	SetupFile:   "MoneyMap-Server-Setup.exe",
	DesktopFile: "moneymap-server-desktop.exe",
	// The private half is the secret UPDATE_SIGNING_KEY of the repository's server-release environment.
	UpdateKeys:    "DLFyfjMg2HCJneC/t0Rsk4hicRUINH+0C0w8qOtT9fU=",
	NewestRelease: "/latest/download/",
}

var Staging = Edition{
	Title:       "MoneyMap Server (Staging)",
	Folder:      "MoneyMap Staging",
	LinuxFolder: "moneymap-staging",
	Service:     "MoneyMapStaging",
	Command:     "moneymap-server-staging",
	Address:     "127.0.0.1:47824",
	AppID:       "io.github.ty2huang.moneymap.server.staging",
	SetupFile:   "MoneyMap-Server-Staging-Setup.exe",
	DesktopFile: "moneymap-server-staging-desktop.exe",
	// The private half is the secret UPDATE_SIGNING_KEY of the repository's server-staging environment.
	UpdateKeys: "ZAEcHqPb8/nUGnQa2rqheY8mFhmsK67cov4+Es+NvEA=",
	// GitHub's latest release is never a pre-release, so this one has a copy of the newest staging build's manifest.
	NewestRelease: "/download/staging/",
	IsStaging:     true,
}

// Set to "staging" when building that, with -ldflags "-X github.com/ty2huang/moneymap/apps/server/internal/edition.name=staging".
var name string

var Current = named(name)

func named(name string) Edition {
	switch name {
	case "":
		return Real
	case "staging":
		return Staging
	}
	panic(fmt.Sprintf("this program was built for an edition %q, which doesn't exist", name))
}
