# Calendar Meeting Notes

### Your calendar sets the agenda. Your vault keeps the knowledge.

Turn calendar events into useful meeting notes without copying titles, dates, and invitations by hand. **Calendar Meeting Notes** brings your day into an Obsidian sidebar, helps you choose what deserves a note, and files it where your projects live.

Built for **Obsidian Desktop on macOS with Apple Silicon**, with local calendar access through EventKit. No Microsoft Graph setup, OAuth flow, or separate background service.

![alt text](<docs/Calendar Meeting Notes – Obsidian-Plugin.png>)

## Features

- **Your day at a glance** — browse dates, review meetings, and open existing notes from the sidebar.
- **Notes on your terms** — create a note, skip an event, or skip a recurring series.
- **Project-aware filing** — match project names and aliases, add prioritized text or regex rules, and resolve ambiguous matches yourself.
- **Flexible organization** — choose project folder patterns, per-project destinations, and a fallback folder.
- **Templates that fit your vault** — use the built-in layout or your own Markdown template with calendar placeholders.
- **Cleaner agendas** — remove recognized conferencing footers, email signatures, and forwarded content from invitations.
- **Duplicate detection** — find existing notes by their calendar instance ID, even after moving or renaming them.
- **Optional automation** — enable note creation for a recurring series or matching event title when you load a day.
- **Local processing** — read calendars already available to macOS and write Markdown to your vault; the plugin makes no network requests.

[Getting started](#getting-started) · [User guide & settings reference](docs/usage.md) · [Contributing](#collaboration--guidelines)

## Prerequisites

For use:

- **macOS 14 or later on an Apple Silicon Mac** (M-series chip, arm64). The prebuilt release does not support Intel Macs, Windows, Linux, or mobile devices.
- **Obsidian Desktop 1.5.0 or later** (declared minimum; verify your version before distributing a release).
- At least one calendar visible in **Apple Calendar**, and permission to read calendars. Accounts configured only in Outlook may not be available to EventKit; check Apple Calendar first.
- The complete **macOS Apple Silicon release ZIP**, including its native Swift calendar bridge. No Node.js or Swift installation is needed to use the prebuilt release.

For building from source:

- **Node.js 20+** and npm.
- Xcode Command Line Tools providing `swiftc` and the macOS SDK (`xcode-select --install` if needed).

## Getting started

### Installation in Obsidian

Install the **prebuilt macOS Apple Silicon release** manually. No build tools or repository clone are required. Community Plugins directory and BRAT installation are not provided.

1. Open this repository's **Releases** page and choose the release you want, starting with **0.1.0**.
2. Under **Assets**, download **`calendar-meeting-notes-0.1.0-macos-arm64.zip`** (or the matching file for a later version). Do **not** download GitHub's automatic **Source code (zip)** / **Source code (tar.gz)** files for installation: those do not contain the compiled plugin and bridge.
3. Extract the ZIP. It contains a folder named `calendar-meeting-notes`.
4. Close Obsidian. Copy that entire folder into `<vault>/.obsidian/plugins/`. Use your vault's actual configuration directory if customized. The result must look like this, without an extra nested `calendar-meeting-notes` folder:

   ```text
   <vault>/.obsidian/plugins/calendar-meeting-notes/
   ├── manifest.json
   ├── main.js
   ├── styles.css
   ├── LICENSE
   ├── README.md
   ├── docs/
   │   └── usage.md
   └── bin/
       └── calendar-meeting-notes-bridge
   ```

5. Reopen Obsidian. Under **Settings → Community plugins**, enable community plugins if needed, then enable **Calendar Meeting Notes**.
6. Open **Settings → Calendar Meeting Notes**. Allow macOS calendar access when prompted, then select the calendars you want to use.
7. Click the calendar-check ribbon icon or run **Calendar Meeting Notes: Open meetings** from the command palette. Click **Create note** on an event.

**Platform:** this ZIP is for **macOS 14+ and Apple Silicon (arm64) only**. Check **Apple menu → About This Mac → Chip** if unsure. It will not run on an Intel Mac.

**Native bridge:** the ZIP should preserve its executable permission. If an extraction tool removes that permission, restore it with:

```sh
chmod +x "<vault>/.obsidian/plugins/calendar-meeting-notes/bin/calendar-meeting-notes-bridge"
```

The release is unsigned and not notarized. macOS may block the downloaded native executable; check **System Settings → Privacy & Security** for a message and use macOS's per-app approval only if you trust the release. Approval availability depends on your Mac's security policy. If it cannot be approved, build locally or report the exact error; do not disable system-wide security controls. Calendar permission is a separate requirement.

**Updating:** close Obsidian, replace the runtime files and the `bin/` bridge with files from the same release, and preserve your existing `data.json`. Reopen Obsidian and enable the plugin again if needed.

No project setup is required to try it: unmatched events go to `meeting-notes/`. See the [complete guide](docs/usage.md) for projects, templates, automation, and every setting.

### Build from source

From the repository root:

```sh
npm ci
npm run typecheck
npm test
npm run build:all
```

`build:all` compiles the native bridge for the current Mac architecture and bundles `main.js`. It does not install anything into a vault or access calendars. Copy the four runtime artifacts listed above into a separate test vault.

For TypeScript development, `npm run dev` watches and rebuilds `main.js`; rebuild Swift changes with `npm run build:bridge`. Reload the plugin in Obsidian to apply changes.

Optional development installation: after building, link the repository into a dedicated test vault. Replace both placeholder paths; the repository path must be absolute and the destination must not already exist:

```sh
ln -s "/absolute/path/to/calendar-meeting-notes" "<test-vault>/.obsidian/plugins/calendar-meeting-notes"
```

Keep the repository in place. Vaults linked to the same checkout share that checkout's plugin `data.json`, so use a separate installation when settings must be isolated.

## Privacy & permissions

Calendar access is local and read-only in this plugin. Event titles, times, calendar names, and invitation text are processed to build notes; macOS permission covers access to calendars, while the plugin's calendar selection controls which calendars it fetches events from.

Created notes contain calendar identifiers and may contain private invitation text. Settings in the plugin's `data.json` also contain selected calendar IDs, skipped event IDs, and automation labels. Project mappings live in a separate vault-relative JSON file. Your vault's sync, backup, or publishing tools can copy these files elsewhere. The plugin does not sanitize confidential content from agendas for publication.

Use synthetic data in issues, logs, tests, and screenshots. Never distribute a whole development checkout or plugin folder containing your personal `data.json`.

## Tech stack & repository structure

| Area | Technology |
| --- | --- |
| Plugin & UI | TypeScript, Obsidian API, CSS |
| Local calendar access | Swift, EventKit, Foundation, CryptoKit (change fingerprints) |
| Bundling | esbuild |
| Tests | Vitest |
| Dependency installation | npm with committed lockfile |

```text
bridge/main.swift         Native EventKit CLI; JSON over stdout
scripts/build-bridge.sh   Build the local-architecture bridge
src/main.ts               Plugin lifecycle, settings and rules persistence
src/settings.ts           Settings UI and matching preview
src/view.ts               Meeting sidebar and automation
src/bridge.ts             Native process adapter and errors
src/rules.ts              Rules JSON parsing and serialization
src/matcher.ts            Project and automation matching
src/naming.ts              Filenames and destination folders
src/cleaner.ts             Invitation cleanup
src/template.ts           Template rendering
src/notes.ts              Note creation and duplicate index
src/types.ts              Shared contracts and defaults
tests/core.test.ts        Core behavior tests
docs/usage.md             Workflow and complete settings reference
```

## Collaboration & guidelines

Contributions that make meeting notes easier to create and maintain are welcome. Be respectful, explain trade-offs, and keep discussions focused on behavior that users can reproduce.

### Bugs & feature requests

Check existing issues first. For bugs, include Obsidian and macOS versions, your CPU architecture, reproduction steps in a test vault, expected behavior, and a redacted error message. For features, describe the workflow and benefit before proposing an implementation.

For sensitive security findings, use a private reporting channel offered by the repository host. Do not put credentials or private calendar data in public issues.

### Clean code

- Follow the existing TypeScript style: strict types, two-space indentation, double quotes, and semicolons. There is currently no configured formatter or linter.
- Use descriptive names and small functions with clear responsibilities.
- Keep matching, naming, cleaning, and template logic independent of the Obsidian UI.
- Keep native bridge contracts and TypeScript types consistent; return actionable English errors.
- Use Obsidian's DOM helpers for UI text and normalize vault-relative paths.
- Avoid organization-specific defaults and real-world customer examples. Preserve useful language-specific input handling, such as German email prefixes and footer detection.
- Add focused regression tests for changed behavior; update the user guide when settings or workflows change.

### Contribution workflow

1. Fork the repository and create a focused feature or fix branch.
2. Make changes using synthetic fixtures and a disposable test vault.
3. Run `npm run typecheck`, `npm test`, and `npm run build:all` on macOS.
4. Check the sidebar and settings manually in Obsidian, including permission errors and note creation.
5. Open a pull request describing the problem, resulting behavior, checks performed, and any remaining limitations. Link the relevant issue.

Never commit vault contents, calendar exports, `data.json`, secrets, generated binaries, or screenshots with personal information. Keep changes scoped; discuss larger architecture changes before implementation.

## Publishing a release (maintainers)

This procedure publishes a **manual-install macOS 14+ / Apple Silicon (arm64) release**, starting at **0.1.0**. You need repository write access, Git, and the build prerequisites above. Build/package steps can be run locally; GitHub creation, pushing, signing in, and publication are manual. The Obsidian permission/UI smoke test is also manual.

### 1. Start a repository without private history

Copy the public project files into a **new empty directory**. Exclude hidden `.git`, private `data.json`, `node_modules/`, generated `main.js`, `bin/`, `.env*`, `_ai_context.md`, `docs/_local/`, and any ZIP files or local artifacts. Include `.gitignore`. Do not copy the existing checkout wholesale: Finder can carry hidden files and local settings into the new directory. A `.gitignore` does not prevent filesystem copying.

This produces source without the private Git history. Build fresh release artifacts from the new source directory.

Before the first commit, review the copied files and choose the public Git name/email you want to expose. Create an **empty GitHub repository** (do not pre-create a README, license, or .gitignore). In the new source directory:

```sh
git init -b main
git config user.name "YOUR_PUBLIC_NAME"
git config user.email "YOUR_GITHUB_NOREPLY_EMAIL"
git add .
git diff --cached --stat
git diff --cached
```

Replace the uppercase placeholders. Get your exact GitHub-provided no-reply address from **GitHub Settings → Emails**; do not guess it. Stop if staged changes contain personal settings or unexpected files. After reviewing them:

```sh
git commit -m "feat: release Calendar Meeting Notes 0.1.0"
git remote add origin https://github.com/YOUR_ACCOUNT/YOUR_REPOSITORY.git
```

### 2. Build and assemble the release ZIP

From the new repository root, on an Apple Silicon Mac running natively (not an Intel/Rosetta shell):

```sh
npm ci
npm run typecheck
npm test
npm run build:all
file bin/calendar-meeting-notes-bridge
```

The build creates `main.js` and `bin/calendar-meeting-notes-bridge`. The final command must identify the bridge as a **Mach-O arm64 executable**. All versions in `manifest.json`, `package.json`, and both root version entries in `package-lock.json` must be `0.1.0`.

Manually assemble a folder named `calendar-meeting-notes` containing exactly the following public runtime files and documentation. Do not copy the whole repository or your existing Obsidian plugin folder:

```text
calendar-meeting-notes/
├── manifest.json
├── main.js
├── styles.css
├── LICENSE
├── README.md
├── docs/
│   └── usage.md
└── bin/
    └── calendar-meeting-notes-bridge
```

Compress this folder as **`calendar-meeting-notes-0.1.0-macos-arm64.zip`**. Preserve the bridge's executable permission. Keep the ZIP outside the new Git repository, or leave it untracked. Source and binaries must correspond to the same reviewed source commit. Keep the matching source publicly available at the exact release tag. GitHub automatically supplies source archives for that tag; these contain source code, not the compiled plugin.

Extract the install ZIP into a disposable Obsidian vault and verify plugin enablement, calendar permission, calendar selection, and create/open note using synthetic calendar data. Do not tag or publish until this works. On a failed build or smoke test, fix the error and rebuild before proceeding. The build does not install the plugin or access calendars.

The bridge is unsigned and not notarized. Minimum-supported macOS/Obsidian compatibility and downloaded native executable behavior need testing on target systems; a successful compile alone does not establish them.

### 3. Tag exactly the reviewed commit

Keep `0.1.0` consistent across the manifest, package metadata, and lockfile. Obsidian release tags use the exact manifest version, **without a `v` prefix**. With the new repository's reviewed source committed and the working tree clean:

```sh
git status --short
git tag -a 0.1.0 -m "Calendar Meeting Notes 0.1.0 — macOS Apple Silicon"
git show --stat 0.1.0
git push -u origin main
git push origin 0.1.0
```

If `git status --short` shows changes, stop and review/commit them before tagging. Never move or overwrite an already published version tag; use a new version for corrections.

### 4. Create the GitHub release

1. On the new GitHub repository, open **Releases → Draft a new release**.
2. Select the existing **`0.1.0`** tag. Do not create a tag against a different commit.
3. Set the title to **Calendar Meeting Notes 0.1.0 — macOS Apple Silicon**.
4. Add the release notes below.
5. Upload **`calendar-meeting-notes-0.1.0-macos-arm64.zip`** as a release asset. The install ZIP includes the bridge, JavaScript, manifest, styles, license, and user documentation. Do not upload just the raw bridge: users need the full plugin folder.
6. Save a draft first and review the asset names and platform label. When the smoke test is complete, choose **Publish release**. Version `0.1.0` can be a regular release; mark it as a pre-release only if you intend to advertise it as a test release.
7. Download the uploaded install ZIP and confirm its contents and installation in a test vault. GitHub also adds automatic source archives; those are not installable plugin packages.

Suggested release notes:

```markdown
## Calendar Meeting Notes 0.1.0

Turn local calendar events into organized meeting notes in Obsidian.

- Daily meeting sidebar with project matching and configurable note destinations.
- Custom templates, invitation cleanup, and duplicate detection.
- Skip individual events or series; opt in to automatic note creation.
- English interface and detailed settings guide.

### Compatibility
- macOS 14 or later, Apple Silicon (M-series / arm64) only.
- Obsidian Desktop 1.5.0 or later (declared minimum).
- Intel Macs, Windows, Linux, iOS, and Android are not supported by this release.
- Native bridge is unsigned and not notarized; macOS may require approval or block it.

### Installation
Download calendar-meeting-notes-0.1.0-macos-arm64.zip and extract it.
Copy the calendar-meeting-notes folder into your vault's .obsidian/plugins/
folder, then enable Calendar Meeting Notes in Obsidian's Community plugins.
Allow calendar access and select your calendars in the plugin settings.

Do not use the Source code downloads to install the plugin.
The automatic source archives are for development and source inspection.
See README.md and docs/usage.md for full instructions.
```

If a published asset is defective, document the problem and ship a corrected version rather than silently replacing binaries under an existing tag. Do not direct users to bypass system-wide macOS security controls.

References: [Obsidian release tags and assets](https://github.com/obsidianmd/obsidian-sample-plugin), [GitHub: managing releases](https://docs.github.com/en/repositories/releasing-projects-on-github/managing-releases-in-a-repository).

## License

[GNU Affero General Public License v3.0](LICENSE). The existing project license is retained.
