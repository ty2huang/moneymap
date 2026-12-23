module github.com/ty2huang/moneymap/packages/contract

go 1.27.0

tool (
	connectrpc.com/connect/cmd/protoc-gen-connect-go
	google.golang.org/protobuf/cmd/protoc-gen-go
)

require google.golang.org/protobuf v1.36.12

require connectrpc.com/connect v1.21.1 // indirect
