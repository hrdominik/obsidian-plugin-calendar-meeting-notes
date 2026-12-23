import {
  MatchingRule,
  MatchingRulesConfig,
  ProjectEntry,
  RuleMatchField,
  RuleMatchKind,
  RulesParseResult,
} from "./types";

export const EMPTY_RULES_CONFIG: MatchingRulesConfig = {
  version: 1,
  projects: [],
  rules: [],
};

const RULES_GUIDE = {
  purpose: "Project matching for calendar meeting notes (version: 1). Keys starting with '_' are documentation only.",
  matching_order: [
    "1. Project explicitTokens in the title (case-insensitive, token boundaries).",
    "2. Bracketed project ID, name or folder: [project] or (project).",
    "3. Enabled rules, lowest priority number first; ties across projects require a choice.",
    "4. Project name or vault folder in the title.",
    "5. Ambiguous matches require a sidebar selection; unmatched events use the fallback folder.",
  ],
  rule_fields: {
    id: "Unique rule identifier.",
    name: "Display label, e.g. 'Project Alpha weekly sync'.",
    priority: "Lower numbers run first, e.g. 10 before 20.",
    field: "title, titleOrNotes, notes or calendarName.",
    matchKind: "contains or regex; both are case-insensitive.",
    pattern: "Search text or JavaScript regex. Escape backslashes twice in JSON.",
    projectId: 'Project ID as a string or { "rawValue": "project-alpha" }.',
    areaText: "Optional text available as {{areaText}} in templates.",
    workPackageId: "Optional metadata preserved in JSON; not used for note routing or templates.",
    enabled: "true or false.",
  },
  project_fields: {
    projectId: "Unique ID matching the projectId referenced by rules.",
    name: "Display name used in filenames and title matching.",
    vaultFolder: "Replacement for {{project}} in the project folder pattern.",
    targetFolder: "Optional vault-relative folder overriding the project folder pattern.",
    tag: "Optional text available as {{projectTag}} in templates.",
    explicitTokens: "Optional title aliases, e.g. ['ALPHA', 'PRJ-100'].",
  },
};

function extractRawId(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (value && typeof value === "object") {
    const raw = (value as Record<string, unknown>).rawValue;
    if (typeof raw === "string") return raw.trim();
  }
  return "";
}

function normalizeField(raw: unknown): RuleMatchField {
  if (raw === "title" || raw === "titleOrNotes" || raw === "notes" || raw === "calendarName") {
    return raw;
  }
  if (raw === "titleAndNotes") return "titleOrNotes";
  return "title";
}

function normalizeMatchKind(raw: unknown): RuleMatchKind {
  return raw === "contains" ? "contains" : "regex";
}

export function serializeMatchingRules(config: MatchingRulesConfig): string {
  const serializedRules = config.rules.map((r) => {
    const out: Record<string, unknown> = {
      id: r.id,
      name: r.name,
      priority: r.priority,
      field: r.field,
      matchKind: r.matchKind,
      pattern: r.pattern,
      projectId: { rawValue: r.projectId },
    };
    if (r.areaText) out.areaText = r.areaText;
    if (r.workPackageId) out.workPackageId = { rawValue: r.workPackageId };
    out.enabled = r.enabled;
    return out;
  });

  const payload = {
    _guide: RULES_GUIDE,
    version: config.version || 1,
    projects: config.projects,
    rules: serializedRules,
  };
  return JSON.stringify(payload, null, 2) + "\n";
}

export function createSampleRulesJson(initialConfig?: MatchingRulesConfig): string {
  if (initialConfig && (initialConfig.projects.length > 0 || initialConfig.rules.length > 0)) {
    return serializeMatchingRules(initialConfig);
  }
  const sample: MatchingRulesConfig = {
    version: 1,
    projects: [
      {
        projectId: "project-alpha",
        name: "ProjectAlpha",
        vaultFolder: "project-alpha",
        tag: "#ProjectAlpha",
        explicitTokens: ["PA", "PRJ-1042"],
      },
    ],
    rules: [
      {
        id: "A1000001-0000-4000-8000-000000000001",
        name: "ProjectAlpha – Weekly Sync",
        priority: 10,
        field: "titleOrNotes",
        matchKind: "contains",
        pattern: "Alpha Sync",
        projectId: "project-alpha",
        areaText: null,
        workPackageId: null,
        enabled: true,
      },
    ],
  };
  return serializeMatchingRules(sample);
}

export function parseMatchingRules(rawJson: string): RulesParseResult {
  const warnings: string[] = [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch (err) {
    return {
      config: EMPTY_RULES_CONFIG,
      warnings: [`Invalid JSON in rules file: ${(err as Error).message}`],
    };
  }

  if (!parsed || typeof parsed !== "object") {
    return {
      config: EMPTY_RULES_CONFIG,
      warnings: ["Rules file must contain a JSON object."],
    };
  }

  const obj = parsed as Record<string, unknown>;
  const version =
    typeof obj.version === "number"
      ? obj.version
      : typeof obj.schemaVersion === "number"
      ? obj.schemaVersion
      : 1;

  const projects: ProjectEntry[] = [];
  if (Array.isArray(obj.projects)) {
    for (const item of obj.projects) {
      if (!item || typeof item !== "object") continue;
      const p = item as Record<string, unknown>;
      const projectId = extractRawId(p.projectId);
      if (!projectId || typeof p.name !== "string" || typeof p.vaultFolder !== "string") {
        warnings.push("Skipped project entry: missing projectId, name or vaultFolder.");
        continue;
      }
      projects.push({
        projectId,
        name: p.name.trim(),
        vaultFolder: p.vaultFolder.trim(),
        targetFolder:
          typeof p.targetFolder === "string" && p.targetFolder.trim()
            ? p.targetFolder.trim()
            : undefined,
        tag: typeof p.tag === "string" && p.tag.trim() ? p.tag.trim() : undefined,
        explicitTokens: Array.isArray(p.explicitTokens)
          ? p.explicitTokens.filter((t): t is string => typeof t === "string" && t.trim().length > 0)
          : [],
      });
    }
  }

  const rules: MatchingRule[] = [];
  if (Array.isArray(obj.rules)) {
    for (const item of obj.rules) {
      if (!item || typeof item !== "object") continue;
      const r = item as Record<string, unknown>;
      const id = typeof r.id === "string" && r.id.trim() ? r.id.trim() : `rule-${rules.length + 1}`;
      const pattern = typeof r.pattern === "string" ? r.pattern : "";
      const projectId = extractRawId(r.projectId);
      const name = typeof r.name === "string" && r.name.trim() ? r.name.trim() : pattern || id;
      const matchKind = normalizeMatchKind(r.matchKind ?? r.matchType);
      const field = normalizeField(r.field ?? r.matchField);
      const priority = typeof r.priority === "number" ? r.priority : 100;
      const enabled = typeof r.enabled === "boolean" ? r.enabled : true;
      const areaText = typeof r.areaText === "string" && r.areaText.trim() ? r.areaText.trim() : null;
      const workPackageId = extractRawId(r.workPackageId) || null;

      if (!pattern || !projectId) {
        warnings.push(`Skipped rule "${name}": missing pattern or projectId.`);
        continue;
      }
      if (matchKind === "regex") {
        try {
          new RegExp(pattern, "i");
        } catch (err) {
          warnings.push(`Rule "${name}" has an invalid regex "${pattern}": ${(err as Error).message}`);
          continue;
        }
      }

      rules.push({
        id,
        name,
        priority,
        field,
        matchKind,
        pattern,
        projectId,
        areaText,
        workPackageId,
        enabled,
      });
    }
  }

  return {
    config: { version, projects, rules },
    warnings,
  };
}
