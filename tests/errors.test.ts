import { describe, expect, it } from "vitest";
import { permissionHint } from "../src/errors.js";

describe("permissionHint", () => {
  it("explains a root-owned bind mount created by Docker", () => {
    const hint = permissionHint("/output", 1000, 0);
    expect(hint).toContain("UID 1000");
    expect(hint).toContain("owned by UID 0");
    expect(hint).toContain("mkdir -p output");
    expect(hint).toContain(":Z");
  });

  it("omits the UID mismatch line when owner matches", () => {
    expect(permissionHint("/output", 1000, 1000)).not.toContain("owned by UID");
  });
});
