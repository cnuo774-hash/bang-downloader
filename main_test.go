package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"

	"github.com/cnuo774-hash/bang-downloader/internal/config"
)

func TestParseCLIArgsAcceptsOutputAfterSource(t *testing.T) {
	opts, err := parseCLIArgs([]string{"magnet:?xt=urn:btih:0123456789abcdef", "-o", "./downloads"})
	if err != nil {
		t.Fatal(err)
	}
	if opts.source == "" || opts.output != "./downloads" {
		t.Fatalf("unexpected options: %#v", opts)
	}
}

func TestCLIRejectsMissingOutput(t *testing.T) {
	for _, args := range [][]string{{"-o"}, {"--output", ""}, {"-o", "--ui"}, {"--output="}} {
		if _, err := parseCLIArgs(args); err == nil {
			t.Fatalf("accepted missing output: %v", args)
		}
	}
}

func TestSetOutputFailurePreservesConfiguration(t *testing.T) {
	path := filepath.Join(t.TempDir(), "config.json")
	cfg, err := config.Load(path)
	if err != nil {
		t.Fatal(err)
	}
	before := cfg.Output
	if err := os.Mkdir(path, 0o700); err != nil {
		t.Fatal(err)
	}
	app := NewApp(nil, cfg)
	if err := app.SetOutput(t.TempDir()); err == nil {
		t.Fatal("expected persistence error")
	}
	if cfg.Output != before {
		t.Fatal("failed settings save changed effective configuration")
	}
}

func TestSetAppearancePersistsIndependentlyOfDownloadSettings(t *testing.T) {
	path := filepath.Join(t.TempDir(), "config.json")
	data := []byte(`{"schemaVersion":1,"output":"/downloads","maxDownload":"2M","rpcSecret":"existing","engineVersion":"1.37.0"}`)
	if err := os.WriteFile(path, data, 0o600); err != nil {
		t.Fatal(err)
	}
	cfg, err := config.Load(path)
	if err != nil {
		t.Fatal(err)
	}
	app := NewApp(nil, cfg)
	if got := app.Config().Appearance; got != config.AppearanceKisaki {
		t.Fatalf("existing settings should use the Kisaki appearance, got %q", got)
	}
	if err := app.SetAppearance(config.AppearanceSimple); err != nil {
		t.Fatal(err)
	}
	saved, err := config.Load(path)
	if err != nil {
		t.Fatal(err)
	}
	if saved.Public().Appearance != config.AppearanceSimple || saved.Output != "/downloads" ||
		saved.MaxDownload != "2M" || saved.RPCSecret != "existing" {
		t.Fatal("appearance did not persist independently of download settings")
	}
	if err := app.SetAppearance("unknown"); err == nil {
		t.Fatal("accepted unknown appearance")
	}
	if got := app.Config().Appearance; got != config.AppearanceSimple {
		t.Fatalf("invalid selection changed the appearance to %q", got)
	}
}

func TestReleaseVersionsMatch(t *testing.T) {
	for _, file := range []string{"frontend/package.json", "wails.json"} {
		data, err := os.ReadFile(file)
		if err != nil {
			t.Fatal(err)
		}
		var document struct {
			Version string `json:"version"`
			Info    struct {
				ProductVersion string `json:"productVersion"`
			} `json:"info"`
		}
		if err := json.Unmarshal(data, &document); err != nil {
			t.Fatal(err)
		}
		got := document.Version
		if got == "" {
			got = document.Info.ProductVersion
		}
		if got != version {
			t.Fatalf("%s version %s differs from %s", file, got, version)
		}
	}
}

func TestParseCLIArgsAcceptsOutputBeforeSource(t *testing.T) {
	opts, err := parseCLIArgs([]string{"--output=/tmp/downloads", "file.torrent"})
	if err != nil {
		t.Fatal(err)
	}
	if opts.source != "file.torrent" || opts.output != "/tmp/downloads" {
		t.Fatalf("unexpected options: %#v", opts)
	}
}

func TestParseCLIArgsRejectsMultipleSources(t *testing.T) {
	if _, err := parseCLIArgs([]string{"one.torrent", "two.torrent"}); err == nil {
		t.Fatal("expected multiple sources to fail")
	}
}

func TestParseCLIArgsAcceptsMirrors(t *testing.T) {
	opts, err := parseCLIArgs([]string{
		"https://primary.example/file.zip",
		"--mirror", "https://mirror-a.example/file.zip",
		"--mirror=https://mirror-b.example/file.zip",
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(opts.mirrors) != 2 {
		t.Fatalf("expected two mirrors, got %#v", opts.mirrors)
	}
}
