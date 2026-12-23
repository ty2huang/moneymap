// Package channel encrypts what apps and the server tell each other, as packages/contract's session.proto describes.
package channel

import (
	"context"
	"crypto/rand"
	"errors"
	"io"

	"github.com/coder/websocket"
	"github.com/flynn/noise"
)

const (
	prologue = "MoneyMap channel 1"

	maxFrame = noise.MaxMsgLen
	tagSize  = 16
	// The last byte of each frame's plaintext.
	maxPiece  = maxFrame - tagSize - 1
	morePiece = 0
	lastPiece = 1
)

var suite = noise.NewCipherSuite(noise.DH25519, noise.CipherChaChaPoly, noise.HashSHA256)

var errBadFrame = errors.New("a message was damaged or changed on the way")

// UnencryptedError is for an app that said something else instead of starting the encryption, such as one from before
// there was any.
type UnencryptedError struct {
	Said []byte
	err  error
}

func (e *UnencryptedError) Error() string {
	return "the app isn't encrypting to this server: " + e.err.Error()
}

// Conn carries whole messages. One goroutine may read while another writes.
type Conn interface {
	Read(ctx context.Context) ([]byte, error)
	Write(ctx context.Context, message []byte) error
	// Binding is the same at both ends and different for each connection, so that a signature of it can't be used on
	// another one: https://noiseprotocol.org/noise.html#channel-binding. It's empty without encryption.
	Binding() []byte
}

// Opener starts a conversation with an app that has just connected.
type Opener func(ctx context.Context, socket *websocket.Conn) (Conn, error)

// Unencrypted is only for made-up records.
func Unencrypted(_ context.Context, socket *websocket.Conn) (Conn, error) {
	return plain{socket}, nil
}

// Encrypted only lets in apps that encrypt to key.
func Encrypted(key Key) Opener { return encryptedWith(key, rand.Reader) }

func encryptedWith(key Key, random io.Reader) Opener {
	static := noise.DHKey{Private: key.private.Bytes(), Public: key.Public()}
	return func(ctx context.Context, socket *websocket.Conn) (Conn, error) {
		handshake, err := noise.NewHandshakeState(noise.Config{
			CipherSuite: suite, Pattern: noise.HandshakeNK, Prologue: []byte(prologue), Random: random,
			StaticKeypair: static,
		})
		if err != nil {
			return nil, err
		}
		first, err := plain{socket}.Read(ctx)
		if err != nil {
			return nil, err
		}
		if _, _, _, err := handshake.ReadMessage(nil, first); err != nil {
			return nil, &UnencryptedError{Said: first, err: err}
		}
		second, fromApp, fromServer, err := handshake.WriteMessage(nil, nil)
		if err != nil {
			return nil, err
		}
		if err := (plain{socket}).Write(ctx, second); err != nil {
			return nil, err
		}
		return &encrypted{socket: plain{socket}, send: fromServer, receive: fromApp, binding: handshake.ChannelBinding()}, nil
	}
}

// Dial is the app's side of Encrypted. serverKey is the server's public key.
func Dial(ctx context.Context, socket *websocket.Conn, serverKey []byte) (Conn, error) {
	return dialWith(ctx, socket, serverKey, rand.Reader)
}

func dialWith(ctx context.Context, socket *websocket.Conn, serverKey []byte, random io.Reader) (Conn, error) {
	handshake, err := noise.NewHandshakeState(noise.Config{
		CipherSuite: suite, Pattern: noise.HandshakeNK, Prologue: []byte(prologue), Random: random,
		Initiator: true, PeerStatic: serverKey,
	})
	if err != nil {
		return nil, err
	}
	first, _, _, err := handshake.WriteMessage(nil, nil)
	if err != nil {
		return nil, err
	}
	if err := (plain{socket}).Write(ctx, first); err != nil {
		return nil, err
	}
	second, err := plain{socket}.Read(ctx)
	if err != nil {
		return nil, err
	}
	_, fromApp, fromServer, err := handshake.ReadMessage(nil, second)
	if err != nil {
		return nil, err
	}
	return &encrypted{socket: plain{socket}, send: fromApp, receive: fromServer, binding: handshake.ChannelBinding()}, nil
}

type plain struct{ socket *websocket.Conn }

func (p plain) Read(ctx context.Context) ([]byte, error) {
	kind, data, err := p.socket.Read(ctx)
	if err == nil && kind != websocket.MessageBinary {
		err = errors.New("a text message instead of a binary one")
	}
	return data, err
}

func (p plain) Write(ctx context.Context, message []byte) error {
	return p.socket.Write(ctx, websocket.MessageBinary, message)
}

func (plain) Binding() []byte { return nil }

type encrypted struct {
	socket        plain
	send, receive *noise.CipherState
	binding       []byte
}

func (e *encrypted) Binding() []byte { return e.binding }

func (e *encrypted) Write(ctx context.Context, message []byte) error {
	frames := len(message)/maxPiece + 1
	sealed := make([]byte, 0, len(message)+frames*(tagSize+1))
	piece := make([]byte, 0, min(len(message), maxPiece)+1)
	for {
		size := min(len(message), maxPiece)
		mark := byte(morePiece)
		if size == len(message) {
			mark = lastPiece
		}
		piece = append(append(piece[:0], message[:size]...), mark)
		var err error
		if sealed, err = e.send.Encrypt(sealed, nil, piece); err != nil {
			return err
		}
		message = message[size:]
		if mark == lastPiece {
			return e.socket.Write(ctx, sealed)
		}
	}
}

func (e *encrypted) Read(ctx context.Context) ([]byte, error) {
	sealed, err := e.socket.Read(ctx)
	if err != nil {
		return nil, err
	}
	message := make([]byte, 0, len(sealed))
	for {
		frame := sealed[:min(len(sealed), maxFrame)]
		sealed = sealed[len(frame):]
		if message, err = e.receive.Decrypt(message, nil, frame); err != nil {
			return nil, errors.Join(errBadFrame, err)
		}
		mark := byte(morePiece)
		if len(sealed) == 0 {
			mark = lastPiece
		}
		end := len(message) - 1
		if len(frame) == tagSize || message[end] != mark {
			return nil, errBadFrame
		}
		if message = message[:end]; mark == lastPiece {
			return message, nil
		}
	}
}
