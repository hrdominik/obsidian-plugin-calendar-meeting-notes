export interface BridgeError {
  code:
    | "CALENDAR_PERMISSION_DENIED"
    | "CALENDAR_PERMISSION_RESTRICTED"
    | "BRIDGE_BINARY_MISSING"
    | "BRIDGE_EXECUTION_FAILED"
    | "INVALID_ARGUMENTS"
    | "MACOS_ONLY"
    | string;
  message: string;
  hint: string;
}

export interface CalendarDescriptor {
  id: string;
  title: string;
  source: string;
  colorHex?: string | null;
}

export type EventStatus = "confirmed" | "tentative" | "canceled" | "none";
export type ParticipantStatus =
  | "organizer"
  | "accepted"
  | "tentative"
  | "declined"
  | "pending"
  | "unknown";

export interface CalendarEvent {
  instanceId: string;
  seriesId?: string | null;
  isRecurring: boolean;
  calendarId: string;
  calendarName: string;
  title: string;
  startISO: string;
  endISO: string;
  isAllDay: boolean;
  eventStatus: EventStatus;
  participantStatus: ParticipantStatus;
  availability: string;
  notesText?: string | null;
  changeFingerprint: string;
}

export interface CalendarsResponse {
  ok: boolean;
  authorizationStatus: string;
  calendars?: CalendarDescriptor[];
  error?: BridgeError;
}

export interface EventsResponse {
  ok: boolean;
  authorizationStatus: string;
  date?: string;
  timeZone?: string;
  events?: CalendarEvent[];
  error?: BridgeError;
}

export interface ProjectEntry {
  projectId: string;
  name: string;
  vaultFolder: string;
  targetFolder?: string;
  tag?: string;
  explicitTokens?: string[];
}

export type RuleMatchField = "title" | "titleOrNotes" | "notes" | "calendarName";
export type RuleMatchKind = "regex" | "contains";

export interface MatchingRule {
  id: string;
  name: string;
  priority: number;
  field: RuleMatchField;
  matchKind: RuleMatchKind;
  pattern: string;
  projectId: string;
  areaText?: string | null;
  workPackageId?: string | null;
  enabled: boolean;
}

export interface MatchingRulesConfig {
  version: number;
  projects: ProjectEntry[];
  rules: MatchingRule[];
}

export interface RulesParseResult {
  config: MatchingRulesConfig;
  warnings: string[];
}

export type MatchResult =
  | {
      kind: "matched";
      project: ProjectEntry | null; // null when the rule refers to a project without a vault folder
      projectId: string;
      displayName: string;
      areaText?: string | null;
      workPackageId?: string | null;
      source: "explicitToken" | "bracketToken" | "rule" | "projectName";
      ruleId?: string;
      ruleName?: string;
    }
  | {
      kind: "ambiguous";
      candidates: Array<{ projectId: string; displayName: string; project: ProjectEntry | null }>;
      reason: string;
    }
  | {
      kind: "unmatched";
    };

export interface AutoSeriesRule {
  id: string;
  action: "autoCreate" | "autoSkip";
  matchMode: "seriesId" | "normalizedTitle";
  calendarId: string;
  seriesId?: string;
  normalizedTitle?: string;
  displayLabel: string;
  projectIdOverride?: string | null;
  createdAtISO: string;
}

export interface PluginSettings {
  selectedCalendarIds: string[];
  rulesFilePath: string;
  projectFolderPattern: string;
  fallbackFolder: string;
  templateFilePath: string;
  hideDeclined: boolean;
  hideCanceled: boolean;
  hideAllDay: boolean;
  stripMeetingFooters: boolean;
  stripProjectPrefixFromFilename: boolean;
  projectPrefixPattern: string;
  skippedInstanceIds: string[];
  autoSeriesRules: AutoSeriesRule[];
}

export const DEFAULT_SETTINGS: PluginSettings = {
  selectedCalendarIds: [],
  rulesFilePath: ".calendar-meeting-notes/calendar-matching-rules.json",
  projectFolderPattern: "projects/{{project}}/meeting-notes",
  fallbackFolder: "meeting-notes",
  templateFilePath: "",
  hideDeclined: true,
  hideCanceled: true,
  hideAllDay: true,
  stripMeetingFooters: true,
  stripProjectPrefixFromFilename: true,
  projectPrefixPattern: "[]",
  skippedInstanceIds: [],
  autoSeriesRules: [],
};
