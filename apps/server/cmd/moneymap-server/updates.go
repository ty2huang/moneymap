package main

import (
	"context"
	"errors"
	"log/slog"
	"path/filepath"
	"time"

	"github.com/ty2huang/moneymap/apps/server/internal/background"
	"github.com/ty2huang/moneymap/apps/server/internal/backup"
	"github.com/ty2huang/moneymap/apps/server/internal/home"
	"github.com/ty2huang/moneymap/apps/server/internal/httpapi"
	"github.com/ty2huang/moneymap/apps/server/internal/release"
	"github.com/ty2huang/moneymap/apps/server/internal/update"
	"github.com/ty2huang/moneymap/apps/server/internal/updater"
	cloudv1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/cloud/v1"
)

// newUpdates returns nil unless this is the installed server, in its usual setup. Updating replaces it with a release,
// which uses the usual cloud, address and data folder.
func newUpdates(c config, served *home.Home, backups *backup.Backups, onChange func(update.Status)) (*update.Updates, error) {
	if _, isInstalled := background.UpdatePackage(); !isInstalled || !release.IsVersion(httpapi.Version) || c.cloud != defaultCloud || c.addr != defaultAddr || c.noTunnel {
		return nil, nil
	}
	data, err := background.DataFolder()
	if err != nil {
		return nil, err
	}
	if used, err := filepath.Abs(c.dataDir); err != nil || used != data {
		return nil, err
	}
	source, err := release.Published()
	if err != nil {
		return nil, err
	}
	folder, err := background.UpdaterFolder()
	if err != nil {
		return nil, err
	}
	return update.New(update.Options{
		Version: httpapi.Version, Package: updatePackage, Source: source, Dir: data, Inbox: background.UpdateInbox(data),
		BackUp: backups.BackUpHere, IsInUse: served.IsInUse, IsMoving: served.IsMoving,
		Start: background.StartUpdater, LastUpdate: func() (updater.State, error) { return updater.ReadState(folder) },
		OnChange: onChange,
	}), nil
}

func updatePackage() (string, error) {
	file, isInstalled := background.UpdatePackage()
	if !isInstalled {
		return "", errors.New("the server isn't installed anymore")
	}
	return file, nil
}

func updateReport(s update.Status) *cloudv1.UpdateReport {
	return &cloudv1.UpdateReport{LatestVersion: s.Latest, State: map[update.State]cloudv1.UpdateState{
		update.BackingUp:  cloudv1.UpdateState_UPDATE_STATE_BACKING_UP,
		update.Installing: cloudv1.UpdateState_UPDATE_STATE_INSTALLING,
		update.Restarting: cloudv1.UpdateState_UPDATE_STATE_RESTARTING,
		update.Failed:     cloudv1.UpdateState_UPDATE_STATE_FAILED,
	}[s.State]}
}

const (
	// A version that can't run usually crashes well within this.
	settleAfter = 15 * time.Second
	// An updater that takes longer than this for the rest of an update was stopped.
	settleLimit = 10 * time.Minute
)

// settle waits until this version stays. updates is nil if nothing updates this server.
func settle(ctx context.Context, served *home.Home, updates *update.Updates) error {
	if served.IsSettled() {
		return nil
	}
	start := time.Now()
	for wait := settleAfter; ; wait = time.Second {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(wait):
		}
		if updates == nil || !updates.MayGoBack() || time.Since(start) > settleLimit {
			break
		}
	}
	if err := served.Settle(ctx); err != nil {
		return err
	}
	slog.Info("updated the household's records to this version")
	return nil
}
