# Privacy and coverage

GitHub mode uses read-only REST requests. The collector identifies the
authenticated account, enumerates repositories returned by
`GET /user/repos?affiliation=owner,collaborator,organization`, then checks
commit and pull-request endpoints. It attributes commits and pull requests
only when their API author login exactly matches the authenticated login,
deduplicates SHAs/PRs, excludes identified merge commits, and isolates
repository failures.

The output contains only counts, periods, coverage counts, allowlisted
technology labels, and coarse event categories. Repository names, URLs,
commit IDs, messages, file paths, user profile data, and diffs are not
serialized. Unrecognized technology and story labels are dropped. Tokens are
never placed in the browser or written into output files.

This is not yet a complete account-wide discovery implementation. In
particular, it does not perform public GitHub Search for contributions outside
the accessible repository inventory, does not discover every external
organization repository, and does not analyze issues or releases. Commit
author identity must be exposed by GitHub as the account login; unmatched
emails are not guessed. A repository/API failure marks coverage partial.
Successful enumeration means only “checked the repositories returned by this
token and query,” not “all activity on GitHub.”

Offline JSON is untrusted. Unknown properties are discarded, and free-form
labels are allowlisted before rendering. Do not use this as a channel for raw
private repository data.
