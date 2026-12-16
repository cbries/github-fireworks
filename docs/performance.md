# Performance

No performance baseline or image size is claimed until measured on an
identified machine. Run `--benchmark` to capture a representative two-second
render and report the resulting frame count, elapsed time, and average frame
time alongside the container, CPU, memory, and rendering backend.

Rendering uses CPU-friendly instanced geometry and bounded point counts, but
the current scene still renders each frame in headless Chromium and is not
optimized for long high-resolution production renders. Start with `--preview`.
Frames are piped individually to FFmpeg with backpressure, keeping the complete
video out of memory.
