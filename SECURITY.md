# Security

Please report vulnerabilities privately to the repository maintainers rather
than opening a public issue. Do not include real tokens, private repository
names, customer data, or raw private activity in reports.

The application uses GitHub API read access only. Treat imported JSON as
untrusted input; do not execute repository content. Tokens are accepted only
through environment variables or a mounted token file and are not passed into
Chromium or persisted in generated artifacts.
