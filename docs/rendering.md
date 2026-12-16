# Rendering

Chromium is launched headlessly with ANGLE/SwiftShader flags. `--doctor`
checks WebGL2 availability, compiles and links shaders, reads a framebuffer
pixel, renders a synthetic Three.js scene, checks for pixels that contrast
with the background, verifies FFmpeg's `libx264` encoder and FFprobe, and
checks temporary/output access.

Frames are rendered at explicit `frameIndex / fps` times. The seeded scene
contains a winter night city, a clock tower, a river, warm windows, falling
snow, a duck with purple earmuffs, fireworks, and a particle-built next-year
glyph. PNG frames are sent one at a time to FFmpeg; the renderer does not retain
the full video in memory. MP4 is H.264/yuv420p; GIF uses an FFmpeg palette
pipeline. The HTML export embeds the bundled JavaScript and sanitized model.

Browser, GPU driver, architecture, and FFmpeg version can still change pixels
and encoding. Deterministic simulation is not a guarantee of byte-identical
files across platforms. The renderer is not a substitute for an exhaustive
visual review; inspect the generated cover and finale before sharing.

The default 30-second/30-FPS output can be slow on CPU-only machines. Use
`--preview` for a 4-second/10-FPS/640x360 smoke render. No benchmark or
performance figure should be claimed unless `--benchmark` was run on the
specified machine.
