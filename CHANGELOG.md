# Changelog

All notable changes to **Ardoise** (`tablerase.ardoise`) will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [Unreleased]

### Added
- *Upcoming additions will be listed here.*

### Changed
- *Upcoming changes will be listed here.*

### Fixed
- *Upcoming bug fixes will be listed here.*

---

## [1.3.0] - 2026-12-28

**Workflow, Recovery & Polish Release: Due Dates & Multiple Reminders, Lossless Soft-Delete Trash, Workspace Profile MRU, Instant Tab Switching, External-Write Auto-Snapshots, Uniform Modals, and Empty-Tab Companion.**

This release separates task deadlines (`dueDate`) from multiple scheduled alerts (`reminders[]`), protects deletions with a lossless Trash tab and Git-history recovery, adds context-aware workspace profile memory (including Herdr and Neovim), speeds up panel tab switching with delegate pooling, fixes QuickAdd/external-edit snapshot syncing, stabilizes modal dimensions, and adds subtle focus-scrolling titles plus an empty-tab companion animation.

> [!NOTE]
> **Upgrade & Migration:** 100% automatic and zero-touch from `v1.2.0`. Schema `version` stays `1` for safe mixed-version multi-device sync and rollback. Existing `reminder` values backfill into `reminders[]`, `contextProfiles` seeds automatically from existing tasks, missing `deleted[]` in `todos-archive.json` defaults to `[]`, existing `~/.config/omarchy/tablerase.ardoise/bindings.lua` configs remain fully compatible, and any previously uncommitted QuickAdd tasks are automatically snapshotted on startup.

### Added
- **Due Dates & Multiple Reminders per Task**:
  - Dedicated `dueDate` field alongside multi-alert `reminders[]` arrays across Panel drawers, Quick Add, IPC (`setDueDate`, `clearDueDate`, `addReminder`, `removeReminder`, `clearReminders`, optional `dueDate` on `addDetailed`), and Git snapshot diffs.
  - Dedicated `DatePicker` modal and upgraded `ReminderPicker` with localized natural-language parsing (`DD/MM` vs `MM/DD` locale detection), direct keyboard input, relative countdown previews, and full Vim calendar navigation.
  - Explicit aligned row labels (`Due:` and `Reminders:`) and visually distinct chips (`󰃭` due vs `󰥔` reminder) with per-reminder status tooltips (`Scheduled`, `Fired`, `Past`).
- **Lossless Soft-Delete Trash & Two-Tab Archive Browser**:
  - Deleting a task (`hold x` or IPC `remove`) now moves a lossless copy (notes, tags, location, due date, reminders, subtasks) into `todos-archive.json` (`deleted[]`) using crash-safe write ordering before removing it from `todos.json`.
  - Upgraded `ArchiveModal` (`d`) into a virtualized two-tab **Archive & Trash** browser (**Completed `1`** and **Deleted `2`**) with cross-tab `/` search, automatic tab-switch on Enter when matches exist in the other tab, and seamless deduplicated pre-trash Git-history deletion recovery (`gitDeletedTasks`).
  - Added IPC commands `deleted`, `deletedCount`, `searchDeleted`, `restoreDeleted`, and `purgeDeleted`, plus multi-device tombstone guards in `mergeStores` so deleted or archived tasks are not resurrected during sync.
- **Context-Aware Workspace Profile MRU & Herdr Detection**:
  - Persists your most recently used profile per repo/folder (`contextProfiles`, capped to 64 entries) and pre-selects it automatically in Quick Add without overriding explicit `#profile` hashtags or manual chip picks.
  - Added accurate workspace detection inside **Herdr** and **Neovim-in-Herdr** terminal sessions in `tools/detect-context.sh`, while maintaining strict sensitive-directory exclusions.
- **Keyboard-Focus Title Marquee (`ui/MarqueeText.qml`)**:
  - Cropped task titles, archive rows, and snapshot messages smoothly scroll horizontally when highlighted via keyboard navigation, pausing automatically on hover or when modals/editors are open, and honoring `Style.reduceMotion`.
- **Capsule Buddy Empty-Tab Companion (`ui/EmptyStateBuddy.qml`)**:
  - Lightweight pure-QtQuick companion perched on the empty-tab message ledge, alternating thinking dots with a Nerd Font lightbulb (`󰛨`) and lively typing animation, reacting live as you type in the inline input, honoring `Style.reduceMotion` (`󰌶`), and unloading via lazy `Loader` whenever tasks exist, a modal opens, or the panel closes.
- **Instant In-Panel Feedback & Unified Contextual Menus**:
  - Shared `ui/ContextActionMenu.qml` across Panel tasks, Archive/Trash rows, and Git snapshots with identical Vim/Tab navigation, hover-safe bindings, and Enter activation.
  - Instant 0ms in-panel feedback pills (`feedbackPill`) and brief row highlight flashes for copy, restore, rollback, and sync actions without desktop notification latency.

### Changed
- **Uniform Panel & Modal Dimensions**: Panel and overlay modals (`GitModal`, `ArchiveModal`, `HelpModal`) share a fixed generous footprint (`480x680px`, screen-clamped) with zero double-padding so opening modals or switching between empty and populated tabs never triggers UI size jumps.
- **Recommended Global Shortcut Order**: Swapped default shortcut snippets in onboarding hints and docs to `SUPER + ALT + T` for Quick Add and `SUPER + SHIFT + ALT + T` for Panel Toggle (existing user Hyprland configs remain unaffected).
- **Quick Add Draft Reset & Error Focus**: `Ctrl+Backspace` and `Ctrl+Delete` reliably reset the Quick Add draft from title, notes, or normal mode (preserving Edit Mode and open sub-modals); errored title inputs now maintain clear 4-state focus/hover visual distinction.
- **Silent Background Git Sync**: Hourly and IPC `gitSync` runs silently without interrupting work with desktop notifications, while interactive actions inside `GitModal` display in-panel feedback pills.

### Performance
- **Instant Panel Tab Switching**: Pooled task delegates and lazy-loaded task drawers, editors, and tooltips eliminate UI stutter when switching between `All` and profile tabs.
- **Parallelized & Isolated Test Suite**: Parallelized QML core and Git integration tests with event-driven harnesses and isolated desktop environments.

### Fixed
- **QuickAdd & External-Write Auto-Snapshots + Dirty-Tree Sync Safety**:
  - External writes to `todos.json` (from Quick Add, `Service.qml`, or external editor) now trigger privacy-safe semantic auto-snapshots via `GitSync.describeStoreChange` on the primary widget (preventing multi-monitor `.git/index.lock` races).
  - Startup load (`maybeFlushStartupSnapshot`), opening `GitModal` (`flushPendingCommit`), remote sync (`syncProcess`), and rollback (`rollbackProc`) now flush/commit uncommitted `todos.json`/`todos-archive.json` changes first so QuickAdd tasks are never skipped by Sync Now or overwritten on rollback.
- **Multi-Device Merge Metadata Preservation**: `TodoStore.mergeStores` now preserves higher `lastSeenVersion`, `tutorialSeeded`, and unknown forward-compatible root keys across 3-way merges.
- **Git Modal Hardening**: Fixed uppercase `K` context menu opening, direct `y` hash/title copy, parent-aware deleted task recovery (excluding archived completed items), race-free rapid snapshot inspection, and Process-backed rollback handling legacy commits without `todos-archive.json`.
- **Calendar & Reminder Reliability**: Fixed calendar grid weekday column alignment, unambiguous month headers, relative diff anchoring, `QVariantList` reminder badge detection in Qt6 QV4, and midnight-boundary test stability.

---

## [1.2.0] - 2026-10-19

> **Feature & Ergonomics Release: Custom Profile Glyphs, Task Editing Modal, MRU Tag Autocompletion, Search Chips, and Snapshot Diff Previews.**
>
> This release introduces custom Nerd Font profile icons with an interactive picker, a full task editing experience in the QuickAdd modal, historical tag harvesting with MRU autocompletion and scalable O(1) indexing, dedicated search chips in both drawer and QuickAdd, snapshot diff previews, and resilient git signing failure alerts.

### Added
- **Custom Profile Icons & Glyph Picker**:
  - Added interactive keyboard-first `ProfileIconPicker` modal with a curated catalog of ~60 Nerd Font glyphs, recent icon history, and live search.
  - Seamless grid navigation (<kbd>h</kbd>/<kbd>j</kbd>/<kbd>k</kbd>/<kbd>l</kbd> and arrows) with <kbd>e</kbd> shortcut directly from highlighted profile pills.
  - Profile icons persist cleanly in `todos.json` (`profileIcons` map) and synchronize across desktop notifications and Quattro bar widgets.
- **Full Task Edit in QuickAdd Modal**:
  - Pressing <kbd>e</kbd> on any task opens the QuickAdd modal in edit mode with full control over task title, profile selector, dynamic tag pills, multiline notes, and reminder presets.
  - Preserves existing task IDs and creation timestamps while updating modified fields cleanly via `TodoStore.updateTodo`.
- **Smart MRU Tag Autocompletion & Archive Harvesting**:
  - Contextual hashtag autocompletion in task input: leading `#` triggers profile suggestions, while embedded/trailing `#` triggers tag suggestions.
  - Historical tag preservation: harvests tags from both active tasks and `todos-archive.json`, ensuring completed task tags are never lost.
  - Most Recently Used (MRU) ranking when typing `#` with no query, based on task activity timestamps (`updatedAt` / `completedAt` / `createdAt`).
  - Option 1 inline creation: typing uncatalogued tags or profiles offers `(new tag)` or `(new profile)` suggestions for instant <kbd>Tab</kbd> / <kbd>Enter</kbd> completion.
  - High-performance `O(1)` tag indexing cache (`_tagCache`), delivering microscopic <0.01ms typing latency across thousands of tasks.
- **Profile & Tag Search Chips**:
  - Added search chips (`󰍉`) at index `-1` in both drawer and QuickAdd for instantaneous profile and tag filtering via `TagProfileSearchBox`.
  - Supports live query filtering, keyboard arrow navigation, and instant tag creation on the fly.
- **Snapshot Diff Previews & Git Resilience**:
  - Visual git snapshot diff viewer with Vim preview navigation in the panel drawer.
  - Non-blocking failure banner alerting users if background git snapshots or SSH signing encounter issues, preventing silent errors or terminal lockups.

### Changed
- **Horizontally Scrollable Profile Selector**: Single-line profile selector with edge fade gradients, smooth scroll centering (`ensureProfileVisible`), and keyboard tracking.
- **Codebase Context Action Icon**: Updated action icon to distinct code braces glyph (`󰅩`).
- **Tooling Modernization**: Replaced Deno references with Bun across CI, local verification scripts, and documentation.

### Fixed
- **Tag Chip Layout Safety**: Prevented horizontal overflow and tooltip bar cropping on tags in QuickAdd.
- **Initial Git Repository Setup**: Ensured local git snapshot repository and initial commit are cleanly provisioned on fresh installations.
- **Keybindings Bracket Cycling**: Fixed profile cycling shortcuts (`[` and `]`) in `PanelLogic.js` when custom bindings are loaded.

---

## [1.1.0] - 2026-10-11

> **Feature & Ergonomics Release: Dynamic Contrast Calibration, Layout Safety, Laser Confirmations, and Task Notes Invariants.**
>
> This release enhances UI readability across diverse Omarchy themes with dynamic binary-search WCAG contrast calibration, introduces wrapping profile selectors in QuickAdd, adds hold-action laser animations on completed tasks, and fixes task notes editing focus transitions.

### Added
- **Dynamic Theme Contrast Calibration**: Precision binary search algorithm (`WCAG 2.1`) calculating secondary and muted text colors on the fly to maintain optimal readability (calibrated to ~3.4:1 contrast ratio) while preserving visual hierarchy from task titles across all custom palettes.
- **Completed Task Laser Confirmation**: Added animated laser charge indicators and tint overlays on completed tasks during clear hold operations (`c` / clear button).
- **Profile Context in Reminder Alerts**: Enriched desktop reminder notification headers with profile tag context (`[#profile]`) while strictly preserving command line argument privacy.
- **Onboarding Tutorial & Demo Enhancements**: Added dedicated onboarding tutorial scenario to `tools/demo.sh` (`npm run demo:tuto`) and clarified keyboard shortcuts in tutorial quest tasks (<kbd>Shift+A</kbd> for Quick Add, <kbd>h</kbd>/<kbd>l</kbd> or <kbd>[</kbd>/<kbd>]</kbd> for profiles).

### Changed
- **QuickAdd Profile Pill Layout**: Refactored profile selector into a responsive `Flow` layout, eliminating horizontal edge clipping and text truncation on small screen configurations or long profile lists.
- **QuickAdd Input Parsing**: Added support for trailing `#hashtags` anywhere in the Quick Add title box and updated input placeholder guidance.
- **Keybindings Snippet Formatting**: Copying keybindings configuration to clipboard now outputs standard native multi-line strings instead of literal `\n` characters.

### Fixed
- **Task Notes Editing & Escape Freeze**:
  - Preserved existing `updatedAt` timestamps on notes/description updates so active tasks do not jump to the top of the list upon editing notes.
  - Ensured note draft text is committed before releasing focus and firing escape handlers, cleanly returning active keyboard dispatch to `PanelKeyCatcher` in motion mode.
  - Synchronized `cursorIndex` to follow `expandedTaskId` when task lists update, preventing selection drift.

---

## [1.0.1] - 2026-10-08

> **Security & Privacy Hardening Release**.
>
> This release hardens process confidentiality, sanitizes command execution pathways, prevents parameter injection, and expands path confinement safeguards.

### Fixed

#### Security & Confidentiality
- **Stdin Clipboard Streaming**: Stream clipboard write contents directly through stdin into `wl-copy` using Quickshell `Process` (`stdinEnabled = true`), completely eliminating command argument disclosure of private task titles and notes in the system process table.
- **Git Snapshot Command Safety**: Pass commit message payloads outside of Bash shell execution strings, preventing command substitution or subshell execution from task titles during automatic background snapshots.
- **Notification Privacy**: Strip private titles and reminder notes from desktop notification execution (`notify-send`), reporting generic counts and clean identifiers without process-list visibility.
- **Strict Destination Privacy Enforcement**: Require `isPrivate == true` via `gh repo view` before pushing when falling back to existing GitHub repositories in `tools/setup-git-remote.sh`, preventing accidental push of private task data to public remotes.
- **Option & Flag Injection Guards**: Add `--` parameter delimiters and reject leading hyphen arguments across `tools/check-remote-privacy.sh` and `tools/setup-git-remote.sh`.
- **Sensitive Directory Confinement**:
  - Block access to credential and cluster configuration directories (`~/.docker`, `~/.kube`, `~/.netrc`) in `tools/detect-context.sh`.
  - Disallow reading configuration files located inside `/etc` and credential subdirectories in `tools/load-bindings.lua`.
  - Enforce restrictive file permissions (`chmod 700`) on demo backup staging directories.

### Changed
- **Marketplace Discovery**: Enriched plugin description in `manifest.json` with high-intent keywords (Vim, task, todo, private Git snapshot sync) for search indexing in the Omarchy plugin marketplace.

---

## [1.0.0] - 2026-10-07

> **Initial Public Release** (Early Access Baseline).
>
> Ardoise is a keyboard-first, offline-first task slate built for the Omarchy desktop environment. All data lives in plain JSON on your machine with zero cloud dependence.

### Added

#### 1. Keyboard-First Navigation & Vim Motions
- **Vim Navigation Engine**: Smooth movement across tasks with <kbd>j</kbd>/<kbd>k</kbd> (or arrows), jump to top with <kbd>g</kbd>, jump to bottom with <kbd>G</kbd>.
- **Profile Navigation**: Fast profile switching with <kbd>[</kbd> and <kbd>]</kbd>, or <kbd>Tab</kbd>/<kbd>Shift+Tab</kbd> to cycle profile pills.
- **Strict Key Separation**:
  - <kbd>Space</kbd> strictly toggles task completion (`done`).
  - <kbd>Enter</kbd> (or <kbd>e</kbd>) expands and collapses the task details drawer (notes, reminders, profile switcher).
- **Two-Stage Escape**:
  - In empty input fields: <kbd>Escape</kbd> dismisses the panel or modal.
  - In non-empty input fields: <kbd>Escape</kbd> leaves insert mode and returns to container motion mode without closing or losing draft text.
  - In motion mode: <kbd>Escape</kbd> dismisses.
- **Hold-to-Confirm Safeguards**:
  - Destructive actions (deleting tasks with <kbd>x</kbd>, clearing completed with <kbd>c</kbd>, purging archives) charge an 800ms glowing laser bar with subtle micro-shake.
  - Releasing early drains safely, eliminating confirmation modal fatigue while preventing accidental data loss.
- **Context Action Menu (<kbd>K</kbd> / Right-Click)**:
  - Context menu with quick actions: copy task markdown for LLMs (<kbd>y</kbd>), copy title (<kbd>t</kbd>), copy notes (<kbd>n</kbd>), edit title (<kbd>r</kbd>), open codebase in editor (<kbd>o</kbd>), and hold-to-delete (<kbd>x</kbd>).
- **Customizable Lua Keybindings**:
  - Optional user overrides via `~/.config/omarchy/tablerase.ardoise/bindings.lua`.

#### 2. Omarchy Bar Widget & Urgency Ladder
- **Dynamic Urgency Ramp**:
  - `clear`: All tasks done (subtle check glyph, text muted).
  - `pending`: Tasks waiting, none due today (neutral glyph and count).
  - `due`: Tasks due today (vibrant accent color with clock glyph `󰥔`).
  - `overdue`: Tasks past due date/reminder (amber warning color with timer alert `󱫌`).
  - *Color discipline*: Amber is used for overdue work; red is reserved strictly for real system/sync errors.
- **Sub-Count Badge**: Badge count reflects the active rung (e.g. "2" means *2 overdue*, not *2 total*).
- **Rich Hover Tooltip**: Multi-section tooltip displaying total pending tasks, visual block progress bar, per-profile breakdown, and earliest overdue / next due relative countdowns.

#### 3. Main Panel & Task Slate
- **Top Profile Filter Pills**: Dynamic pills for active profiles with pending counts, auto-hiding empty profiles when inactive, and edge padding to prevent clipped squircle chips.
- **Inline Fast Add Bar**: Instant task creation directly from the panel with hashtag routing (`#work`, `#personal`, `#project/repo`).
- **Expandable Task Drawer**:
  - Inline multi-line notes editor with markdown formatting.
  - Quick reminder preset pills (`+30m`, `+2h`, `tomorrow 9am`, `Custom...`).
  - Interactive profile reassignment picker.
- **Live Search Filter (<kbd>/</kbd> or <kbd>Ctrl+F</kbd>)**: Real-time filtering across titles, notes, tags, repos, and profiles.

#### 4. Quick Add Floating Overlay
- **Instant Global Summon**: Global shortcut support (`Super+Shift+T` via Hyprland) summoning a centered capture modal from anywhere.
- **Smart Window & Codebase Detection (`tools/detect-context.sh`)**:
  - Automatically identifies the active workspace from Zed, VS Code, Neovim, Tmux, or terminal.
  - Resolves Git root directory and remote identifier, attaching `#project/repo` context to captured tasks without typing.
- **Non-Destructive Draft Retention**: Unsaved task drafts survive accidental dismissal or closing.

#### 5. Reminders & Scheduling
- **Natural Language Parsing**: Parses relative expressions (`+30m`, `2h`, `in 3 days`), clock times (`17:30`, `5pm`), and calendar targets (`tomorrow 9am`, `monday`, `2026-10-15`).
- **Visual Reminder Picker Modal (`ReminderPicker.qml`)**: Interactive grid with custom time presets, date buttons, and manual time inputs.
- **Desktop Notifications**: Background desktop notifications via Omarchy system alerts when reminders mature.

#### 6. Zero-Config Git Snapshots & Synchronization
- **Automatic Background Commits**: Every task creation, completion, update, or deletion automatically records an atomic commit to local Git history.
- **Git Snapshots Modal (`GitModal.qml` / <kbd>u</kbd>)**:
  - Virtualized commit history list with lazy loading.
  - Snapshot search filter (<kbd>/</kbd>) across commit messages, hashes, device hostnames, and authors.
  - Point-in-time state rollback (<kbd>r</kbd>).
  - Deleted task recovery (<kbd>c</kbd>).
- **Multi-Device Sync**: Conflict-free 3-way JSON store merging with device hostname tagging (`[laptop]`, `[desktop]`).
- **1-Click GitHub Repository Setup**: Automated private repository creation using GitHub CLI (`gh`).

#### 7. Archive Browser & Data Safety
- **High-Capacity Virtualized Archive (`ArchiveModal.qml` / <kbd>d</kbd>)**: Handles over 2,000 archived completed tasks with instant multi-token search.
- **Airtight Restore Pipeline**: Atomic disk-first read-write-verify pattern ensuring tasks are confirmed in the active store before being pruned from archive.
- **Self-Healing Reconciliation**: Automatically heals and dedupes entries on load.

#### 8. Interactive Help Modal & Onboarding Quests
- **Searchable Shortcut Directory (`HelpModal.qml` / <kbd>?</kbd>)**: Interactive modal listing all keyboard shortcuts categorized by workflow, with dynamic search and two-stage escape.
- **8-Step Interactive Onboarding Quest**: Pre-seeded interactive tasks on first installation guiding users through vim navigation, Space-vs-Enter, Quick Add, and drawer expansion.
- **Release Highlights Card**: Built-in visual what's-new banner in the help view.

#### 9. Native Shell IPC Interface (`omarchy-shell tablerase.ardoise`)
- Full CLI command palette:
  - `list`, `get <id>`, `count`, `add "<title>"`, `addDetailed "<title>" "<notes>" "<reminder>"`, `update <id> <json>`, `toggleTodo <id>`, `remove <id>`, `clear`.
  - `profiles`, `setProfile <name>`, `searchProfiles <query>`.
  - `toggle`, `open`, `close`, `quickAdd`.
  - `gitSnapshots`, `gitSearch <query>`, `gitRollback <hash>`, `gitRecover <hash>`, `gitSync`, `autoSetupGitRemote`.
  - `archiveList`, `unarchive <id>`, `purgeArchive <id>`, `clearArchive`.

#### 10. Theming & Design System
- **100% Theme-Aware**: Fully integrated with Omarchy theme engine across all 8 standard themes (Catppuccin Mocha, Catppuccin Latte, Nord, Gruvbox, Tokyo Night, Kanagawa, Everforest, Rosé Pine).
- **High Contrast & Light/Dark Parity**: Strict luminance ratios and warning/accent distinction.
