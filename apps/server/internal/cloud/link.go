package cloud

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"math/rand/v2"
	"net/http"
	"net/netip"
	"net/url"
	"sync"
	"time"

	"github.com/coder/websocket"
	"google.golang.org/protobuf/proto"

	cloudv1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/cloud/v1"
)

const (
	maxMessage = 64 << 10
	// The cloud answers with a code that lasts at least this long. The time it runs out isn't used, because this
	// computer's clock may be wrong.
	codeLasts = 5 * time.Minute
)

type Options struct {
	// Origins are the cloud's addresses, such as "https://example.com". Each is only used while those before it don't work.
	Origins      []string
	Identity     Identity
	ComputerName string
	Version      string
	// ChannelKey is the public key that apps encrypt to.
	ChannelKey []byte
	// OnAssignment is called each time the server connects, and whenever the assignment changes. The next one waits
	// until it returns. An error ends Run.
	OnAssignment func(context.Context, *cloudv1.Assignment) error
	// OnUpdateRequest is called when an owner asks for an update. It has to return right away. Nil if this server can't
	// update itself.
	OnUpdateRequest func()
	// Protocol is the newest version of the contract with apps that this server knows.
	Protocol uint32
}

// Link is the connection to the cloud.
type Link struct {
	options Options
	timing  timing

	mu      sync.Mutex
	conn    *websocket.Conn // nil unless the cloud has sent an assignment on it
	origin  string
	address string
	update  *cloudv1.UpdateReport
	people  *cloudv1.PeopleReport // nil until there's one to send
	code    string
	askedAt time.Time

	// Holds the latest answer, which can come before MoveSource starts waiting for it.
	sources chan *cloudv1.MoveSource

	// Held while sending a report, so that an old one is never sent after a new one.
	reporting sync.Mutex
}

type timing struct {
	answer               time.Duration
	ping, silence        time.Duration
	firstRetry, maxRetry time.Duration
	askAgain             time.Duration
}

var defaultTiming = timing{
	answer: 30 * time.Second,
	ping:   30 * time.Second,
	// The cloud also gives up after this long.
	silence:    75 * time.Second,
	firstRetry: time.Second,
	maxRetry:   time.Minute,
	askAgain:   10 * time.Second,
}

// CheckOrigin refuses an address for the cloud that would send this server's proof unencrypted.
func CheckOrigin(origin string) error {
	u, err := url.Parse(origin)
	if err != nil {
		return err
	}
	if u.Host == "" || u.Scheme+"://"+u.Host != origin {
		return fmt.Errorf("%q should look like https://example.com", origin)
	}
	ip, _ := netip.ParseAddr(u.Hostname())
	if isThisComputer := u.Hostname() == "localhost" || ip.IsLoopback(); u.Scheme != "https" && !(u.Scheme == "http" && isThisComputer) {
		return fmt.Errorf("%q should start with https", origin)
	}
	return nil
}

func NewLink(options Options) *Link {
	return &Link{options: options, timing: defaultTiming, origin: options.Origins[0], sources: make(chan *cloudv1.MoveSource, 1), update: &cloudv1.UpdateReport{}}
}

// Run connects, and reconnects when the connection is lost. It only ends when ctx does or OnAssignment fails.
func (l *Link) Run(ctx context.Context) error {
	retry := l.timing.firstRetry
	for {
		started := time.Now()
		err := l.connectToAny(ctx)
		if ctx.Err() != nil {
			return nil
		}
		if failed := (*assignmentError)(nil); errors.As(err, &failed) {
			return failed.err
		}
		// A connection that ends quickly doesn't count, so that a cloud that keeps hanging up isn't called every second.
		if time.Since(started) > l.timing.maxRetry {
			retry = l.timing.firstRetry
		}
		wait := retry/2 + rand.N(retry/2+1)
		slog.Warn("not connected to MoneyMap's cloud", "error", err, "retryIn", wait.Round(time.Millisecond))
		select {
		case <-ctx.Done():
			return nil
		case <-time.After(wait):
		}
		retry = min(2*retry, l.timing.maxRetry)
	}
}

type assignmentError struct{ err error }

func (e *assignmentError) Error() string { return e.err.Error() }

func (l *Link) connectToAny(ctx context.Context) error {
	var problems []error
	for _, origin := range l.options.Origins {
		accepted, err := l.connect(ctx, origin)
		if accepted || ctx.Err() != nil {
			return err
		}
		problems = append(problems, err)
	}
	return errors.Join(problems...)
}

// connect returns once the connection has ended. accepted is whether the cloud at origin had accepted this server.
func (l *Link) connect(ctx context.Context, origin string) (accepted bool, err error) {
	ctx, stop := context.WithCancel(ctx)
	defer stop()
	conn, err := l.dial(ctx, origin)
	if err != nil {
		return false, err
	}
	defer func() { _ = conn.Close(websocket.StatusNormalClosure, "") }()
	conn.SetReadLimit(maxMessage)

	message, err := l.read(ctx, conn, l.timing.answer)
	if err != nil {
		return false, err
	}
	challenge := message.GetChallenge()
	if challenge == nil {
		return false, errors.New("the cloud didn't send a challenge")
	}
	if err := l.write(ctx, conn, &cloudv1.FromServer{Message: &cloudv1.FromServer_Proof{Proof: &cloudv1.Proof{
		Signature:    l.options.Identity.prove(origin, challenge.GetNonce(), l.options.ChannelKey),
		ComputerName: l.options.ComputerName,
		Version:      l.options.Version,
		ChannelKey:   l.options.ChannelKey,
		CanMove:      true,
		Protocol:     l.options.Protocol,
		CanUpdate:    l.options.OnUpdateRequest != nil,
	}}}); err != nil {
		return false, err
	}

	defer l.lost(conn)
	go l.keepAlive(ctx, conn)
	for {
		message, err := l.read(ctx, conn, l.timing.silence)
		if err != nil {
			return accepted, err
		}
		switch message := message.GetMessage().(type) {
		case *cloudv1.ToServer_Assignment:
			accepted = true
			if err := l.options.OnAssignment(ctx, message.Assignment); err != nil {
				if ctx.Err() != nil {
					return accepted, err
				}
				return accepted, &assignmentError{err}
			}
			if err := l.assigned(ctx, conn, origin, message.Assignment); err != nil {
				return accepted, err
			}
		case *cloudv1.ToServer_PairingCode:
			l.mu.Lock()
			l.code = message.PairingCode.GetCode()
			l.mu.Unlock()
		case *cloudv1.ToServer_MoveSource:
			select {
			case <-l.sources:
			default:
			}
			l.sources <- message.MoveSource
		case *cloudv1.ToServer_UpdateRequest:
			if l.options.OnUpdateRequest != nil {
				l.options.OnUpdateRequest()
			}
		}
	}
}

func (l *Link) dial(ctx context.Context, origin string) (*websocket.Conn, error) {
	ctx, cancel := context.WithTimeout(ctx, l.timing.answer)
	defer cancel()
	conn, response, err := websocket.Dial(ctx, origin+"/api/home-servers/"+l.options.Identity.ID(), nil)
	if response != nil && response.StatusCode != http.StatusSwitchingProtocols {
		return nil, fmt.Errorf("the cloud answered %s", response.Status)
	}
	return conn, err
}

// The cloud closes the connection if it hears anything but the proof before it has sent an assignment.
func (l *Link) assigned(ctx context.Context, conn *websocket.Conn, origin string, assignment *cloudv1.Assignment) error {
	l.mu.Lock()
	first := l.conn == nil
	l.conn, l.origin = conn, origin
	if assignment.GetHousehold() != nil {
		l.code = ""
	}
	l.mu.Unlock()
	if !first {
		return nil
	}
	slog.Info("connected to MoneyMap's cloud", "paired", assignment.GetHousehold() != nil)
	if l.options.OnUpdateRequest != nil {
		if err := l.reportUpdate(ctx, conn); err != nil {
			return err
		}
	}
	if err := l.reportPeople(ctx, conn); err != nil {
		return err
	}
	return l.reportAddress(ctx, conn)
}

func (l *Link) lost(conn *websocket.Conn) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.conn == conn {
		l.conn = nil
	}
}

func (l *Link) keepAlive(ctx context.Context, conn *websocket.Conn) {
	ticker := time.NewTicker(l.timing.ping)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			if err := l.send(ctx, conn, websocket.MessageText, []byte("ping")); err != nil {
				return
			}
		}
	}
}

// SetAddress tells the cloud where apps reach this server, now and each time it reconnects.
func (l *Link) SetAddress(address string) {
	l.mu.Lock()
	l.address = address
	conn := l.conn
	l.mu.Unlock()
	if conn != nil {
		// If this fails, the connection is gone, and the next one starts with the address.
		_ = l.reportAddress(context.Background(), conn)
	}
}

func (l *Link) reportAddress(ctx context.Context, conn *websocket.Conn) error {
	l.reporting.Lock()
	defer l.reporting.Unlock()
	l.mu.Lock()
	address := l.address
	l.mu.Unlock()
	return l.write(ctx, conn, &cloudv1.FromServer{Message: &cloudv1.FromServer_Address{Address: &cloudv1.AddressReport{Url: address}}})
}

// SetUpdate tells the cloud how an update goes, now and each time it reconnects.
func (l *Link) SetUpdate(report *cloudv1.UpdateReport) {
	l.mu.Lock()
	l.update = report
	conn := l.conn
	l.mu.Unlock()
	if conn != nil {
		// If this fails, the connection is gone, and the next one starts with the report.
		_ = l.reportUpdate(context.Background(), conn)
	}
}

func (l *Link) reportUpdate(ctx context.Context, conn *websocket.Conn) error {
	l.reporting.Lock()
	defer l.reporting.Unlock()
	l.mu.Lock()
	report := l.update
	l.mu.Unlock()
	return l.write(ctx, conn, &cloudv1.FromServer{Message: &cloudv1.FromServer_UpdateReport{UpdateReport: report}})
}

// SetPeople tells the cloud whose identity the server knows, now and each time it reconnects.
func (l *Link) SetPeople(report *cloudv1.PeopleReport) {
	l.mu.Lock()
	l.people = report
	conn := l.conn
	l.mu.Unlock()
	if conn != nil {
		// If this fails, the connection is gone, and the next one starts with the report.
		_ = l.reportPeople(context.Background(), conn)
	}
}

func (l *Link) reportPeople(ctx context.Context, conn *websocket.Conn) error {
	l.reporting.Lock()
	defer l.reporting.Unlock()
	l.mu.Lock()
	report := l.people
	l.mu.Unlock()
	if report == nil {
		return nil
	}
	return l.write(ctx, conn, &cloudv1.FromServer{Message: &cloudv1.FromServer_PeopleReport{PeopleReport: report}})
}

type Status struct {
	Connected bool
	// PairingCode is empty if there is none to show yet.
	PairingCode string
}

// WatchPairing is for a screen that shows the pairing code, and should be called every few seconds while it's open. It
// also asks the cloud for a code, or for a new one if the last was used or is about to run out.
func (l *Link) WatchPairing() Status {
	l.mu.Lock()
	now := time.Now()
	if now.Sub(l.askedAt) > codeLasts {
		l.code = ""
	}
	status := Status{Connected: l.conn != nil}
	if status.Connected {
		status.PairingCode = l.code
	}
	conn := l.conn
	ask := conn != nil && now.Sub(l.askedAt) >= l.timing.askAgain
	if ask {
		l.askedAt = now
	}
	l.mu.Unlock()
	if ask {
		_ = l.write(context.Background(), conn, &cloudv1.FromServer{Message: &cloudv1.FromServer_PairingCodeRequest{PairingCodeRequest: &cloudv1.PairingCodeRequest{}}})
	}
	return status
}

func (l *Link) IsConnected() bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.conn != nil
}

// Origin is the cloud's address that this server connected to last, or the first one if it hasn't yet.
func (l *Link) Origin() string {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.origin
}

var errNotConnected = errors.New("not connected to the cloud")

func (l *Link) say(ctx context.Context, message *cloudv1.FromServer) error {
	l.mu.Lock()
	conn := l.conn
	l.mu.Unlock()
	if conn == nil {
		return errNotConnected
	}
	return l.write(ctx, conn, message)
}

// MoveSource asks where to copy the records from, for the move with this id. Only one call at a time.
func (l *Link) MoveSource(ctx context.Context, moveID string) (*cloudv1.MoveSource, error) {
	ctx, cancel := context.WithTimeout(ctx, l.timing.answer)
	defer cancel()
	if err := l.say(ctx, &cloudv1.FromServer{Message: &cloudv1.FromServer_MoveSourceRequest{MoveSourceRequest: &cloudv1.MoveSourceRequest{}}}); err != nil {
		return nil, err
	}
	for {
		select {
		case source := <-l.sources:
			if source.GetMoveId() == moveID {
				return source, nil
			}
		case <-ctx.Done():
			return nil, ctx.Err()
		}
	}
}

func (l *Link) SignMove(binding []byte) []byte { return l.options.Identity.SignMove(binding) }

func (l *Link) ReportMove(ctx context.Context, moveID string, progress cloudv1.MoveProgress) error {
	return l.say(ctx, &cloudv1.FromServer{Message: &cloudv1.FromServer_MoveReport{MoveReport: &cloudv1.MoveReport{
		MoveId: moveID, Progress: progress,
	}}})
}

func (l *Link) read(ctx context.Context, conn *websocket.Conn, timeout time.Duration) (*cloudv1.ToServer, error) {
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	kind, data, err := conn.Read(ctx)
	if err != nil {
		return nil, err
	}
	message := &cloudv1.ToServer{}
	if kind == websocket.MessageText { // the answer to a ping
		return message, nil
	}
	if err := proto.Unmarshal(data, message); err != nil {
		return nil, fmt.Errorf("reading a message from the cloud: %w", err)
	}
	return message, nil
}

func (l *Link) write(ctx context.Context, conn *websocket.Conn, message *cloudv1.FromServer) error {
	data, err := proto.Marshal(message)
	if err != nil {
		return err
	}
	return l.send(ctx, conn, websocket.MessageBinary, data)
}

func (l *Link) send(ctx context.Context, conn *websocket.Conn, kind websocket.MessageType, data []byte) error {
	ctx, cancel := context.WithTimeout(ctx, l.timing.answer)
	defer cancel()
	return conn.Write(ctx, kind, data)
}
