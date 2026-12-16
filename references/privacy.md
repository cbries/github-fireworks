# Privacy rules

- Never put raw repository identifiers, names, code, titles, paths, or URLs in
  the activity model or renderer context.
- Attribute a contribution only to the authenticated GitHub login; do not infer
  identity from unverified email addresses.
- Drop unrecognized free-form labels from offline input.
- Do not log tokens or API response bodies. Do not send activity to an LLM or
  external renderer.
- Report incomplete coverage without identifying private repositories.
- Treat offline JSON as untrusted data and never execute its contents.
