# Rendering

Chromium is launched headlessly with ANGLE/SwiftShader flags. `--doctor`
checks WebGL2 availability, compiles and links shaders, reads a framebuffer
pixel, renders a synthetic Three.js scene, checks for pixels that contrast
with the background, verifies FFmpeg's `libx264` encoder and FFprobe, and
checks temporary/output access.

Frames are rendered at explicit `frameIndex / fps` times. The seeded scene
contains a winter night city, a clock tower, a river, warm windows, falling
snow, a duck with purple earmuffs, fireworks, and a particle-built next-year
glyph. Fireworks are GPU point particles with analytic drag and gravity,
additive glow, time-offset trail samples, dynamic burst lighting, and a water
reflection. The timeline is data-driven: intro, one slot per month (burst count
and type follow commits and pull requests, the peak month gets a heart),
statistics, a 3-2-1 countdown, and a finale where particles form the next year.
The cover PNG is taken shortly after the peak-month heart; the finale PNG near
the end. PNG frames are sent one at a time to FFmpeg; the renderer does not retain
the full video in memory. MP4 is H.264/yuv420p; GIF uses an FFmpeg palette
pipeline. The HTML export embeds the bundled JavaScript and sanitized model.

Browser, GPU driver, architecture, and FFmpeg version can still change pixels
and encoding. Deterministic simulation is not a guarantee of byte-identical
files across platforms. The renderer is not a substitute for an exhaustive
visual review; inspect the generated cover and finale before sharing.

The default 30-second/30-FPS output can be slow on CPU-only machines. Use
`--preview` for a 12-second/24-FPS/960x540 render.

Portrait (`--orientation portrait`, default 1080x1350, or any resolution taller
than wide) uses a wider camera field of view, compresses burst positions
horizontally, and moves the month card to the top and the monthly bars to the
bottom. Overlay sizes use a unit of `min(1vh, 1.15vw)` (portrait `1.25vw`), so
text scales with the frame. The GIF is scaled to 800 px on its longest side. No benchmark or
performance figure should be claimed unless `--benchmark` was run on the
specified machine.
