import { describe, expect, it } from "vitest";
import { selectRepositories } from "../src/github.js";

const repo = (id: number, owner: string, name: string, type: "User" | "Organization") =>
  ({ id, name, fork: false, archived: false, owner: { login: owner, type } });

const repos = [
  repo(1, "me", "dotfiles", "User"),
  repo(2, "acme", "api", "Organization"),
  repo(3, "acme", "web", "Organization"),
  repo(4, "other-org", "lib", "Organization"),
  repo(5, "friend", "shared", "User"),
  repo(2, "acme", "api", "Organization")
];
const ids = (list: Array<{ id: number }>) => list.map((item) => item.id).sort();

describe("selectRepositories", () => {
  it("dedupes by id and follows personal/org/all scope semantics", () => {
    expect(ids(selectRepositories(repos, { scope: "all", userLogin: "me" }))).toEqual([1, 2, 3, 4, 5]);
    expect(ids(selectRepositories(repos, { scope: "personal", userLogin: "Me" }))).toEqual([1]);
    expect(ids(selectRepositories(repos, { scope: "org", userLogin: "me" }))).toEqual([2, 3, 4]);
  });

  it("restricts organizations to the allowlist and lets exclusions win", () => {
    expect(ids(selectRepositories(repos, { scope: "org", userLogin: "me", organizations: ["ACME"] }))).toEqual([2, 3]);
    expect(ids(selectRepositories(repos, {
      scope: "all", userLogin: "me", organizations: ["acme"], exclude: ["acme/web", "friend"]
    }))).toEqual([1, 2]);
  });
});
