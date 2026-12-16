import type { Activity, ActivitySource, MonthlyActivity } from "./model.js";
import { sanitizeActivity } from "./model.js";

interface GitHubRepo {
  id: number;
  name: string;
  fork: boolean;
  owner: { login: string };
  archived: boolean;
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

export async function collectGitHubActivity(options: {
  token: string;
  year: number;
  timezone: string;
  scope: "all" | "personal" | "org";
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
    `${API}/user/repos?affiliation=${affiliations}&per_page=100&sort=full_name`,
    options.token
  );
  const organizations = options.scope === "org"
    ? await getAll<{ login: string }>(`${API}/user/orgs?per_page=100`, options.token)
    : [];
  const organizationLogins = new Set(organizations.map((organization) => organization.login));
  const unique = new Map<number, GitHubRepo>();
  for (const repo of repoList) {
    if (options.scope === "personal" && repo.owner.login !== user.login) continue;
    if (options.scope === "org" && !organizationLogins.has(repo.owner.login)) continue;
    unique.set(repo.id, repo);
  }

  const months: MonthlyActivity[] = Array.from({ length: 12 }, (_, index) => ({
    month: index + 1, commits: 0, pullRequestsCreated: 0, activeDays: 0
  }));
  const activeDates = new Set<string>();
  const datesByMonth = Array.from({ length: 12 }, () => new Set<string>());
  const seenShas = new Set<string>();
  const seenPullRequests = new Set<string>();
  let incomplete = 0;
  let activeRepositories = 0;

  for (const repo of unique.values()) {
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

  const commits = months.reduce((sum, item) => sum + item.commits, 0);
  const pullRequestsCreated = months.reduce((sum, item) => sum + item.pullRequestsCreated, 0);
  months.forEach((month, index) => { month.activeDays = datesByMonth[index]!.size; });
  const coverageComplete = incomplete === 0;
  const source: ActivitySource = "github";
  return sanitizeActivity({
    schemaVersion: 1, source, synthetic: false, year: options.year, timezone: options.timezone,
    period: { from, to },
    coverage: {
      complete: coverageComplete,
      repositoriesChecked: unique.size,
      repositoriesActive: activeRepositories,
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
