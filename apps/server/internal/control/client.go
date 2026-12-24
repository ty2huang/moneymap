// Package control is the channel between the server and the command line and desktop app on the same computer.
package control

import (
	"context"
	"errors"
	"net"
	"net/http"

	"connectrpc.com/connect"

	"github.com/ty2huang/moneymap/apps/server/internal/edition"
	controlv1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/control/v1"
	"github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/control/v1/controlv1connect"
)

// ErrNotRunning is what a Client's calls return when no server is using the data folder.
var ErrNotRunning = errors.New(edition.Current.Title + " isn't running")

type client = controlv1connect.ControlServiceClient

// Client calls the server that uses a data folder. The server has its own account on Windows, so before it uses a
// folder or file, a Client gives that account access to it, as the person who runs this program.
type Client struct{ client }

func NewClient(dataDir string) (Client, error) {
	address, err := addressFor(dataDir)
	if err != nil {
		return Client{}, err
	}
	transport := &http.Transport{
		// The host in the URL is never looked up.
		DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
			conn, err := dial(ctx, address)
			if isNothingThere(err) {
				return nil, ErrNotRunning
			}
			return conn, err
		},
	}
	return Client{controlv1connect.NewControlServiceClient(&http.Client{Transport: transport}, "http://moneymap-server")}, nil
}

// ProblemOf returns KIND_UNSPECIFIED for an error that has no Problem in it.
func ProblemOf(err error) controlv1.Problem_Kind {
	if failed := (*connect.Error)(nil); errors.As(err, &failed) {
		for _, detail := range failed.Details() {
			if value, err := detail.Value(); err == nil {
				if problem, ok := value.(*controlv1.Problem); ok {
					return problem.GetKind()
				}
			}
		}
	}
	return controlv1.Problem_KIND_UNSPECIFIED
}

func (c Client) SetBackupFolder(ctx context.Context, request *controlv1.SetBackupFolderRequest) (*controlv1.SetBackupFolderResponse, error) {
	if request.GetFolder() != "" {
		request = &controlv1.SetBackupFolderRequest{Folder: networkPath(request.GetFolder())}
	}
	return withAccess(request.GetFolder(), controlv1.Problem_KIND_FOLDER_NOT_ALLOWED, func() (*controlv1.SetBackupFolderResponse, error) {
		return c.client.SetBackupFolder(ctx, request)
	})
}

func (c Client) InspectBackup(ctx context.Context, request *controlv1.InspectBackupRequest) (*controlv1.InspectBackupResponse, error) {
	request = &controlv1.InspectBackupRequest{Path: networkPath(request.GetPath()), RecoveryKey: request.GetRecoveryKey()}
	return withAccess(request.GetPath(), controlv1.Problem_KIND_BACKUP_NOT_ALLOWED, func() (*controlv1.InspectBackupResponse, error) {
		return c.client.InspectBackup(ctx, request)
	})
}

func (c Client) RestoreBackup(ctx context.Context, request *controlv1.RestoreBackupRequest) (*controlv1.RestoreBackupResponse, error) {
	request = &controlv1.RestoreBackupRequest{Path: networkPath(request.GetPath()), RecoveryKey: request.GetRecoveryKey()}
	return withAccess(request.GetPath(), controlv1.Problem_KIND_BACKUP_NOT_ALLOWED, func() (*controlv1.RestoreBackupResponse, error) {
		return c.client.RestoreBackup(ctx, request)
	})
}

func withAccess[Response any](path string, refused controlv1.Problem_Kind, call func() (Response, error)) (Response, error) {
	response, err := call()
	if ProblemOf(err) != refused {
		return response, err
	}
	if giveAccess(path) != nil {
		// The first error says more.
		return response, err
	}
	return call()
}
