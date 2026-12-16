# Agent usage

An agent may invoke the existing local Docker image or help build it from this
repository. It must not publish the image, start an external workflow, install
software, or claim output exists until the command succeeds and files are
validated. Only synthetic examples or a sanitized activity file should be used
when the environment lacks an authorized GitHub API path.
