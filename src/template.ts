import { CalendarEvent, ProjectEntry } from "./types";

export const DEFAULT_TEMPLATE = `---
Date: {{date}}
calendar_instance_id: "{{instanceId}}"
project: "{{projectName}}"
---
# {{date}} – {{title}}

## Agenda
<!-- cmn-invite:start -->
{{inviteBlock}}
<!-- cmn-invite:end -->

## Notes

## Tasks
`;

function formatTimeHM(iso: string): string {
  const m = /T(\d{2}:\d{2})/.exec(iso);
  return m ? m[1] : "";
}

function escapeYamlString(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function ensureMinimalFrontmatter(
  markdown: string,
  params: { dateYMD: string; instanceId: string; projectName: string }
): string {
  const { dateYMD, instanceId, projectName } = params;
  const fmMatch = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(markdown);

  if (fmMatch) {
    let existingBody = fmMatch[1];

    // Bestehendes Datum/Date-Feld erkennen und ggf. leeren Wert befüllen
    const dateFieldRe = /^(datum|date)\s*:[ \t]*(.*)$/im;
    const dateMatch = dateFieldRe.exec(existingBody);
    const missingLines: string[] = [];

    if (dateMatch) {
      if (!dateMatch[2].trim()) {
        existingBody = existingBody.replace(dateFieldRe, `$1: ${dateYMD}`);
      }
    } else {
      missingLines.push(`Date: ${dateYMD}`);
    }

    if (!/^calendar_instance_id\s*:/m.test(existingBody)) {
      missingLines.push(`calendar_instance_id: "${instanceId}"`);
    }

    if (projectName && !/^project\s*:/im.test(existingBody)) {
      missingLines.push(`project: "${projectName}"`);
    }

    const bodyOut =
      missingLines.length > 0
        ? `${existingBody.trimEnd()}\n${missingLines.join("\n")}`
        : existingBody.trimEnd();
    return `---\n${bodyOut}\n---\n` + markdown.slice(fmMatch[0].length);
  }

  // Kein Frontmatter vorhanden → minimales Frontmatter voranstellen
  const lines = [`Date: ${dateYMD}`, `calendar_instance_id: "${instanceId}"`];
  if (projectName) {
    lines.push(`project: "${projectName}"`);
  }
  return `---\n${lines.join("\n")}\n---\n${markdown}`;
}

function injectInviteIntoCustomTemplate(markdown: string, cleanedInvite: string): string {
  if (!cleanedInvite.trim()) return markdown;

  const inviteSection = `<!-- cmn-invite:start -->\n${cleanedInvite}\n<!-- cmn-invite:end -->`;

  // 1. Bevorzugt unter einem existierenden Abschnitt `## Agenda`
  const agendaRe = /^(#{1,6}\s+Agenda[^\n]*)$/im;
  const agendaMatch = agendaRe.exec(markdown);
  if (agendaMatch && agendaMatch.index !== undefined) {
    const insertPos = agendaMatch.index + agendaMatch[0].length;
    const before = markdown.slice(0, insertPos);
    const after = markdown.slice(insertPos).replace(/^\r?\n/, "");
    return `${before}\n${inviteSection}\n\n${after}`;
  }

  // 2. Sonst am Anfang der Datei direkt nach dem Frontmatter
  const fmMatch = /^---\r?\n[\s\S]*?\r?\n---\r?\n?/.exec(markdown);
  if (fmMatch) {
    const before = markdown.slice(0, fmMatch[0].length).replace(/\r?\n?$/, "\n");
    const after = markdown.slice(fmMatch[0].length).replace(/^\r?\n+/, "");
    return `${before}\n${inviteSection}\n\n${after}`;
  }

  return `${inviteSection}\n\n${markdown}`;
}

export function renderMeetingNote(params: {
  event: CalendarEvent;
  dateYMD: string;
  project?: ProjectEntry | null;
  projectIdOverride?: string | null;
  areaText?: string | null;
  cleanedInvite: string;
  customTemplate?: string | null;
}): string {
  const { event, dateYMD, project, projectIdOverride, areaText, cleanedInvite, customTemplate } = params;
  const isCustom = Boolean(customTemplate && customTemplate.trim().length > 0);
  const tpl = isCustom ? customTemplate! : DEFAULT_TEMPLATE;

  const resolvedProjectId = project?.projectId ?? projectIdOverride ?? "";
  const hasInvitePlaceholder = /\{\{inviteBlock\}\}/.test(tpl);

  const replacements: Record<string, string> = {
    instanceId: escapeYamlString(event.instanceId),
    date: dateYMD,
    startISO: event.startISO,
    endISO: event.endISO,
    startTime: formatTimeHM(event.startISO),
    endTime: formatTimeHM(event.endISO),
    title: event.title,
    calendarName: event.calendarName,
    projectId: escapeYamlString(resolvedProjectId),
    projectName: escapeYamlString(project?.name ?? ""),
    projectTag: project?.tag ?? "",
    areaText: escapeYamlString(areaText ?? ""),
    inviteBlock: cleanedInvite,
  };

  let rendered = tpl.replace(/\{\{(\w+)\}\}/g, (_match, key: string) => {
    return key in replacements ? replacements[key] : "";
  });

  if (isCustom) {
    rendered = ensureMinimalFrontmatter(rendered, {
      dateYMD,
      instanceId: replacements.instanceId,
      projectName: replacements.projectName,
    });

    if (!hasInvitePlaceholder) {
      rendered = injectInviteIntoCustomTemplate(rendered, cleanedInvite);
    }
  }

  return rendered;
}
