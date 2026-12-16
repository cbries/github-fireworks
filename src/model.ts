export type ActivitySource = "demo" | "github" | "offline";

export interface MonthlyActivity {
  month: number;
  commits: number;
  pullRequestsCreated: number;
  activeDays: number;
}

export interface Activity {
  schemaVersion: 1;
  source: ActivitySource;
  synthetic: boolean;
  year: number;
  timezone: string;
  period: { from: string; to: string };
  coverage: {
    complete: boolean;
    repositoriesChecked: number;
    repositoriesActive: number;
    repositoriesIncomplete: number;
  };
  statistics: {
    commits: number;
    pullRequestsCreated: number;
    activeDays: number;
    activeMonths: number;
  };
  technologies: Array<{ category: string; label: string; weight: number }>;
  months: MonthlyActivity[];
  storyEvents: Array<{ month: number; category: string; intensity: number }>;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const safeTechnologies = new Set(["C#", "Java", "JavaScript", "TypeScript", "Python", "Go", "Rust", "SQL", "HTML/CSS", "Docker", "Kubernetes"]);
const safeTechnologyCategories = new Set(["language", "database", "container", "frontend", "backend", "automation"]);
const safeStoryCategories = new Set(["automation", "milestone", "tests", "documentation", "refactoring", "delivery", "bugfix"]);

function boundedInteger(value: unknown, name: string, min: number, max: number): number {
  if (!Number.isInteger(value) || (value as number) < min || (value as number) > max) {
    throw new Error(`Invalid activity data: ${name} must be an integer from ${min} to ${max}.`);
  }
  return value as number;
}

function nonNegative(value: unknown, name: string): number {
  if (!Number.isInteger(value) || (value as number) < 0) {
    throw new Error(`Invalid activity data: ${name} must be a non-negative integer.`);
  }
  return value as number;
}

export function sanitizeActivity(value: unknown): Activity {
  if (!isRecord(value)) throw new Error("Invalid activity data: expected a JSON object.");
  if (value.schemaVersion !== 1) throw new Error("Unsupported activity schema version.");
  const year = boundedInteger(value.year, "year", 2008, 9998);
  const timezone = typeof value.timezone === "string" ? value.timezone : "UTC";
  try {
    new Intl.DateTimeFormat("en", { timeZone: timezone });
  } catch {
    throw new Error("Invalid activity data: timezone is not recognized.");
  }
  const period = isRecord(value.period) ? value.period : {};
  const from = typeof period.from === "string" ? period.from : `${year}-01-01T00:00:00.000Z`;
  const to = typeof period.to === "string" ? period.to : `${year}-12-31T23:59:59.999Z`;
  if (!Number.isFinite(Date.parse(from)) || !Number.isFinite(Date.parse(to))) {
    throw new Error("Invalid activity data: period dates must be valid ISO date strings.");
  }
  const coverage = isRecord(value.coverage) ? value.coverage : {};
  const rawStats = isRecord(value.statistics) ? value.statistics : {};
  const stats = {
    commits: nonNegative(rawStats.commits, "statistics.commits"),
    pullRequestsCreated: nonNegative(rawStats.pullRequestsCreated, "statistics.pullRequestsCreated"),
    activeDays: boundedInteger(rawStats.activeDays, "statistics.activeDays", 0, 366),
    activeMonths: boundedInteger(rawStats.activeMonths, "statistics.activeMonths", 0, 12)
  };
  const rawMonths = Array.isArray(value.months) ? value.months : [];
  const months = Array.from({ length: 12 }, (_, index) => {
    const raw = rawMonths.find((entry) => isRecord(entry) && entry.month === index + 1);
    if (!isRecord(raw)) {
      return { month: index + 1, commits: 0, pullRequestsCreated: 0, activeDays: 0 };
    }
    return {
      month: index + 1,
      commits: nonNegative(raw.commits, `months[${index}].commits`),
      pullRequestsCreated: nonNegative(raw.pullRequestsCreated, `months[${index}].pullRequestsCreated`),
      activeDays: boundedInteger(raw.activeDays, `months[${index}].activeDays`, 0, 31)
    };
  });
  const technologies = Array.isArray(value.technologies)
    ? value.technologies.flatMap((entry) => {
        if (!isRecord(entry) || typeof entry.category !== "string" || typeof entry.label !== "string") return [];
        if (!safeTechnologyCategories.has(entry.category) || !safeTechnologies.has(entry.label)) return [];
        if (!Number.isFinite(entry.weight) || (entry.weight as number) < 0 || (entry.weight as number) > 1) return [];
        return [{ category: entry.category, label: entry.label, weight: entry.weight as number }];
      }).slice(0, 20)
    : [];
  const storyEvents = Array.isArray(value.storyEvents)
    ? value.storyEvents.flatMap((entry) => {
        if (!isRecord(entry) || typeof entry.category !== "string") return [];
      if (!safeStoryCategories.has(entry.category)) return [];
        if (!Number.isInteger(entry.month) || (entry.month as number) < 1 || (entry.month as number) > 12) return [];
        if (!Number.isFinite(entry.intensity) || (entry.intensity as number) < 0 || (entry.intensity as number) > 1) return [];
      return [{ month: entry.month as number, category: entry.category, intensity: entry.intensity as number }];
      }).slice(0, 100)
    : [];

  return {
    schemaVersion: 1,
    source: value.source === "github" || value.source === "offline" ? value.source : "demo",
    synthetic: value.synthetic === true,
    year,
    timezone,
    period: { from, to },
    coverage: {
      complete: coverage.complete === true,
      repositoriesChecked: nonNegative(coverage.repositoriesChecked ?? 0, "coverage.repositoriesChecked"),
      repositoriesActive: nonNegative(coverage.repositoriesActive ?? 0, "coverage.repositoriesActive"),
      repositoriesIncomplete: nonNegative(coverage.repositoriesIncomplete ?? 0, "coverage.repositoriesIncomplete")
    },
    statistics: stats,
    technologies,
    months,
    storyEvents
  };
}

export function createDemoActivity(year: number): Activity {
  const months = Array.from({ length: 12 }, (_, index) => {
    const wave = Math.max(0, Math.sin((index / 12) * Math.PI * 2 - 0.9));
    const commits = Math.round(24 + wave * 52 + ((index * 17) % 23));
    const pullRequestsCreated = Math.round(4 + wave * 13 + ((index * 7) % 8));
    const activeDays = Math.min(26, 11 + Math.round(wave * 10) + (index % 5));
    return { month: index + 1, commits, pullRequestsCreated, activeDays };
  });
  return sanitizeActivity({
    schemaVersion: 1,
    source: "demo",
    synthetic: true,
    year,
    timezone: "UTC",
    period: { from: `${year}-01-01T00:00:00.000Z`, to: `${year}-12-31T23:59:59.999Z` },
    coverage: { complete: true, repositoriesChecked: 8, repositoriesActive: 6, repositoriesIncomplete: 0 },
    statistics: {
      commits: months.reduce((sum, item) => sum + item.commits, 0),
      pullRequestsCreated: months.reduce((sum, item) => sum + item.pullRequestsCreated, 0),
      activeDays: Math.min(366, months.reduce((sum, item) => sum + item.activeDays, 0)),
      activeMonths: 12
    },
    technologies: [
      { category: "backend", label: "TypeScript", weight: 0.48 },
      { category: "database", label: "Data", weight: 0.27 },
      { category: "automation", label: "CI", weight: 0.25 }
    ],
    months,
    storyEvents: [{ month: 8, category: "milestone", intensity: 0.82 }]
  });
}
