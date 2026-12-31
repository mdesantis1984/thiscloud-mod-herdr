package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"sort"
	"strings"
	"time"
)

const (
	manifestFileName     = ".thiscloud-mod-herdr-manifest.json"
	defaultLayoutName    = "thiscloud-herdr"
	herdrLayoutKeyScope  = "layout:thiscloud-herdr"
	herdrVoiceKey        = "f8"
	herdrVoiceAction     = "thiscloud-gentle-panel.voice-toggle"
	piBuiltinMCPOptOut   = "-builtin:mcp"
)

var (
	modDirs         = []string{"thiscloud-tabs", "thiscloud-sidebar", "thiscloud-gentle-panel"}
	piExtensionFiles = []string{"thiscloud-herdr-tui-sync.js", "thiscloud-herdr-mcp.js", "thiscloud-herdr-jobs.js"}
	piExtensionDirs  = []string{"thiscloud-herdr-transcribe"}
)

type modInstallOptions struct {
	TargetDir         string
	HomeDir           string
	ExplicitAgentDirs []string
	CustomTarget      bool
	SetDefault        bool
	DryRun            bool
	BuildSHA          string
	Out               io.Writer
}

type modInstallResult struct {
	Version    string
	Commit     string
	TargetDir  string
	AgentDirs  []string
	SetDefault bool
}

type modManifest struct {
	Name                   string   `json:"name"`
	Version                string   `json:"version"`
	Commit                 string   `json:"commit,omitempty"`
	InstalledAt            string   `json:"installedAt"`
	InstalledBy            string   `json:"installedBy"`
	Target                 string   `json:"target"`
	Layouts                []string `json:"layouts"`
	Themes                 []string `json:"themes"`
	Mods                   []string `json:"mods"`
	AgentDirs              []string `json:"agentDirs"`
	PiExtensions           []string `json:"piExtensions"`
	ManagedVoiceKeybinding bool     `json:"managedVoiceKeybinding"`
}

func defaultHerdrTargetDir(homeDir string) string {
	if explicit := strings.TrimSpace(os.Getenv("HERDR_APP_HOME")); explicit != "" {
		return filepath.Clean(explicit)
	}
	return filepath.Join(homeDir, ".config", "herdr-app")
}

var windowsLockBackoffMs = []int{40, 120, 250, 500, 1000}

func renameFileWithRetry(src, dest string, renameFn func(string, string) error, sleepMs func(int)) error {
	if renameFn == nil {
		renameFn = os.Rename
	}
	if sleepMs == nil {
		sleepMs = func(ms int) { time.Sleep(time.Duration(ms) * time.Millisecond) }
	}
	var lastErr error
	for attempt := 0; attempt <= len(windowsLockBackoffMs); attempt++ {
		err := renameFn(src, dest)
		if err == nil {
			return nil
		}
		lastErr = err
		if attempt == len(windowsLockBackoffMs) {
			break
		}
		sleepMs(windowsLockBackoffMs[attempt])
	}
	return lastErr
}

func removeAllWithRetry(target string) error {
	var lastErr error
	for attempt := 0; attempt <= len(windowsLockBackoffMs); attempt++ {
		err := os.RemoveAll(target)
		if err == nil {
			return nil
		}
		lastErr = err
		if attempt == len(windowsLockBackoffMs) {
			break
		}
		time.Sleep(time.Duration(windowsLockBackoffMs[attempt]) * time.Millisecond)
	}
	return lastErr
}

func writeFileAtomic(dest string, data []byte, perm os.FileMode) error {
	if err := os.MkdirAll(filepath.Dir(dest), 0o755); err != nil {
		return err
	}
	tmp, err := os.CreateTemp(filepath.Dir(dest), ".thiscloud-tmp-*")
	if err != nil {
		return err
	}
	tmpPath := tmp.Name()
	cleanup := true
	defer func() {
		if cleanup {
			_ = os.Remove(tmpPath)
		}
	}()
	if _, err := tmp.Write(data); err != nil {
		_ = tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	_ = os.Chmod(tmpPath, perm)
	if err := renameFileWithRetry(tmpPath, dest, os.Rename, nil); err != nil {
		return err
	}
	cleanup = false
	return nil
}

func safeJoinUnder(baseDir, relPath string) (string, error) {
	cleanBase := filepath.Clean(baseDir)
	full := filepath.Clean(filepath.Join(cleanBase, filepath.FromSlash(relPath)))
	rel, err := filepath.Rel(cleanBase, full)
	if err != nil || rel == ".." || strings.HasPrefix(rel, ".."+string(os.PathSeparator)) {
		return "", fmt.Errorf("unsafe target path %q outside %q", relPath, cleanBase)
	}
	return full, nil
}

func copyEmbeddedFile(srcFS fs.FS, srcPath, destPath string, dryRun bool) error {
	data, err := fs.ReadFile(srcFS, srcPath)
	if err != nil {
		return err
	}
	if dryRun {
		return nil
	}
	return writeFileAtomic(destPath, data, 0o644)
}

func copyEmbeddedTree(srcFS fs.FS, srcRoot, destRoot string, preserveNodeModules, dryRun bool) error {
	if !dryRun {
		if preserveNodeModules {
			if err := os.MkdirAll(destRoot, 0o755); err != nil {
				return err
			}
			entries, err := os.ReadDir(destRoot)
			if err == nil {
				for _, entry := range entries {
					if entry.Name() == "node_modules" {
						continue
					}
					_ = removeAllWithRetry(filepath.Join(destRoot, entry.Name()))
				}
			}
		} else {
			_ = removeAllWithRetry(destRoot)
			if err := os.MkdirAll(destRoot, 0o755); err != nil {
				return err
			}
		}
	}

	return fs.WalkDir(srcFS, srcRoot, func(p string, d fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		base := path.Base(p)
		if base == "gpui-kit.d.ts" || base == "jsconfig.json" || base == "attachments" || base == "__pycache__" || base == "node_modules" {
			if d.IsDir() {
				return fs.SkipDir
			}
			return nil
		}
		if strings.HasSuffix(base, ".pyc") {
			return nil
		}
		rel := strings.TrimPrefix(p, srcRoot)
		rel = strings.TrimPrefix(rel, "/")
		if rel == "" {
			return nil
		}
		destPath, err := safeJoinUnder(destRoot, rel)
		if err != nil {
			return err
		}
		if d.IsDir() {
			if dryRun {
				return nil
			}
			return os.MkdirAll(destPath, 0o755)
		}
		return copyEmbeddedFile(srcFS, p, destPath, dryRun)
	})
}

func mergeHerdrKeysJSON(existing []byte) ([]byte, bool, error) {
	doc := map[string]any{}
	if len(strings.TrimSpace(string(existing))) > 0 {
		if err := json.Unmarshal(existing, &doc); err != nil {
			return nil, false, fmt.Errorf("keys.json must be a JSON object: %w", err)
		}
	}
	section, ok := doc[herdrLayoutKeyScope].(map[string]any)
	if !ok {
		section = map[string]any{}
	}
	if cur, _ := section[herdrVoiceKey].(string); cur == herdrVoiceAction {
		return existing, false, nil
	}
	section[herdrVoiceKey] = herdrVoiceAction
	doc[herdrLayoutKeyScope] = section
	out, err := json.MarshalIndent(doc, "", "  ")
	if err != nil {
		return nil, false, err
	}
	return append(out, '\n'), true, nil
}

func mergeHerdrDefaultLayoutSharedJSON(existing []byte) ([]byte, bool, error) {
	doc := map[string]any{}
	if len(strings.TrimSpace(string(existing))) > 0 {
		if err := json.Unmarshal(existing, &doc); err != nil {
			// Preserve untouched if malformed; never corrupt user shared.json.
			return existing, false, nil
		}
	}
	if cur, _ := doc["layout"].(string); cur == defaultLayoutName {
		return existing, false, nil
	}
	doc["layout"] = defaultLayoutName
	out, err := json.Marshal(doc)
	if err != nil {
		return nil, false, err
	}
	return out, true, nil
}

func mergePiBuiltinMCPOptOut(existing []byte) ([]byte, bool) {
	if len(strings.TrimSpace(string(existing))) == 0 {
		return existing, false
	}
	var doc map[string]any
	if err := json.Unmarshal(existing, &doc); err != nil {
		return existing, false
	}
	var extensions []any
	if rawExt, has := doc["extensions"]; has {
		arr, ok := rawExt.([]any)
		if !ok {
			return existing, false
		}
		extensions = arr
	}
	for _, entry := range extensions {
		s, ok := entry.(string)
		if !ok {
			continue
		}
		trimmed := strings.TrimLeft(s, "+!-")
		if trimmed == "builtin:mcp" {
			return existing, false
		}
	}
	doc["extensions"] = append(extensions, piBuiltinMCPOptOut)
	out, err := json.MarshalIndent(doc, "", "  ")
	if err != nil {
		return existing, false
	}
	return append(out, '\n'), true
}

func isExistingDir(p string) bool {
	st, err := os.Stat(p)
	return err == nil && st.IsDir()
}

func expandHomePath(raw, homeDir string) string {
	clean := strings.TrimSpace(raw)
	if clean == "" {
		return ""
	}
	if clean == "~" {
		return filepath.Clean(homeDir)
	}
	if strings.HasPrefix(clean, "~/") || strings.HasPrefix(clean, `~\`) {
		return filepath.Clean(filepath.Join(homeDir, clean[2:]))
	}
	if filepath.IsAbs(clean) {
		return filepath.Clean(clean)
	}
	return ""
}

func discoverAgentDirs(homeDir, targetDir string) []string {
	dirs := []string{}
	seen := map[string]bool{}
	push := func(candidate string, requireExisting bool) {
		resolved := expandHomePath(candidate, homeDir)
		if resolved == "" || seen[resolved] {
			return
		}
		if requireExisting && !isExistingDir(resolved) {
			return
		}
		seen[resolved] = true
		dirs = append(dirs, resolved)
	}

	if envDir := strings.TrimSpace(os.Getenv("PI_CODING_AGENT_DIR")); envDir != "" {
		if resolved := expandHomePath(envDir, homeDir); resolved != "" && !seen[resolved] {
			seen[resolved] = true
			dirs = append(dirs, resolved)
		}
	}

	defaultAgent := filepath.Join(homeDir, ".gentle-shell", "agent")
	if isExistingDir(defaultAgent) {
		push(defaultAgent, false)
	}
	vanillaPi := filepath.Join(homeDir, ".pi", "agent")
	if isExistingDir(vanillaPi) {
		push(vanillaPi, false)
	}

	// Read ~/.gentle-shell/config.json multi-home registry when present.
	if raw, err := os.ReadFile(filepath.Join(homeDir, ".gentle-shell", "config.json")); err == nil {
		var cfg map[string]any
		if json.Unmarshal(raw, &cfg) == nil {
			if h, ok := cfg["home"].(string); ok {
				push(h, true)
			}
			if prov, ok := cfg["provisioned"].(map[string]any); ok {
				keys := make([]string, 0, len(prov))
				for k := range prov {
					keys = append(keys, k)
				}
				sort.Strings(keys)
				for _, k := range keys {
					push(k, true)
				}
			}
		}
	}

	// Read gentle-shell-roots.json override in targetDir if present.
	if targetDir != "" {
		if raw, err := os.ReadFile(filepath.Join(targetDir, "gentle-shell-roots.json")); err == nil {
			var obj map[string]any
			if json.Unmarshal(raw, &obj) == nil {
				if roots, ok := obj["roots"].([]any); ok {
					for _, r := range roots {
						if s, ok := r.(string); ok {
							push(s, true)
						}
					}
				}
			}
		}
	}

	if len(dirs) == 0 {
		push(defaultAgent, false)
	}
	return dirs
}

func readPayloadPackageVersion(srcFS fs.FS, root string) string {
	raw, err := fs.ReadFile(srcFS, path.Join(root, "package.json"))
	if err != nil {
		return buildVersion
	}
	var pkg struct {
		Version string `json:"version"`
	}
	if json.Unmarshal(raw, &pkg) == nil && strings.TrimSpace(pkg.Version) != "" {
		return strings.TrimSpace(pkg.Version)
	}
	return buildVersion
}

func listJSONFiles(srcFS fs.FS, dir string) ([]string, error) {
	entries, err := fs.ReadDir(srcFS, dir)
	if err != nil {
		return nil, err
	}
	out := []string{}
	for _, e := range entries {
		if !e.IsDir() && strings.HasSuffix(e.Name(), ".json") {
			out = append(out, e.Name())
		}
	}
	sort.Strings(out)
	return out, nil
}

func installModFromFS(srcFS fs.FS, root string, opts modInstallOptions) (modInstallResult, error) {
	homeDir := opts.HomeDir
	if homeDir == "" {
		var err error
		homeDir, err = os.UserHomeDir()
		if err != nil {
			return modInstallResult{}, err
		}
	}
	targetDir := strings.TrimSpace(opts.TargetDir)
	if targetDir == "" {
		targetDir = defaultHerdrTargetDir(homeDir)
	}
	targetDir = filepath.Clean(targetDir)

	// Verify embedded payload has real files (not just .gitkeep).
	if _, err := fs.Stat(srcFS, path.Join(root, "presets", "layouts", "thiscloud-herdr.json")); err != nil {
		return modInstallResult{}, errors.New("embedded mod payload missing; build with `npm run build:release`")
	}

	version := readPayloadPackageVersion(srcFS, root)
	commit := opts.BuildSHA
	if commit == "" {
		commit = buildCommit
	}

	agentDirs := append([]string{}, opts.ExplicitAgentDirs...)
	if len(agentDirs) == 0 && !opts.CustomTarget {
		agentDirs = discoverAgentDirs(homeDir, targetDir)
	}
	logStep := func(format string, args ...any) {
		if opts.Out != nil {
			_, _ = fmt.Fprintf(opts.Out, format+"\n", args...)
		}
	}
	logStep("  installer: version=%s commit=%s target=%s customTarget=%v agentDirs=%d", version, commit, targetDir, opts.CustomTarget, len(agentDirs))
	for _, ad := range agentDirs {
		logStep("  installer: agentDir=%s", ad)
	}

	// 1. Install layouts
	layouts, err := listJSONFiles(srcFS, path.Join(root, "presets", "layouts"))
	if err != nil {
		return modInstallResult{}, err
	}
	for _, name := range layouts {
		if err := copyEmbeddedFile(srcFS, path.Join(root, "presets", "layouts", name), filepath.Join(targetDir, "layouts", name), opts.DryRun); err != nil {
			return modInstallResult{}, err
		}
	}

	// 2. Install themes
	themes, err := listJSONFiles(srcFS, path.Join(root, "presets", "themes"))
	if err != nil {
		return modInstallResult{}, err
	}
	for _, name := range themes {
		if err := copyEmbeddedFile(srcFS, path.Join(root, "presets", "themes", name), filepath.Join(targetDir, "themes", name), opts.DryRun); err != nil {
			return modInstallResult{}, err
		}
	}

	// 3. Install mods
	for _, mod := range modDirs {
		if err := copyEmbeddedTree(srcFS, path.Join(root, "mods", mod), filepath.Join(targetDir, "mods", mod), false, opts.DryRun); err != nil {
			return modInstallResult{}, err
		}
	}

	// 4. Copy helper scripts into thiscloud-gentle-panel (exact parity with tools/install.mjs)
	helperScripts := []struct {
		src  string
		dest string
	}{
		{"runtime/herdr-voice-bridge.mjs", "herdr-voice-bridge.mjs"},
		{"runtime/herdr-stack-updater.mjs", "herdr-stack-updater.mjs"},
		{"runtime/bootstrap.mjs", "herdr-bootstrap.mjs"},
		{"runtime/setup-voice.mjs", "setup-voice.mjs"},
	}
	for _, h := range helperScripts {
		p := path.Join(root, h.src)
		if _, err := fs.Stat(srcFS, p); err == nil {
			if err := copyEmbeddedFile(srcFS, p, filepath.Join(targetDir, "mods", "thiscloud-gentle-panel", h.dest), opts.DryRun); err != nil {
				return modInstallResult{}, err
			}
		}
	}

	// 5. Copy transcriber + voice runtime (preserving voice node_modules)
	if _, err := fs.Stat(srcFS, path.Join(root, "extensions", "thiscloud-herdr-transcribe")); err == nil {
		if err := copyEmbeddedTree(srcFS, path.Join(root, "extensions", "thiscloud-herdr-transcribe"), filepath.Join(targetDir, "mods", "thiscloud-gentle-panel", "transcribe"), false, opts.DryRun); err != nil {
			return modInstallResult{}, err
		}
	}
	if _, err := fs.Stat(srcFS, path.Join(root, "extensions", "thiscloud-herdr-voice")); err == nil {
		if err := copyEmbeddedTree(srcFS, path.Join(root, "extensions", "thiscloud-herdr-voice"), filepath.Join(targetDir, "data", "thiscloud-herdr-voice"), true, opts.DryRun); err != nil {
			return modInstallResult{}, err
		}
	}
	if _, err := fs.Stat(srcFS, path.Join(root, "extensions", "thiscloud-tinyasr")); err == nil {
		if err := copyEmbeddedTree(srcFS, path.Join(root, "extensions", "thiscloud-tinyasr"), filepath.Join(targetDir, "data", "thiscloud-tinyasr"), false, opts.DryRun); err != nil {
			return modInstallResult{}, err
		}
	}

	// 6. Merge keys.json (F8 voice shortcut)
	if !opts.DryRun {
		keysPath := filepath.Join(targetDir, "keys.json")
		existingKeys, _ := os.ReadFile(keysPath)
		mergedKeys, changed, err := mergeHerdrKeysJSON(existingKeys)
		if err != nil {
			return modInstallResult{}, err
		}
		if changed || len(existingKeys) == 0 {
			if err := writeFileAtomic(keysPath, mergedKeys, 0o644); err != nil {
				return modInstallResult{}, err
			}
		}
	}

	// 7. Set `thiscloud-herdr` as default layout in shared.json (preserving all existing keys)
	if opts.SetDefault && !opts.DryRun {
		sharedPath := filepath.Join(targetDir, "shared.json")
		existingShared, _ := os.ReadFile(sharedPath)
		mergedShared, changed, err := mergeHerdrDefaultLayoutSharedJSON(existingShared)
		if err != nil {
			return modInstallResult{}, err
		}
		if changed || len(existingShared) == 0 {
			if err := writeFileAtomic(sharedPath, mergedShared, 0o644); err != nil {
				return modInstallResult{}, err
			}
		}
	}

	// 8. Install multi-home Pi / Gentle Shell extensions & opt-out builtin:mcp
	for _, agentDir := range agentDirs {
		extRoot := filepath.Join(agentDir, "extensions")
		for _, extFile := range piExtensionFiles {
			src := path.Join(root, "extensions", extFile)
			if _, err := fs.Stat(srcFS, src); err == nil {
				if err := copyEmbeddedFile(srcFS, src, filepath.Join(extRoot, extFile), opts.DryRun); err != nil {
					return modInstallResult{}, err
				}
			}
		}
		for _, extDir := range piExtensionDirs {
			src := path.Join(root, "extensions", extDir)
			if _, err := fs.Stat(srcFS, src); err == nil {
				if err := copyEmbeddedTree(srcFS, src, filepath.Join(extRoot, extDir), false, opts.DryRun); err != nil {
					return modInstallResult{}, err
				}
			}
		}
		if !opts.DryRun {
			settingsPath := filepath.Join(agentDir, "settings.json")
			if raw, err := os.ReadFile(settingsPath); err == nil {
				if updated, changed := mergePiBuiltinMCPOptOut(raw); changed {
					_ = writeFileAtomic(settingsPath, updated, 0o600)
				}
			}
		}
	}

	// 9. Write installation manifest
	if !opts.DryRun {
		m := modManifest{
			Name:                   "thiscloud-mod-herdr",
			Version:                version,
			Commit:                 commit,
			InstalledAt:            time.Now().UTC().Format(time.RFC3339),
			InstalledBy:            "thiscloud-mod-herdr-installer",
			Target:                 targetDir,
			Layouts:                layouts,
			Themes:                 themes,
			Mods:                   modDirs,
			AgentDirs:              agentDirs,
			PiExtensions:           piExtensionFiles,
			ManagedVoiceKeybinding: true,
		}
		data, err := json.MarshalIndent(m, "", "  ")
		if err != nil {
			return modInstallResult{}, err
		}
		if err := writeFileAtomic(filepath.Join(targetDir, manifestFileName), append(data, '\n'), 0o644); err != nil {
			return modInstallResult{}, err
		}
		logStep("  installer: layouts=%d themes=%d mods=%d extensions=%d manifest=ok", len(layouts), len(themes), len(modDirs), len(agentDirs))
	}

	return modInstallResult{
		Version:    version,
		Commit:     commit,
		TargetDir:  targetDir,
		AgentDirs:  agentDirs,
		SetDefault: opts.SetDefault,
	}, nil
}
