module github.com/ty2huang/moneymap/apps/server

go 1.27.0

replace github.com/ty2huang/moneymap/packages/contract => ../../packages/contract

require (
	github.com/ty2huang/moneymap/packages/contract v0.0.0
	google.golang.org/protobuf v1.36.12
)
