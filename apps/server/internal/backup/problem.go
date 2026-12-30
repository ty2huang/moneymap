package backup

import (
	"errors"
	"io/fs"
	"syscall"

	"github.com/ty2huang/moneymap/apps/server/internal/store"
	controlv1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/control/v1"
)

type Problem = controlv1.Problem_Kind

const (
	NotPaired        = controlv1.Problem_KIND_NOT_PAIRED
	MovingOut        = controlv1.Problem_KIND_MOVING_OUT
	NothingSaved     = controlv1.Problem_KIND_NOTHING_SAVED
	FolderMissing    = controlv1.Problem_KIND_FOLDER_MISSING
	FolderNotAllowed = controlv1.Problem_KIND_FOLDER_NOT_ALLOWED
	FolderUnknown    = controlv1.Problem_KIND_FOLDER_UNRECOGNISED
	DiskFull         = controlv1.Problem_KIND_DISK_FULL
	BackupMissing    = controlv1.Problem_KIND_BACKUP_MISSING
	BackupNotAllowed = controlv1.Problem_KIND_BACKUP_NOT_ALLOWED
	Damaged          = controlv1.Problem_KIND_BACKUP_DAMAGED
	WrongKey         = controlv1.Problem_KIND_WRONG_KEY
	BadKey           = controlv1.Problem_KIND_BAD_KEY
	OtherHousehold   = controlv1.Problem_KIND_OTHER_HOUSEHOLD
	NewerVersion     = controlv1.Problem_KIND_NEWER_VERSION
	unknownProblem   = controlv1.Problem_KIND_UNSPECIFIED
)

// Error is one that a person can do something about.
type Error struct {
	Problem Problem
	Err     error
}

func (e *Error) Error() string { return e.Err.Error() }
func (e *Error) Unwrap() error { return e.Err }

var (
	errNotPaired    = &Error{NotPaired, errors.New("this server isn't paired with a household yet")}
	errNothingSaved = &Error{NothingSaved, errors.New("nobody has saved anything yet")}
)

// ProblemOf is KIND_UNSPECIFIED for an unknown error.
func ProblemOf(err error) Problem {
	if errors.Is(err, ErrBusy) {
		return controlv1.Problem_KIND_BUSY
	}
	if known := (*Error)(nil); errors.As(err, &known) {
		return known.Problem
	}
	return unknownProblem
}

func folderError(err error) error {
	switch {
	case err == nil || ProblemOf(err) != unknownProblem:
		return err
	case isDiskFull(err):
		return &Error{DiskFull, err}
	case errors.Is(err, fs.ErrPermission):
		return &Error{FolderNotAllowed, err}
	case errors.Is(err, fs.ErrNotExist) || errors.Is(err, syscall.ENOTDIR) || isUnreachable(err):
		return &Error{FolderMissing, err}
	}
	return err
}

func openError(err error) error {
	switch {
	case errors.Is(err, fs.ErrPermission):
		return &Error{BackupNotAllowed, err}
	case errors.Is(err, fs.ErrNotExist) || isUnreachable(err):
		return &Error{BackupMissing, err}
	}
	return err
}

func contentsError(err error) error {
	for known, problem := range map[error]Problem{
		store.ErrDamaged: Damaged, store.ErrNewerVersion: NewerVersion, store.ErrOtherHousehold: OtherHousehold,
	} {
		if errors.Is(err, known) {
			return &Error{problem, err}
		}
	}
	return err
}
