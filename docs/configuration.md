# Configuration

The supported JSON configuration keys are `year`, `timezone`, `scope`,
`output`, `format`, `duration`, `fps`, `resolution`, and `seed`. CLI values
override environment variables (`GF_YEAR`, `GF_TIMEZONE`, `GF_SCOPE`,
`GF_OUTPUT`, `GF_FORMAT`, `GF_DURATION`, `GF_FPS`, `GF_RESOLUTION`, `GF_SEED`),
which override a config file. Defaults are applied last. Unknown config keys are
rejected. `--preview` supplies
the default duration/FPS/resolution only when those values are not explicitly
set.

See [minimal-config.json](../examples/minimal-config.json). Unsupported CLI
options are errors.
Validate output paths and never put tokens or raw activity in a config file.
