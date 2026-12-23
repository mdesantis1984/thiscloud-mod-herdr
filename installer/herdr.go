package main

import (
	"bytes"
	"context"
	"crypto/tls"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"time"
)

const defaultHerdrReleasesURL = "https://releases.herdr.dev"

const (
	herdrActionInstall  = "install"
	herdrActionUpgrade  = "upgrade"
	herdrActionUpToDate = "up_to_date"
	herdrActionSkip     = "skip"
)

type herdrReleaseTarget struct {
	URL    string `json:"url"`
	SHA256 string `json:"sha256"`
}

type herdrReleaseManifest struct {
	Version string                        `json:"version"`
	CoreMin string                        `json:"core_min"`
	Notes   string                        `json:"notes"`
	Targets map[string]herdrReleaseTarget `json:"targets"`
}

type herdrEnsureOptions struct {
	ReleasesBaseURL string
	HomeDir         string
	PathEnv         string
	SkipHerdr       bool
	ForceHerdr      bool
	DryRun          bool
	Out             io.Writer
}

type herdrEnsureResult struct {
	Action           string
	InstalledBefore  string
	LatestVersion    string
	InstalledAfter   string
	HerdrBinaryPath  string
}

func decideHerdrAction(installedVersion, latestVersion string, skipHerdr, forceHerdr bool) string {
	if skipHerdr {
		return herdrActionSkip
	}
	cleanInstalled := strings.TrimSpace(installedVersion)
	cleanLatest := strings.TrimSpace(latestVersion)
	if cleanInstalled == "" {
		return herdrActionInstall
	}
	if forceHerdr {
		return herdrActionUpgrade
	}
	if cleanLatest != "" && compareSemver(cleanInstalled, cleanLatest) < 0 {
		return herdrActionUpgrade
	}
	return herdrActionUpToDate
}

func validateReleasesBaseURL(raw string) error {
	parsed, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || parsed.Host == "" {
		return fmt.Errorf("invalid Herdr releases URL: %q", raw)
	}
	host := strings.ToLower(parsed.Hostname())
	isLoopback := host == "127.0.0.1" || host == "localhost" || host == "::1"
	if parsed.Scheme == "https" && (host == "releases.herdr.dev" || isLoopback) {
		return nil
	}
	if parsed.Scheme == "http" && isLoopback {
		return nil
	}
	return fmt.Errorf("untrusted Herdr releases URL %q (only https://releases.herdr.dev is permitted)", raw)
}

func newSecureHTTPClient() *http.Client {
	return &http.Client{
		Timeout: 25 * time.Second,
		Transport: &http.Transport{
			TLSClientConfig: &tls.Config{
				MinVersion: tls.VersionTLS12,
			},
		},
	}
}

func fetchHerdrLatestManifest(baseURL string) (*herdrReleaseManifest, error) {
	if err := validateReleasesBaseURL(baseURL); err != nil {
		return nil, err
	}
	manifestURL := strings.TrimRight(baseURL, "/") + "/app/latest.json"
	req, err := http.NewRequestWithContext(context.Background(), http.MethodGet, manifestURL, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "thiscloud-mod-herdr-installer")
	req.Header.Set("Accept", "application/json")

	resp, err := newSecureHTTPClient().Do(req)
	if err != nil {
		return nil, fmt.Errorf("could not query Herdr release manifest (%s): %w", manifestURL, err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("unexpected HTTP %d from %s", resp.StatusCode, manifestURL)
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return nil, err
	}
	var m herdrReleaseManifest
	if err := json.Unmarshal(body, &m); err != nil {
		return nil, fmt.Errorf("invalid latest.json manifest: %w", err)
	}
	if strings.TrimSpace(m.Version) == "" {
		return nil, errors.New("latest.json missing version field")
	}
	return &m, nil
}

func findHerdrBinary(homeDir, pathEnv string) string {
	binName := "herdr-app"
	if runtime.GOOS == "windows" {
		binName = "herdr-app.exe"
	}

	// 1. Search explicit pathEnv first (allows full isolation in tests).
	if pathEnv != "" {
		for _, dir := range filepath.SplitList(pathEnv) {
			if dir == "" {
				continue
			}
			cand := filepath.Join(dir, binName)
			if st, err := os.Stat(cand); err == nil && !st.IsDir() {
				return cand
			}
		}
	}

	// 2. Standard per-OS install locations used by official Herdr installers.
	candidates := []string{}
	if homeDir != "" {
		switch runtime.GOOS {
		case "windows":
			if localApp := os.Getenv("LOCALAPPDATA"); localApp != "" {
				candidates = append(candidates, filepath.Join(localApp, "Programs", "herdr-app", "herdr-app.exe"))
			}
			candidates = append(candidates, filepath.Join(homeDir, "AppData", "Local", "Programs", "herdr-app", "herdr-app.exe"))
		case "darwin":
			candidates = append(candidates,
				filepath.Join(homeDir, "Applications", "Herdr.app", "Contents", "MacOS", "herdr-app"),
				"/Applications/Herdr.app/Contents/MacOS/herdr-app",
				filepath.Join(homeDir, ".local", "bin", "herdr-app"),
				"/opt/homebrew/bin/herdr-app",
			)
		default:
			candidates = append(candidates,
				filepath.Join(homeDir, ".local", "bin", "herdr-app"),
				filepath.Join(homeDir, ".local", "share", "herdr-app", "herdr-app"),
			)
		}
	}
	for _, cand := range candidates {
		if st, err := os.Stat(cand); err == nil && !st.IsDir() {
			return cand
		}
	}

	// 3. Only fall back to system PATH when caller didn't override pathEnv.
	if pathEnv == "" {
		if found, err := exec.LookPath(binName); err == nil {
			return found
		}
	}
	return ""
}

func herdrBinaryName() string {
	if runtime.GOOS == "windows" {
		return "herdr-app.exe"
	}
	return "herdr-app"
}

func validateHerdrBinaryPath(binPath string) (string, error) {
	clean := filepath.Clean(strings.TrimSpace(binPath))
	if clean == "" || !filepath.IsAbs(clean) {
		return "", fmt.Errorf("invalid herdr binary path: must be absolute")
	}
	if filepath.Base(clean) != herdrBinaryName() {
		return "", fmt.Errorf("unexpected herdr binary name: %s", filepath.Base(clean))
	}
	st, err := os.Stat(clean)
	if err != nil || st.IsDir() {
		return "", fmt.Errorf("herdr binary not accessible: %s", clean)
	}
	return clean, nil
}

func newHerdrCommand(ctx context.Context, binPath string, extraEnv []string, args ...string) (*exec.Cmd, error) {
	cleanBin, err := validateHerdrBinaryPath(binPath)
	if err != nil {
		return nil, err
	}
	var cmd *exec.Cmd
	if runtime.GOOS == "windows" {
		cmd = exec.CommandContext(ctx, "herdr-app.exe", args...)
	} else {
		cmd = exec.CommandContext(ctx, "herdr-app", args...)
	}
	cmd.Path = cleanBin
	cmd.Err = nil
	if len(extraEnv) > 0 {
		cmd.Env = extraEnv
	}
	return cmd, nil
}

func probeInstalledHerdr(homeDir, pathEnv string) (binPath string, version string) {
	binPath = findHerdrBinary(homeDir, pathEnv)
	if binPath == "" {
		return "", ""
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	cmd, err := newHerdrCommand(ctx, binPath, nil, "--version")
	if err != nil {
		return binPath, ""
	}
	out, err := cmd.CombinedOutput()
	if err != nil {
		return binPath, ""
	}
	return binPath, parseHerdrVersion(string(out))
}

func runOfficialHerdrInstaller(baseURL, homeDir, pathEnv string, out io.Writer) error {
	if err := validateReleasesBaseURL(baseURL); err != nil {
		return err
	}
	scriptSuffix := "/app/install.sh"
	scriptName := "herdr-install.sh"
	if runtime.GOOS == "windows" {
		scriptSuffix = "/app/install.ps1"
		scriptName = "herdr-install.ps1"
	}
	scriptURL := strings.TrimRight(baseURL, "/") + scriptSuffix

	req, err := http.NewRequestWithContext(context.Background(), http.MethodGet, scriptURL, nil)
	if err != nil {
		return err
	}
	req.Header.Set("User-Agent", "thiscloud-mod-herdr-installer")
	resp, err := newSecureHTTPClient().Do(req)
	if err != nil {
		return fmt.Errorf("could not download official Herdr installer (%s): %w", scriptURL, err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("official Herdr installer returned HTTP %d", resp.StatusCode)
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return err
	}
	if len(bytes.TrimSpace(body)) == 0 {
		return errors.New("downloaded official Herdr installer script is empty")
	}

	tmpDir, err := os.MkdirTemp("", "thiscloud-herdr-install-*")
	if err != nil {
		return err
	}
	defer os.RemoveAll(tmpDir)
	_ = os.Chmod(tmpDir, 0o700)

	scriptPath := filepath.Join(tmpDir, scriptName)
	if err := os.WriteFile(scriptPath, body, 0o700); err != nil {
		return err
	}

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Minute)
	defer cancel()

	var cmd *exec.Cmd
	if runtime.GOOS == "windows" {
		cmd = exec.CommandContext(ctx, "powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", scriptPath)
	} else {
		cmd = exec.CommandContext(ctx, "/bin/sh", scriptPath)
	}

	env := os.Environ()
	if homeDir != "" {
		env = setEnvVar(env, "HOME", homeDir)
	}
	if pathEnv != "" {
		// Preserve core system utilities for the installer script while preferring pathEnv.
		sysPath := os.Getenv("PATH")
		mergedPath := pathEnv
		if sysPath != "" && !strings.Contains(pathEnv, sysPath) {
			mergedPath = pathEnv + string(os.PathListSeparator) + sysPath
		}
		env = setEnvVar(env, "PATH", mergedPath)
	}
	env = setEnvVar(env, "HERDR_RELEASES_URL", strings.TrimRight(baseURL, "/"))
	cmd.Env = env
	if out != nil {
		cmd.Stdout = out
		cmd.Stderr = out
	}
	return cmd.Run()
}

func setEnvVar(env []string, key, val string) []string {
	prefix := key + "="
	out := make([]string, 0, len(env)+1)
	replaced := false
	for _, entry := range env {
		if strings.HasPrefix(entry, prefix) {
			if !replaced {
				out = append(out, prefix+val)
				replaced = true
			}
			continue
		}
		out = append(out, entry)
	}
	if !replaced {
		out = append(out, prefix+val)
	}
	return out
}

func ensureHerdr(opts herdrEnsureOptions) (herdrEnsureResult, error) {
	baseURL := strings.TrimSpace(opts.ReleasesBaseURL)
	if baseURL == "" {
		baseURL = defaultHerdrReleasesURL
	}
	homeDir := opts.HomeDir
	if homeDir == "" {
		homeDir, _ = os.UserHomeDir()
	}

	binPath, installedVer := probeInstalledHerdr(homeDir, opts.PathEnv)
	res := herdrEnsureResult{
		InstalledBefore: installedVer,
		HerdrBinaryPath: binPath,
	}

	if opts.SkipHerdr {
		res.Action = herdrActionSkip
		res.InstalledAfter = installedVer
		return res, nil
	}

	manifest, err := fetchHerdrLatestManifest(baseURL)
	if err != nil {
		// If Herdr is already installed and offline, allow proceeding with mod install cleanly.
		if installedVer != "" {
			res.Action = herdrActionUpToDate
			res.InstalledAfter = installedVer
			return res, nil
		}
		return res, err
	}
	res.LatestVersion = manifest.Version
	res.Action = decideHerdrAction(installedVer, manifest.Version, opts.SkipHerdr, opts.ForceHerdr)

	if res.Action == herdrActionUpToDate || opts.DryRun {
		res.InstalledAfter = installedVer
		return res, nil
	}

	if err := runOfficialHerdrInstaller(baseURL, homeDir, opts.PathEnv, opts.Out); err != nil {
		return res, err
	}
	afterBin, afterVer := probeInstalledHerdr(homeDir, opts.PathEnv)
	if afterBin != "" {
		res.HerdrBinaryPath = afterBin
	}
	if afterVer != "" {
		res.InstalledAfter = afterVer
	} else {
		res.InstalledAfter = manifest.Version
	}
	return res, nil
}
