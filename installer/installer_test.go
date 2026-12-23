package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"testing/fstest"
)

func TestParseAndCompareSemver(t *testing.T) {
	cases := []struct {
		raw  string
		want string
	}{
		{"herdr-app 0.1.21\n", "0.1.21"},
		{"herdr-app 0.1.18 (abc1234)", "0.1.18"},
		{"v0.2.0", "0.2.0"},
		{"0.10.0-rc.1", "0.10.0-rc.1"},
		{"not-a-version", ""},
		{"", ""},
	}
	for _, tc := range cases {
		got := parseHerdrVersion(tc.raw)
		if got != tc.want {
			t.Fatalf("parseHerdrVersion(%q) = %q, want %q", tc.raw, got, tc.want)
		}
	}

	if compareSemver("0.1.18", "0.1.21") >= 0 {
		t.Fatal("expected 0.1.18 < 0.1.21")
	}
	if compareSemver("0.1.21", "0.1.21") != 0 {
		t.Fatal("expected 0.1.21 == 0.1.21")
	}
	if compareSemver("0.2.0", "0.1.21") <= 0 {
		t.Fatal("expected 0.2.0 > 0.1.21")
	}
	if compareSemver("0.1.21-rc.1", "0.1.21") >= 0 {
		t.Fatal("expected 0.1.21-rc.1 < 0.1.21")
	}
}

func TestDecideHerdrAction(t *testing.T) {
	if got := decideHerdrAction("", "0.1.21", false, false); got != herdrActionInstall {
		t.Fatalf("missing herdr -> %q, want %q", got, herdrActionInstall)
	}
	if got := decideHerdrAction("0.1.18", "0.1.21", false, false); got != herdrActionUpgrade {
		t.Fatalf("old herdr -> %q, want %q", got, herdrActionUpgrade)
	}
	if got := decideHerdrAction("0.1.21", "0.1.21", false, false); got != herdrActionUpToDate {
		t.Fatalf("latest herdr -> %q, want %q", got, herdrActionUpToDate)
	}
	if got := decideHerdrAction("0.1.25", "0.1.21", false, false); got != herdrActionUpToDate {
		t.Fatalf("newer herdr -> %q, want %q", got, herdrActionUpToDate)
	}
	if got := decideHerdrAction("0.1.21", "0.1.21", false, true); got != herdrActionUpgrade {
		t.Fatalf("force herdr -> %q, want %q", got, herdrActionUpgrade)
	}
	if got := decideHerdrAction("", "0.1.21", true, false); got != herdrActionSkip {
		t.Fatalf("skip herdr -> %q, want %q", got, herdrActionSkip)
	}
}

func TestValidateReleasesBaseURL(t *testing.T) {
	if err := validateReleasesBaseURL("https://releases.herdr.dev"); err != nil {
		t.Fatalf("official HTTPS URL must be allowed: %v", err)
	}
	if err := validateReleasesBaseURL("http://127.0.0.1:18080"); err != nil {
		t.Fatalf("loopback HTTP URL must be allowed for isolated tests: %v", err)
	}
	if err := validateReleasesBaseURL("http://evil.example.com"); err == nil {
		t.Fatal("non-loopback HTTP URL must be rejected")
	}
	if err := validateReleasesBaseURL("https://evil.example.com"); err == nil {
		t.Fatal("untrusted HTTPS host must be rejected")
	}
}

func TestInstallModPayloadAndDefaultLayout(t *testing.T) {
	tmp := t.TempDir()
	homeDir := filepath.Join(tmp, "home")
	targetDir := filepath.Join(homeDir, ".config", "herdr-app")
	agentDefault := filepath.Join(homeDir, ".gentle-shell", "agent")
	agentWork := filepath.Join(homeDir, ".gentle-shell-work", "agent")
	for _, dir := range []string{targetDir, agentDefault, agentWork, filepath.Join(targetDir, "data", "thiscloud-herdr-voice", "node_modules", "keep-pkg")} {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatal(err)
		}
	}

	// Pre-existing user files that MUST be preserved on merge
	if err := os.WriteFile(filepath.Join(targetDir, "keys.json"), []byte(`{"global":{"ctrl-k":"palette"}}`), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(targetDir, "shared.json"), []byte(`{"layout":"herdr","agents.sort":"grouped","space.colors":{"sp1":"ansi2"}}`), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(targetDir, "data", "thiscloud-herdr-voice", "node_modules", "keep-pkg", "index.js"), []byte("ok"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(homeDir, ".gentle-shell", "config.json"), []byte(`{"home":"`+filepath.ToSlash(agentDefault)+`","provisioned":{"`+filepath.ToSlash(agentWork)+`":{"at":"2026-12-22T00:00:00Z"}}}`), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(agentWork, "settings.json"), []byte(`{"defaultProvider":"claude-bridge","extensions":["-builtin:codemode"]}`+"\n"), 0o600); err != nil {
		t.Fatal(err)
	}

	payloadFS := fstest.MapFS{
		"payload/package.json":                                           {Data: []byte(`{"name":"thiscloud-mod-herdr","version":"0.10.0"}`)},
		"payload/presets/layouts/thiscloud-herdr.json":                   {Data: []byte(`{"name":"thiscloud-herdr"}`)},
		"payload/presets/themes/gentleman-sexy.json":                     {Data: []byte(`{"name":"gentleman-sexy"}`)},
		"payload/mods/thiscloud-tabs/main.js":                            {Data: []byte(`export default {}`)},
		"payload/mods/thiscloud-sidebar/main.js":                         {Data: []byte(`export default {}`)},
		"payload/mods/thiscloud-gentle-panel/main.js":                    {Data: []byte(`export default {}`)},
		"payload/runtime/herdr-voice-bridge.mjs":                         {Data: []byte(`// voice`)},
		"payload/runtime/herdr-stack-updater.mjs":                        {Data: []byte(`// updater`)},
		"payload/runtime/bootstrap.mjs":                                  {Data: []byte(`// bootstrap`)},
		"payload/runtime/setup-voice.mjs":                                {Data: []byte(`// setup-voice`)},
		"payload/extensions/thiscloud-herdr-tui-sync.js":                 {Data: []byte(`// tui-sync`)},
		"payload/extensions/thiscloud-herdr-mcp.js":                      {Data: []byte(`// mcp`)},
		"payload/extensions/thiscloud-herdr-jobs.js":                     {Data: []byte(`// jobs`)},
		"payload/extensions/thiscloud-herdr-transcribe/runner.mjs":       {Data: []byte(`// transcribe`)},
		"payload/extensions/thiscloud-herdr-voice/voice_server.py":       {Data: []byte(`# voice`)},
	}

	res, err := installModFromFS(payloadFS, "payload", modInstallOptions{
		TargetDir:  targetDir,
		HomeDir:    homeDir,
		SetDefault: true,
		DryRun:     false,
		BuildSHA:   "abc1234",
	})
	if err != nil {
		t.Fatalf("installModFromFS failed: %v", err)
	}
	if res.Version != "0.10.0" {
		t.Fatalf("Version = %q, want 0.10.0", res.Version)
	}
	if _, err := os.Stat(filepath.Join(targetDir, "mods", "thiscloud-gentle-panel", "setup-voice.mjs")); err != nil {
		t.Fatalf("expected setup-voice.mjs to be installed: %v", err)
	}
	if len(res.AgentDirs) != 2 {
		t.Fatalf("expected 2 discovered agent dirs, got %v", res.AgentDirs)
	}

	// Verify default layout set in shared.json while preserving existing keys
	sharedRaw, err := os.ReadFile(filepath.Join(targetDir, "shared.json"))
	if err != nil {
		t.Fatal(err)
	}
	var sharedDoc map[string]any
	if err := json.Unmarshal(sharedRaw, &sharedDoc); err != nil {
		t.Fatal(err)
	}
	if sharedDoc["layout"] != "thiscloud-herdr" {
		t.Fatalf("shared.json layout = %v, want thiscloud-herdr", sharedDoc["layout"])
	}
	if sharedDoc["agents.sort"] != "grouped" {
		t.Fatalf("shared.json lost existing key agents.sort: %v", sharedDoc)
	}

	// Verify keys.json merged F8 binding while preserving user global keys
	keysRaw, err := os.ReadFile(filepath.Join(targetDir, "keys.json"))
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(keysRaw), `"thiscloud-gentle-panel.voice-toggle"`) || !strings.Contains(string(keysRaw), `"ctrl-k"`) {
		t.Fatalf("keys.json merge unexpected: %s", string(keysRaw))
	}

	// Verify voice runtime node_modules preserved
	if _, err := os.Stat(filepath.Join(targetDir, "data", "thiscloud-herdr-voice", "node_modules", "keep-pkg", "index.js")); err != nil {
		t.Fatalf("voice node_modules must be preserved: %v", err)
	}

	// Verify -builtin:mcp opt-out merged in work settings.json
	workSettingsRaw, err := os.ReadFile(filepath.Join(agentWork, "settings.json"))
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(workSettingsRaw), `"-builtin:mcp"`) || !strings.Contains(string(workSettingsRaw), `"-builtin:codemode"`) {
		t.Fatalf("work settings.json merge failed: %s", string(workSettingsRaw))
	}

	// Verify manifest written
	manifestRaw, err := os.ReadFile(filepath.Join(targetDir, ".thiscloud-mod-herdr-manifest.json"))
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(manifestRaw), `"0.10.0"`) {
		t.Fatalf("manifest missing version: %s", string(manifestRaw))
	}
}

func TestHerdrAutoDetectInstallUpgradeSkipInSandbox(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("POSIX shell mock test")
	}

	var installHits int
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/app/latest.json":
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"version":"0.1.21","core_min":"0.1.11","targets":{"linux-x86_64":{"url":"http://127.0.0.1/mock.tar.gz","sha256":"0000"}}}`))
		case "/app/install.sh":
			installHits++
			w.Header().Set("Content-Type", "text/plain")
			_, _ = w.Write([]byte("#!/bin/sh\nmkdir -p \"$HOME/.local/bin\"\ncat > \"$HOME/.local/bin/herdr-app\" <<'EOF'\n#!/bin/sh\necho \"herdr-app 0.1.21\"\nEOF\nchmod +x \"$HOME/.local/bin/herdr-app\"\n"))
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	// Scenario 1: Fresh home, NO Herdr installed -> downloads and runs official installer
	home1 := t.TempDir()
	res1, err := ensureHerdr(herdrEnsureOptions{
		ReleasesBaseURL: srv.URL,
		HomeDir:         home1,
		PathEnv:         filepath.Join(home1, ".local", "bin"),
	})
	if err != nil {
		t.Fatalf("Scenario 1 failed: %v", err)
	}
	if res1.Action != herdrActionInstall || installHits != 1 {
		t.Fatalf("Scenario 1: got action=%q hits=%d, want install & 1", res1.Action, installHits)
	}

	// Scenario 2: Old Herdr 0.1.18 installed -> upgrades to 0.1.21
	home2 := t.TempDir()
	bin2 := filepath.Join(home2, ".local", "bin")
	if err := os.MkdirAll(bin2, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(bin2, "herdr-app"), []byte("#!/bin/sh\necho \"herdr-app 0.1.18\"\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	res2, err := ensureHerdr(herdrEnsureOptions{
		ReleasesBaseURL: srv.URL,
		HomeDir:         home2,
		PathEnv:         bin2,
	})
	if err != nil {
		t.Fatalf("Scenario 2 failed: %v", err)
	}
	if res2.Action != herdrActionUpgrade || installHits != 2 {
		t.Fatalf("Scenario 2: got action=%q hits=%d, want upgrade & 2", res2.Action, installHits)
	}

	// Scenario 3: Already on latest 0.1.21 -> skips download cleanly!
	res3, err := ensureHerdr(herdrEnsureOptions{
		ReleasesBaseURL: srv.URL,
		HomeDir:         home2,
		PathEnv:         bin2,
	})
	if err != nil {
		t.Fatalf("Scenario 3 failed: %v", err)
	}
	if res3.Action != herdrActionUpToDate || installHits != 2 {
		t.Fatalf("Scenario 3: got action=%q hits=%d, want up_to_date & 2", res3.Action, installHits)
	}
}

func TestValidateHerdrBinaryPath(t *testing.T) {
	if _, err := validateHerdrBinaryPath("relative/herdr-app"); err == nil {
		t.Fatal("expected relative path to fail")
	}
	if _, err := validateHerdrBinaryPath("/bin/sh"); err == nil {
		t.Fatal("expected non-herdr binary basename to fail")
	}
	tmp := t.TempDir()
	fakeBin := filepath.Join(tmp, herdrBinaryName())
	if err := os.WriteFile(fakeBin, []byte("#!/bin/sh\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	clean, err := validateHerdrBinaryPath(fakeBin)
	if err != nil || clean != fakeBin {
		t.Fatalf("expected valid herdr binary path, got (%q, %v)", clean, err)
	}
}

func TestRenameFileWithRetryRecoversTransientLock(t *testing.T) {
	attempts := 0
	var sleeps int
	err := renameFileWithRetry(
		"a.tmp",
		"a.json",
		func(_, _ string) error {
			attempts++
			if attempts < 3 {
				return os.ErrPermission
			}
			return nil
		},
		func(_ int) { sleeps++ },
	)
	if err != nil {
		t.Fatalf("expected transient lock recovery, got err: %v", err)
	}
	if attempts != 3 {
		t.Fatalf("expected 3 rename attempts, got %d", attempts)
	}
	if sleeps != 2 {
		t.Fatalf("expected 2 backoff sleeps, got %d", sleeps)
	}
}

func TestIsHeadlessHerdrCheckError(t *testing.T) {
	if !isHeadlessHerdrCheckError("cannot open windows while headless\ncheck failed: foo") {
		t.Fatal("expected headless check error to be detected")
	}
	if isHeadlessHerdrCheckError("ReferenceError: x is not defined") {
		t.Fatal("real JS error must NOT be treated as headless error")
	}
}
