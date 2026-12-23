# User guide

[Back to README](../README.md)

Calendar Meeting Notes reads events from calendars available to macOS and creates Markdown notes in the current Obsidian vault. It does not create, modify, or delete calendar events. It does not translate your calendar content.

## First note in five minutes

1. Install the prebuilt **macOS Apple Silicon** ZIP from GitHub Releases using the [installation guide](../README.md#installation-in-obsidian). The release requires macOS 14+ on an M-series Mac; Intel Macs are unsupported.
2. In **Settings → Calendar Meeting Notes → Calendars**, allow calendar access and select a calendar.
3. Open the sidebar with the calendar-check ribbon icon or **Calendar Meeting Notes: Open meetings**.
4. Review the event's project selector. Leave **No project** selected to use the fallback folder.
5. Click **Create note**. The plugin creates the destination folder if necessary, opens the note, and shows **Note exists** on the event.

Project matching and a custom template are optional. Start with one calendar and manual note creation, then add routing and automation as needed.

## Sidebar workflow

The sidebar opens on the current local day. Use **←** and **→** to move between dates; click the date to return to today. **Refresh** fetches that day again. The command **Calendar Meeting Notes: Refresh meetings** refreshes open meeting sidebars at their currently selected dates.

Each event shows its time, title, and relevant status badges. Event times use the Mac's local time zone. Before creating a note, select a project or accept the suggestion. **Create note** creates and opens the file. **Open note** opens a note already identified by its `calendar_instance_id` property. A matching filename alone does not count as an existing calendar note.

A manually selected project applies to that event in the current sidebar session; it does not add a reusable matching rule or move an existing note. If multiple projects match at the same stage, candidates are marked with a star. Choose one explicitly, or create the note in the fallback folder.

### Skip and recover events

**Skip** hides a single event. For recurring events with a series ID, a dialog lets you choose **This occurrence only** or **Skip entire series**. These choices do not affect your calendar.

Expand **Hidden & skipped** to inspect excluded events:

- **Unskip event** removes the individual skip.
- **Unskip series** removes that series' skip rule. Individually skipped occurrences remain skipped.
- **Create note anyway** creates a note for an event excluded by the declined/canceled/all-day filters.

Events with an existing note remain visible, even when filters or skip rules would otherwise hide them. There is no special focus-block detection; use the available calendar filters and skip controls.

### Automatic note creation

Click **Auto-create** on an event to opt in. This immediately refreshes the current day and may create a note for the current occurrence.

- With a series ID, automation matches that recurring series within its calendar.
- Without a series ID, automation matches the same calendar and normalized title (case-insensitive, trimmed, repeated whitespace collapsed). It can match unrelated events with the same title.
- A selected project is saved as an override. Otherwise, project matching is evaluated when each event is processed. Unmatched or ambiguous events can produce notes in the fallback folder.
- Notes are created only when you open, navigate to, or refresh a day. There is no background scheduling or automatic processing of all future occurrences.
- Existing notes, individually skipped events, and events excluded by the active filters are not automatically created again.

Click **Auto-create ×** on an event or remove its rule in settings to stop automation. Removing a rule keeps existing notes. Settings changes that refresh the sidebar can also trigger enabled automation for the displayed day.

## Settings reference

Changes to general settings are saved as you edit them; project and rule forms use **Add** or **Save**. Use **Refresh** in the sidebar after changing storage or template options. Existing notes are not moved or rewritten when you change settings.

### Calendars

Calendars are grouped by their macOS source/account and shown with their calendar color. Select only the calendars you want to process. No calendars are selected by default. The reload icon discovers calendars again after you change accounts or synchronization.

The account must be available to Apple Calendar/EventKit. An Outlook account configured only inside Outlook is not enough. If you see no calendars, check Apple Calendar and macOS **System Settings → Internet Accounts** before changing project rules.

macOS requests full calendar access because reading event details requires it. This plugin uses that access to read events only. Manage permission under **System Settings → Privacy & Security → Calendars** for Obsidian or the calendar bridge, depending on how macOS attributes the request.

### Projects & matching rules

#### Rules file path

Default: `.calendar-meeting-notes/calendar-matching-rules.json`, relative to the vault root.

This JSON file holds projects and matching rules. It is separate from the plugin's `data.json`. Hidden dot-folders do not normally appear in Obsidian's file explorer, so **Open rules file** may open an external editor or display its filesystem location.

Changing this path does not move the old file. Move or copy the rules yourself if needed, then reopen settings. **Reload rules file** reads manual edits again; opening or refreshing the sidebar also reloads the file. Invalid JSON or invalid rules produce warnings. With no valid mapping, notes can fall back to the fallback folder.

**Create rules file** writes an example project and example rule when the file is absent. Replace or remove those examples before relying on project matching. Adding a project directly also creates the JSON file as needed.

#### Projects

| Field | Meaning |
| --- | --- |
| Project name | Required display name. Used in filenames and matched against meeting titles. |
| Folder name | Substitution for `{{project}}`. When adding a project, blank generates a slug from its name. Required when editing. |
| Aliases | Optional comma-separated short names, such as `ATLAS, PRJ-100`. Recognized in titles, with or without brackets. |
| Fixed target path | Available when editing. Optional vault-relative destination overriding the folder pattern for this project. |

A stable `projectId` is generated when adding a project. Editing its name or folder does not change that ID. A project can also define `tag` in JSON for the `{{projectTag}}` template placeholder; the form does not edit this field.

**Import from vault** imports immediate subfolders under the prefix before `{{project}}` in your folder pattern. For `projects/{{project}}/meeting-notes`, it imports folders directly inside `projects/`. When there is no prefix, discovery uses the vault root. Hidden folders and names starting with `_` are excluded; it does not scan recursively. Existing IDs/folders are skipped.

Use the pencil icon to edit. Removing a project also removes matching rules referencing it; notes remain unchanged. Automation rules are managed separately. Imported rules referring to an unknown project ID show a folder-mapping section; link the ID to an existing discovered folder or define a matching project in JSON.

#### Matching order

The first successful stage wins:

1. Explicit project aliases in the title, matched at token boundaries.
2. Bracketed project ID, name, or folder, such as `[atlas]` or `(atlas)`.
3. Enabled rules, sorted by ascending priority number.
4. Project name or folder in the title.

Matching is case-insensitive. Multiple projects at the same stage, or at the same matching rule priority, produce an ambiguous result rather than an arbitrary selection. Multiple matching rules pointing at the same project resolve to that project.

#### Additional matching rules

Add rules when invitations do not contain a reliable project name. New rules start enabled with priority `10`; use the pencil icon to change priority or enable/disable them.

| Field | Meaning |
| --- | --- |
| Rule name | Label shown in the UI; blank uses the pattern. |
| Search pattern | Text to find, or a JavaScript regular expression without `/.../` delimiters. |
| Match type | **Contains text** searches for a substring; **Regex** evaluates the pattern. Both ignore case. |
| Search field | **Title only** or **Title & invitation text** when adding; editing also offers **Invitation text only** and **Calendar name**. |
| Project | Destination project when the rule matches. |
| Priority | Lower number is evaluated first. Available when editing. |
| Area | Optional text for the `{{areaText}}` template placeholder and a sidebar badge; does not change routing. |
| Rule enabled | Disable a rule without deleting it. Available when editing. |

**Test matching** previews a sample title and the resulting destination. It does not supply invitation text or a calendar name, so it cannot fully test rules depending on those fields. It does not create notes. Preview dates use the current UTC date and can differ from the sidebar's local date near midnight.

### Storage & template

All paths are relative to the vault root; configure them with `/` separators.

| Setting | Default | Effect |
| --- | --- | --- |
| Project note folder pattern | `projects/{{project}}/meeting-notes` | Replaces `{{project}}` with the selected project's folder name. If the placeholder is absent, the folder name is appended. A project's fixed target path takes precedence. |
| Fallback folder (no project) | `meeting-notes` | Destination when there is no selected/mapped project. |
| Custom template (optional) | Empty | Vault-relative Markdown file, e.g. `templates/Meeting.md`. Blank, missing, or empty templates use the built-in layout. |
| Remove project prefix from filenames | On | Removes a recognized leading project identifier to avoid duplicating the project name in the filename. |
| Prefix brackets | `[]` | Optional two-character bracket pair for leading tokens, e.g. `()`. Shown when prefix cleanup is enabled. Standard leading-token cleanup still applies when blank. |

Project note filenames follow `YYYY-MM-DD Project - Title.md`; unmatched notes use `YYYY-MM-DD Title.md`. Reply/forward prefixes such as `RE:`, `AW:`, `FW:`, `FWD:`, and `WG:` are removed from filenames. Invalid filename characters are replaced with spaces. Existing files are preserved by adding a numeric suffix on collision.

Filename cleanup does not change the original event title used by `{{title}}` in the note body.

### Filters & invitation text

| Setting | Default | Effect |
| --- | --- | --- |
| Hide declined events | On | Hides events whose current-user participation status is declined. |
| Hide canceled events | On | Hides canceled events. |
| Hide all-day events | On | Hides events marked all-day. |
| Remove conference footers | On | Cuts invitation text at recognized conferencing blocks, signatures, forwarded messages, or legal footers. |

Hidden events remain accessible through **Hidden & skipped**. Existing notes remain visible. Calendar providers may supply incomplete participation/status information; the plugin uses what EventKit reports.

Invitation cleanup recognizes common English and German patterns. It is heuristic and may omit useful content. Basic HTML cleanup and the limit of **15 lines / 1,000 characters** apply even with footer removal switched off; truncated content ends in `…`. Review generated agendas and consult the original calendar invitation when needed.

### Automatic notes & skipped series

This section lists automation rules created from event cards, showing whether each rule creates notes or skips events and whether it matches a recurring series or a calendar/title pair. Use the trash icon to remove a rule. Existing notes and individual skips are retained. The [automation workflow](#automatic-note-creation) explains when rules run.

## Custom templates

Create a Markdown file in the vault, then enter its path in **Custom template**. For example:

```markdown
---
Date: {{date}}
calendar_instance_id: "{{instanceId}}"
project: "{{projectName}}"
---
# {{title}}

{{startTime}}–{{endTime}} · {{calendarName}}

## Agenda
{{inviteBlock}}

## Notes

## Actions
```

Supported placeholders:

| Placeholder | Value |
| --- | --- |
| `{{date}}` | Selected sidebar date, `YYYY-MM-DD`. |
| `{{instanceId}}` | Calendar instance identifier used for duplicate detection. |
| `{{startISO}}`, `{{endISO}}` | Event timestamps with local time-zone offset. |
| `{{startTime}}`, `{{endTime}}` | Start/end time in `HH:mm` format. |
| `{{title}}` | Original event title. |
| `{{calendarName}}` | Calendar name. |
| `{{projectId}}` | Resolved project ID, if available. |
| `{{projectName}}` | Mapped project's display name. |
| `{{projectTag}}` | Project's optional JSON `tag` value. |
| `{{areaText}}` | Optional area from the matching rule. |
| `{{inviteBlock}}` | Cleaned, length-limited invitation text. |

Unknown `{{word}}` placeholders become empty strings. This is a simple renderer: Templater code, date expressions, and other template languages are not evaluated. Project strings and identifiers are escaped for double-quoted YAML; other event text is inserted as supplied, so keep free-form titles and invitation text in the Markdown body.

For custom templates, missing `Date`, `calendar_instance_id`, and (if mapped) `project` properties are added. An existing `Date`/`date` or legacy `Datum` property is preserved and filled only when empty. Existing nonempty metadata values are not corrected automatically; use `{{instanceId}}` instead of a fixed ID to keep duplicate detection working.

If `{{inviteBlock}}` is absent, the invitation is inserted after an existing **Agenda** heading or after frontmatter. New built-in notes use **Date**, **Agenda**, **Notes**, and **Tasks** in English. Existing notes are not translated or rewritten.

## Advanced: rules JSON

The generated file includes an English `_guide` object, ignored by the parser. A minimal synthetic configuration is:

```json
{
  "version": 1,
  "projects": [
    {
      "projectId": "atlas",
      "name": "Project Atlas",
      "vaultFolder": "atlas",
      "explicitTokens": ["ATLAS", "PRJ-100"],
      "tag": "#atlas"
    }
  ],
  "rules": [
    {
      "id": "atlas-weekly",
      "name": "Atlas weekly sync",
      "priority": 10,
      "field": "titleOrNotes",
      "matchKind": "contains",
      "pattern": "design sync",
      "projectId": { "rawValue": "atlas" },
      "areaText": "Design",
      "enabled": true
    }
  ]
}
```

Project IDs may be strings or `{ "rawValue": "..." }` objects; serialization uses objects for rule references. `schemaVersion`, `matchField`, and `matchType` are accepted aliases for `version`, `field`, and `matchKind`; `titleAndNotes` is accepted as `titleOrNotes`. Optional `workPackageId` metadata is preserved but not used for routing or template rendering.

Escape backslashes in JSON regex strings: enter `\balpha\b` in the UI, but `"\\balpha\\b"` as the JSON string. Invalid regex rules are skipped with a warning. Saving through the UI normalizes supported fields and does not preserve arbitrary custom JSON keys; back up manually extended rule files before editing them through settings.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| No calendars | Verify the account is visible in Apple Calendar, reload calendars, and check macOS calendar permissions. |
| Permission denied | Allow calendar access in macOS settings, then retry. Organization-managed restrictions may require an administrator. |
| Bridge not found | Re-extract the complete `macos-arm64` release ZIP and keep its `bin/` folder beside `main.js`. GitHub's automatic source archives do not include the bridge. Developers can rebuild with `npm run build:bridge`. |
| Bridge fails to launch | Check execute permission, macOS version, CPU architecture, and any macOS security message. Use a trusted build or compile locally; do not disable system-wide security controls. |
| No events | Select calendars, check the date, and expand **Hidden & skipped**. |
| Wrong destination | Use **Test matching**, check aliases before rule priorities, and inspect fixed target paths or unmapped project IDs. |
| Template ignored | Check the vault-relative path and that the file exists and is not empty. |
| Invitation missing/truncated | Review cleanup settings and the fixed length limits; open the original invitation for the complete text. |
| Duplicate note | Keep `calendar_instance_id` intact. Metadata indexing delays or changed provider identifiers can affect detection. |

Notes are a captured snapshot, not a bidirectional calendar sync. Refresh does not rewrite an existing note's title, agenda, or dates. Moving notes within the same vault preserves detection as long as their calendar instance property remains intact and indexed.
