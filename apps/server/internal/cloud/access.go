package cloud

import (
	"crypto/ed25519"
	"errors"
	"fmt"
	"time"

	"github.com/golang-jwt/jwt/v5"

	"github.com/ty2huang/moneymap/apps/server/internal/live"
	"github.com/ty2huang/moneymap/apps/server/internal/member"
	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
)

// For clocks that are a little off.
const leeway = time.Minute

type accessClaims struct {
	jwt.RegisteredClaims
	HouseholdID string `json:"hid"`
	Role        string `json:"role"`
	RoleAt      int64  `json:"role_at"`
}

func parse(token string, claims jwt.Claims, keys [][]byte, serverID string) error {
	var set jwt.VerificationKeySet
	for _, key := range keys {
		if len(key) == ed25519.PublicKeySize {
			set.Keys = append(set.Keys, ed25519.PublicKey(key))
		}
	}
	_, err := jwt.ParseWithClaims(token, claims, func(*jwt.Token) (any, error) { return set, nil },
		jwt.WithValidMethods([]string{jwt.SigningMethodEdDSA.Alg()}),
		jwt.WithAudience(serverID),
		jwt.WithExpirationRequired(),
		jwt.WithIssuedAt(),
		jwt.WithLeeway(leeway),
	)
	return err
}

type moveClaims struct {
	jwt.RegisteredClaims
	HouseholdID string `json:"hid"`
	Use         string `json:"use"`
}

// CheckMove checks that the cloud lets another server copy the household's records, and that it's the one asking.
// binding is the connection's channel.Conn.Binding.
func CheckMove(request *homev1.DownloadDatabaseRequest, binding []byte, keys [][]byte, serverID, householdID string) error {
	var claims moveClaims
	if err := parse(request.GetToken(), &claims, keys, serverID); err != nil {
		return err
	}
	if claims.Use != "move" || claims.HouseholdID != householdID {
		return errors.New("token that isn't for moving this household")
	}
	if !isMoveSigned(claims.Subject, binding, request.GetSignature()) {
		return errors.New("a token for moving that was given to another server")
	}
	return nil
}

// CheckAccess reads an access token that the cloud signed with one of keys, for this server and household.
func CheckAccess(token string, keys [][]byte, serverID, householdID string) (live.Access, error) {
	var claims accessClaims
	if err := parse(token, &claims, keys, serverID); err != nil {
		return live.Access{}, err
	}
	if claims.RoleAt == 0 {
		return live.Access{}, errors.New("access token that doesn't say when its role was looked up")
	}
	if claims.HouseholdID != householdID {
		return live.Access{}, errors.New("access token for another household")
	}
	role := member.RoleNamed(claims.Role)
	if role == homev1.Role_ROLE_UNSPECIFIED || claims.Subject == "" {
		return live.Access{}, fmt.Errorf("access token with role %q for user %q", claims.Role, claims.Subject)
	}
	return live.Access{
		Member: member.Member{UserID: claims.Subject, HouseholdID: householdID, Role: role},
		Ends:   claims.ExpiresAt.Add(leeway),
		RoleAt: time.UnixMilli(claims.RoleAt),
	}, nil
}

// IsClockProblem says if a token was refused only because this computer's clock and the cloud's disagree, or because
// the token is old.
func IsClockProblem(err error) bool {
	return errors.Is(err, jwt.ErrTokenExpired) || errors.Is(err, jwt.ErrTokenUsedBeforeIssued)
}
