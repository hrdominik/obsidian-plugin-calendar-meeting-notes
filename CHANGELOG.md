# Changelog

Notable changes to this project are recorded here. Public versioning starts at 0.1.0; earlier private development versions are not public releases.

## 0.1.0

Initial public release, prepared for manual distribution on macOS 14+ with Apple Silicon. Publication and manual Obsidian acceptance are separate steps.

### Added

- Local Swift/EventKit calendar bridge, bundled in the Apple Silicon release ZIP.
- Daily meeting sidebar with date navigation, project selection, note creation, and duplicate detection.
- Version 1 JSON project mappings, prioritized matching rules, folder import, and matching preview.
- Configurable note destinations, custom templates, and invitation cleanup.
- Individual and recurring-event skip controls and opt-in automatic note creation.
- English interface, settings guidance, public README, and complete user guide.
- Apple Silicon build, manual ZIP packaging, and GitHub release instructions.

### Platform

- Prebuilt binaries target macOS 14+ on Apple Silicon (arm64) only.
- The native bridge is unsigned and not notarized. Manual installation includes the complete ZIP; standard three-file plugin installation is insufficient.
