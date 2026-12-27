package background

import (
	"context"
	"errors"

	"github.com/ty2huang/moneymap/apps/server/internal/fileswap"
)

// The server only runs in a terminal on a Mac, which is enough to test the iPhone app with it there.
var errNotOnMac = errors.New("on a Mac, MoneyMap Server can't be installed, and only runs in a terminal")

var replaceRunning = fileswap.Rename

func DataFolder() (string, error)      { return "", errNotOnMac }
func UpdaterFolder() (string, error)   { return "", errNotOnMac }
func UpdatePackage() (string, bool)    { return "", false }
func InstalledState() State            { return NotInstalled }
func Run(run Runner) error             { return runInTerminal(run) }
func Start() error                     { return errNotOnMac }
func Install(string) error             { return errNotOnMac }
func Uninstall(UninstallOptions) error { return errNotOnMac }
func RunUpdater(string, string) error  { return errNotOnMac }

func StartUpdater(context.Context, string) error { return errNotOnMac }
func ResumeUpdater(context.Context) error        { return errNotOnMac }

func appFolders() ([]string, error) { return nil, errNotOnMac }
func deleteAppFolder(string) error  { return errNotOnMac }
func checkNoMounts(string) error    { return nil }

func installedProgram() (string, error)            { return "", errNotOnMac }
func installPackage(context.Context, string) error { return errNotOnMac }
