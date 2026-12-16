# GitHub Fireworks

**Jeder Commit verdient ein kleines Feuerwerk.**

GitHub Fireworks verwandelt verifizierte GitHub-Beitragszahlen in eine
deterministische Winterstadt-Animation. Die Anwendung läuft lokal in Docker,
benötigt keinen kostenpflichtigen Generierungsdienst und hält GitHub-Tokens aus
Browser und Exporten heraus. Dies ist ein lauffähiges Grundprodukt; mehrere
Funktionen der umfassenderen Produktvision fehlen noch.

## Vollständig offline testen

```sh
docker build -t github-fireworks:local .
mkdir -p output && docker run --rm --network none --shm-size=1gb \
  --security-opt seccomp=seccomp/chromium.json \
  --user "$(id -u):$(id -g)" \
  -v "$PWD/output:/output:Z" \
  github-fireworks:local --demo --preview --format all
```

Erzeugt werden MP4, animiertes GIF, zwei PNG-Bilder, eigenständiges interaktives
HTML, anonymisierte Aktivitätsdaten, Render-Manifest und SHA-256-Prüfsummen.
Alle Demo-Zahlen sind synthetisch.

## Eigene GitHub-Aktivität

```sh
export GH_TOKEN=... # geheim halten
mkdir -p output && docker run --rm --shm-size=1gb \
  --security-opt seccomp=seccomp/chromium.json \
  --user "$(id -u):$(id -g)" \
  -e GH_TOKEN \
  -v "$PWD/output:/output:Z" \
  github-fireworks:local --year 2026 --scope all --format all
```

Nutze bevorzugt ein Fine-grained Token mit nur lesenden Berechtigungen für die
ausgewählten Repositories. Für private Repositories müssen Zugriff und
Organisationsfreigaben tatsächlich erteilt sein. Details und Grenzen:
[GitHub-Authentifizierung](docs/github-authentication.md) und
[Datenschutz](docs/privacy.md).

## Offline-Eingabe und Diagnose

```sh
mkdir -p output && docker run --rm --network none --shm-size=1gb \
  --security-opt seccomp=seccomp/chromium.json \
  --user "$(id -u):$(id -g)" \
  -v "$PWD/examples:/input:ro,z" -v "$PWD/output:/output:Z" \
  github-fireworks:local --input /input/demo-data.json --offline --render-only --format all
```

`--analyze-only` schreibt ausschließlich das reduzierte Aktivitätsmodell und
startet keinen Browser. `--doctor` prüft Chromium, WebGL2-Pixelausgabe,
FFmpeg, FFprobe, Speicher und Schreibrechte.

## Entwicklung

Für lokale Entwicklung werden Node.js 22, npm, FFmpeg mit libx264 und
Playwright-Chromium benötigt. Das Docker-Image enthält die Laufzeitkomponenten.

```sh
npm ci
npm run typecheck
npm test
npm run build
npx playwright install --with-deps chromium
```

Der Compose-Demoaufbau ist `docker compose up --build`. Compose läuft
standardmäßig mit UID/GID 1000; bei abweichendem Benutzer
`GF_UID=$(id -u) GF_GID=$(id -g) docker compose up --build` verwenden.
Weitere Optionen stehen in `github-fireworks --help`.

Die Chromium-Sandbox wird nicht abgeschaltet. Das Standard-seccomp-Profil von
Docker blockiert sie; deshalb nutzen die Befehle
[`seccomp/chromium.json`](seccomp/README.md), das nur zusätzlich die nötigen
Namespace-Syscalls erlaubt. Die Volume-Optionen `:Z`/`:z` sind für
SELinux-Systeme (Fedora, RHEL) nötig und werden anderswo ignoriert. Bei
`EACCES` auf `/output` Eigentümer und SELinux-Label des Ausgabeordners prüfen.

## Implementierungsstand

Umgesetzt sind unter anderem eine deterministische Three.js-Szene, synthetische
Demo, Offline-Eingabe, grundlegende lesende GitHub-Analyse, Anonymisierung,
Headless-WebGL2-Preflight und MP4/GIF/PNG/HTML-Exporte.

Noch nicht umgesetzt sind die Suche nach öffentlichen Beiträgen außerhalb der
zugänglichen Repository-Inventarliste, Issues/Releases, vollständige
Repository-Filter, Audio, Resume/Checkpoint-Rendering, alle Social-Media- und
Qualitätspresets sowie eine exhaustive visuelle Abnahme. Eine lückenlose
accountweite GitHub-Beitragsabdeckung wird daher nicht behauptet.

Es wurden keine Container-Images oder Releases veröffentlicht. `ghcr.io/cbries/github-fireworks`
ist derzeit nur ein geplanter Registry-Pfad.
