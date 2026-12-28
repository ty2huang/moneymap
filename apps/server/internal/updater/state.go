// Package updater replaces the installed server with a newer one, and goes back if that one doesn't work.
//
// It runs apart from the server, because it has to outlive it, and in some installs it has more rights than the server.
// So it trusts nothing the server gives it: it checks the signatures itself, and only ever installs a newer release or
// the one that was there.
package updater

import (
	"context"
	"encoding/json"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"time"

	"github.com/ty2huang/moneymap/apps/server/internal/fileswap"
)

type Phase string

const (
	Installing Phase = "installing"
	// GoingBack means that the new version didn't work, and the old one is being installed again.
	GoingBack Phase = "going back"
	Updated   Phase = "updated"
	Failed    Phase = "failed"
)

// State is the latest update. It's saved before each step, so that one that was cut off is finished after a restart.
type State struct {
	RequestID string `json:"requestId"`
	From      string `json:"from"`
	To        string `json:"to"`
	Phase     Phase  `json:"phase"`
	// Package is the name of the file that installs both versions.
	Package string `json:"package"`
	// Starts counts how often the new version's installer was started, which is more than once if that was cut off.
	Starts int `json:"starts"`
	// Problem is why it didn't work.
	Problem string `json:"problem,omitempty"`
	// SavedAt is zero in states from versions without it.
	SavedAt time.Time `json:"savedAt,omitzero"`
}

func statePath(dir string) string { return filepath.Join(dir, "state.json") }

// Discard cancels a stopped updater's work when switching installers. Forget the request first so it can't be
// mistaken for a new one after the state is gone. Neither directory is exclusively ours to delete.
func Discard(dir, inbox string) error {
	if _, err := requestID(inbox); err != nil {
		return err
	}
	if last, err := ReadState(dir); err == nil && last.RequestID != "" {
		if err := Clean(context.Background(), inbox, last); err != nil {
			return err
		}
	}
	for _, path := range []string{filepath.Join(inbox, requestName), statePath(dir)} {
		info, err := os.Lstat(path)
		if errors.Is(err, fs.ErrNotExist) {
			continue
		}
		if err != nil {
			return err
		}
		if !info.Mode().IsRegular() {
			return &os.PathError{Op: "discard update", Path: path, Err: fs.ErrInvalid}
		}
		if err := os.Remove(path); err != nil {
			return err
		}
	}
	return nil
}

// ReadState returns an empty state if there was never an update. dir is Updater.Dir.
func ReadState(dir string) (State, error) {
	var state State
	data, err := os.ReadFile(statePath(dir))
	if errors.Is(err, fs.ErrNotExist) {
		return state, nil
	}
	if err != nil {
		return state, err
	}
	return state, json.Unmarshal(data, &state)
}

func (s State) save(ctx context.Context, dir string) error {
	s.SavedAt = time.Now()
	data, err := json.Marshal(s)
	if err != nil {
		return err
	}
	// The server reads it, and may have another account.
	return fileswap.WriteShared(ctx, statePath(dir), data)
}
