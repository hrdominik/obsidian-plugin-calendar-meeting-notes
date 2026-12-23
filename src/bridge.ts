import { execFile } from "child_process";
import * as fs from "fs";
import * as path from "path";
import { BridgeError, CalendarsResponse, EventsResponse } from "./types";

function getBinaryPath(pluginDir: string): string {
  return path.join(pluginDir, "bin", "calendar-meeting-notes-bridge");
}

function makeError(code: BridgeError["code"], message: string, hint: string): BridgeError {
  return { code, message, hint };
}

function runBridge<T extends { ok: boolean; error?: BridgeError }>(
  pluginDir: string,
  args: string[]
): Promise<T> {
  if (process.platform !== "darwin") {
    return Promise.resolve({
      ok: false,
      authorizationStatus: "unsupported",
      error: makeError(
        "MACOS_ONLY",
        `EventKit calendar access is only available on macOS (current platform: ${process.platform}).`,
        "Use Obsidian Desktop on macOS."
      ),
    } as unknown as T);
  }

  const binaryPath = getBinaryPath(pluginDir);
  if (!fs.existsSync(binaryPath)) {
    return Promise.resolve({
      ok: false,
      authorizationStatus: "missing",
      error: makeError(
        "BRIDGE_BINARY_MISSING",
        `EventKit bridge not found: ${binaryPath}`,
        "Install the complete plugin including bin/calendar-meeting-notes-bridge, or run npm run build:bridge."
      ),
    } as unknown as T);
  }

  return new Promise((resolve) => {
    execFile(binaryPath, args, { timeout: 35000, maxBuffer: 10 * 1024 * 1024 }, (err, stdout, stderr) => {
      const trimmed = (stdout ?? "").trim();
      if (trimmed.startsWith("{")) {
        try {
          const parsed = JSON.parse(trimmed) as T;
          resolve(parsed);
          return;
        } catch {
          // fallback below
        }
      }

      const detail = err ? `${err.message}${stderr ? ` (${stderr.trim()})` : ""}` : "Invalid JSON response.";
      resolve({
        ok: false,
        authorizationStatus: "error",
        error: makeError(
          "BRIDGE_EXECUTION_FAILED",
          `EventKit bridge failed: ${detail}`,
          "Check calendar access in macOS System Settings → Privacy & Security → Calendars for Obsidian or the calendar bridge."
        ),
      } as unknown as T);
    });
  });
}

export function fetchCalendars(pluginDir: string): Promise<CalendarsResponse> {
  return runBridge<CalendarsResponse>(pluginDir, ["--list-calendars"]);
}

export function fetchEventsForDate(
  pluginDir: string,
  dateYMD: string,
  calendarIds: string[]
): Promise<EventsResponse> {
  const args = ["--date", dateYMD];
  if (calendarIds.length > 0) {
    args.push("--calendar-ids", calendarIds.join(","));
  }
  return runBridge<EventsResponse>(pluginDir, args);
}
