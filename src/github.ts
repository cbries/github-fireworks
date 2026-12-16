import type { Activity, ActivitySource, MonthlyActivity } from "./model.js";
import { sanitizeActivity } from "./model.js";

interface GitHubRepo {
  id: number;
  name: string;
  fork: boolean;
  owner: { login: string; type?: string };
  archived: boolean;
}

interface SearchCommitItem {
  sha: string;
  parents?: unknown[];
  author: { login: string } | null;
  commit: { author: { date: string } | null };
  repository: { id: number; url: string };
}

interface SearchIssueItem {
  number: number;
  created_at: string;
  user: { login: string } | null;
  repository_url: string;
}

interface SearchPage<T> {
  total_count: number;
  incomplete_results: boolean;
  items: T[];
}

export type CollectionScope = "all" | "personal" | "org";

export interface RepositorySelection {
  scope: CollectionScope;
  userLogin: string;
  organizations?: string[];
  exclude?: string[];
}

const lower = (value: string) => value.toLowerCase();

/**
 * Applies the github-wrapped selection rules: personal = repositories owned by the user,
 * org = repositories owned by selected organizations, all = both. Exclusions always win.
 */
export function selectRepositories(repos: GitHubRepo[], selection: RepositorySelection): GitHubRepo[] {
  const allowedOrgs = selection.organizations?.length ? new Set(selection.organizations.map(lower)) : undefined;
  const excluded = new Set((selection.exclude ?? []).map(lower));
  const unique = new Map<number, GitHubRepo>();
  for (const repo of repos) {
    const owner = lower(repo.owner.login);
    if (excluded.has(owner) || excluded.has(`${owner}/${lower(repo.name)}`)) continue;
    const personal = owner === lower(selection.userLogin);
    const organization = repo.owner.type === "Organization";
    if (selection.scope === "personal" && !personal) continue;
    if (selection.scope === "org" && !organization) continue;
    if (organization && allowedOrgs && !allowedOrgs.has(owner)) continue;
    unique.set(repo.id, repo);
  }
  return [...unique.values()];
}

interface CommitRecord {
  sha: string;
  parents?: unknown[];
  author: { login: string } | null;
  commit: { author: { date: string } | null; message: string };
}

interface PullRequestRecord {
  number: number;
  user: { login: string } | null;
  created_at: string;
}

const API = "https://api.github.com";

function monthIndex(value: string, timezone: string): number {
  const parts = new Intl.DateTimeFormat("en", { timeZone: timezone, month: "numeric" }).formatToParts(new Date(value));
  return Number(parts.find((part) => part.type === "month")?.value ?? "1") - 1;
}

function dateKey(value: string, timezone: string): string {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit"
  }).formatToParts(new Date(value));
  const part = (name: string) => parts.find((entry) => entry.type === name)?.value ?? "00";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function localYearStart(year: number, timezone: string): string {
  const target = { year, month: 1, day: 1, hour: 0, minute: 0, second: 0 };
  let guess = Date.UTC(year, 0, 1);
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const parts = new Intl.DateTimeFormat("en", {
      timeZone: timezone, year: "numeric", month: "numeric", day: "numeric",
      hour: "numeric", minute: "numeric", second: "numeric", hourCycle: "h23"
    }).formatToParts(new Date(guess));
    const get = (name: string) => Number(parts.find((part) => part.type === name)?.value ?? 0);
    const representedAsUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
    const targetAsUtc = Date.UTC(target.year, target.month - 1, target.day, target.hour, target.minute, target.second);
    const delta = targetAsUtc - representedAsUtc;
    guess += delta;
    if (delta === 0) break;
  }
  return new Date(guess).toISOString();
}

async function fetchWithRetry(url: string, token: string): Promise<Response> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const response = await fetch(url, {
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "X-GitHub-Api-Version": "2026-03-10",
        "User-Agent": "github-fireworks"
      },
      signal: AbortSignal.timeout(30_000)
    });
    if (response.ok) return response;
    const body = response.status === 403 ? await response.clone().text() : "";
    const rateLimited = response.status === 403 && (
      response.headers.has("retry-after")
      || response.headers.get("x-ratelimit-remaining") === "0"
      || /secondary rate limit|abuse detection/i.test(body)
    );
    const retryable = response.status === 429 || response.status >= 500 || rateLimited;
    if (!retryable || attempt === 4) {
      throw new Error(`GitHub API request failed with HTTP ${response.status}.`);
    }
    const retryAfter = Number(response.headers.get("retry-after"));
    const resetAt = Number(response.headers.get("x-ratelimit-reset"));
    const resetDelay = resetAt > 0 ? Math.max(0, resetAt * 1000 - Date.now()) : 0;
    const requestedWait = Number.isFinite(retryAfter) && retryAfter > 0
      ? retryAfter * 1000
      : resetDelay > 0
        ? resetDelay
        : rateLimited
          ? 60_000
          : 500 * 2 ** attempt + Math.floor(Math.random() * 250);
    if (requestedWait > 15 * 60_000) {
      throw new Error("GitHub requested a long rate-limit wait; stopping instead of retrying early.");
    }
    const wait = requestedWait;
    await new Promise((resolve) => setTimeout(resolve, wait));
  }
  throw new Error("GitHub API request exhausted its retry budget.");
}

async function getAll<T>(url: string, token: string): Promise<T[]> {
  const items: T[] = [];
  let next: string | null = url;
  while (next) {
    const response: Response = await fetchWithRetry(next, token);
    const page: unknown = await response.json();
    if (!Array.isArray(page)) throw new Error("GitHub API returned an unexpected response.");
    items.push(...page as T[]);
    const link = response.headers.get("link") ?? "";
    next = link.split(",").map((part) => part.trim()).find((part) => part.endsWith('rel="next"'))?.match(/<([^>]+)>/)?.[1] ?? null;
  }
  return items;
}

async function searchAll<T>(url: string, token: string): Promise<{ items: T[]; complete: boolean }> {
  const items: T[] = [];
  let complete = true;
  for (let page = 1; page <= 10; page += 1) {
    const response = await fetchWithRetry(`${url}&per_page=100&page=${page}`, token);
    const body = await response.json() as SearchPage<T>;
    if (!Array.isArray(body.items)) throw new Error("GitHub search returned an unexpected response.");
    if (body.incomplete_results) complete = false;
    items.push(...body.items);
    if (body.items.length < 100 || items.length >= body.total_count) break;
    if (page === 10 && body.total_count > items.length) complete = false;
    // Search API allows 30 authenticated requests per minute.
    await new Promise((resolve) => setTimeout(resolve, 2_100));
  }
  return { items, complete };
}

export async function collectGitHubActivity(options: {
  token: string;
  year: number;
  timezone: string;
  scope: CollectionScope;
  organizations?: string[];
  exclude?: string[];
  search?: boolean;
  onProgress?: (message: string, fields?: Record<string, unknown>) => void;
}): Promise<Activity> {
  const userResponse = await fetchWithRetry(`${API}/user`, options.token);
  const user = await userResponse.json() as { login?: string };
  if (typeof user.login !== "string") throw new Error("GitHub authentication did not return a verified user.");
  const from = localYearStart(options.year, options.timezone);
  const currentYear = Number(new Intl.DateTimeFormat("en", { timeZone: options.timezone, year: "numeric" }).format(new Date()));
  if (options.year > currentYear) throw new Error("Cannot analyze a future calendar year.");
  const to = options.year === currentYear
    ? new Date().toISOString()
    : new Date(Date.parse(localYearStart(options.year + 1, options.timezone)) - 1).toISOString();
  const affiliations = options.scope === "personal" ? "owner" : "owner,collaborator,organization_member";
  const repoList = await getAll<GitHubRepo>(
    `${API}/user/repos?visibility=all&affiliation=${affiliations}&per_page=100&sort=full_name`,
    options.token
  );
  let organizationsChecked = 0;
  let organizationsUnavailable = 0;
  if (options.scope !== "personal") {
    const memberships = await getAll<{ login: string }>(`${API}/user/orgs?per_page=100`, options.token).catch(() => []);
    const discovered = new Map<string, string>();
    for (const login of [...memberships.map((org) => org.login), ...repoList.filter((repo) => repo.owner.type === "Organization").map((repo) => repo.owner.login)]) {
      discovered.set(lower(login), login);
    }
    const selected = options.organizations?.length
      ? options.organizations
      : [...discovered.values()];
    for (const organization of selected) {
      try {
        const repos = await getAll<GitHubRepo>(
          `${API}/orgs/${encodeURIComponent(organization)}/repos?type=all&per_page=100&sort=full_name`,
          options.token
        );
        repoList.push(...repos.map((repo) => ({ ...repo, owner: { ...repo.owner, type: "Organization" } })));
        organizationsChecked += 1;
      } catch {
        organizationsUnavailable += 1;
      }
    }
  }
  const selection: RepositorySelection = {
    scope: options.scope,
    userLogin: user.login,
    ...(options.organizations ? { organizations: options.organizations } : {}),
    ...(options.exclude ? { exclude: options.exclude } : {})
  };
  const inventory = selectRepositories(repoList, selection);
  const unique = new Map<number, GitHubRepo>(inventory.map((repo) => [repo.id, repo]));
  options.onProgress?.("Repository inventory ready.", {
    repositories: unique.size, organizationsChecked, organizationsUnavailable
  });

  const months: MonthlyActivity[] = Array.from({ length: 12 }, (_, index) => ({
    month: index + 1, commits: 0, pullRequestsCreated: 0, activeDays: 0
  }));
  const activeDates = new Set<string>();
  const datesByMonth = Array.from({ length: 12 }, () => new Set<string>());
  const seenShas = new Set<string>();
  const seenPullRequests = new Set<string>();
  let incomplete = organizationsUnavailable;
  let activeRepositories = 0;
  let processed = 0;

  for (const repo of unique.values()) {
    processed += 1;
    if (processed % 10 === 0) options.onProgress?.(`Analyzed ${processed}/${unique.size} repositories.`);
    try {
      const owner = encodeURIComponent(repo.owner.login);
      const path = `${API}/repos/${owner}/${encodeURIComponent(repo.name)}`;
      const query = `since=${encodeURIComponent(from)}&until=${encodeURIComponent(to)}&per_page=100`;
      const [commits, pulls] = await Promise.all([
        getAll<CommitRecord>(`${path}/commits?${query}`, options.token),
        getAll<PullRequestRecord>(`${path}/pulls?state=all&sort=created&direction=asc&per_page=100`, options.token)
      ]);
      let repoActive = false;
      let unknownCommitIdentity = false;
      for (const commit of commits) {
        const date = commit.commit.author?.date;
        if (!date || Date.parse(date) < Date.parse(from) || Date.parse(date) > Date.parse(to)) continue;
        if (!commit.author?.login) {
          unknownCommitIdentity = true;
          continue;
        }
        if (commit.author.login !== user.login || seenShas.has(commit.sha)) continue;
        if ((commit.parents?.length ?? 0) > 1) continue;
        seenShas.add(commit.sha);
        const month = monthIndex(date, options.timezone);
        months[month]!.commits += 1;
        const key = dateKey(date, options.timezone);
        activeDates.add(key);
        datesByMonth[month]!.add(key);
        repoActive = true;
      }
      for (const pull of pulls) {
        const pullKey = `${repo.id}:${pull.number}`;
        if (pull.user?.login !== user.login || seenPullRequests.has(pullKey)) continue;
        const date = Date.parse(pull.created_at);
        if (date < Date.parse(from) || date > Date.parse(to)) continue;
        seenPullRequests.add(pullKey);
        const month = monthIndex(pull.created_at, options.timezone);
        months[month]!.pullRequestsCreated += 1;
        const key = dateKey(pull.created_at, options.timezone);
        activeDates.add(key);
        datesByMonth[month]!.add(key);
        repoActive = true;
      }
      if (unknownCommitIdentity) incomplete += 1;
      if (repoActive) activeRepositories += 1;
    } catch {
      incomplete += 1;
    }
  }

  const record = (date: string) => {
    const month = monthIndex(date, options.timezone);
    const key = dateKey(date, options.timezone);
    activeDates.add(key);
    datesByMonth[month]!.add(key);
    return month;
  };
  let supplementalRepositories = 0;
  let searchComplete = true;
  if (options.search !== false && options.scope === "all" && !options.exclude?.length && !options.organizations?.length) {
    // Search supplements contributions in repositories outside the inventory (e.g. public upstream projects).
    const range = `${from.slice(0, 10)}..${to.slice(0, 10)}`;
    const extraRepos = new Set<string>();
    try {
      const commitSearch = await searchAll<SearchCommitItem>(
        `${API}/search/commits?q=${encodeURIComponent(`author:${user.login} author-date:${range}`)}`, options.token
      );
      if (!commitSearch.complete) searchComplete = false;
      for (const item of commitSearch.items) {
        const date = item.commit.author?.date;
        if (!date || unique.has(item.repository.id) || seenShas.has(item.sha)) continue;
        if (item.author?.login !== user.login || (item.parents?.length ?? 0) > 1) continue;
        if (Date.parse(date) < Date.parse(from) || Date.parse(date) > Date.parse(to)) continue;
        seenShas.add(item.sha);
        months[record(date)]!.commits += 1;
        extraRepos.add(lower(item.repository.url));
      }
      const prSearch = await searchAll<SearchIssueItem>(
        `${API}/search/issues?q=${encodeURIComponent(`author:${user.login} is:pr created:${range}`)}`, options.token
      );
      if (!prSearch.complete) searchComplete = false;
      const inventoryUrls = new Set([...unique.values()].map((repo) => lower(`${API}/repos/${repo.owner.login}/${repo.name}`)));
      for (const item of prSearch.items) {
        const repoUrl = lower(item.repository_url);
        const key = `${repoUrl}#${item.number}`;
        if (inventoryUrls.has(repoUrl) || seenPullRequests.has(key) || item.user?.login !== user.login) continue;
        if (Date.parse(item.created_at) < Date.parse(from) || Date.parse(item.created_at) > Date.parse(to)) continue;
        seenPullRequests.add(key);
        months[record(item.created_at)]!.pullRequestsCreated += 1;
        extraRepos.add(repoUrl);
      }
    } catch {
      searchComplete = false;
    }
    supplementalRepositories = extraRepos.size;
  }

  const commits = months.reduce((sum, item) => sum + item.commits, 0);
  const pullRequestsCreated = months.reduce((sum, item) => sum + item.pullRequestsCreated, 0);
  months.forEach((month, index) => { month.activeDays = datesByMonth[index]!.size; });
  const coverageComplete = incomplete === 0 && searchComplete;
  const source: ActivitySource = "github";
  return sanitizeActivity({
    schemaVersion: 1, source, synthetic: false, year: options.year, timezone: options.timezone,
    period: { from, to },
    coverage: {
      complete: coverageComplete,
      repositoriesChecked: unique.size + supplementalRepositories,
      repositoriesActive: activeRepositories + supplementalRepositories,
      repositoriesIncomplete: incomplete
    },
    statistics: {
      commits, pullRequestsCreated, activeDays: activeDates.size,
      activeMonths: months.filter((month) => month.commits + month.pullRequestsCreated > 0).length
    },
    technologies: [], months, storyEvents: []
  });
}

export async function resolveToken(tokenFile?: string): Promise<string | undefined> {
  const token = process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN;
  if (token?.trim()) return token.trim();
  if (!tokenFile) return undefined;
  const { readFile } = await import("node:fs/promises");
  const fileToken = (await readFile(tokenFile, "utf8")).trim();
  return fileToken || undefined;
}
