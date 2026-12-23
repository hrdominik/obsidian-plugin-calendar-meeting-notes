import { App, normalizePath, TFile } from "obsidian";
import { cleanInviteBody } from "./cleaner";
import { buildNoteTargetPath } from "./naming";
import { renderMeetingNote } from "./template";
import { CalendarEvent, PluginSettings, ProjectEntry } from "./types";

export interface ExistingNoteInfo {
  file: TFile;
  fingerprint?: string;
}

export function buildExistingNoteIndex(app: App): Map<string, ExistingNoteInfo> {
  const index = new Map<string, ExistingNoteInfo>();
  for (const file of app.vault.getMarkdownFiles()) {
    const fm = app.metadataCache.getFileCache(file)?.frontmatter;
    if (!fm) continue;
    const instanceId = fm["calendar_instance_id"];
    if (typeof instanceId === "string" && instanceId.trim().length > 0) {
      const fp = typeof fm["calendar_fingerprint"] === "string" ? fm["calendar_fingerprint"] : undefined;
      index.set(instanceId.trim(), { file, fingerprint: fp });
    }
  }
  return index;
}

async function ensureFolderExists(app: App, folderPath: string): Promise<void> {
  const normalized = normalizePath(folderPath);
  if (!normalized) return;
  const parts = normalized.split("/");
  let current = "";
  for (const part of parts) {
    current = current ? `${current}/${part}` : part;
    if (!app.vault.getAbstractFileByPath(current)) {
      await app.vault.createFolder(current);
    }
  }
}

function resolveUniqueFilePath(app: App, folderPath: string, baseFileName: string): string {
  const candidate = normalizePath(`${folderPath}/${baseFileName}.md`);
  if (!app.vault.getAbstractFileByPath(candidate)) {
    return candidate;
  }
  for (let i = 2; i < 100; i++) {
    const next = normalizePath(`${folderPath}/${baseFileName} (${i}).md`);
    if (!app.vault.getAbstractFileByPath(next)) {
      return next;
    }
  }
  return normalizePath(`${folderPath}/${baseFileName} (${Date.now()}).md`);
}

export async function createMeetingNoteFile(params: {
  app: App;
  event: CalendarEvent;
  dateYMD: string;
  project?: ProjectEntry | null;
  projectIdOverride?: string | null;
  areaText?: string | null;
  settings: PluginSettings;
}): Promise<TFile> {
  const { app, event, dateYMD, project, projectIdOverride, areaText, settings } = params;

  const target = buildNoteTargetPath({
    dateYMD,
    title: event.title,
    project,
    settings,
  });

  await ensureFolderExists(app, target.folderPath);
  const finalPath = resolveUniqueFilePath(app, target.folderPath, target.baseFileName);

  let customTemplate: string | null = null;
  if (settings.templateFilePath.trim().length > 0) {
    const tplFile = app.vault.getAbstractFileByPath(normalizePath(settings.templateFilePath.trim()));
    if (tplFile instanceof TFile) {
      customTemplate = await app.vault.read(tplFile);
    }
  }

  const cleanedInvite = cleanInviteBody(event.notesText, settings.stripMeetingFooters);
  const content = renderMeetingNote({
    event,
    dateYMD,
    project,
    projectIdOverride,
    areaText,
    cleanedInvite,
    customTemplate,
  });

  return app.vault.create(finalPath, content);
}

export async function updateMeetingNoteMetadata(
  app: App,
  file: TFile,
  dateYMD: string
): Promise<void> {
  await app.fileManager.processFrontMatter(file, (fm) => {
    if ("Date" in fm) fm["Date"] = dateYMD;
    else if ("date" in fm) fm["date"] = dateYMD;
    else if ("Datum" in fm) fm["Datum"] = dateYMD;
    else fm["Date"] = dateYMD;
  });
}
