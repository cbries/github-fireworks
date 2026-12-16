# GitHub authentication

Provide a token only in `GH_TOKEN`, `GITHUB_TOKEN`, or a Docker secret mount
passed as `--token-file /run/secrets/github_token`. Never use a token CLI
argument. The collector is read-only and does not request writes.

Prefer a fine-grained personal access token scoped to only the repositories
being analyzed. The current GitHub REST permission tables specify **Metadata:
read** for repository inventory, **Contents: read** for commit listing, and
**Pull requests: read** for PR listing. `GET /user` needs authentication; the
classic `read:user` scope is only required when requesting the private profile
response, which this collector does not need. For the `org` scope, organization
membership visibility may require additional organization access. Check the
response `X-Accepted-GitHub-Permissions` header and endpoint documentation for
the current account and token type.

Organization repositories are discovered from `/user/repos` (affiliation
`organization_member`), `/user/orgs`, and the owners of visible repositories,
then read via `/orgs/{org}/repos?type=all`. A classic token needs `read:org`
to list private organization memberships; SSO-enforcing organizations must
authorize the token; fine-grained tokens must be approved by the organization.
A `GITHUB_TOKEN` exported by an IDE or CI often sees far fewer repositories than
the GitHub CLI login. `GH_TOKEN="$(env -u GITHUB_TOKEN -u GH_TOKEN gh auth token)"`
passes the keyring token to Docker without printing it.

For private repositories, explicitly grant the selected repositories;
organization policy, approval, or SSO may be required. Public-only credentials
cannot establish private repository coverage. The legacy classic `repo` scope
is broad and should not be the default recommendation.

`GITHUB_TOKEN` inside Actions is limited by the workflow's permission settings
and repository/organization policy. It should not be assumed to see a user's
private repositories or all organization repositories. Never expose a
personal token to an untrusted pull request workflow.

References reviewed: [authenticated user](https://docs.github.com/en/rest/users/users#get-the-authenticated-user),
[authenticated user's repositories](https://docs.github.com/en/rest/repos/repos#list-repositories-for-the-authenticated-user),
[commit list](https://docs.github.com/en/rest/commits/commits#list-commits), and
[pull request list](https://docs.github.com/en/rest/pulls/pulls#list-pull-requests).
The application reports inaccessible repositories as incomplete; it does not
ask users to broaden permissions.
