import { describe, expect, it } from "vitest";
import { createDemoActivity, sanitizeActivity } from "../src/model.js";

describe("anonymized activity model", () => {
  it("creates reproducible synthetic activity with twelve monthly buckets", () => {
    const first = createDemoActivity(2026);
    const second = createDemoActivity(2026);
    expect(first).toEqual(second);
    expect(first.synthetic).toBe(true);
    expect(first.months).toHaveLength(12);
    expect(first.statistics.activeMonths).toBe(12);
  });

  it("drops repository metadata, injected labels, and unsupported story claims", () => {
    const source = createDemoActivity(2026) as unknown as Record<string, unknown>;
    const unsafe = sanitizeActivity({
      ...source,
      repositoryName: "PRIVATE_CUSTOMER_REPO",
      profileEmail: "person@example.invalid",
      technologies: [
        { category: "backend", label: "TypeScript", weight: 0.5 },
        { category: "backend", label: "PRIVATE_CUSTOMER_REPO", weight: 0.5 }
      ],
      storyEvents: [
        { month: 1, category: "tests", intensity: 0.4 },
        { month: 1, category: "INTERNAL_INCIDENT_4291", intensity: 1 }
      ]
    });
    const serialized = JSON.stringify(unsafe);
    expect(serialized).not.toContain("PRIVATE_CUSTOMER_REPO");
    expect(serialized).not.toContain("person@example.invalid");
    expect(serialized).not.toContain("INTERNAL_INCIDENT_4291");
    expect(unsafe.technologies).toEqual([{ category: "backend", label: "TypeScript", weight: 0.5 }]);
  });

  it("rejects malformed counts and unknown schema versions", () => {
    const activity = createDemoActivity(2026);
    expect(() => sanitizeActivity({ ...activity, schemaVersion: 999 })).toThrow("Unsupported activity schema version.");
    expect(() => sanitizeActivity({ ...activity, statistics: { ...activity.statistics, commits: -1 } }))
      .toThrow("statistics.commits must be a non-negative integer.");
  });
});
