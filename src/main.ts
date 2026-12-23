import { normalizePath, Notice, Plugin, TFile, TFolder } from "obsidian";
import * as path from "path";
import {
  createSampleRulesJson,
  EMPTY_RULES_CONFIG,
  parseMatchingRules,
  serializeMatchingRules,
} from "./rules";
import { CalendarMeetingNotesSettingTab } from "./settings";
import { DEFAULT_SETTINGS, MatchingRulesConfig, PluginSettings, ProjectEntry } from "./types";
import { MeetingsSidebarView, VIEW_TYPE_MEETINGS } from "./view";

interface LegacySettings {
  projectsBasePath?: string;
  projectSubfolder?: string;
  stripBracketProjectFromFilename?: boolean;
}

export default class CalendarMeetingNotesPlugin extends Plugin {
  settings: PluginSettings = DEFAULT_SETTINGS;
  rulesConfig: MatchingRulesConfig = EMPTY_RULES_CONFIG;
  rulesWarnings: string[] = [];
  rulesMissing = false;

  async onload(): Promise<void> {
    await this.loadSettings();
    await this.loadRules();

    this.registerView(VIEW_TYPE_MEETINGS, (leaf) => new MeetingsSidebarView(leaf, this));

    this.addRibbonIcon("calendar-check", "Show meetings", () => {
      void this.activateView();
    });

    this.addCommand({
      id: "open-meetings-today",
      name: "Open meetings",
      callback: () => void this.activateView(),
    });

    this.addCommand({
      id: "refresh-meetings-today",
      name: "Refresh meetings",
      callback: () => void this.refreshOpenViews(),
    });

    this.addSettingTab(new CalendarMeetingNotesSettingTab(this.app, this));
  }

  getVaultBasePath(): string {
    const adapter = this.app.vault.adapter as { basePath?: string };
    return adapter.basePath ?? "";
  }

  getPluginDir(): string {
    return path.join(this.getVaultBasePath(), this.app.vault.configDir, "plugins", this.manifest.id);
  }

  async activateView(): Promise<void> {
    const { workspace } = this.app;
    let leaf = workspace.getLeavesOfType(VIEW_TYPE_MEETINGS)[0];
    if (!leaf) {
      const rightLeaf = workspace.getRightLeaf(false);
      if (rightLeaf) {
        leaf = rightLeaf;
        await leaf.setViewState({ type: VIEW_TYPE_MEETINGS, active: true });
      }
    }
    if (leaf) {
      workspace.revealLeaf(leaf);
      const view = leaf.view;
      if (view instanceof MeetingsSidebarView) {
        await view.refresh();
      }
    }
  }

  async refreshOpenViews(): Promise<void> {
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_MEETINGS)) {
      if (leaf.view instanceof MeetingsSidebarView) {
        await leaf.view.refresh();
      }
    }
  }

  openSettings(): void {
    const settingApi = (this.app as unknown as { setting?: { open(): void; openTabById(id: string): void } }).setting;
    if (settingApi) {
      settingApi.open();
      settingApi.openTabById(this.manifest.id);
    }
  }

  async loadSettings(): Promise<void> {
    const loaded = (await this.loadData()) as (Partial<PluginSettings> & LegacySettings) | null;
    this.settings = Object.assign({}, DEFAULT_SETTINGS, loaded ?? {});

    if (loaded && !loaded.projectFolderPattern && (loaded.projectsBasePath || loaded.projectSubfolder)) {
      const base = (loaded.projectsBasePath ?? "projects").replace(/^\/+|\/+$/g, "");
      const sub = (loaded.projectSubfolder ?? "meeting-notes").replace(/^\/+|\/+$/g, "");
      this.settings.projectFolderPattern = [base, "{{project}}", sub].filter(Boolean).join("/");
    }
    if (
      loaded &&
      loaded.stripProjectPrefixFromFilename === undefined &&
      loaded.stripBracketProjectFromFilename !== undefined
    ) {
      this.settings.stripProjectPrefixFromFilename = loaded.stripBracketProjectFromFilename;
    }
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }

  /**
   * Use the adapter to access hidden configuration folders omitted by the vault file index.
   */
  async rulesFileExists(): Promise<boolean> {
    const filePath = normalizePath(this.settings.rulesFilePath);
    return this.app.vault.adapter.exists(filePath);
  }

  async openRulesFile(): Promise<void> {
    const filePath = normalizePath(this.settings.rulesFilePath);
    const exists = await this.app.vault.adapter.exists(filePath);
    if (!exists) {
      new Notice(`Rules file not found: ${filePath}`);
      return;
    }

    // Open indexed vault files directly in Obsidian.
    const tfile = this.app.vault.getAbstractFileByPath(filePath);
    if (tfile instanceof TFile) {
      await this.app.workspace.getLeaf(false).openFile(tfile);
      return;
    }

    // Open hidden files in the default editor.
    const openDefault = (this.app as unknown as { openWithDefaultApp?(p: string): void }).openWithDefaultApp;
    if (typeof openDefault === "function") {
      openDefault.call(this.app, filePath);
      return;
    }

    new Notice(`File location: ${path.join(this.getVaultBasePath(), filePath)}`);
  }

  async loadRules(): Promise<void> {
    const filePath = normalizePath(this.settings.rulesFilePath);
    const exists = await this.app.vault.adapter.exists(filePath);
    if (!exists) {
      this.rulesConfig = EMPTY_RULES_CONFIG;
      this.rulesWarnings = [];
      this.rulesMissing = true;
      return;
    }

    try {
      const raw = await this.app.vault.adapter.read(filePath);
      this.rulesMissing = false;
      const parsed = parseMatchingRules(raw);
      this.rulesConfig = parsed.config;
      this.rulesWarnings = parsed.warnings;
    } catch (err) {
      this.rulesConfig = EMPTY_RULES_CONFIG;
      this.rulesWarnings = [`Could not read rules file: ${(err as Error).message}`];
      this.rulesMissing = false;
    }
  }

  private async ensureParentFoldersOnAdapter(filePath: string): Promise<void> {
    const parts = normalizePath(filePath).split("/");
    parts.pop();
    if (parts.length === 0) return;
    let current = "";
    for (const part of parts) {
      current = current ? `${current}/${part}` : part;
      if (!(await this.app.vault.adapter.exists(current))) {
        await this.app.vault.adapter.mkdir(current);
      }
    }
  }

  async saveRulesConfig(config: MatchingRulesConfig): Promise<void> {
    const filePath = normalizePath(this.settings.rulesFilePath);
    const content = serializeMatchingRules(config);
    await this.ensureParentFoldersOnAdapter(filePath);
    await this.app.vault.adapter.write(filePath, content);
    await this.loadRules();
  }

  async createRulesFile(openAfterCreate = true): Promise<void> {
    const filePath = normalizePath(this.settings.rulesFilePath);
    const exists = await this.app.vault.adapter.exists(filePath);
    if (!exists) {
      await this.ensureParentFoldersOnAdapter(filePath);
      const content = createSampleRulesJson(this.rulesConfig);
      await this.app.vault.adapter.write(filePath, content);
      new Notice(`Created rules file: ${filePath}`);
      await this.loadRules();
    }
    if (openAfterCreate) {
      await this.openRulesFile();
    }
  }

  /**
   * Discover project folders under the prefix before {{project}} in the folder pattern.
   */
  discoverVaultProjectFolders(): string[] {
    const pattern = this.settings.projectFolderPattern.trim();
    const idx = pattern.indexOf("{{project}}");
    const basePath = idx > 0 ? pattern.slice(0, idx).replace(/^\/+|\/+$/g, "") : "";
    const parent = basePath
      ? this.app.vault.getAbstractFileByPath(normalizePath(basePath))
      : this.app.vault.getRoot();

    if (!(parent instanceof TFolder)) return [];

    return parent.children
      .filter((c): c is TFolder => c instanceof TFolder && !c.name.startsWith(".") && !c.name.startsWith("_"))
      .map((f) => f.name)
      .sort((a, b) => a.localeCompare(b));
  }

  async importVaultProjects(): Promise<number> {
    const folders = this.discoverVaultProjectFolders();
    const existingFolders = new Set(this.rulesConfig.projects.map((p) => p.vaultFolder.toLowerCase()));
    const existingIds = new Set(this.rulesConfig.projects.map((p) => p.projectId.toLowerCase()));

    const added: ProjectEntry[] = [];
    for (const folder of folders) {
      if (existingFolders.has(folder.toLowerCase())) continue;
      const slug =
        folder
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-+|-+$/g, "") || folder.toLowerCase();
      if (existingIds.has(slug)) continue;
      added.push({
        projectId: slug,
        name: folder,
        vaultFolder: folder,
        explicitTokens: [],
      });
      existingIds.add(slug);
    }

    if (added.length > 0) {
      await this.saveRulesConfig({
        version: 1,
        projects: [...this.rulesConfig.projects, ...added],
        rules: this.rulesConfig.rules,
      });
    }
    return added.length;
  }
}
