package live

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"testing"
	"time"

	"filippo.io/cpace"
	"github.com/coder/websocket"

	"github.com/ty2huang/moneymap/apps/server/internal/channel"
	"github.com/ty2huang/moneymap/apps/server/internal/identity/identitytest"
	"github.com/ty2huang/moneymap/apps/server/internal/recovery"
	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
)

var binding = []byte("this connection")

type boundConn struct{ channel.Conn }

func (boundConn) Binding() []byte { return binding }

func openBound(ctx context.Context, socket *websocket.Conn) (channel.Conn, error) {
	conn, err := channel.Unencrypted(ctx, socket)
	return boundConn{conn}, err
}

func recoverWith(t *testing.T, access briefSignIn) *homev1.ServerMessage {
	t.Helper()
	codes := &recovery.Recovery{}
	a := connect(t, startServer(t, func(h *Hub) { h.open, h.signIn, h.recovery = openBound, access, codes }))
	message, state, err := cpace.Start(codes.Start(), cpace.NewContextInfo("app", "server", append([]byte("moneymap-recover\n"), binding...)))
	if err != nil {
		t.Fatal(err)
	}
	phone := identitytest.NewDevice(t)
	a.send(&homev1.ClientMessage{Message: &homev1.ClientMessage_Recover{Recover: &homev1.RecoverRequest{
		AccessToken: "local:jordan", Device: phone.Prove(phone.Start(), binding), Cpace: message, PersonName: "Jordan",
	}}})
	answer := a.next()
	key, err := state.Finish(answer.GetRecover().GetCpace())
	if err != nil {
		t.Fatalf("%v, after %v", err, answer)
	}
	confirmation := hmac.New(sha256.New, key)
	confirmation.Write([]byte("app"))
	a.send(&homev1.ClientMessage{Message: &homev1.ClientMessage_FinishRecovery{FinishRecovery: &homev1.FinishRecoveryRequest{
		Confirmation: confirmation.Sum(nil),
	}}})
	return a.next()
}

func TestAnAccessThatEndsWhileRecoveringLetsNobodyIn(t *testing.T) {
	if answer := recoverWith(t, briefSignIn{lasts: time.Hour}); answer.GetDone() == nil {
		t.Errorf("got %v", answer)
	}
	if answer := recoverWith(t, briefSignIn{lasts: -time.Second}); answer.GetError().GetCode() != homev1.Error_CODE_NOT_FOUND {
		t.Errorf("got %v once the access had ended", answer)
	}
}
