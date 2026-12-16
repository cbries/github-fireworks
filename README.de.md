# GitHub Fireworks

**Jeder Commit verdient ein kleines Feuerwerk.**

GitHub Fireworks verwandelt verifizierte GitHub-Beitragszahlen in eine
deterministische Winterstadt-Animation. Die Anwendung läuft lokal in Docker,
benötigt keinen kostenpflichtigen Generierungsdienst und hält GitHub-Tokens aus
Browser und Exporten heraus. Dies ist ein lauffähiges Grundprodukt; mehrere
Funktionen der umfassenderen Produktvision fehlen noch.

## Ein echtes Beispiel ansehen

<p align="center">
  <a href="docs/samples/github-fireworks-2026/github-fireworks-2026.mp4?raw=true">
    <picture>
      <source media="(prefers-reduced-motion: reduce)" srcset="docs/samples/github-fireworks-2026/github-fireworks-2026-cover.png">
      <img width="68%" src="docs/samples/landscape.webp" alt="MP4 im Querformat: Feuerwerk über der Stadt mit monatlichem Beitragsdiagramm">
    </picture>
  </a>
  <a href="docs/samples/github-fireworks-2026-portrait/github-fireworks-2026-portrait.mp4?raw=true">
    <picture>
      <source media="(prefers-reduced-motion: reduce)" srcset="docs/samples/github-fireworks-2026-portrait/github-fireworks-2026-portrait-cover.png">
      <img width="30.6%" src="docs/samples/portrait.webp" alt="MP4 im Hochformat: dasselbe Feuerwerk mit Beitragszahlen über der Stadt">
    </picture>
  </a>
</p>

**Ganze Videos** (30 Sekunden, deutscher Text, ohne Ton):
[Querformat · MP4 · 16:9](docs/samples/github-fireworks-2026/github-fireworks-2026.mp4?raw=true) ·
[Hochformat · MP4 · 4:5](docs/samples/github-fireworks-2026-portrait/github-fireworks-2026-portrait.mp4?raw=true)

Öffne nach dem Klonen [docs/index.html](docs/index.html) im Browser, um beide
Videos abzuspielen oder die interaktiven Varianten auszuprobieren. Dafür brauchst
du weder Docker noch ein Token. Beide zeigen dieselbe anonymisierte Aktivität
bis zum 16. Dezember 2026. Da die GitHub-Suche unvollständige Ergebnisse
lieferte, können Beiträge fehlen. [Alle Beispieldateien ansehen](docs/samples/).

## Mit ChatGPT, Claude oder GitHub Copilot ausführen

Kopiere den Prompt in einen Chat oder Coding-Agenten. Du musst keinen Skill
installieren. Für die direkte Ausführung braucht der Agent ein Terminal und
Docker. Für deinen persönlichen Rückblick hinterlege ein
[GitHub-Token mit reinen Leserechten](docs/github-authentication.md) als
`GH_TOKEN` in der lokalen Umgebung des Agenten, **niemals im Chat**.
Passe Jahr und Zeitzone bei Bedarf an.

```text
Erstelle jetzt meinen GitHub-Jahresrückblick mit dem vorhandenen Renderer aus
https://github.com/cbries/github-fireworks. Nutze die lokale Kopie oder klone
das Repo. Folge SKILL.md und den Docker-Beispielen in README.de.md. Baue
github-fireworks:local, falls das Image fehlt. Wenn du Docker nicht ausführen
kannst, gib mir stattdessen die genauen Befehle für mein lokales Terminal.

Ich erlaube lesenden GitHub-Zugriff mit dem für diesen Lauf gesetzten GH_TOKEN.
Frage nie nach dem Tokenwert und gib ihn nicht aus. Verwende das Token nur,
um meine Aktivität einmalig abzurufen:
--year 2026 --timezone Europe/Berlin --scope all --analyze-only
Binde den Ordner mit activity.json schreibgeschützt unter /input ein und
rendere ohne Token:
--input /input/activity.json --offline --render-only --format all
Fehlt GH_TOKEN, überspringe die Analyse. Nutze stattdessen
--demo --preview --format all und kennzeichne die Daten als synthetisch.

Rendere im Querformat (16:9) und im Hochformat (4:5, --orientation portrait)
jeweils ohne Netzwerkzugriff (--network none). Nutze einen neuen Ausgabeordner
getrennt von der Analyse. Überschreibe und veröffentliche nichts. Prüfe die
Exitcodes und beide Dateien namens render-manifest.json. Prüfe die MP4s mit
FFprobe. Nenne mir die Dateipfade sowie eventuelle Fehler und Datenlücken.
```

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

### Organisations-Repositories einbeziehen

Wie im Schwesterprojekt *github-wrapped* liest der Collector
`/user/repos?visibility=all&affiliation=owner,collaborator,organization_member`,
vereinigt `/user/orgs` mit allen Organisationen, denen eines dieser Repositories
gehört, liest `/orgs/{org}/repos?type=all`, entfernt Duplikate über die
Repository-ID und ergänzt bei `--scope all` Beiträge außerhalb dieses Bestands
über die Search API.

Welche Organisationen sichtbar sind, hängt vom Token ab. Ein `GITHUB_TOKEN` aus
der Shell (z. B. aus IDE oder CI) sieht oft weniger als dein `gh`-Login. So
nutzt du das Keyring-Token der GitHub CLI, ohne es auszugeben:

```sh
mkdir -p output && GH_TOKEN="$(env -u GITHUB_TOKEN -u GH_TOKEN gh auth token)" \
  docker run --rm --shm-size=1gb \
  --security-opt seccomp=seccomp/chromium.json \
  --user "$(id -u):$(id -g)" \
  -e GH_TOKEN \
  -v "$PWD/output:/output:Z" \
  github-fireworks:local --year 2026 --timezone Europe/Berlin --scope all --format all
```

- `--scope personal|org|all`: eigene, Organisations- oder alle Repositories.
- `--orgs ORG1,ORG2`: nur diese Organisationen (Allowlist).
- `--exclude OWNER` bzw. `--exclude OWNER/REPO` (kommagetrennt): hat immer Vorrang.
- `--no-search`: Search-API-Ergänzung abschalten. Sie entfällt auch bei
  `--orgs`/`--exclude`, da Suchtreffer nicht zuverlässig filterbar sind. Die
  Suche liefert höchstens 1.000 Treffer je Anfrage; wird die Grenze erreicht,
  gilt die Abdeckung als unvollständig.

Klassische Tokens brauchen `read:org`; SSO-Organisationen müssen das Token
autorisieren, Fine-grained Tokens müssen von der Organisation freigegeben sein.

## Hochformat und Lesbarkeit

`--orientation portrait` rendert ein 4:5-Hochformat (1080x1350, mit `--preview`
720x900), das im LinkedIn- und Instagram-Feed die meiste Fläche bekommt.
`--resolution 1080x1920` ergibt 9:16 für Stories; jede Auflösung, die höher als
breit ist, nutzt automatisch das Hochformat-Layout. Die Ausgabe landet in
`github-fireworks-<Jahr>-portrait/`, Quer- und Hochformat können also
nebeneinander liegen. Alle Texte und Kennzahlen skalieren mit dem Bild und
bleiben auch bei etwa 550 px Breite (kleines Feed-Fenster) lesbar.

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
