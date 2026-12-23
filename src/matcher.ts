import {
  AutoSeriesRule,
  CalendarEvent,
  MatchingRulesConfig,
  MatchResult,
  ProjectEntry,
} from "./types";

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function uniqueProjects(list: ProjectEntry[]): ProjectEntry[] {
  const seen = new Map<string, ProjectEntry>();
  for (const p of list) {
    if (!seen.has(p.projectId)) seen.set(p.projectId, p);
  }
  return Array.from(seen.values());
}

function matchesTokenInTitle(title: string, rawToken: string): boolean {
  const trimmed = rawToken.trim();
  if (!trimmed) return false;

  if (/^[\[\(\{].*[\]\)\}]$/.test(trimmed)) {
    if (title.toLowerCase().includes(trimmed.toLowerCase())) return true;
    const inner = trimmed.slice(1, -1).trim();
    if (!inner) return false;
    return new RegExp(`(^|[^\\p{L}\\p{N}_])${escapeRegExp(inner)}([^\\p{L}\\p{N}_]|$)`, "iu").test(title);
  }

  return new RegExp(`(^|[^\\p{L}\\p{N}_])${escapeRegExp(trimmed)}([^\\p{L}\\p{N}_]|$)`, "iu").test(title);
}

/**
 * Deterministische Projekt-Erkennung:
 * 1. Explizite Suchbegriffe/Kürzel (`projects[].explicitTokens`) im Titel
 * 2. Geklammerte Kennung (`[...]`, `(...)`) gegen bekannte Projekte
 * 3. Aktive Regeln aus `rules` (`enabled: true`), sortiert nach `priority` (kleiner = höher)
 * 4. Projektname oder Ordnername frei im Titel
 * 5. Mehrdeutigkeit auf gleicher Stufe → `ambiguous`; sonst `unmatched`
 */
export function matchEventProject(
  event: Pick<CalendarEvent, "title" | "notesText"> & { calendarName?: string },
  config: MatchingRulesConfig
): MatchResult {
  const title = event.title || "";
  const notes = event.notesText ?? "";
  const calendarName = event.calendarName ?? "";
  const titleOrNotes = `${title}\n${notes}`;

  const byId = new Map(config.projects.map((p) => [p.projectId, p]));

  // 1. Explicit tokens
  const explicitHits: ProjectEntry[] = [];
  for (const project of config.projects) {
    for (const token of project.explicitTokens ?? []) {
      if (matchesTokenInTitle(title, token)) {
        explicitHits.push(project);
        break;
      }
    }
  }
  const uniqueExplicit = uniqueProjects(explicitHits);
  if (uniqueExplicit.length === 1) {
    const p = uniqueExplicit[0];
    return {
      kind: "matched",
      project: p,
      projectId: p.projectId,
      displayName: p.name,
      source: "explicitToken",
    };
  }
  if (uniqueExplicit.length > 1) {
    return {
      kind: "ambiguous",
      candidates: uniqueExplicit.map((p) => ({ projectId: p.projectId, displayName: p.name, project: p })),
      reason: "Multiple project aliases found in the title.",
    };
  }

  // 2. Geklammerte Kennung `[...]` oder `(...)`
  const bracketMatches = Array.from(title.matchAll(/[\[\(]([^\]\)]+)[\]\)]/g)).map((m) =>
    m[1].trim().toLowerCase()
  );
  if (bracketMatches.length > 0) {
    const bracketHits: ProjectEntry[] = [];
    for (const token of bracketMatches) {
      for (const project of config.projects) {
        if (
          project.projectId.toLowerCase() === token ||
          project.vaultFolder.toLowerCase() === token ||
          project.name.toLowerCase() === token
        ) {
          bracketHits.push(project);
        }
      }
    }
    const uniqueBracket = uniqueProjects(bracketHits);
    if (uniqueBracket.length === 1) {
      const p = uniqueBracket[0];
      return {
        kind: "matched",
        project: p,
        projectId: p.projectId,
        displayName: p.name,
        source: "bracketToken",
      };
    }
    if (uniqueBracket.length > 1) {
      return {
        kind: "ambiguous",
        candidates: uniqueBracket.map((p) => ({ projectId: p.projectId, displayName: p.name, project: p })),
        reason: "Multiple project identifiers found in the title.",
      };
    }
  }

  // 3. Priorisierte aktive Regeln
  const activeRules = config.rules.filter((r) => r.enabled).sort((a, b) => a.priority - b.priority);
  let idx = 0;
  while (idx < activeRules.length) {
    const currentPriority = activeRules[idx].priority;
    const tierHits: Array<{
      projectId: string;
      project: ProjectEntry | null;
      displayName: string;
      ruleId: string;
      ruleName: string;
      areaText?: string | null;
      workPackageId?: string | null;
    }> = [];

    while (idx < activeRules.length && activeRules[idx].priority === currentPriority) {
      const rule = activeRules[idx];
      idx++;

      let haystack = title;
      if (rule.field === "titleOrNotes") haystack = titleOrNotes;
      else if (rule.field === "notes") haystack = notes;
      else if (rule.field === "calendarName") haystack = calendarName;

      let matched = false;
      if (rule.matchKind === "contains") {
        matched = haystack.toLowerCase().includes(rule.pattern.toLowerCase());
      } else {
        try {
          matched = new RegExp(rule.pattern, "i").test(haystack);
        } catch {
          matched = false;
        }
      }

      if (matched) {
        const proj = byId.get(rule.projectId) ?? null;
        tierHits.push({
          projectId: rule.projectId,
          project: proj,
          displayName: proj?.name ?? rule.name,
          ruleId: rule.id,
          ruleName: rule.name,
          areaText: rule.areaText ?? null,
          workPackageId: rule.workPackageId ?? null,
        });
      }
    }

    if (tierHits.length > 0) {
      const uniqueIds = new Map<string, (typeof tierHits)[number]>();
      for (const h of tierHits) {
        if (!uniqueIds.has(h.projectId)) uniqueIds.set(h.projectId, h);
      }
      if (uniqueIds.size === 1) {
        const hit = Array.from(uniqueIds.values())[0];
        return {
          kind: "matched",
          project: hit.project,
          projectId: hit.projectId,
          displayName: hit.displayName,
          areaText: hit.areaText,
          workPackageId: hit.workPackageId,
          source: "rule",
          ruleId: hit.ruleId,
          ruleName: hit.ruleName,
        };
      }
      return {
        kind: "ambiguous",
        candidates: Array.from(uniqueIds.values()).map((h) => ({
          projectId: h.projectId,
          displayName: h.displayName,
          project: h.project,
        })),
        reason: `Multiple rules with the same priority (${currentPriority}) match different projects.`,
      };
    }
  }

  // 4. Projektname oder Ordnername frei im Titel
  const nameHits: ProjectEntry[] = [];
  for (const project of config.projects) {
    const candidates = [project.name, project.vaultFolder].filter((s) => s.length >= 2);
    for (const candidate of candidates) {
      if (matchesTokenInTitle(title, candidate)) {
        nameHits.push(project);
        break;
      }
    }
  }
  const uniqueNames = uniqueProjects(nameHits);
  if (uniqueNames.length === 1) {
    const p = uniqueNames[0];
    return {
      kind: "matched",
      project: p,
      projectId: p.projectId,
      displayName: p.name,
      source: "projectName",
    };
  }
  if (uniqueNames.length > 1) {
    return {
      kind: "ambiguous",
      candidates: uniqueNames.map((p) => ({ projectId: p.projectId, displayName: p.name, project: p })),
      reason: "Multiple project names found in the title.",
    };
  }

  return { kind: "unmatched" };
}

export function normalizeTitleForSeries(title: string): string {
  return title.trim().toLowerCase().replace(/\s+/g, " ");
}

export function findMatchingAutoSeriesRule(
  event: Pick<CalendarEvent, "calendarId" | "seriesId" | "title">,
  rules: AutoSeriesRule[]
): AutoSeriesRule | undefined {
  if (event.seriesId) {
    const bySeries = rules.find(
      (r) =>
        r.matchMode === "seriesId" &&
        r.calendarId === event.calendarId &&
        r.seriesId === event.seriesId
    );
    if (bySeries) return bySeries;
  }
  const norm = normalizeTitleForSeries(event.title);
  return rules.find(
    (r) =>
      r.matchMode === "normalizedTitle" &&
      r.calendarId === event.calendarId &&
      r.normalizedTitle === norm
  );
}
