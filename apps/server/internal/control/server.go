package control

import (
	"context"
	"errors"
	"log/slog"
	"net"
	"net/http"

	"connectrpc.com/connect"
)

// Listen opens the channel that a Client finds. It fails if another server is using the same data folder.
func Listen(dataDir string) (net.Listener, error) {
	address, err := addressFor(dataDir)
	if err != nil {
		return nil, err
	}
	return listen(address)
}

type connKey struct{}

// ConnContext has to be in the http.Server that serves what Listen returned, for CheckCallers.
func ConnContext(ctx context.Context, conn net.Conn) context.Context {
	return context.WithValue(ctx, connKey{}, conn)
}

// CheckCallers only lets in programs of the people who may control the server.
func CheckCallers(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if err := checkCaller(r.Context().Value(connKey{}).(net.Conn)); err != nil {
			slog.Warn("refused a program on this computer", "error", err)
			_ = connect.NewErrorWriter().Write(w, r, connect.NewError(connect.CodePermissionDenied, errors.New(whoMayCall)))
			return
		}
		next.ServeHTTP(w, r)
	})
}
