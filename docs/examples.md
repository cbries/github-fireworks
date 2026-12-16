# Examples

## Recorded example

Open [the video player](index.html) from a local checkout in your system browser.
Both videos autoplay muted and loop until you pause them.
If VS Code's integrated browser cannot play local files, serve `docs/` over
HTTP or use the interactive links below the videos.

The two 30-second videos use the same real, anonymized counts through
December 16, 2026. The
GitHub Search supplement was incomplete, so contributions outside the repository
inventory may be missing.

The [landscape](samples/github-fireworks-2026/) and
[portrait](samples/github-fireworks-2026-portrait/) folders contain the original
MP4, GIF, stills, standalone HTML, activity data, summary, manifest and checksums.
The interactive HTML versions require WebGL2 and bundle
[Three.js under the MIT license](samples/THREE-LICENSE.txt).

To host the player on GitHub Pages, select **Settings → Pages → Deploy from a
branch**, then choose the branch containing the samples and **/docs**. This
publishes the contents of `docs/`, including the anonymized JSON. Use the URL
shown by GitHub once deployment finishes. The page uses the
[social preview](social-preview.png) for shared links; the repository preview
can be uploaded separately under **Settings → General → Social preview**.
If the page is hosted at a different URL, update the canonical, Open Graph,
Twitter and structured-data URLs in [index.html](index.html).

## Synthetic examples

The following commands use only synthetic data.

```sh
mkdir -p output && docker run --rm --network none --shm-size=1gb \
  --security-opt seccomp=seccomp/chromium.json \
  -v "$PWD/output:/output:Z" github-fireworks:local --demo --preview --format all
```

Render the supplied offline JSON:

```sh
mkdir -p output && docker run --rm --network none --shm-size=1gb \
  --security-opt seccomp=seccomp/chromium.json \
  -v "$PWD/examples:/input:ro,z" -v "$PWD/output:/output:Z" \
  github-fireworks:local --input /input/demo-data.json --offline --render-only --format mp4,png
```

Use an alternate deterministic seed:

```sh
mkdir -p output && docker run --rm --network none --shm-size=1gb \
  --security-opt seccomp=seccomp/chromium.json \
  -v "$PWD/output:/output:Z" github-fireworks:local --demo --preview --seed 44 --format mp4
```
