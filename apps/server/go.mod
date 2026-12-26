module github.com/ty2huang/moneymap/apps/server

go 1.27.0

replace github.com/ty2huang/moneymap/packages/contract => ../../packages/contract

require (
	connectrpc.com/connect v1.21.1
	filippo.io/age v1.4.0
	filippo.io/cpace v0.0.0-20210101143347-24d601e2e469
	github.com/Microsoft/go-winio v0.6.4
	github.com/coder/websocket v1.8.17
	github.com/flynn/noise v1.1.0
	github.com/golang-jwt/jwt/v5 v5.4.0
	github.com/google/uuid v1.6.0
	github.com/kardianos/service v1.3.0
	github.com/pressly/goose/v3 v3.30.2
	github.com/ty2huang/moneymap/packages/contract v0.0.0
	golang.org/x/mod v0.44.0
	golang.org/x/sync v0.25.0
	golang.org/x/sys v0.51.0
	golang.org/x/time v0.16.0
	google.golang.org/protobuf v1.36.12
	gopkg.in/natefinch/lumberjack.v2 v2.2.1
	modernc.org/sqlite v1.64.0
)

require (
	filippo.io/hpke v0.4.0 // indirect
	github.com/dustin/go-humanize v1.1.0 // indirect
	github.com/gtank/ristretto255 v0.1.2 // indirect
	github.com/mattn/go-isatty v0.0.24 // indirect
	github.com/mfridman/interpolate v0.2.0 // indirect
	github.com/ncruces/go-strftime v1.1.0 // indirect
	github.com/remyoudompheng/bigfft v0.0.0-20230129092748-24d4a6f8daec // indirect
	go.uber.org/multierr v1.11.0 // indirect
	golang.org/x/crypto v0.58.0 // indirect
	modernc.org/libc v1.80.2 // indirect
	modernc.org/mathutil v1.7.1 // indirect
	modernc.org/memory v1.12.1 // indirect
)
