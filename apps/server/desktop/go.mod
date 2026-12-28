module github.com/ty2huang/moneymap/apps/server/desktop

go 1.27.0

replace (
	github.com/ty2huang/moneymap/apps/server => ../
	github.com/ty2huang/moneymap/packages/contract => ../../../packages/contract
)

require (
	connectrpc.com/connect v1.21.1
	github.com/ty2huang/moneymap/apps/server v0.0.0
	github.com/ty2huang/moneymap/packages/contract v0.0.0
	github.com/wailsapp/wails/v3 v3.1.0
	golang.org/x/sys v0.51.0
)

require (
	github.com/Microsoft/go-winio v0.6.4 // indirect
	github.com/coder/websocket v1.8.17 // indirect
	github.com/ebitengine/purego v0.11.1 // indirect
	github.com/go-ole/go-ole v1.3.0 // indirect
	github.com/godbus/dbus/v5 v5.2.2 // indirect
	github.com/google/uuid v1.6.0 // indirect
	github.com/kardianos/service v1.3.0 // indirect
	github.com/stretchr/testify v1.12.1 // indirect
	go.yaml.in/yaml/v3 v3.0.6 // indirect
	golang.org/x/mod v0.44.0 // indirect
	golang.org/x/term v0.47.0 // indirect
	google.golang.org/protobuf v1.36.12 // indirect
	gopkg.in/natefinch/lumberjack.v2 v2.2.1 // indirect
)
