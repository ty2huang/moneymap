package httpapi

import (
	"net/http"

	"google.golang.org/protobuf/encoding/protojson"

	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
)

var Version = "dev"

func New() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", health)
	return mux
}

// health needs no sign-in, so it must never include anything about the household.
func health(w http.ResponseWriter, _ *http.Request) {
	body, err := protojson.Marshal(&homev1.ServerStatus{Version: Version})
	if err != nil {
		http.Error(w, "internal error", http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	_, _ = w.Write(body)
}
