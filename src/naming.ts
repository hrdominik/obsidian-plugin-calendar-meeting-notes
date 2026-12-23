import { PluginSettings, ProjectEntry } from "./types";

const INVALID_FILENAME_CHARS = /[\/\\:*?"<>|\[\]#^]/g;
const MAIL_PREFIX_RE = /^(?:\s*(?:re|aw|fw|fwd|wg|tr|antwort)\s*:\s*)+/i;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function stripMailPrefixes(title: string): string {
  return title.replace(MAIL_PREFIX_RE, "").trim();
}

export function sanitizeFilenameSegment(raw: string, maxLength = 90): string {
  const cleaned = raw
    .replace(INVALID_FILENAME_CHARS, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+|\.+$/g, "");
  if (cleaned.length <= maxLength) return cleaned;
  return cleaned.slice(0, maxLength).trim();
}

/**
 * Entfernt ein erkanntes Projekt-Prefix am Anfang des Titels (z. B. "[project-a] Sync",
 * "(PA) Sync" oder "ProjectAlpha - Sync" / "ProjectAlpha: Sync"), damit der Projektname
 * im Dateinamen nicht doppelt auftaucht.
 */
export function stripLeadingProjectPrefix(
  title: string,
  project?: ProjectEntry | null,
  prefixPattern = "[]"
): string {
  if (!project) return title;

  const knownTokens = new Set(
    [
      project.projectId,
      project.vaultFolder,
      project.name,
      ...(project.explicitTokens ?? []).map((t) => t.replace(/^[\[\(\{]|[\]\)\}]$/g, "")),
    ]
      .map((v) => v.trim().toLowerCase())
      .filter((v) => v.length > 0)
  );

  // 1. Konfigurierbares Klammerpaar (z. B. "[]", "()", "{}")
  const trimmedPattern = prefixPattern.trim();
  if (trimmedPattern.length === 2) {
    const open = escapeRegExp(trimmedPattern[0]);
    const close = escapeRegExp(trimmedPattern[1]);
    const bracketRe = new RegExp(`^\\s*${open}([^${close}]+)${close}\\s*[-–:|]?\\s*(.*)$`);
    const match = bracketRe.exec(title);
    if (match && knownTokens.has(match[1].trim().toLowerCase()) && match[2].trim().length > 0) {
      return match[2].trim();
    }
  }

  // 2. Freies Projekt-Prefix am Titelanfang (mit oder ohne Trenner/Leerzeichen, z. B. "Project Sync", "Project: Sync", "Project] Sync")
  // Längste Tokens zuerst, damit z. B. "Project Alpha" vor "Project" geprüft wird
  const sortedTokens = Array.from(knownTokens).sort((a, b) => b.length - a.length);
  for (const token of sortedTokens) {
    const plainRe = new RegExp(
      `^\\s*[\\[\\(\\{]?\\s*${escapeRegExp(token)}\\s*[\\]\\)\\}]?(?:\\s*[-–:|]\\s*|\\s+)(.+)$`,
      "i"
    );
    const match = plainRe.exec(title);
    if (match && match[1].trim().length > 0) {
      return match[1].trim();
    }
  }

  return title;
}

export function resolveProjectFolderPath(pattern: string, vaultFolder: string): string {
  const cleanFolder = vaultFolder.replace(/^\/+|\/+$/g, "");
  const cleanPattern = (pattern || "projects/{{project}}/meeting-notes").trim();
  const replaced = cleanPattern.includes("{{project}}")
    ? cleanPattern.replace(/\{\{project\}\}/g, cleanFolder)
    : `${cleanPattern.replace(/\/+$/, "")}/${cleanFolder}`;

  return replaced
    .split("/")
    .map((s) => s.trim())
    .filter(Boolean)
    .join("/");
}

export interface NoteTargetPath {
  folderPath: string;
  baseFileName: string; // ohne .md
  fullPath: string;     // inkl. .md
}

export function buildNoteTargetPath(params: {
  dateYMD: string;
  title: string;
  project?: ProjectEntry | null;
  settings: Pick<
    PluginSettings,
    | "projectFolderPattern"
    | "fallbackFolder"
    | "stripProjectPrefixFromFilename"
    | "projectPrefixPattern"
  >;
}): NoteTargetPath {
  const { dateYMD, project, settings } = params;
  const withoutMailPrefix = stripMailPrefixes(params.title);
  const rawTitle = settings.stripProjectPrefixFromFilename
    ? stripLeadingProjectPrefix(withoutMailPrefix, project, settings.projectPrefixPattern)
    : withoutMailPrefix;

  const safeTitle = sanitizeFilenameSegment(rawTitle) || "Meeting";

  if (project) {
    const safeProject = sanitizeFilenameSegment(project.name, 40) || project.vaultFolder;
    const folderPath = project.targetFolder
      ? project.targetFolder.replace(/^\/+|\/+$/g, "")
      : resolveProjectFolderPath(settings.projectFolderPattern, project.vaultFolder);
    const baseFileName = `${dateYMD} ${safeProject} - ${safeTitle}`;
    return {
      folderPath,
      baseFileName,
      fullPath: `${folderPath}/${baseFileName}.md`,
    };
  }

  const folderPath = settings.fallbackFolder.replace(/^\/+|\/+$/g, "") || "meeting-notes";
  const baseFileName = `${dateYMD} ${safeTitle}`;
  return {
    folderPath,
    baseFileName,
    fullPath: `${folderPath}/${baseFileName}.md`,
  };
}
