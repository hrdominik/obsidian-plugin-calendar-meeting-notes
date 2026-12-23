import { App, ItemView, Modal, Notice, WorkspaceLeaf } from "obsidian";
import { fetchEventsForDate } from "./bridge";
import { findMatchingAutoSeriesRule, matchEventProject, normalizeTitleForSeries } from "./matcher";
import { buildExistingNoteIndex, createMeetingNoteFile, ExistingNoteInfo } from "./notes";
import type CalendarMeetingNotesPlugin from "./main";
import { AutoSeriesRule, CalendarEvent, MatchResult, ProjectEntry } from "./types";

export const VIEW_TYPE_MEETINGS = "cmn-meetings-sidebar";

function formatLocalDateYMD(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function shiftDateYMD(dateYMD: string, deltaDays: number): string {
  const [y, m, d] = dateYMD.split("-").map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  dt.setDate(dt.getDate() + deltaDays);
  return formatLocalDateYMD(dt);
}

function formatTimeRange(ev: CalendarEvent): string {
  if (ev.isAllDay) return "All day";
  const s = /T(\d{2}:\d{2})/.exec(ev.startISO)?.[1] ?? "";
  const e = /T(\d{2}:\d{2})/.exec(ev.endISO)?.[1] ?? "";
  return s && e ? `${s}–${e}` : s;
}

class SkipRecurringModal extends Modal {
  private eventTitle: string;
  private onChoice: (mode: "single" | "series") => void;

  constructor(app: App, eventTitle: string, onChoice: (mode: "single" | "series") => void) {
    super(app);
    this.eventTitle = eventTitle;
    this.onChoice = onChoice;
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.createEl("h3", { text: "Skip recurring meeting" });
    contentEl.createEl("p", {
      text: `“${this.eventTitle}” is recurring. Skip this occurrence or all occurrences of the series? Your calendar is not changed.`,
    });

    const btnRow = contentEl.createDiv({ cls: "cmn-modal-actions" });

    const singleBtn = btnRow.createEl("button", { text: "This occurrence only", cls: "mod-cta" });
    singleBtn.onclick = () => {
      this.close();
      this.onChoice("single");
    };

    const seriesBtn = btnRow.createEl("button", { text: "Skip entire series" });
    seriesBtn.onclick = () => {
      this.close();
      this.onChoice("series");
    };

    const cancelBtn = btnRow.createEl("button", { text: "Cancel" });
    cancelBtn.onclick = () => this.close();
  }
}

export class MeetingsSidebarView extends ItemView {
  private plugin: CalendarMeetingNotesPlugin;
  private currentDateYMD: string = formatLocalDateYMD(new Date());
  private showHidden = false;
  private loading = false;
  private lastError: { message: string; hint: string } | null = null;
  private events: CalendarEvent[] = [];
  private selectedProjectOverrides = new Map<string, string>(); // instanceId -> projectId ("" = no project)

  constructor(leaf: WorkspaceLeaf, plugin: CalendarMeetingNotesPlugin) {
    super(leaf);
    this.plugin = plugin;
  }

  getViewType(): string {
    return VIEW_TYPE_MEETINGS;
  }

  getDisplayText(): string {
    return "Calendar meetings";
  }

  getIcon(): string {
    return "calendar-check";
  }

  async onOpen(): Promise<void> {
    this.currentDateYMD = formatLocalDateYMD(new Date());
    await this.refresh();
  }

  async refresh(): Promise<void> {
    this.loading = true;
    this.lastError = null;
    this.render();

    await this.plugin.loadRules();

    const selectedIds = this.plugin.settings.selectedCalendarIds;
    if (selectedIds.length === 0) {
      this.events = [];
      this.loading = false;
      this.render();
      return;
    }

    const res = await fetchEventsForDate(this.plugin.getPluginDir(), this.currentDateYMD, selectedIds);
    if (!res.ok) {
      this.events = [];
      this.lastError = {
        message: res.error?.message ?? "Unknown error while loading calendar events.",
        hint: res.error?.hint ?? "",
      };
      this.loading = false;
      this.render();
      return;
    }

    this.events = res.events ?? [];

    // Run opt-in automation for eligible events
    await this.runAutoSeriesCreation();

    this.loading = false;
    this.render();
  }

  private isFilteredOutByDefaults(ev: CalendarEvent): boolean {
    const s = this.plugin.settings;
    if (s.hideDeclined && ev.participantStatus === "declined") return true;
    if (s.hideCanceled && ev.eventStatus === "canceled") return true;
    if (s.hideAllDay && ev.isAllDay) return true;
    return false;
  }

  private async runAutoSeriesCreation(): Promise<void> {
    const rules = this.plugin.settings.autoSeriesRules;
    if (rules.length === 0) return;

    const noteIndex = buildExistingNoteIndex(this.app);
    const skipped = new Set(this.plugin.settings.skippedInstanceIds);
    const projectsById = new Map(this.plugin.rulesConfig.projects.map((p) => [p.projectId, p]));
    let createdCount = 0;

    for (const ev of this.events) {
      if (this.isFilteredOutByDefaults(ev)) continue;
      if (noteIndex.has(ev.instanceId)) continue;
      if (skipped.has(ev.instanceId)) continue;

      const autoRule = findMatchingAutoSeriesRule(ev, rules);
      if (!autoRule || autoRule.action !== "autoCreate") continue;

      let project: ProjectEntry | null = null;
      let matchedProjectId: string | null = null;
      let areaText: string | null = null;
      if (autoRule.projectIdOverride) {
        project = projectsById.get(autoRule.projectIdOverride) ?? null;
        matchedProjectId = autoRule.projectIdOverride;
      } else {
        const match = matchEventProject(ev, this.plugin.rulesConfig);
        if (match.kind === "matched") {
          project = match.project;
          matchedProjectId = match.projectId;
          areaText = match.areaText ?? null;
        }
      }

      try {
        const file = await createMeetingNoteFile({
          app: this.app,
          event: ev,
          dateYMD: this.currentDateYMD,
          project,
          projectIdOverride: matchedProjectId,
          areaText,
          settings: this.plugin.settings,
        });
        noteIndex.set(ev.instanceId, { file, fingerprint: ev.changeFingerprint });
        createdCount++;
      } catch (err) {
        console.error("Could not auto-create meeting note:", err);
      }
    }

    if (createdCount > 0) {
      new Notice(`${createdCount} meeting note(s) auto-created.`);
    }
  }

  render(): void {
    const container = this.contentEl;
    container.empty();
    container.addClass("cmn-meetings-view");

    // Header
    const header = container.createDiv({ cls: "cmn-header" });
    const titleRow = header.createDiv({ cls: "cmn-header-row" });
    titleRow.createEl("h4", { text: "Meetings", cls: "cmn-title" });

    const headerActions = titleRow.createDiv({ cls: "cmn-header-actions" });
    const refreshBtn = headerActions.createEl("button", { text: "↻", attr: { title: "Refresh", "aria-label": "Refresh meetings" } });
    refreshBtn.onclick = () => this.refresh();

    const settingsBtn = headerActions.createEl("button", { text: "⚙", attr: { title: "Settings", "aria-label": "Open plugin settings" } });
    settingsBtn.onclick = () => this.plugin.openSettings();

    // Date navigation (default: today)
    const todayYMD = formatLocalDateYMD(new Date());
    const dateRow = header.createDiv({ cls: "cmn-date-row" });
    const prevBtn = dateRow.createEl("button", { text: "←", attr: { title: "Previous day", "aria-label": "Previous day" } });
    prevBtn.onclick = () => {
      this.currentDateYMD = shiftDateYMD(this.currentDateYMD, -1);
      this.refresh();
    };

    const dateLabel = dateRow.createEl("button", {
      text: this.currentDateYMD === todayYMD ? `Today (${this.currentDateYMD})` : this.currentDateYMD,
      cls: "cmn-date-label",
      attr: { title: "Back to today" },
    });
    dateLabel.onclick = () => {
      this.currentDateYMD = todayYMD;
      this.refresh();
    };

    const nextBtn = dateRow.createEl("button", { text: "→", attr: { title: "Next day", "aria-label": "Next day" } });
    nextBtn.onclick = () => {
      this.currentDateYMD = shiftDateYMD(this.currentDateYMD, 1);
      this.refresh();
    };

    // Rules file warnings
    if (this.plugin.rulesMissing) {
      const warn = container.createDiv({ cls: "cmn-banner cmn-banner-warn" });
      warn.createDiv({
        text: `No rules file yet. Notes use the fallback folder "${this.plugin.settings.fallbackFolder}/".`,
      });
      const createRulesBtn = warn.createEl("button", { text: "Create rules file" });
      createRulesBtn.onclick = async () => {
        await this.plugin.createRulesFile(true);
        await this.refresh();
      };
    } else if (this.plugin.rulesWarnings.length > 0) {
      const warn = container.createDiv({ cls: "cmn-banner cmn-banner-warn" });
      warn.createDiv({ text: `Rules warnings: ${this.plugin.rulesWarnings.join(" · ")}` });
    }

    if (this.loading) {
      container.createDiv({ cls: "cmn-empty", text: "Loading calendar events…" });
      return;
    }

    // No calendar selected
    if (this.plugin.settings.selectedCalendarIds.length === 0) {
      const box = container.createDiv({ cls: "cmn-banner cmn-banner-info" });
      box.createDiv({
        text: "No calendars selected. Choose calendars synced with the macOS Calendar app in settings.",
      });
      const btn = box.createEl("button", { text: "Choose calendars in settings", cls: "mod-cta" });
      btn.onclick = () => this.plugin.openSettings();
      return;
    }

    // Bridge or permission error
    if (this.lastError) {
      const errBox = container.createDiv({ cls: "cmn-banner cmn-banner-error" });
      errBox.createEl("strong", { text: "Could not load calendar events" });
      errBox.createDiv({ text: this.lastError.message });
      if (this.lastError.hint) {
        errBox.createDiv({ cls: "cmn-hint", text: this.lastError.hint });
      }
      const retryBtn = errBox.createEl("button", { text: "Try again" });
      retryBtn.onclick = () => this.refresh();
      return;
    }

    const noteIndex = buildExistingNoteIndex(this.app);
    const skippedSet = new Set(this.plugin.settings.skippedInstanceIds);

    const visibleEvents: CalendarEvent[] = [];
    const hiddenEvents: Array<{ ev: CalendarEvent; reason: string }> = [];

    for (const ev of this.events) {
      const existing = noteIndex.get(ev.instanceId);
      const autoRule = findMatchingAutoSeriesRule(ev, this.plugin.settings.autoSeriesRules);
      const isSkipped = skippedSet.has(ev.instanceId) || autoRule?.action === "autoSkip";

      if (existing) {
        visibleEvents.push(ev);
      } else if (isSkipped) {
        hiddenEvents.push({ ev, reason: autoRule?.action === "autoSkip" ? "Series skipped" : "Skipped" });
      } else if (this.isFilteredOutByDefaults(ev)) {
        const reason =
          ev.eventStatus === "canceled"
            ? "Canceled"
            : ev.participantStatus === "declined"
            ? "Declined"
            : "All day";
        hiddenEvents.push({ ev, reason });
      } else {
        visibleEvents.push(ev);
      }
    }

    if (visibleEvents.length === 0) {
      container.createDiv({
        cls: "cmn-empty",
        text: "No meetings to show for this day.",
      });
    } else {
      const list = container.createDiv({ cls: "cmn-list" });
      for (const ev of visibleEvents) {
        this.renderEventCard(list, ev, noteIndex.get(ev.instanceId));
      }
    }

    // Hidden & skipped
    if (hiddenEvents.length > 0) {
      const toggleRow = container.createDiv({ cls: "cmn-hidden-toggle" });
      const toggleBtn = toggleRow.createEl("button", {
        text: `${this.showHidden ? "▾" : "▸"} Hidden & skipped (${hiddenEvents.length})`,
      });
      toggleBtn.onclick = () => {
        this.showHidden = !this.showHidden;
        this.render();
      };

      if (this.showHidden) {
        const hiddenList = container.createDiv({ cls: "cmn-list cmn-list-muted" });
        for (const item of hiddenEvents) {
          this.renderHiddenCard(hiddenList, item.ev, item.reason);
        }
      }
    }
  }

  private renderEventCard(parent: HTMLElement, ev: CalendarEvent, existing?: ExistingNoteInfo): void {
    const card = parent.createDiv({ cls: "cmn-card" });

    // Top row: time and badges
    const metaRow = card.createDiv({ cls: "cmn-card-meta" });
    metaRow.createSpan({ cls: "cmn-time", text: formatTimeRange(ev) });

    const autoRule = findMatchingAutoSeriesRule(ev, this.plugin.settings.autoSeriesRules);
    if (existing) {
      metaRow.createSpan({ cls: "cmn-badge cmn-badge-ok", text: "Note exists" });
      if (ev.eventStatus === "canceled") {
        metaRow.createSpan({ cls: "cmn-badge cmn-badge-warn", text: "Canceled" });
      }
    } else if (ev.participantStatus === "tentative") {
      metaRow.createSpan({ cls: "cmn-badge cmn-badge-muted", text: "Tentative" });
    }

    if (autoRule?.action === "autoCreate") {
      metaRow.createSpan({ cls: "cmn-badge cmn-badge-auto", text: "Auto-create" });
    } else if (ev.isRecurring) {
      metaRow.createSpan({ cls: "cmn-badge cmn-badge-muted", text: "Recurring" });
    }

    // Title
    card.createDiv({ cls: "cmn-card-title", text: ev.title });

    // Project selection for events without a note
    const match: MatchResult = matchEventProject(ev, this.plugin.rulesConfig);
    let selectedProjectId = this.selectedProjectOverrides.get(ev.instanceId);
    if (selectedProjectId === undefined) {
      selectedProjectId = match.kind === "matched" && match.project ? match.project.projectId : "";
    }

    if (match.kind === "matched" && match.areaText) {
      metaRow.createSpan({ cls: "cmn-badge cmn-badge-muted", text: match.areaText });
    }

    if (!existing) {
      const projRow = card.createDiv({ cls: "cmn-project-row" });
      const select = projRow.createEl("select", { cls: "cmn-project-select" });
      const unmappedLabel =
        match.kind === "matched" && !match.project
          ? `Matched: ${match.displayName} (no folder assigned → ${this.plugin.settings.fallbackFolder}/)`
          : match.kind === "ambiguous"
          ? `⚠ Ambiguous – choose a project (otherwise ${this.plugin.settings.fallbackFolder}/)`
          : `No project → ${this.plugin.settings.fallbackFolder}/`;
      select.createEl("option", { value: "", text: unmappedLabel });

      const candidateIds = new Set(
        match.kind === "ambiguous" ? match.candidates.map((c) => c.projectId) : []
      );
      for (const p of this.plugin.rulesConfig.projects) {
        const prefix = candidateIds.has(p.projectId) ? "★ " : "";
        const opt = select.createEl("option", {
          value: p.projectId,
          text: `${prefix}${p.name} (${p.vaultFolder})`,
        });
        if (p.projectId === selectedProjectId) opt.selected = true;
      }

      select.onchange = () => {
        this.selectedProjectOverrides.set(ev.instanceId, select.value);
      };
    }

    // Actions
    const actions = card.createDiv({ cls: "cmn-card-actions" });

    if (existing) {
      const openBtn = actions.createEl("button", { text: "Open note", cls: "mod-cta" });
      openBtn.onclick = async () => {
        await this.app.workspace.getLeaf(false).openFile(existing.file);
      };
    } else {
      const createBtn = actions.createEl("button", { text: "Create note", cls: "mod-cta" });
      createBtn.onclick = async () => {
        const chosenId = this.selectedProjectOverrides.get(ev.instanceId) ?? selectedProjectId;
        const project = this.plugin.rulesConfig.projects.find((p) => p.projectId === chosenId) ?? null;
        const matchedProjectId =
          project?.projectId ?? (match.kind === "matched" ? match.projectId : null);
        const areaText = match.kind === "matched" ? match.areaText ?? null : null;
        try {
          const file = await createMeetingNoteFile({
            app: this.app,
            event: ev,
            dateYMD: this.currentDateYMD,
            project,
            projectIdOverride: matchedProjectId,
            areaText,
            settings: this.plugin.settings,
          });
          await this.app.workspace.getLeaf(false).openFile(file);
          await this.refresh();
        } catch (err) {
          new Notice(`Could not create note: ${(err as Error).message}`);
        }
      };

      const skipBtn = actions.createEl("button", { text: "Skip", attr: { title: "Hide this event from suggestions; your calendar is unchanged" } });
      skipBtn.onclick = async () => {
        if (ev.isRecurring && ev.seriesId) {
          new SkipRecurringModal(this.app, ev.title, async (mode) => {
            if (mode === "single") {
              if (!this.plugin.settings.skippedInstanceIds.includes(ev.instanceId)) {
                this.plugin.settings.skippedInstanceIds.push(ev.instanceId);
                await this.plugin.saveSettings();
              }
            } else {
              // Replace an existing rule for the same series
              this.plugin.settings.autoSeriesRules = this.plugin.settings.autoSeriesRules.filter(
                (r) => !(r.matchMode === "seriesId" && r.calendarId === ev.calendarId && r.seriesId === ev.seriesId)
              );
              const skipRule: AutoSeriesRule = {
                id: `skip-${Date.now()}`,
                action: "autoSkip",
                matchMode: "seriesId",
                calendarId: ev.calendarId,
                seriesId: ev.seriesId ?? undefined,
                displayLabel: ev.title,
                createdAtISO: new Date().toISOString(),
              };
              this.plugin.settings.autoSeriesRules.push(skipRule);
              await this.plugin.saveSettings();
              new Notice(`Series “${ev.title}” will be skipped.`);
            }
            this.render();
          }).open();
        } else {
          if (!this.plugin.settings.skippedInstanceIds.includes(ev.instanceId)) {
            this.plugin.settings.skippedInstanceIds.push(ev.instanceId);
            await this.plugin.saveSettings();
          }
          this.render();
        }
      };
    }

    // Enable or remove opt-in automation
    if (autoRule?.action === "autoCreate") {
      const removeAutoBtn = actions.createEl("button", {
        text: "Auto-create ×",
        attr: { title: "Stop auto-creating notes for this meeting; existing notes are kept" },
      });
      removeAutoBtn.onclick = async () => {
        this.plugin.settings.autoSeriesRules = this.plugin.settings.autoSeriesRules.filter(
          (r) => r.id !== autoRule.id
        );
        await this.plugin.saveSettings();
        new Notice(`Auto-create disabled for “${ev.title}”.`);
        this.render();
      };
    } else if (!autoRule) {
      const autoBtn = actions.createEl("button", {
        text: "Auto-create",
        attr: {
          title: ev.seriesId
            ? "Create notes for this series when its day is loaded or refreshed (including this occurrence)"
            : "Create notes for this calendar and title when a day is loaded or refreshed (including this event)",
        },
      });
      autoBtn.onclick = async () => {
        const chosenId = this.selectedProjectOverrides.get(ev.instanceId) ?? selectedProjectId;
        const rule: AutoSeriesRule = {
          id: `auto-${Date.now()}`,
          action: "autoCreate",
          matchMode: ev.seriesId ? "seriesId" : "normalizedTitle",
          calendarId: ev.calendarId,
          seriesId: ev.seriesId ?? undefined,
          normalizedTitle: ev.seriesId ? undefined : normalizeTitleForSeries(ev.title),
          displayLabel: ev.title,
          projectIdOverride: chosenId || null,
          createdAtISO: new Date().toISOString(),
        };
        this.plugin.settings.autoSeriesRules.push(rule);
        await this.plugin.saveSettings();
        new Notice(
          ev.seriesId
            ? `Series auto-create enabled for "${ev.title}".`
            : `Title auto-create enabled for "${ev.title}".`
        );
        await this.refresh();
      };
    }
  }

  private renderHiddenCard(parent: HTMLElement, ev: CalendarEvent, reason: string): void {
    const card = parent.createDiv({ cls: "cmn-card cmn-card-muted" });
    const metaRow = card.createDiv({ cls: "cmn-card-meta" });
    metaRow.createSpan({ cls: "cmn-time", text: formatTimeRange(ev) });
    metaRow.createSpan({ cls: "cmn-badge cmn-badge-muted", text: reason });
    card.createDiv({ cls: "cmn-card-title", text: ev.title });

    const actions = card.createDiv({ cls: "cmn-card-actions" });
    const autoRule = findMatchingAutoSeriesRule(ev, this.plugin.settings.autoSeriesRules);
    if (autoRule?.action === "autoSkip") {
      const undoSeriesBtn = actions.createEl("button", { text: "Unskip series" });
      undoSeriesBtn.onclick = async () => {
        this.plugin.settings.autoSeriesRules = this.plugin.settings.autoSeriesRules.filter(
          (r) => r.id !== autoRule.id
        );
        await this.plugin.saveSettings();
        new Notice(`Automation rule removed for “${ev.title}”.`);
        this.render();
      };
    } else if (this.plugin.settings.skippedInstanceIds.includes(ev.instanceId)) {
      const undoBtn = actions.createEl("button", { text: "Unskip event" });
      undoBtn.onclick = async () => {
        this.plugin.settings.skippedInstanceIds = this.plugin.settings.skippedInstanceIds.filter(
          (id) => id !== ev.instanceId
        );
        await this.plugin.saveSettings();
        this.render();
      };
    } else {
      const createBtn = actions.createEl("button", { text: "Create note anyway" });
      createBtn.onclick = async () => {
        const match = matchEventProject(ev, this.plugin.rulesConfig);
        const project = match.kind === "matched" ? match.project : null;
        const file = await createMeetingNoteFile({
          app: this.app,
          event: ev,
          dateYMD: this.currentDateYMD,
          project,
          projectIdOverride: match.kind === "matched" ? match.projectId : null,
          areaText: match.kind === "matched" ? match.areaText ?? null : null,
          settings: this.plugin.settings,
        });
        await this.app.workspace.getLeaf(false).openFile(file);
        await this.refresh();
      };
    }
  }
}
