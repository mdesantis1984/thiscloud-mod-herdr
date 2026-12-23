package main

import (
	"context"
	"flag"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"time"
)

type stringSliceFlag []string

func (s *stringSliceFlag) String() string { return strings.Join(*s, ",") }
func (s *stringSliceFlag) Set(v string) error {
	clean := strings.TrimSpace(v)
	if clean != "" {
		*s = append(*s, clean)
	}
	return nil
}

func main() {
	var (
		targetDir       string
		releasesURL     string
		skipHerdr       bool
		forceHerdr      bool
		noDefault       bool
		dryRun          bool
		showVersion     bool
		agentDirsFlag   stringSliceFlag
	)

	flag.StringVar(&targetDir, "target", "", "Directorio destino de Herdr (por defecto $HERDR_APP_HOME o ~/.config/herdr-app)")
	flag.Var(&agentDirsFlag, "agent-dir", "Carpeta de agente Pi / Gentle Shell (repetible; sin indicar se autodetectan todas)")
	flag.StringVar(&releasesURL, "herdr-releases-url", os.Getenv("HERDR_RELEASES_URL"), "URL base de releases de Herdr (por defecto https://releases.herdr.dev)")
	flag.BoolVar(&skipHerdr, "skip-herdr", false, "Omitir la verificación e instalación de Herdr Desktop")
	flag.BoolVar(&forceHerdr, "force-herdr", false, "Forzar la reinstalación de Herdr Desktop aunque ya esté al día")
	flag.BoolVar(&noDefault, "no-default", false, "Instalar el mod sin activar el layout thiscloud-herdr por defecto")
	flag.BoolVar(&dryRun, "dry-run", false, "Simular el plan completo sin escribir cambios en disco")
	flag.BoolVar(&showVersion, "version", false, "Mostrar versión del instalador")
	flag.Parse()

	if showVersion {
		commitSuffix := ""
		if buildCommit != "" {
			commitSuffix = " (" + buildCommit + ")"
		}
		fmt.Printf("thiscloud-mod-herdr-installer %s%s [%s/%s]\n", buildVersion, commitSuffix, runtime.GOOS, runtime.GOARCH)
		return
	}

	fmt.Printf("Thiscloud Mod Herdr — Instalador oficial (%s/%s)\n", runtime.GOOS, runtime.GOARCH)
	if dryRun {
		fmt.Println("Modo simulación (--dry-run): no se realizarán cambios en disco.")
	}

	homeDir, err := os.UserHomeDir()
	if err != nil {
		fmt.Fprintf(os.Stderr, "Error: no se pudo resolver el directorio home: %v\n", err)
		os.Exit(1)
	}

	// Step 1: Detect, install, or upgrade Herdr Desktop via official Apache-2.0 release channel.
	herdrRes, err := ensureHerdr(herdrEnsureOptions{
		ReleasesBaseURL: releasesURL,
		HomeDir:         homeDir,
		SkipHerdr:       skipHerdr,
		ForceHerdr:      forceHerdr,
		DryRun:          dryRun,
		Out:             os.Stdout,
	})
	if err != nil {
		fmt.Fprintf(os.Stderr, "Error al gestionar Herdr Desktop: %v\n", err)
		os.Exit(1)
	}

	switch herdrRes.Action {
	case herdrActionSkip:
		fmt.Println("[1/3] Herdr Desktop: omitido (--skip-herdr).")
	case herdrActionUpToDate:
		if herdrRes.LatestVersion != "" {
			fmt.Printf("[1/3] Herdr Desktop %s ya está en la última versión (%s).\n", herdrRes.InstalledBefore, herdrRes.LatestVersion)
		} else {
			fmt.Printf("[1/3] Herdr Desktop %s detectado (sin acceso a red; se continúa con el mod).\n", herdrRes.InstalledBefore)
		}
	case herdrActionInstall:
		fmt.Printf("[1/3] Herdr Desktop no estaba instalado -> instalado %s desde el canal oficial (releases.herdr.dev).\n", herdrRes.LatestVersion)
	case herdrActionUpgrade:
		fmt.Printf("[1/3] Herdr Desktop actualizado de %s -> %s desde el canal oficial.\n", herdrRes.InstalledBefore, herdrRes.LatestVersion)
	}

	// Step 2: Extract and deploy Thiscloud Mod Herdr + multi-home Pi extensions + default layout.
	customTarget := strings.TrimSpace(targetDir) != ""
	resolvedTarget := targetDir
	if !customTarget {
		resolvedTarget = defaultHerdrTargetDir(homeDir)
	}
	modRes, err := installModFromFS(embeddedPayloadFS, "payload", modInstallOptions{
		TargetDir:         resolvedTarget,
		HomeDir:           homeDir,
		ExplicitAgentDirs: agentDirsFlag,
		CustomTarget:      customTarget,
		SetDefault:        !noDefault,
		DryRun:            dryRun,
		BuildSHA:          buildCommit,
		Out:               os.Stdout,
	})
	if err != nil {
		fmt.Fprintf(os.Stderr, "Error al instalar Thiscloud Mod Herdr: %v\n", err)
		os.Exit(1)
	}
	fmt.Printf("[2/3] Thiscloud Mod Herdr v%s instalado en %s (homes de agente: %d).\n", modRes.Version, modRes.TargetDir, len(modRes.AgentDirs))
	if modRes.SetDefault {
		fmt.Println("      Layout por defecto configurado: thiscloud-herdr (shared.json + keys.json F8).")
	}

	// Step 3: Validate installed mods and switch live window if Herdr is already running.
	if !dryRun && herdrRes.HerdrBinaryPath != "" {
		verifyAndActivateInHerdr(herdrRes.HerdrBinaryPath, modRes.TargetDir, modRes.SetDefault)
	} else {
		fmt.Println("[3/3] Listo. Abrí Herdr Desktop para usar Thiscloud Mod Herdr.")
	}
}

func isHeadlessHerdrCheckError(out string) bool {
	lower := strings.ToLower(out)
	return strings.Contains(lower, "cannot open windows while headless") ||
		strings.Contains(lower, "failed to open display") ||
		strings.Contains(lower, "no wayland display") ||
		strings.Contains(lower, "cannot open display")
}

func verifyAndActivateInHerdr(herdrBin, targetDir string, setDefault bool) {
	baseEnv := setEnvVar(os.Environ(), "HERDR_APP_HOME", targetDir)
	checkOK := true
	headlessDetected := false
	for _, mod := range modDirs {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		cmd, err := newHerdrCommand(ctx, herdrBin, baseEnv, "check", filepath.Join(targetDir, "mods", mod))
		if err != nil {
			cancel()
			checkOK = false
			fmt.Fprintf(os.Stderr, "      Advertencia: binario herdr-app inválido: %v\n", err)
			continue
		}
		out, err := cmd.CombinedOutput()
		cancel()
		if err != nil {
			outText := strings.TrimSpace(string(out))
			if isHeadlessHerdrCheckError(outText) {
				headlessDetected = true
				checkOK = false
				break
			}
			checkOK = false
			fmt.Fprintf(os.Stderr, "      Advertencia: herdr-app check %s devolvió error: %s\n", mod, outText)
		}
	}
	if checkOK {
		fmt.Println("[3/3] Verificación `herdr-app check` OK en los 3 mods.")
	} else if headlessDetected {
		fmt.Println("[3/3] Archivos de los 3 mods desplegados OK (`herdr-app check` omitido: sesión headless sin ventana gráfica).")
	}

	if setDefault {
		ctx, cancel := context.WithTimeout(context.Background(), 4*time.Second)
		statusCmd, err := newHerdrCommand(ctx, herdrBin, baseEnv, "status")
		if err == nil && statusCmd.Run() == nil {
			if switchCmd, swErr := newHerdrCommand(ctx, herdrBin, baseEnv, "do", "layout.switch", "--name", defaultLayoutName); swErr == nil {
				_ = switchCmd.Run()
			}
		}
		cancel()
	}
}
