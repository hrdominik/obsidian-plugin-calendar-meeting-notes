import { App, Notice, PluginSettingTab, setIcon, Setting } from "obsidian";
import * as crypto from "crypto";
import { fetchCalendars } from "./bridge";
import type CalendarMeetingNotesPlugin from "./main";
import { matchEventProject } from "./matcher";
import { buildNoteTargetPath } from "./naming";
import { CalendarDescriptor, MatchingRule, ProjectEntry, RuleMatchField } from "./types";

function slugifyProjectId(name: string): string {
  return (
    name
      .trim()
      .toLowerCase()
      .replace(/ä/g, "ae")
      .replace(/ö/g, "oe")
      .replace(/ü/g, "ue")
      .replace(/ß/g, "ss")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || `project-${Date.now()}`
  );
}

export class CalendarMeetingNotesSettingTab extends PluginSettingTab {
  private plugin: CalendarMeetingNotesPlugin;
  private calendars: CalendarDescriptor[] = [];
  private calendarError: { message: string; hint: string } | null = null;
  private loadingCalendars = false;
  private rulesExists = false;
  private testTitleValue = "";
  private editingProjectId: string | null = null;
  private editingRuleId: string | null = null;

  constructor(app: App, plugin: CalendarMeetingNotesPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display(): void {
    void this.renderAsync();
  }

  private async renderAsync(): Promise<void> {
    await this.plugin.loadRules();
    this.rulesExists = await this.plugin.rulesFileExists();

    const { containerEl } = this;
    containerEl.empty();
    containerEl.addClass("cmn-settings");

    containerEl.createEl("h2", { text: "Calendar Meeting Notes" });
    containerEl.createDiv({ cls: "cmn-hint", text: "Read local calendars and create Markdown notes. Calendar access is read-only; note creation copies invitation text into your vault." });

    this.renderCalendarSection(containerEl);
    this.renderProjectsAndRulesSection(containerEl);
    this.renderStorageAndTemplateSection(containerEl);
    this.renderFilterSection(containerEl);
    this.renderAutoSeriesSection(containerEl);
  }

  // --- 1. Calendar selection ---
  private renderCalendarSection(containerEl: HTMLElement): void {
    const selectedCount = this.plugin.settings.selectedCalendarIds.length;
    const totalCount = this.calendars.length;
    const statusDesc =
      totalCount > 0
        ? `${selectedCount} of ${totalCount} calendars selected. Only selected calendars appear in the sidebar.`
        : "Choose calendars synced with the macOS Calendar app. Calendar access is read-only.";

    new Setting(containerEl)
      .setHeading()
      .setName("Calendars")
      .setDesc(statusDesc)
      .addExtraButton((btn) =>
        btn
          .setIcon("refresh-cw")
          .setTooltip("Reload calendars")
          .setDisabled(this.loadingCalendars)
          .onClick(async () => {
            await this.reloadCalendars();
          })
      );

    if (this.calendars.length === 0 && !this.calendarError && !this.loadingCalendars) {
      void this.reloadCalendars();
    }

    if (this.loadingCalendars) {
      containerEl.createDiv({ cls: "cmn-hint", text: "Loading calendars…" });
      return;
    }

    if (this.calendarError) {
      const err = containerEl.createDiv({ cls: "cmn-banner cmn-banner-error" });
      err.createEl("strong", { text: this.calendarError.message });
      if (this.calendarError.hint) {
        err.createDiv({ cls: "cmn-hint", text: this.calendarError.hint });
      }
      return;
    }

    if (this.calendars.length === 0) {
      containerEl.createDiv({ cls: "cmn-hint", text: "No calendars found." });
      return;
    }

    const box = containerEl.createDiv({ cls: "cmn-calendar-picker" });
    const bySource = new Map<string, CalendarDescriptor[]>();
    for (const cal of this.calendars) {
      const list = bySource.get(cal.source) ?? [];
      list.push(cal);
      bySource.set(cal.source, list);
    }

    for (const [source, list] of bySource.entries()) {
      const group = box.createDiv({ cls: "cmn-calendar-group" });
      group.createDiv({ cls: "cmn-calendar-group-title", text: source });

      for (const cal of list) {
        const row = group.createEl("label", { cls: "cmn-calendar-item" });
        const checkbox = row.createEl("input", { type: "checkbox" });
        checkbox.checked = this.plugin.settings.selectedCalendarIds.includes(cal.id);
        checkbox.onchange = async () => {
          const set = new Set(this.plugin.settings.selectedCalendarIds);
          if (checkbox.checked) set.add(cal.id);
          else set.delete(cal.id);
          this.plugin.settings.selectedCalendarIds = Array.from(set);
          await this.plugin.saveSettings();
          await this.plugin.refreshOpenViews();
          this.display();
        };

        const dot = row.createSpan({ cls: "cmn-calendar-dot" });
        if (cal.colorHex) {
          dot.style.backgroundColor = cal.colorHex;
        }
        row.createSpan({ cls: "cmn-calendar-name", text: cal.title });
      }
    }
  }

  // --- 2. Projects & matching rules ---
  private renderProjectsAndRulesSection(containerEl: HTMLElement): void {
    const rulesFileSetting = new Setting(containerEl)
      .setHeading()
      .setName("Projects & matching rules")
      .setDesc(
        "Projects are matched by name or alias in meeting titles, with or without brackets. Changes are saved to the rules file."
      );

    if (this.rulesExists) {
      rulesFileSetting.addExtraButton((btn) =>
        btn
          .setIcon("file-code")
          .setTooltip("Open rules file")
          .onClick(async () => {
            await this.plugin.openRulesFile();
          })
      );
      rulesFileSetting.addExtraButton((btn) =>
        btn
          .setIcon("refresh-cw")
          .setTooltip("Reload rules file")
          .onClick(async () => {
            await this.plugin.loadRules();
            this.display();
            await this.plugin.refreshOpenViews();
            new Notice("Rules file reloaded.");
          })
      );
    } else {
      rulesFileSetting.addButton((btn) =>
        btn
          .setButtonText("Create rules file")
          .setCta()
          .onClick(async () => {
            try {
              await this.plugin.createRulesFile(false);
              this.display();
              await this.plugin.refreshOpenViews();
            } catch (err) {
              new Notice(`Could not create rules file: ${(err as Error).message}`);
            }
          })
      );
    }

    // Rules file path
    const pathSetting = new Setting(containerEl)
      .setName("Rules file path")
      .setDesc("Vault-relative JSON path. Reopen settings after changing it; existing files are not moved. The file includes field guidance.")
      .addText((text) =>
        text
          .setPlaceholder(".calendar-meeting-notes/calendar-matching-rules.json")
          .setValue(this.plugin.settings.rulesFilePath)
          .onChange(async (val) => {
            this.plugin.settings.rulesFilePath = val.trim() || ".calendar-meeting-notes/calendar-matching-rules.json";
            await this.plugin.saveSettings();
          })
      );

    if (this.rulesExists) {
      pathSetting.addExtraButton((btn) =>
        btn
          .setIcon("external-link")
          .setTooltip("Open rules file")
          .onClick(async () => {
            await this.plugin.openRulesFile();
          })
      );
    }

    if (this.plugin.rulesWarnings.length > 0) {
      const warn = containerEl.createDiv({ cls: "cmn-banner cmn-banner-warn" });
      warn.createDiv({ text: `Rules file warnings: ${this.plugin.rulesWarnings.join(" · ")}` });
    }

    // --- Step A: Projects ---
    const projectsBox = containerEl.createDiv({ cls: "cmn-editor-box" });
    const projHeader = projectsBox.createDiv({ cls: "cmn-editor-header" });
    projHeader.createDiv({ cls: "cmn-editor-title", text: "1. Projects" });

    const discoveredFolders = this.plugin.discoverVaultProjectFolders();
    if (discoveredFolders.length > 0) {
      const importBtn = projHeader.createEl("button", {
        cls: "cmn-small-btn",
        text: `Import from vault (${discoveredFolders.length} folders)`,
        attr: { title: "Import immediate subfolders before {{project}} in your folder pattern; hidden and underscore folders are excluded" },
      });
      importBtn.onclick = async () => {
        try {
          const count = await this.plugin.importVaultProjects();
          if (count > 0) {
            new Notice(`${count} project(s) imported from the vault.`);
          } else {
            new Notice("All discovered vault folders are already listed.");
          }
          this.display();
          await this.plugin.refreshOpenViews();
        } catch (err) {
          new Notice(`Import failed: ${(err as Error).message}`);
        }
      };
    }

    const projects = this.plugin.rulesConfig.projects;
    if (projects.length === 0) {
      projectsBox.createDiv({
        cls: "cmn-hint",
        text: "Add a project or import folders from your vault. Projects are optional; unmatched meetings use the fallback folder.",
      });
    } else {
      for (const proj of projects) {
        if (this.editingProjectId === proj.projectId) {
          this.renderProjectEditRow(projectsBox, proj);
          continue;
        }

        const row = projectsBox.createDiv({ cls: "cmn-editor-row" });
        const info = row.createDiv({ cls: "cmn-editor-row-info" });
        info.createEl("strong", { text: proj.name });
        const details: string[] = [
          proj.targetFolder ? `Target: ${proj.targetFolder}` : `Folder: ${proj.vaultFolder}`,
        ];
        if (proj.explicitTokens && proj.explicitTokens.length > 0) {
          details.push(`Aliases: ${proj.explicitTokens.join(", ")}`);
        }
        info.createDiv({ cls: "cmn-hint", text: details.join(" · ") });

        const rowActions = row.createDiv({ cls: "cmn-header-actions" });

        const editBtn = rowActions.createEl("button", {
          cls: "clickable-icon",
          attr: { "aria-label": "Edit project", title: "Edit project" },
        });
        setIcon(editBtn, "pencil");
        editBtn.onclick = () => {
          this.editingProjectId = proj.projectId;
          this.display();
        };

        const delBtn = rowActions.createEl("button", {
          cls: "clickable-icon",
          attr: { "aria-label": "Remove project and its matching rules", title: "Remove project and its matching rules; notes are kept" },
        });
        setIcon(delBtn, "trash-2");
        delBtn.onclick = async () => {
          try {
            const nextProjects = this.plugin.rulesConfig.projects.filter(
              (p) => p.projectId !== proj.projectId
            );
            const nextRules = this.plugin.rulesConfig.rules.filter(
              (r) => r.projectId !== proj.projectId
            );
            await this.plugin.saveRulesConfig({
              version: 1,
              projects: nextProjects,
              rules: nextRules,
            });
            new Notice(`Project "${proj.name}" removed.`);
            this.display();
            await this.plugin.refreshOpenViews();
          } catch (err) {
            new Notice(`Could not remove project: ${(err as Error).message}`);
          }
        };
      }
    }

    // New project form
    const projForm = projectsBox.createDiv({ cls: "cmn-form-grid" });

    const fName = projForm.createDiv({ cls: "cmn-field" });
    fName.createEl("label", { text: "Project name *" });
    const nameInput = fName.createEl("input", {
      type: "text",
      placeholder: "e.g. Project Atlas",
    });
    fName.createDiv({ cls: "cmn-field-hint", text: "Used in filenames and matched against meeting titles." });

    const fFolder = projForm.createDiv({ cls: "cmn-field" });
    fFolder.createEl("label", { text: "Folder name (optional)" });
    const folderInput = fFolder.createEl("input", {
      type: "text",
      placeholder: "blank = generated from the name",
    });
    fFolder.createDiv({ cls: "cmn-field-hint", text: "Replaces {{project}} in the folder pattern." });

    const fTokens = projForm.createDiv({ cls: "cmn-field cmn-field-full" });
    fTokens.createEl("label", { text: "Aliases (optional, comma-separated)" });
    const tokensInput = fTokens.createEl("input", {
      type: "text",
      placeholder: "e.g. ATLAS, PRJ-1042",
    });
    fTokens.createDiv({
      cls: "cmn-field-hint",
      text: "Match short names in titles, with or without brackets. Aliases take precedence over other matching rules.",
    });

    const projBtnRow = projectsBox.createDiv({ cls: "cmn-form-actions" });
    const addProjBtn = projBtnRow.createEl("button", { cls: "mod-cta cmn-icon-text-btn" });
    const addProjIcon = addProjBtn.createSpan();
    setIcon(addProjIcon, "plus");
    addProjBtn.createSpan({ text: "Add project" });

    addProjBtn.onclick = async () => {
      const name = nameInput.value.trim();
      if (!name) {
        new Notice("Enter a project name.");
        nameInput.focus();
        return;
      }
      const vaultFolder = folderInput.value.trim() || slugifyProjectId(name);
      const projectId = slugifyProjectId(vaultFolder);
      if (this.plugin.rulesConfig.projects.some((p) => p.projectId === projectId)) {
        new Notice(`A project with folder/ID "${projectId}" already exists.`);
        return;
      }
      const explicitTokens = tokensInput.value
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean);

      const nextProject: ProjectEntry = {
        projectId,
        name,
        vaultFolder,
        explicitTokens,
      };
      try {
        await this.plugin.saveRulesConfig({
          version: 1,
          projects: [...this.plugin.rulesConfig.projects, nextProject],
          rules: this.plugin.rulesConfig.rules,
        });
        new Notice(`Project "${name}" saved.`);
        this.display();
        await this.plugin.refreshOpenViews();
      } catch (err) {
        new Notice(`Could not save project: ${(err as Error).message}`);
      }
    };

    // Project IDs in imported rules without a mapped vault folder
    const mappedIds = new Set(projects.map((p) => p.projectId));
    const unmappedRuleIds = new Map<string, string>();
    for (const r of this.plugin.rulesConfig.rules) {
      if (!mappedIds.has(r.projectId) && !unmappedRuleIds.has(r.projectId)) {
        unmappedRuleIds.set(r.projectId, r.name);
      }
    }
    if (unmappedRuleIds.size > 0) {
      const mapBox = containerEl.createDiv({ cls: "cmn-editor-box" });
      mapBox.createDiv({
        cls: "cmn-editor-title",
        text: `Map rule projects to folders (${unmappedRuleIds.size} remaining)`,
      });
      mapBox.createDiv({
        cls: "cmn-hint",
        text: "These project IDs appear in rules but have no vault folder. Choose a folder for each ID:",
      });

      const vaultFolders = this.plugin.discoverVaultProjectFolders();
      for (const [projId, sampleRuleName] of unmappedRuleIds.entries()) {
        const row = mapBox.createDiv({ cls: "cmn-editor-row" });
        const info = row.createDiv({ cls: "cmn-editor-row-info" });
        info.createEl("strong", { text: sampleRuleName });
        info.createDiv({ cls: "cmn-hint", text: `ID: ${projId}` });

        const controls = row.createDiv({ cls: "cmn-header-actions" });
        const folderSel = controls.createEl("select");
        folderSel.createEl("option", { value: "", text: "Choose a folder…" });
        for (const f of vaultFolders) {
          folderSel.createEl("option", { value: f, text: f });
        }
        const linkBtn = controls.createEl("button", {
          cls: "clickable-icon mod-cta",
          attr: { title: "Link project ID to folder" },
        });
        setIcon(linkBtn, "plus");
        linkBtn.onclick = async () => {
          const chosenFolder = folderSel.value;
          if (!chosenFolder) {
            new Notice("Choose a folder first.");
            return;
          }
          const displayName = sampleRuleName.split("–")[0].trim() || chosenFolder;
          const entry: ProjectEntry = {
            projectId: projId,
            name: displayName,
            vaultFolder: chosenFolder,
            explicitTokens: [],
          };
          await this.plugin.saveRulesConfig({
            version: 1,
            projects: [...this.plugin.rulesConfig.projects, entry],
            rules: this.plugin.rulesConfig.rules,
          });
          new Notice(`"${displayName}" → ${chosenFolder} linked.`);
          this.display();
          await this.plugin.refreshOpenViews();
        };
      }
    }

    // --- Step B: Additional matching rules ---
    if (projects.length > 0 || this.plugin.rulesConfig.rules.length > 0) {
      const rulesBox = containerEl.createDiv({ cls: "cmn-editor-box" });
      rulesBox.createDiv({ cls: "cmn-editor-title", text: "2. Additional matching rules (optional)" });
      rulesBox.createDiv({
        cls: "cmn-hint",
        text: "Use rules for titles or invitation text without a project name or alias. Lower priority numbers run first; equal-priority matches for different projects need a manual choice.",
      });

      const rules = this.plugin.rulesConfig.rules;
      const projMap = new Map(projects.map((p) => [p.projectId, p.name]));

      for (const rule of rules) {
        if (this.editingRuleId === rule.id) {
          this.renderRuleEditRow(rulesBox, rule, projects);
          continue;
        }

        const row = rulesBox.createDiv({ cls: "cmn-editor-row" });
        const info = row.createDiv({ cls: "cmn-editor-row-info" });
        info.createEl("strong", { text: rule.name || rule.pattern });
        const metaParts = [
          `${rule.matchKind === "regex" ? "Regex" : "Contains"}: ${rule.pattern}`,
          `→ ${projMap.get(rule.projectId) ?? rule.projectId}`,
          `Priority ${rule.priority}`,
        ];
        if (rule.areaText) metaParts.push(`Area: ${rule.areaText}`);
        if (!rule.enabled) metaParts.push("disabled");
        info.createDiv({ cls: "cmn-hint", text: metaParts.join(" · ") });

        const rowActions = row.createDiv({ cls: "cmn-header-actions" });

        const editBtn = rowActions.createEl("button", {
          cls: "clickable-icon",
          attr: { "aria-label": "Edit rule", title: "Edit rule" },
        });
        setIcon(editBtn, "pencil");
        editBtn.onclick = () => {
          this.editingRuleId = rule.id;
          this.display();
        };

        const delBtn = rowActions.createEl("button", {
          cls: "clickable-icon",
          attr: { "aria-label": "Remove rule", title: "Remove rule" },
        });
        setIcon(delBtn, "trash-2");
        delBtn.onclick = async () => {
          try {
            await this.plugin.saveRulesConfig({
              version: 1,
              projects: this.plugin.rulesConfig.projects,
              rules: this.plugin.rulesConfig.rules.filter((r) => r.id !== rule.id),
            });
            new Notice("Rule removed.");
            this.display();
            await this.plugin.refreshOpenViews();
          } catch (err) {
            new Notice(`Could not remove rule: ${(err as Error).message}`);
          }
        };
      }

      if (projects.length > 0) {
        const ruleForm = rulesBox.createDiv({ cls: "cmn-form-grid" });

        const fRuleName = ruleForm.createDiv({ cls: "cmn-field" });
        fRuleName.createEl("label", { text: "Rule name (optional)" });
        const ruleNameInput = fRuleName.createEl("input", {
          type: "text",
          placeholder: "e.g. Atlas – weekly planning",
        });

        const fArea = ruleForm.createDiv({ cls: "cmn-field" });
        fArea.createEl("label", { text: "Area (optional)" });
        fArea.createDiv({ cls: "cmn-field-hint", text: "Available as {{areaText}} in templates; does not change the destination folder." });
        const areaInput = fArea.createEl("input", {
          type: "text",
          placeholder: "e.g. Engineering",
        });

        const fPat = ruleForm.createDiv({ cls: "cmn-field cmn-field-full" });
        fPat.createEl("label", { text: "Search pattern *" });
        const patternInput = fPat.createEl("input", {
          type: "text",
          placeholder: "e.g. Weekly planning  or  \\b(planning|review)\\b",
        });

        const fType = ruleForm.createDiv({ cls: "cmn-field" });
        fType.createEl("label", { text: "Match type" });
        fType.createDiv({ cls: "cmn-field-hint", text: "Both types ignore case. New rules use priority 10; edit a rule to change its priority or search field." });
        const typeSelect = fType.createEl("select");
        typeSelect.createEl("option", { value: "contains", text: "Contains text (simple)" });
        typeSelect.createEl("option", { value: "regex", text: "Regex (advanced)" });

        const fField = ruleForm.createDiv({ cls: "cmn-field" });
        fField.createEl("label", { text: "Search field" });
        const fieldSelect = fField.createEl("select");
        fieldSelect.createEl("option", { value: "titleOrNotes", text: "Title & invitation text" });
        fieldSelect.createEl("option", { value: "title", text: "Title only" });

        const fProj = ruleForm.createDiv({ cls: "cmn-field cmn-field-full" });
        fProj.createEl("label", { text: "Assign to project" });
        const projSelect = fProj.createEl("select");
        for (const p of projects) {
          projSelect.createEl("option", { value: p.projectId, text: `${p.name} (${p.vaultFolder})` });
        }

        const ruleBtnRow = rulesBox.createDiv({ cls: "cmn-form-actions" });
        const addRuleBtn = ruleBtnRow.createEl("button", { cls: "cmn-icon-text-btn" });
        const addRuleIcon = addRuleBtn.createSpan();
        setIcon(addRuleIcon, "plus");
        addRuleBtn.createSpan({ text: "Add rule" });

        addRuleBtn.onclick = async () => {
          const pattern = patternInput.value.trim();
          if (!pattern) {
            new Notice("Enter a search pattern.");
            patternInput.focus();
            return;
          }
          const matchKind = typeSelect.value === "regex" ? "regex" : "contains";
          if (matchKind === "regex") {
            try {
              new RegExp(pattern, "i");
            } catch (err) {
              new Notice(`Invalid regex: ${(err as Error).message}`);
              return;
            }
          }
          const newRule: MatchingRule = {
            id: crypto.randomUUID().toUpperCase(),
            name: ruleNameInput.value.trim() || pattern,
            priority: 10,
            field: fieldSelect.value as RuleMatchField,
            matchKind,
            pattern,
            projectId: projSelect.value,
            areaText: areaInput.value.trim() || null,
            workPackageId: null,
            enabled: true,
          };
          try {
            await this.plugin.saveRulesConfig({
              version: 1,
              projects: this.plugin.rulesConfig.projects,
              rules: [...this.plugin.rulesConfig.rules, newRule],
            });
            new Notice(`Rule "${newRule.name}" saved.`);
            this.display();
            await this.plugin.refreshOpenViews();
          } catch (err) {
            new Notice(`Could not save rule: ${(err as Error).message}`);
          }
        };
      }

      // --- Step C: Live preview ---
      const testBox = containerEl.createDiv({ cls: "cmn-editor-box" });
      testBox.createDiv({ cls: "cmn-editor-title", text: "3. Test matching" });
      const testInput = testBox.createEl("input", {
        type: "text",
        placeholder: "Enter a sample title (e.g. [atlas] Weekly sync)…",
        value: this.testTitleValue,
      });
      const testResultEl = testBox.createDiv({ cls: "cmn-test-result" });

      const updateTestPreview = () => {
        testResultEl.empty();
        const title = testInput.value.trim();
        this.testTitleValue = title;
        if (!title) {
          testResultEl.createSpan({
            cls: "cmn-hint",
            text: "Preview project matching and destination using a title only. Invitation text and calendar-name rules are not tested.",
          });
          return;
        }
        const res = matchEventProject({ title, notesText: null }, this.plugin.rulesConfig);
        const today = new Date().toISOString().slice(0, 10);
        if (res.kind === "matched") {
          const target = buildNoteTargetPath({
            dateYMD: today,
            title,
            project: res.project,
            settings: this.plugin.settings,
          });
          const reasonMap: Record<string, string> = {
            explicitToken: "Alias",
            bracketToken: "Bracketed token",
            rule: res.ruleName ? `Rule "${res.ruleName}"` : "Matching rule",
            projectName: "Project name",
          };
          const areaSuffix = res.areaText ? ` · Area: ${res.areaText}` : "";
          testResultEl.createDiv({
            cls: "cmn-test-ok",
            text: `✓ Matched: ${res.displayName} (${reasonMap[res.source] ?? res.source}${areaSuffix})`,
          });
          testResultEl.createDiv({
            cls: "cmn-hint",
            text: res.project
              ? `Target: ${target.fullPath}`
              : `No folder assigned → fallback: ${target.fullPath}`,
          });
        } else if (res.kind === "ambiguous") {
          testResultEl.createDiv({
            cls: "cmn-test-warn",
            text: `⚠ Ambiguous: ${res.candidates.map((c) => c.displayName).join(", ")} (choose a project in the sidebar)`,
          });
        } else {
          const target = buildNoteTargetPath({
            dateYMD: today,
            title,
            project: null,
            settings: this.plugin.settings,
          });
          testResultEl.createDiv({
            cls: "cmn-hint",
            text: `No project matched → fallback: ${target.fullPath}`,
          });
        }
      };

      testInput.oninput = updateTestPreview;
      updateTestPreview();
    }
  }

  // --- 3. Storage & template ---
  private renderStorageAndTemplateSection(containerEl: HTMLElement): void {
    new Setting(containerEl).setHeading().setName("Storage & template");

    new Setting(containerEl)
      .setName("Project note folder pattern")
      .setDesc(
        "Vault-relative path; {{project}} is replaced with the project folder. Example: projects/{{project}}/meeting-notes. Missing folders are created."
      )
      .addText((t) =>
        t
          .setPlaceholder("projects/{{project}}/meeting-notes")
          .setValue(this.plugin.settings.projectFolderPattern)
          .onChange(async (val) => {
            this.plugin.settings.projectFolderPattern =
              val.trim() || "projects/{{project}}/meeting-notes";
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("Fallback folder (no project)")
      .setDesc("Used when no project is matched or selected, or a matched project has no folder mapping.")
      .addText((t) =>
        t
          .setPlaceholder("meeting-notes")
          .setValue(this.plugin.settings.fallbackFolder)
          .onChange(async (val) => {
            this.plugin.settings.fallbackFolder = val.trim() || "meeting-notes";
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("Custom template (optional)")
      .setDesc(
        "Vault-relative Markdown path; blank or missing file uses the built-in template. Placeholders: {{date}}, {{startTime}}, {{endTime}}, {{title}}, {{projectName}}, {{inviteBlock}}."
      )
      .addText((t) =>
        t
          .setPlaceholder("templates/Meeting.md")
          .setValue(this.plugin.settings.templateFilePath)
          .onChange(async (val) => {
            this.plugin.settings.templateFilePath = val.trim();
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("Remove project prefix from filenames")
      .setDesc(
        "Avoid repeating the project in filenames by removing a recognized leading token, such as '[atlas] Sync' or 'Project Atlas: Sync'."
      )
      .addToggle((t) =>
        t.setValue(this.plugin.settings.stripProjectPrefixFromFilename).onChange(async (val) => {
          this.plugin.settings.stripProjectPrefixFromFilename = val;
          await this.plugin.saveSettings();
          this.display();
        })
      );

    if (this.plugin.settings.stripProjectPrefixFromFilename) {
      new Setting(containerEl)
        .setName("Prefix brackets")
        .setDesc(
          "Optional two-character bracket pair, such as [] or (). Standard leading-token cleanup still applies when blank."
        )
        .addText((t) =>
          t
            .setPlaceholder("[]")
            .setValue(this.plugin.settings.projectPrefixPattern)
            .onChange(async (val) => {
              this.plugin.settings.projectPrefixPattern = val.trim();
              await this.plugin.saveSettings();
            })
        );
    }
  }

  // --- 4. Filters & invitation text ---
  private renderFilterSection(containerEl: HTMLElement): void {
    new Setting(containerEl).setHeading().setName("Filters & invitation text");

    new Setting(containerEl)
      .setName("Hide declined events")
      .setDesc("Hide invitations you declined. Expand Hidden & skipped in the sidebar to create a note anyway.")
      .addToggle((t) =>
        t.setValue(this.plugin.settings.hideDeclined).onChange(async (val) => {
          this.plugin.settings.hideDeclined = val;
          await this.plugin.saveSettings();
          await this.plugin.refreshOpenViews();
        })
      );

    new Setting(containerEl)
      .setName("Hide canceled events")
      .setDesc("Hide canceled events unless a note already exists. Your calendar is never changed.")
      .addToggle((t) =>
        t.setValue(this.plugin.settings.hideCanceled).onChange(async (val) => {
          this.plugin.settings.hideCanceled = val;
          await this.plugin.saveSettings();
          await this.plugin.refreshOpenViews();
        })
      );

    new Setting(containerEl)
      .setName("Hide all-day events")
      .setDesc("Hide events marked all-day. Existing notes remain visible.")
      .addToggle((t) =>
        t.setValue(this.plugin.settings.hideAllDay).onChange(async (val) => {
          this.plugin.settings.hideAllDay = val;
          await this.plugin.saveSettings();
          await this.plugin.refreshOpenViews();
        })
      );

    new Setting(containerEl)
      .setName("Remove conference footers")
      .setDesc("Remove recognized Teams, Zoom, Webex and Google Meet footer blocks from new notes. Review the result; original calendar events stay unchanged.")
      .addToggle((t) =>
        t.setValue(this.plugin.settings.stripMeetingFooters).onChange(async (val) => {
          this.plugin.settings.stripMeetingFooters = val;
          await this.plugin.saveSettings();
        })
      );
  }

  // --- 5. Automatic notes & skipped series ---
  private renderAutoSeriesSection(containerEl: HTMLElement): void {
    new Setting(containerEl)
      .setHeading()
      .setName("Automatic notes & skipped series")
      .setDesc("Rules run when a day is loaded or refreshed, not in the background. Removing a rule keeps existing notes and individually skipped events.");

    if (this.plugin.settings.autoSeriesRules.length === 0) {
      containerEl.createDiv({
        cls: "cmn-hint",
        text: "No automation rules yet. Use Auto-create or Skip on an event in the sidebar to add one.",
      });
      return;
    }

    for (const rule of this.plugin.settings.autoSeriesRules) {
      const modeLabel = rule.matchMode === "seriesId" ? "Recurring series" : "Title rule";
      new Setting(containerEl)
        .setName(rule.displayLabel)
        .setDesc(`${rule.action === "autoCreate" ? "Auto-create notes" : "Always skip"} · ${modeLabel}`)
        .addExtraButton((btn) =>
          btn
            .setIcon("trash-2")
            .setTooltip("Remove automation rule")
            .onClick(async () => {
              this.plugin.settings.autoSeriesRules = this.plugin.settings.autoSeriesRules.filter(
                (r) => r.id !== rule.id
              );
              await this.plugin.saveSettings();
              this.display();
              await this.plugin.refreshOpenViews();
            })
        );
    }
  }

  private renderProjectEditRow(parent: HTMLElement, proj: ProjectEntry): void {
    const card = parent.createDiv({ cls: "cmn-edit-card" });
    const grid = card.createDiv({ cls: "cmn-form-grid" });

    const fName = grid.createDiv({ cls: "cmn-field" });
    fName.createEl("label", { text: "Project name *" });
    const nameIn = fName.createEl("input", { type: "text", value: proj.name });

    const fFolder = grid.createDiv({ cls: "cmn-field" });
    fFolder.createEl("label", { text: "Folder name ({{project}})" });
    const folderIn = fFolder.createEl("input", { type: "text", value: proj.vaultFolder });

    const fTarget = grid.createDiv({ cls: "cmn-field cmn-field-full" });
    fTarget.createEl("label", { text: "Fixed target path (optional, overrides folder pattern)" });
    const targetIn = fTarget.createEl("input", {
      type: "text",
      placeholder: "e.g. meetings/planning (blank = folder pattern)",
      value: proj.targetFolder ?? "",
    });

    const fTokens = grid.createDiv({ cls: "cmn-field cmn-field-full" });
    fTokens.createEl("label", { text: "Aliases (comma-separated)" });
    const tokensIn = fTokens.createEl("input", {
      type: "text",
      value: (proj.explicitTokens ?? []).join(", "),
    });

    const actions = card.createDiv({ cls: "cmn-form-actions" });
    const cancelBtn = actions.createEl("button", { text: "Cancel" });
    cancelBtn.onclick = () => {
      this.editingProjectId = null;
      this.display();
    };

    const saveBtn = actions.createEl("button", { text: "Save", cls: "mod-cta" });
    saveBtn.onclick = async () => {
      const name = nameIn.value.trim();
      const vaultFolder = folderIn.value.trim();
      if (!name || !vaultFolder) {
        new Notice("Project name and folder name are required.");
        return;
      }
      const updated: ProjectEntry = {
        ...proj,
        name,
        vaultFolder,
        targetFolder: targetIn.value.trim() || undefined,
        explicitTokens: tokensIn.value
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean),
      };
      try {
        await this.plugin.saveRulesConfig({
          version: 1,
          projects: this.plugin.rulesConfig.projects.map((p) =>
            p.projectId === proj.projectId ? updated : p
          ),
          rules: this.plugin.rulesConfig.rules,
        });
        this.editingProjectId = null;
        new Notice(`Project "${name}" updated.`);
        this.display();
        await this.plugin.refreshOpenViews();
      } catch (err) {
        new Notice(`Save failed: ${(err as Error).message}`);
      }
    };
  }

  private renderRuleEditRow(
    parent: HTMLElement,
    rule: MatchingRule,
    projects: ProjectEntry[]
  ): void {
    const card = parent.createDiv({ cls: "cmn-edit-card" });
    const grid = card.createDiv({ cls: "cmn-form-grid" });

    const fName = grid.createDiv({ cls: "cmn-field" });
    fName.createEl("label", { text: "Rule name" });
    const nameIn = fName.createEl("input", { type: "text", value: rule.name });

    const fPrio = grid.createDiv({ cls: "cmn-field" });
    fPrio.createEl("label", { text: "Priority (lower = earlier)" });
    const prioIn = fPrio.createEl("input", { type: "number", value: String(rule.priority) });

    const fPat = grid.createDiv({ cls: "cmn-field cmn-field-full" });
    fPat.createEl("label", { text: "Search pattern *" });
    const patIn = fPat.createEl("input", { type: "text", value: rule.pattern });

    const fKind = grid.createDiv({ cls: "cmn-field" });
    fKind.createEl("label", { text: "Match type" });
    const kindSel = fKind.createEl("select");
    const optC = kindSel.createEl("option", { value: "contains", text: "Contains text" });
    const optR = kindSel.createEl("option", { value: "regex", text: "Regex" });
    if (rule.matchKind === "regex") optR.selected = true;
    else optC.selected = true;

    const fField = grid.createDiv({ cls: "cmn-field" });
    fField.createEl("label", { text: "Search field" });
    const fieldSel = fField.createEl("select");
    const fields: Array<[RuleMatchField, string]> = [
      ["titleOrNotes", "Title & invitation text"],
      ["title", "Title only"],
      ["notes", "Invitation text only"],
      ["calendarName", "Calendar name"],
    ];
    for (const [val, label] of fields) {
      const o = fieldSel.createEl("option", { value: val, text: label });
      if (rule.field === val) o.selected = true;
    }

    const fProj = grid.createDiv({ cls: "cmn-field" });
    fProj.createEl("label", { text: "Project" });
    const projSel = fProj.createEl("select");
    for (const p of projects) {
      const o = projSel.createEl("option", { value: p.projectId, text: p.name });
      if (p.projectId === rule.projectId) o.selected = true;
    }
    if (!projects.some((p) => p.projectId === rule.projectId)) {
      const o = projSel.createEl("option", { value: rule.projectId, text: rule.projectId });
      o.selected = true;
    }

    const fArea = grid.createDiv({ cls: "cmn-field" });
    fArea.createEl("label", { text: "Area (optional)" });
    const areaIn = fArea.createEl("input", { type: "text", value: rule.areaText ?? "" });

    const enabledRow = card.createEl("label", { cls: "cmn-calendar-item" });
    const enabledCheck = enabledRow.createEl("input", { type: "checkbox" });
    enabledCheck.checked = rule.enabled;
    enabledRow.createSpan({ text: "Rule enabled" });

    const actions = card.createDiv({ cls: "cmn-form-actions" });
    const cancelBtn = actions.createEl("button", { text: "Cancel" });
    cancelBtn.onclick = () => {
      this.editingRuleId = null;
      this.display();
    };

    const saveBtn = actions.createEl("button", { text: "Save", cls: "mod-cta" });
    saveBtn.onclick = async () => {
      const pattern = patIn.value.trim();
      if (!pattern) {
        new Notice("Search pattern is required.");
        return;
      }
      const matchKind = kindSel.value === "regex" ? "regex" : "contains";
      if (matchKind === "regex") {
        try {
          new RegExp(pattern, "i");
        } catch (err) {
          new Notice(`Invalid regex: ${(err as Error).message}`);
          return;
        }
      }
      const priority = Number.parseInt(prioIn.value, 10);
      const updated: MatchingRule = {
        ...rule,
        name: nameIn.value.trim() || pattern,
        priority: Number.isFinite(priority) ? priority : rule.priority,
        pattern,
        matchKind,
        field: fieldSel.value as RuleMatchField,
        projectId: projSel.value,
        areaText: areaIn.value.trim() || null,
        enabled: enabledCheck.checked,
      };
      try {
        await this.plugin.saveRulesConfig({
          version: 1,
          projects: this.plugin.rulesConfig.projects,
          rules: this.plugin.rulesConfig.rules.map((r) => (r.id === rule.id ? updated : r)),
        });
        this.editingRuleId = null;
        new Notice(`Rule "${updated.name}" updated.`);
        this.display();
        await this.plugin.refreshOpenViews();
      } catch (err) {
        new Notice(`Save failed: ${(err as Error).message}`);
      }
    };
  }

  private async reloadCalendars(): Promise<void> {
    this.loadingCalendars = true;
    this.calendarError = null;
    this.display();

    const res = await fetchCalendars(this.plugin.getPluginDir());
    this.loadingCalendars = false;

    if (!res.ok) {
      this.calendars = [];
      this.calendarError = {
        message: res.error?.message ?? "Could not load calendars.",
        hint: res.error?.hint ?? "",
      };
    } else {
      this.calendars = res.calendars ?? [];
      if (this.calendars.length === 0) {
        new Notice("No calendars found.");
      }
    }
    this.display();
  }
}
