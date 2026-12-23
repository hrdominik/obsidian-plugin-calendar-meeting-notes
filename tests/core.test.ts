import { describe, it, expect } from "vitest";
import { parseMatchingRules, createSampleRulesJson, serializeMatchingRules } from "../src/rules";
import { matchEventProject, findMatchingAutoSeriesRule } from "../src/matcher";
import { cleanInviteBody } from "../src/cleaner";
import { buildNoteTargetPath, resolveProjectFolderPath } from "../src/naming";
import { renderMeetingNote } from "../src/template";
import { AutoSeriesRule, CalendarEvent, DEFAULT_SETTINGS } from "../src/types";

describe("rules & matcher", () => {
  const baseRules = parseMatchingRules(
    JSON.stringify({
      schemaVersion: 1,
      projects: [
        {
          projectId: "proj-a",
          name: "ProjectA",
          vaultFolder: "project-a",
          tag: "#ProjectA",
          explicitTokens: ["PA", "PRJ-100"],
        },
        {
          projectId: "proj-b",
          name: "ProjectB",
          vaultFolder: "project-b",
          tag: "#ProjectB",
          explicitTokens: ["PB"],
        },
      ],
      rules: [
        {
          id: "r1",
          priority: 10,
          matchField: "title",
          matchType: "regex",
          pattern: "\\balpha\\b",
          projectId: "proj-a",
        },
        {
          id: "r2",
          priority: 10,
          matchField: "title",
          matchType: "contains",
          pattern: "shared",
          projectId: "proj-a",
        },
        {
          id: "r3",
          priority: 10,
          matchField: "title",
          matchType: "contains",
          pattern: "shared",
          projectId: "proj-b",
        },
      ],
    })
  ).config;

  it("parst und matcht das version 1 schema (version, projectId.rawValue, field, matchKind, areaText, enabled)", () => {
    const rulesJson = JSON.stringify({
      version: 1,
      rules: [
        {
          id: "A1000001-0000-4000-8000-000000000001",
          name: "Project Alpha – Design review",
          priority: 10,
          field: "titleOrNotes",
          matchKind: "regex",
          pattern: "\\b(Architecture|Review:|Design review)\\b",
          projectId: { rawValue: "10000000-0000-4000-8000-000000000001" },
          areaText: "Design",
          enabled: true,
        },
        {
          id: "A1000002-0000-4000-8000-000000000002",
          name: "Deaktivierte Regel",
          priority: 1,
          field: "title",
          matchKind: "contains",
          pattern: "Design review",
          projectId: { rawValue: "00000000-0000-0000-0000-000000000000" },
          enabled: false,
        },
      ],
    });

    const parsed = parseMatchingRules(rulesJson);
    expect(parsed.warnings).toHaveLength(0);
    expect(parsed.config.version).toBe(1);
    expect(parsed.config.rules).toHaveLength(2);

    const match = matchEventProject(
      { title: "Abstimmung", notesText: "Thema: Design review für Landing Zone" },
      parsed.config
    );
    expect(match.kind).toBe("matched");
    if (match.kind === "matched") {
      expect(match.projectId).toBe("10000000-0000-4000-8000-000000000001");
      expect(match.areaText).toBe("Design");
      expect(match.project).toBeNull(); // noch keinem Vault-Ordner zugeordnet
    }

    // Round-trip Serialisierung behält version 1 structure bei
    const serialized = JSON.parse(serializeMatchingRules(parsed.config));
    expect(serialized.version).toBe(1);
    expect(serialized.rules[0].projectId).toEqual({ rawValue: "10000000-0000-4000-8000-000000000001" });
    expect(serialized.rules[0].field).toBe("titleOrNotes");
    expect(serialized.rules[0].matchKind).toBe("regex");
    expect(serialized.rules[0].areaText).toBe("Design");
    expect(serialized.rules[0].enabled).toBe(true);
  });

  it("erkennt Projekt im Titel mit [project-a]-Klammern", () => {
    const res = matchEventProject({ title: "[project-a] Architektur Review", notesText: null }, baseRules);
    expect(res.kind).toBe("matched");
    if (res.kind === "matched") {
      expect(res.projectId).toBe("proj-a");
    }
  });

  it("erkennt Projekt im Titel auch ohne Klammern (Projektname oder Kürzel)", () => {
    const byName = matchEventProject({ title: "ProjectA: Architektur Review", notesText: null }, baseRules);
    expect(byName.kind).toBe("matched");
    if (byName.kind === "matched") {
      expect(byName.projectId).toBe("proj-a");
    }

    const byToken = matchEventProject({ title: "Sync PA Woche 12", notesText: null }, baseRules);
    expect(byToken.kind).toBe("matched");
    if (byToken.kind === "matched") {
      expect(byToken.projectId).toBe("proj-a");
    }
  });

  it("erkennt Regex-Regel im Titel", () => {
    const res = matchEventProject({ title: "Weekly Alpha Sync", notesText: null }, baseRules);
    expect(res.kind).toBe("matched");
    if (res.kind === "matched") {
      expect(res.projectId).toBe("proj-a");
      expect(res.source).toBe("rule");
    }
  });

  it("löst Mehrdeutigkeit auf gleicher Priorität nicht still auf", () => {
    const res = matchEventProject({ title: "Shared Planning", notesText: null }, baseRules);
    expect(res.kind).toBe("ambiguous");
    if (res.kind === "ambiguous") {
      expect(res.candidates.map((c) => c.projectId)).toEqual(["proj-a", "proj-b"]);
    }
  });

  it("liefert unmatched bei unbekanntem Meeting", () => {
    const res = matchEventProject({ title: "Kaffee mit Max", notesText: null }, baseRules);
    expect(res.kind).toBe("unmatched");
  });

  it("fängt ungültiges Regex sauber als Warnung ab", () => {
    const parsed = parseMatchingRules(
      JSON.stringify({
        schemaVersion: 1,
        projects: [{ projectId: "p1", name: "P1", vaultFolder: "p1" }],
        rules: [{ id: "bad", priority: 1, matchField: "title", matchType: "regex", pattern: "[unclosed", projectId: "p1" }],
      })
    );
    expect(parsed.config.rules).toHaveLength(0);
    expect(parsed.warnings.length).toBeGreaterThan(0);
  });

  it("serialisiert _guide in rules.json und parst sie wieder fehlerfrei", () => {
    const json = serializeMatchingRules(baseRules);
    expect(json).toContain('"_guide"');
    const reparsed = parseMatchingRules(json);
    expect(reparsed.warnings).toHaveLength(0);
    expect(reparsed.config.projects).toHaveLength(2);
    expect(reparsed.config.rules).toHaveLength(3);
  });

  it("erzeugt valide Beispiel-Regeldatei", () => {
    const res = parseMatchingRules(createSampleRulesJson());
    expect(res.warnings).toHaveLength(0);
    expect(res.config.projects).toHaveLength(1);
  });
});

describe("InviteBodyCleaner", () => {
  it("schneidet Microsoft Teams Footer sauber ab und behält Agenda", () => {
    const raw = `Agenda:
- Punkt 1
- Punkt 2

________________________________________________________________________________
Microsoft Teams-Besprechung
Nehmen Sie auf dem Computer teil
Klicken Sie hier, um an der Besprechung teilzunehmen`;

    expect(cleanInviteBody(raw, true)).toBe("Agenda:\n- Punkt 1\n- Punkt 2");
  });

  it("liefert leeren String wenn nur Zoom-Footer enthalten ist", () => {
    const raw = `Join Zoom Meeting
https://example.invalid/meeting
Meeting ID: 123 456 789`;
    expect(cleanInviteBody(raw, true)).toBe("");
  });

  it("schneidet E-Mail-Signaturen, Grußformeln und Weiterleitungen ab", () => {
    const raw = `Hallo zusammen,
wir besprechen heute die Architektur.

Mit freundlichen Grüßen
Max Mustermann
Example role | person@example.invalid`;

    expect(cleanInviteBody(raw, true)).toBe("Hallo zusammen,\nwir besprechen heute die Architektur.");
  });
});

describe("naming & template", () => {
  const project = {
    projectId: "proj-a",
    name: "ProjectA",
    vaultFolder: "project-a",
    tag: "#ProjectA",
    explicitTokens: ["PA"],
  };

  it("unterstützt generalisierte Ordnermuster mit {{project}} und optionales targetFolder", () => {
    expect(resolveProjectFolderPath("Kunden/{{project}}/Meetings", "acme")).toBe("Kunden/acme/Meetings");
    expect(resolveProjectFolderPath("{{project}}", "acme")).toBe("acme");

    const sidequest = buildNoteTargetPath({
      dateYMD: "2026-12-21",
      title: "Planning Sync",
      project: {
        projectId: "sq-1",
        name: "Example Initiative",
        vaultFolder: "Example Initiative",
        targetFolder: "initiatives/Example Initiative/meeting-notes",
      },
      settings: DEFAULT_SETTINGS,
    });
    expect(sidequest.fullPath).toBe(
      "initiatives/Example Initiative/meeting-notes/2026-12-21 Example Initiative - Planning Sync.md"
    );
  });

  it("baut Projekt-Ablagepfad mit bereinigtem [project-a]- oder ProjectA:-Prefix", () => {
    const targetBracket = buildNoteTargetPath({
      dateYMD: "2026-12-21",
      title: "[project-a] Architektur: API/Design",
      project,
      settings: DEFAULT_SETTINGS,
    });
    expect(targetBracket.fullPath).toBe(
      "projects/project-a/meeting-notes/2026-12-21 ProjectA - Architektur API Design.md"
    );

    const targetColon = buildNoteTargetPath({
      dateYMD: "2026-12-21",
      title: "ProjectA: Sprint Review",
      project,
      settings: DEFAULT_SETTINGS,
    });
    expect(targetColon.fullPath).toBe(
      "projects/project-a/meeting-notes/2026-12-21 ProjectA - Sprint Review.md"
    );

    const targetSpace = buildNoteTargetPath({
      dateYMD: "2026-12-20",
      title: "ProjectA Sync",
      project,
      settings: DEFAULT_SETTINGS,
    });
    expect(targetSpace.fullPath).toBe(
      "projects/project-a/meeting-notes/2026-12-20 ProjectA - Sync.md"
    );

    const targetMailPrefixes = buildNoteTargetPath({
      dateYMD: "2026-12-20",
      title: "AW: FW: RE: [project-a] Abstimmung",
      project,
      settings: DEFAULT_SETTINGS,
    });
    expect(targetMailPrefixes.fullPath).toBe(
      "projects/project-a/meeting-notes/2026-12-20 ProjectA - Abstimmung.md"
    );
  });

  it("baut Fallback-Pfad meeting-notes/ bei unbekanntem Projekt", () => {
    const target = buildNoteTargetPath({
      dateYMD: "2026-12-21",
      title: "Ad-hoc Abstimmung",
      project: null,
      settings: DEFAULT_SETTINGS,
    });
    expect(target.fullPath).toBe("meeting-notes/2026-12-21 Ad-hoc Abstimmung.md");
  });

  it("rendert YAML-Frontmatter und Invite-Block", () => {
    const ev: CalendarEvent = {
      instanceId: "CAL|EXT|2026-12-21T09:00:00Z",
      seriesId: "CAL|EXT",
      isRecurring: true,
      calendarId: "CAL",
      calendarName: "Arbeit",
      title: "Architektur Review",
      startISO: "2026-12-21T10:00:00+01:00",
      endISO: "2026-12-21T11:00:00+01:00",
      isAllDay: false,
      eventStatus: "confirmed",
      participantStatus: "accepted",
      availability: "busy",
      notesText: "Agenda: Schnittstellen",
      changeFingerprint: "abcd1234abcd1234",

    };
    const md = renderMeetingNote({
      event: ev,
      dateYMD: "2026-12-21",
      project,
      cleanedInvite: "Agenda: Schnittstellen",
    });
    expect(md).toContain('calendar_instance_id: "CAL|EXT|2026-12-21T09:00:00Z"');
    expect(md).toContain("<!-- cmn-invite:start -->\nAgenda: Schnittstellen\n<!-- cmn-invite:end -->");
    expect(md).toContain("## Notes");
    expect(md).toContain("Date: 2026-12-21");
    expect(md).not.toContain("Datum:");
  });

  it("ergänzt Tracking-Frontmatter und fügt Einladungstext in ## Agenda eines eigenen Templates ein", () => {
    const ev: CalendarEvent = {
      instanceId: "CAL|EXT|2026-12-21T09:00:00Z",
      seriesId: "CAL|EXT",
      isRecurring: true,
      calendarId: "CAL",
      calendarName: "Arbeit",
      title: "Architektur Review",
      startISO: "2026-12-21T10:00:00+01:00",
      endISO: "2026-12-21T11:00:00+01:00",
      isAllDay: false,
      eventStatus: "confirmed",
      participantStatus: "accepted",
      availability: "busy",
      notesText: "1. Status\n2. Risiken",
      changeFingerprint: "abcd1234abcd1234",

    };

    const customWithAgenda = `---
type: meeting
Date:
---
# Mein Template

## Agenda

## Notizen
`;

    const mdAgenda = renderMeetingNote({
      event: ev,
      dateYMD: "2026-12-21",
      project,
      cleanedInvite: "1. Status\n2. Risiken",
      customTemplate: customWithAgenda,
    });
    expect(mdAgenda).toContain("type: meeting");
    expect(mdAgenda).toContain("Date: 2026-12-21");
    expect(mdAgenda).not.toContain("meeting_start");
    expect(mdAgenda).not.toContain("calendar_series_id");
    expect(mdAgenda).not.toContain("calendar_fingerprint");
    expect(mdAgenda).not.toContain("area:");
    expect(mdAgenda).toContain('calendar_instance_id: "CAL|EXT|2026-12-21T09:00:00Z"');
    expect(mdAgenda).toContain("## Agenda\n<!-- cmn-invite:start -->\n1. Status\n2. Risiken\n<!-- cmn-invite:end -->");

    const customWithoutAgenda = `---
type: meeting
---
# Nur Notizen
`;
    const mdNoAgenda = renderMeetingNote({
      event: ev,
      dateYMD: "2026-12-21",
      project,
      cleanedInvite: "1. Status",
      customTemplate: customWithoutAgenda,
    });
    const legacy = renderMeetingNote({
      event: ev,
      dateYMD: "2026-12-21",
      project,
      cleanedInvite: "",
      customTemplate: "---\nDatum: 2020-01-01\n---\n# Legacy note",
    });
    expect(legacy).toContain("Datum: 2020-01-01");
    expect(legacy).not.toMatch(/^Date:/m);

    expect(mdNoAgenda).toContain('calendar_instance_id: "CAL|EXT|2026-12-21T09:00:00Z"');
    expect(mdNoAgenda).toContain("---\n\n<!-- cmn-invite:start -->\n1. Status\n<!-- cmn-invite:end -->\n\n# Nur Notizen");
  });
});

describe("AutoSeriesRule matching", () => {
  const rules: AutoSeriesRule[] = [
    {
      id: "s1",
      action: "autoCreate",
      matchMode: "seriesId",
      calendarId: "CAL-1",
      seriesId: "CAL-1|SER-1",
      displayLabel: "Weekly",
      createdAtISO: "2026-12-20T00:00:00Z",
    },
  ];

  it("matcht über stabile seriesId und nicht auf fremde Kalender", () => {
    expect(
      findMatchingAutoSeriesRule({ calendarId: "CAL-1", seriesId: "CAL-1|SER-1", title: "Weekly (verschoben)" }, rules)
    ).toBeDefined();
    expect(
      findMatchingAutoSeriesRule({ calendarId: "CAL-2", seriesId: "CAL-1|SER-1", title: "Weekly" }, rules)
    ).toBeUndefined();
  });
});
