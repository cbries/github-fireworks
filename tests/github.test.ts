import { afterEach, describe, expect, it, vi } from "vitest";
import { collectGitHubActivity } from "../src/github.js";

const response = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });

describe("GitHub activity collection", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("counts only verified author identities and removes merge commits without retaining repo names", async () => {
    const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/user")) return response({ login: "verified-user" });
      if (url.includes("/user/repos")) return response([
        { id: 1, name: "private-customer-project", fork: false, archived: false, owner: { login: "verified-user" } }
      ]);
      if (url.includes("/commits?")) return response([
        { sha: "same-sha", author: { login: "verified-user" }, commit: { author: { date: "2024-02-14T12:00:00Z" }, message: "ordinary change" }, parents: [{}] },
        { sha: "foreign-sha", author: { login: "another-user" }, commit: { author: { date: "2024-02-14T12:00:00Z" }, message: "not theirs" }, parents: [{}] },
        { sha: "merge-sha", author: { login: "verified-user" }, commit: { author: { date: "2024-02-14T12:00:00Z" }, message: "Merge pull request #4" }, parents: [{}, {}] }
      ]);
      if (url.includes("/pulls?")) return response([
        { number: 7, user: { login: "verified-user" }, created_at: "2024-02-16T12:00:00Z" },
        { number: 8, user: { login: "another-user" }, created_at: "2024-02-16T12:00:00Z" }
      ]);
      throw new Error(`Unexpected test URL ${String(init?.method ?? "GET")}.`);
    });
    vi.stubGlobal("fetch", fetchMock);
    const activity = await collectGitHubActivity({ token: "test-token", year: 2024, timezone: "Europe/Berlin", scope: "all" });
    const serialized = JSON.stringify(activity);
    expect(activity.statistics.commits).toBe(1);
    expect(activity.statistics.pullRequestsCreated).toBe(1);
    expect(activity.months[1]?.activeDays).toBe(2);
    expect(activity.period.from).toBe("2023-12-31T23:00:00.000Z");
    expect(serialized).not.toContain("private-customer-project");
    expect(serialized).not.toContain("same-sha");
    expect(fetchMock.mock.calls[0]?.[0]).toBe("https://api.github.com/user");
    expect(fetchMock.mock.calls[0]?.[1]?.headers).toMatchObject({ Authorization: "Bearer test-token" });
  });

  it("reports repositories that fail individual activity requests as incomplete", async () => {
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.endsWith("/user")) return response({ login: "verified-user" });
      if (url.includes("/user/repos")) return response([
        { id: 2, name: "restricted", fork: false, archived: false, owner: { login: "verified-user" } }
      ]);
      return new Response("denied", { status: 403 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const activity = await collectGitHubActivity({ token: "test-token", year: 2024, timezone: "UTC", scope: "all" });
    expect(activity.coverage.complete).toBe(false);
    expect(activity.coverage.repositoriesIncomplete).toBe(1);
  });

  it("enumerates organization repositories and supplements contributions found only via search", async () => {
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.endsWith("/user")) return response({ login: "me" });
      if (url.includes("/user/repos")) return response([]);
      if (url.includes("/user/orgs")) return response([{ login: "acme" }]);
      if (url.includes("/orgs/acme/repos")) return response([
        { id: 10, name: "internal", fork: false, archived: false, owner: { login: "acme" } }
      ]);
      if (url.includes("/repos/acme/internal/commits?")) return response([
        { sha: "org-sha", author: { login: "me" }, commit: { author: { date: "2024-03-01T10:00:00Z" }, message: "x" }, parents: [{}] }
      ]);
      if (url.includes("/repos/acme/internal/pulls?")) return response([]);
      if (url.includes("/search/commits")) return response({ total_count: 2, incomplete_results: false, items: [
        { sha: "org-sha", author: { login: "me" }, commit: { author: { date: "2024-03-01T10:00:00Z" } }, parents: [{}], repository: { id: 10, url: "https://api.github.com/repos/acme/internal" } },
        { sha: "upstream-sha", author: { login: "me" }, commit: { author: { date: "2024-05-02T10:00:00Z" } }, parents: [{}], repository: { id: 99, url: "https://api.github.com/repos/oss/upstream" } }
      ] });
      if (url.includes("/search/issues")) return response({ total_count: 1, incomplete_results: false, items: [
        { number: 3, created_at: "2024-05-03T10:00:00Z", user: { login: "me" }, repository_url: "https://api.github.com/repos/oss/upstream" }
      ] });
      throw new Error("Unexpected test URL.");
    });
    vi.stubGlobal("fetch", fetchMock);
    const activity = await collectGitHubActivity({ token: "t", year: 2024, timezone: "UTC", scope: "all" });
    expect(activity.statistics.commits).toBe(2);
    expect(activity.statistics.pullRequestsCreated).toBe(1);
    expect(activity.months[2]?.commits).toBe(1);
    expect(activity.months[4]?.commits).toBe(1);
    expect(activity.coverage).toEqual({ complete: true, repositoriesChecked: 2, repositoriesActive: 2, repositoriesIncomplete: 0 });
    expect(JSON.stringify(activity)).not.toMatch(/acme|upstream|sha/);
  });
});
