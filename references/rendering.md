# Rendering reference

The runtime API is frame-index based: `initializeScene(activity, settings)`,
`renderFrame(frameIndex)`, and `disposeScene()`. The scene seed initializes
procedural geometry and particle directions. Time is derived from the explicit
frame index and configured FPS; browser wall-clock APIs do not drive exported
frames.

The scene is rendered by local headless Chromium with SwiftShader. PNG frames
are sent through a bounded stream to FFmpeg. MP4/H.264 and palette-optimized
GIF are locally encoded; no remote rendering service or asset request is used.
