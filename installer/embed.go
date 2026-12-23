package main

import "embed"

//go:embed all:payload
var embeddedPayloadFS embed.FS

var (
	buildVersion = "dev"
	buildCommit  = ""
)
