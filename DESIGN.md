# Ardoise UI & Interaction Design Specification (`tablerase.ardoise`)

> [!IMPORTANT]
> **Maintenance Contract for AI Models & Developers**:
> Any AI model or developer modifying this plugin's UI layout, component structure, modal flow, keybindings, or focus state machine **MUST update this document** to keep it in sync with the codebase.
> If a proposed modification significantly alters established layout order, keyboard shortcuts, or visual hierarchy, **ask the user for explicit permission** before applying it.

---

## 1. Architectural Philosophy & Invariants

Ardoise is an Omarchy desktop extension designed for instant, zero-friction task capture and management. Its core principles are:

1. **Keyboard-First & Vim-Inspired Ergonomics**: Every feature, filter, section, and modal must be 100% accessible via keyboard motions (<kbd>j</kbd>/<kbd>k</kbd>, <kbd>h</kbd>/<kbd>l</kbd>, <kbd>g</kbd>/<kbd>G</kbd>, <kbd>Tab</kbd>/<kbd>Shift+Tab</kbd>, <kbd>Space</kbd>, <kbd>Enter</kbd>, <kbd>Esc</kbd>).
2. **Two-Stage Escape (Insert vs. Motion Mode)**:
   - When a text field is active:
     - If empty: <kbd>Escape</kbd> immediately dismisses the modal / panel.
     - If non-empty: <kbd>Escape</kbd> **leaves insert mode** and enters normal (motion) mode on the container without closing the window or discarding text.
   - When in normal / motion mode: <kbd>Escape</kbd> **dismisses** the modal / panel.
3. **Action Separation (Expand vs. Complete)**:
   - **Expand / Collapse**: In the task list, pressing <kbd>Enter</kbd> or clicking anywhere on the item row (or title text, or the chevron button `rowExpandBtn`) strictly **expands or collapses** task details (notes, reminders, profile reassignment).
   - **Toggle Completion (`done`)**: Pressing <kbd>Space</kbd> or clicking the checkbox icon (`Ui.TaskCheck`) strictly **toggles completion**. Clicking the item row will never toggle completion.
   - In input fields, <kbd>Enter</kbd> commits / submits. In multi-line notes, <kbd>Shift+Enter</kbd> inserts a newline while <kbd>Enter</kbd> commits.
4. **Non-Destructive Draft Retention**:
   - Unsaved Quick Add modal drafts (title, description, profile, due date, reminders) are automatically retained in state and restored if the modal is dismissed accidentally. Drafts can be cleared from title input, notes editor, or normal navigation mode via <kbd>Ctrl</kbd>+<kbd>Backspace</kbd>, <kbd>Ctrl</kbd>+<kbd>Delete</kbd>, or the "Clear" action (guarded in Edit Mode and sub-modals so word-deletion continues to work normally there).
5. **No Layout Overflow**:
   - Profile names, tags, and titles must gracefully wrap (`Flow`) or elide (`Text.ElideRight`) to prevent pushing buttons or cards outside visible geometry.
   - Task titles are **single-line and elided while collapsed**: mouse hover reveals the full text via `PanelToolTip`, while sustained keyboard focus smoothly pans the title left via `ui/MarqueeText.qml` so keyboard users can read cropped titles without expanding. The **expanded drawer is the single exception**: there the title wraps (`Text.Wrap` + `Text.ElideNone`) so the whole title is readable, because that is the only surface with vertical room to show it.
6. **Strictly Explicit Drawer Expansion (No Hover Auto-Expand)**:
   - **Keyboard Navigation (<kbd>Enter</kbd> / <kbd>e</kbd>)**: Explicit toggle. Opening an item via keyboard marks it `expandedViaKeyboard = true`. Navigating with <kbd>j</kbd>/<kbd>k</kbd> does not auto-expand items.
   - **Mouse Click Expansion**: Clicking anywhere on the item row (`rowMouseArea`), the title text (`titleClickArea`), or the chevron expand button (`rowExpandBtn`) explicitly expands/collapses task details without toggling completion. Clicking the time/due chip (`remBadge`) explicitly expands directly to the reminder presets row.
   - **Task Completion Boundary**: To mark a task done or undone with the mouse, the user must explicitly click the check icon (`Ui.TaskCheck`).
   - **No Hover Auto-Expansion**: Hovering over a task row or chips never auto-expands the drawer. This guarantees that inspecting tooltips (due dates, git repository paths) and resting the mouse cursor never cause accidental accordion bouncing or layout shifting.
7. **Multi-Repo & Codebase Context Integrity**:
   - Tasks support prefix-only multi-repo hashtag syntax: `#project/repo #tag1 #tag2 Title`.
   - Projects represent high-level conceptual umbrellas (e.g. `#omarchy`), while repositories represent physical codebases (e.g. `ardoise`, `shell`).
   - Quick Add automatically queries the active Hyprland window, resolves the terminal/editor working directory, Git root, and Git remote identifier, and attaches location context without manual user input.
   - Tasks store cross-device safe Git remote identities (`location.repo`) alongside normalized local directory paths (`location.localPath`).
8. **Clean Separation of UI and Logic (`PanelLogic.js`)**:
   - `PanelContent.qml` strictly handles visual hierarchy, layout items, styling, animations, and QtQuick property bindings.
   - Core 2D navigation state machine transitions (`handleMove`, `handleTab`, `handleActivate`, `handleReturn`, `handleEscape`, `handleTextKey`, `handleDelete`), section / sub-section stepping (`getNextSection`, `getNextSubSection`, `getPrevSubSection`), editor and codebase command generation (`buildEditorCommand`, `buildCodebaseCommand`), repo name formatting (`cleanRepoName`), and keybinding catalogs/filtering (`getKeybindingsList`, `filterKeybindings`) are isolated in `PanelLogic.js`.
   - This separation facilitates rapid manual styling tweaks without risk of breaking navigation algorithms, while enabling comprehensive automated unit testing in Node and Bun.

---

## 2. Surfaces & Spatial Architecture

The plugin comprises 3 primary desktop surfaces rendered via Quickshell:

```
┌────────────────────────────────────────────────────────┐
│ Status Bar: [BarWidget.qml] (Dot + Pending/Due Count)   │
└────────────────────────────────────────────────────────┘
                           │
       ┌───────────────────┴───────────────────┐
       ▼                                       ▼
┌──────────────────────────────┐    ┌──────────────────────────────┐
│ Main Panel: [Panel.qml]      │    │ Quick Add: [QuickAdd.qml]    │
│ Layer: Panel                 │    │ Layer: Overlay               │
│ - Top filter pills           │    │ - Dimmed Scrim               │
│ - Quick Add input field      │    │ - Centered Floating Card     │
│ - Centered task list         │    │ - Fast Capture Layout        │
│ - Drawer for notes/reminders │    │ - Draft auto-restoration     │
│ - Action footer & Help modal │    │                              │
└──────────────────────────────┘    └──────────────────────────────┘
```

### Modular Component Library (`ui/`)
To preserve long-term maintainability and visual consistency across the main panel and modal surfaces (inspired by OmaTasks), UI widgets are modularized in `ui/`:
- **`ui/Chip.qml`**: Reusable compact pill/badge component supporting first-class design system variants (`variant: "default"` | `"time"` | `"location"` | `"tag"`):
  - **Time / Due & Reminder Variant (`"time"`)**: Dynamic urgency ramp with clear visual distinction between deadlines and alerts:
    - **Urgency & salience ramp**: Overdue (`isOverdue`) uses `warningColor` amber (1.5px border, amber tint & bold text); today (`isDueToday`) uses vibrant `accentColor` (1.5px border, accent tint & bold text); upcoming future items stay calm and scannable in contrast-guaranteed `secondaryText` with a subtly tinted accent icon (1px neutral border) so overdue and today items pop immediately; completed (`isDone`) and settled/fired reminders (`isMuted`) render dimmed in `secondaryText` (1px border).
    - **Due Date (`dueBadge`) vs. Reminder (`remBadge`)**: Due dates render as bold squircle tickets (`radius: Style.space(4)` = 4px) with calendar `󰃭` (or timer-alert `󱫌` when overdue) and compact overdue text (`Nd overdue`); reminders render as softer pills (`cornerRadius: implicitHeight / 2`, `isSecondaryWeight: true` -> regular weight when upcoming/fired, bold when active today or overdue) with clock `󰥔` when active/upcoming and muted bell-off `󰂛` when already fired. Each chip computes its own urgency independently (`TodoStore.getDueDateState` / `TodoStore.getReminderChipState`) while task-level `TaskCheck` and bar-ladder precedence remain `dueDate` > `reminders`. Clicking `dueBadge` expands directly to the due-date presets row; clicking `remBadge` expands directly to the reminder presets row.
  - **Location / Codebase Variant (`"location"`)**: Smooth pill capsule (`radius: implicitHeight / 2` = 9px) with `monospace` typography, accent git/folder icon (`󰊤`/`󰉋`), and developer code surface (`Color.menu.selectedBackground`). Clicking the chip directly launches the codebase in the configured editor via `openCodebase()`.
  - **Tag Variant (`"tag"`)**: Compact category pill capsule for user profiles and tags (`#tag`).
  - Common attributes: strictly bounded with `elide: Text.ElideRight`, capped max-width, root-property-based `implicitWidth` (preventing child-visibility binding loops and empty-text gaps), detailed tooltips (including per-reminder `Scheduled`/`Fired`/`Past` status via `TodoStore.formatReminderTooltip`), optional removal button (`󰅖`), and hover cursor cues.
- **`ui/HelpModal.qml`**: Fullscreen-scoped searchable keyboard shortcut directory with fuzzy filter and two-stage Backspace dismiss. Mounted inside `PanelContent` (inside `PanelKeyCatcher`) so it sits in the correct focus scope and receives keyboard events normally. Shares the main panel's uniform generous dimensions (`Panel.qml` `Style.space(480)` × `Style.space(648)` inner / `~480×680px` outer card, screen-clamped by `KeyboardPanel.fittedContentWidth`/`fittedContentHeight`), with `contentMargin: 0` inside `PanelContent` (default `Style.space(12)` when standalone) to avoid redundant double padding inside `KeyboardPanel` and keep header/footer edges aligned pixel-for-pixel. Features a solid opaque card background (`Qt.rgba(Color.popups.background.r, Color.popups.background.g, Color.popups.background.b, 1.0)`) and hides underlying task content (`opacity: 0`) to prevent visual bleed-through. The search input opens in normal/motion mode (`isNavFocused`, 1px accent border) allowing instant <kbd>j</kbd>/<kbd>k</kbd> navigation, switches to insert mode with 2px accent border and tint on <kbd>i</kbd>/<kbd>a</kbd>/<kbd>/</kbd>/<kbd>Return</kbd>, and supports full vim motions (<kbd>g</kbd>/<kbd>G</kbd>, <kbd>Enter</kbd> to explore results, two-stage <kbd>Escape</kbd>). Focus transitions through `focusSection` (`"search"` <-> `"release"` <-> `"list"` <-> `"close"`). Moving down from search (<kbd>Down</kbd>/<kbd>j</kbd>/<kbd>Tab</kbd>) visits the release highlights card (`"release"`) before the keybindings list when visible, or directly into `"list"`. In `"release"`, <kbd>Space</kbd>/<kbd>Enter</kbd> toggles collapse/expand (`releaseNotesCollapsed`), <kbd>x</kbd>/<kbd>Delete</kbd> hides/dismisses the card (`releaseNotesHidden`), <kbd>k</kbd> moves back up to search, and typing any query character focuses search and appends the character. When the close button is reached, vim motions continue uninterrupted (<kbd>j</kbd> navigates back down to search, <kbd>k</kbd> wraps to list, <kbd>Enter</kbd>/<kbd>Space</kbd>/<kbd>q</kbd>/<kbd>?</kbd> closes). Uses an adaptive two-line card structure: the top line pairs the `KeyBadge` (left) with its category tag (right), while the bottom line gives the full card width to the description with automatic word-wrapping, preventing text collisions with long shortcuts or wide keys. The scroll list is anchored between the top header/search and bottom `PanelSeparator`-framed footer (preventing footer overflow), reserves clearance for the vertical scrollbar so cards and borders are never obscured, and keeps selections in view via `ensureItemVisible()`. Contains an unconditional full-coverage `MouseArea` (`hoverEnabled: true`, `acceptedButtons: Qt.AllButtons`) that blocks all hover and click events.
- **`ui/GitModal.qml`**: Modal overlay for reviewing local Git commit snapshots, executing point-in-time rollbacks (<kbd>r</kbd>), recovering deleted tasks (<kbd>c</kbd>), and configuring remote synchronization (GitHub, GitLab, or any Git remote; remotes and GitHub are entirely optional, with all local git snapshots, rollbacks, and recovery operating 100% offline). Accessible via header action button (`󰊢`) or Vim <kbd>u</kbd>. Mounted inside `PanelContent` (same focus scope as `HelpModal`) with `contentMargin: 0` (default `Style.space(12)` when standalone) and inherits the panel's uniform generous dimensions (`~480×680px` outer card, screen-clamped) so opening/closing the modal or recovering tasks never triggers UI size jumps. Features a solid opaque background, single-pass open initialization (`_initForOpen()` preserving the `isOpen: root.showGitModal` binding), unified `26px` / `subtitle` header action buttons, and lazy-loaded snapshots powered by a virtualized `ListView` with scrollbar clearance, fixed-slot `moreBtn` (no horizontal hover jitter), clamped `selectedIndex`, on-demand git pagination (`loadMoreGitHistory`, guarded against `!root.searchActive` in both `ensureSnapshotVisible()` and `onAtYEndChanged`), and full vim motion navigation across both tabs (<kbd>j</kbd>/<kbd>k</kbd>, <kbd>g</kbd>/<kbd>G</kbd> top/bottom, <kbd>h</kbd>/<kbd>l</kbd>/<kbd>←</kbd>/<kbd>→</kbd>/<kbd>Tab</kbd> tab, drawer, and button switching, <kbd>u</kbd>/<kbd>q</kbd>/<kbd>Esc</kbd> dismiss). **Contextual Menu Invocation (<kbd>K</kbd> / <kbd>m</kbd> / <kbd>Space</kbd> / <kbd>Return</kbd>)**: Pressing uppercase <kbd>K</kbd> or <kbd>m</kbd> on any highlighted snapshot immediately opens the snapshot contextual menu (`ui/GitContextMenu.qml`), while vertical navigation <kbd>k</kbd> strictly guards against shifted modifiers so uppercase <kbd>K</kbd> is never swallowed by list motion. **Anchored Non-Clipping Layout & Consistent Pinned Footers**: Both Tab 0 and Tab 1 anchor their bottom blocks (`tab0BottomSection` with proportional `previewBox` + `tab0FooterSep` + `actionFooter`; `syncFooterColumn` with `syncFooter`) directly to the bottom of the tab container while `listContainer` fills the flexible middle space, guaranteeing the action buttons can never clip off-screen even when both the warning banner and search row are visible. Tab 0's `actionFooter` pairs `[󰜉 Rollback]` and `[󰅍 Recover Deleted]` on the left with a bounded right slot displaying either an instant (0ms) `feedbackPill` or a subtle elided keyboard hint (`K options  •  / search  •  Tab preview`) when idle; Tab 1's `syncFooter` pairs `syncFeedbackPill` / key hint on the left with `[󰁯 Sync Now]` pinned to the right. Every interactive action provides instant in-panel feedback without `notify-send` (validating `setRemoteUrl` and `autoSetupGitRemote` return codes so invalid URLs / repo names surface error pills instead of false success), while background sync (`barWidget.isBackgroundSync === true`) runs silently. **Reliable Process-Backed Rollback (`BarWidget.rollbackProc`)**: Point-in-time rollback runs in a tracked `Process` that first commits any uncommitted `todos.json`/`todos-archive.json` changes as a safety snapshot (`Snapshot before rollback`) so dirty working-tree edits are never overwritten, checks whether `todos-archive.json` exists in the target commit (`git cat-file -e`), commits cleanly only when staged changes exist, reloads `todoFile`/`archiveFile`, refreshes history, re-inspects the snapshot, and emits `gitRollbackCompleted` with real exit status (or diagnosed errors). **External-Write Auto-Snapshots & Dirty-Tree Sync Safety**: External edits to `todos.json` (from `QuickAdd.qml`, `Service.qml` reminder notifications, or the middle-click external editor) are detected on `BarWidget.todoFile`'s reload and diffed via `GitSync.describeStoreChange(prevStore, nextStore)` on the primary widget (`primaryWidget()`, preventing multi-monitor `.git/index.lock` races) to trigger privacy-safe semantic auto-commits without leaking task titles. Opening `GitModal` (`_initForOpen()` → `barWidget.flushPendingCommit()`), startup completion (`maybeFlushStartupSnapshot()` once `_gitRepoInitialized && _storeLoadedOk && _archiveLoaded`), and remote sync (`syncProcess`) all flush/commit any uncommitted `todos.json`/`todos-archive.json` changes before refreshing history or comparing `LOCAL_HEAD` against `origin/main` (surfacing commit/signing failures via exit code `5` and `gitSnapshotWarning`). **Complete & Accurate Deleted Task Recovery**: For snapshot-level recovery (`barWidget.recoverFromCommit`), Ardoise inspects both the snapshot commit and its parent (`<hash>^:todos.json`) and passes `todos-archive.json` to `TodoStore.filterMissingTasks`, guaranteeing that deleted tasks are extracted without accidentally resurrecting completed & archived tasks as active pending items, and reconciling any overlapping Trash entry afterward. Single tasks are cloned cleanly without transient diff or deletion metadata via `TodoStore.cloneTask(task)`. **Contrast-Guaranteed UI & Dynamic Theme Resolution**: To guarantee legibility across all user themes (including high-darkness `matte-black` and light themes like `catppuccin-latte`) without flattening visual hierarchy, `GitModal` and task surfaces dynamically compute `secondaryText` using `TodoStore.getReadableSecondary(root.color, Color.muted, root.barForeground, 3.4)`. Snapshot rows keep unhovered unselected items transparent, hovered items in `Color.menu.selectedBackground`, and selected items in `Util.alpha(Color.accent, 0.14)`, displaying `cleanMessage` alongside the dedicated `countBadge`. **Snapshot Failure Diagnostics & Warning Banner (Tab 0)**: `BarWidget.commitProcess` captures `stderr` and diagnoses errors via `GitSync.diagnoseSnapshotError`, surfacing `snapshotWarningBanner` (`Color.warning`, `󰀦`) with `[Disable Signing]` (`barWidget.disableLocalSigning()`) and `[Retry]` `󰑐` only when snapshots fail. **Race-Free Snapshot Task Inspector & Diff Visualisation (Tab 0)**: `barWidget.inspectSnapshot(hash)` runs two scoped zero-shell `git show` processes (`_activeInspectHash` + `_pendingInspectHash` queueing and `isInspectingSnapshot` state) so rapid <kbd>j</kbd>/<kbd>k</kbd> scrolling never mixes commit tasks with another commit's parent diff or flashes stale data from a previous snapshot. `GitSync.computeSnapshotDiff` compares against the parent commit and completed archive across title, notes, profile, tags, `dueDate`, and `reminders[]`, producing summary counts (`+N added`, `-N deleted`, `N done`, `N reopened`, `N changed`) and `diffDetail` labels (`title`/`notes`/`profile`/`due`/`reminder`/`tags`). The proportional inspector drawer (`previewBox`, `36%` of Tab 0 height clamped to `130–220px`) renders a non-overflowing 2-row header (title + hash + right-aligned preview hint on row 1, wrapping `Flow` diff pills on row 2), a loading state (`Loading snapshot diff…`), a properly visible empty state when a snapshot has 0 tasks (`inspectedTaskList.visible: !root.isInspecting && root.previewTasks.length > 0`), and diff-sorted rows with scrollbar clearance. Completed tasks cleared to archive (`isArchivedRemoval`) render calmly with `󰄲` + `Archived` badge in `secondaryText` without red `- Deleted` or strikethrough, while genuinely deleted/missing tasks render `- Deleted` (strikethrough) and `+ Recoverable`. Pressing <kbd>Tab</kbd> moves into the preview drawer (`snapshotSection = "preview"`); <kbd>j</kbd>/<kbd>k</kbd> navigates preview items; <kbd>c</kbd>/<kbd>Enter</kbd> recovers the selected deleted/missing task; <kbd>y</kbd> copies its title. In Tab 1 (Sync & Remote), `remoteField`, `autoCreateRemoteBtn`, `saveRemoteBtn`, and `syncNowBtn` remain fully keyboard-navigable with two-stage escape and private-by-default GitHub repo setup (`tools/setup-git-remote.sh`). **Snapshot & Deleted Task Content Search Filter (Tab 0)**: <kbd>/</kbd>, <kbd>Ctrl+F</kbd>, or `󰍉` opens the inline search bar (`Tab`/`Down`/`Enter` move focus into the list; two-stage <kbd>Escape</kbd> clears query then closes search). Matches commit messages, device names, hashes, authors, and historically deleted task content (`gitDeletedTasks`). Lazy-load pagination and <kbd>l</kbd>/<kbd>→</kbd> tab-switch are suppressed while search is active.
- **`ui/GitContextMenu.qml`**: Thin snapshot wrapper around the shared `ui/ContextActionMenu.qml` for `GitModal`. Exposes snapshot actions — point-in-time rollback (<kbd>r</kbd>), recovering deleted tasks (<kbd>c</kbd>), and copying the commit hash (<kbd>y</kbd>) via `wl-copy` stdin piping — while delegating rendering, viewport clamping, and the full canonical contextual menu keyboard contract (<kbd>j</kbd>/<kbd>k</kbd>/<kbd>↓</kbd>/<kbd>↑</kbd>, <kbd>Tab</kbd>/<kbd>Shift+Tab</kbd> wrap-around, <kbd>g</kbd>/<kbd>G</kbd>, <kbd>Enter</kbd>/<kbd>Space</kbd>, <kbd>Escape</kbd>/<kbd>q</kbd>) to `ContextActionMenu`. Accessible via mouse right-click on a snapshot row, row hover options button (`󰇙`), or keyboard (<kbd>K</kbd> / <kbd>m</kbd> / <kbd>Space</kbd> / <kbd>Return</kbd>), always reclaiming focus onto `GitModal` so menu navigation works even when the snapshot search bar was active.
- **`ui/ContextActionMenu.qml`**: Unified contextual action menu shared by active tasks (`PanelContent`), archived tasks (`ArchiveModal`), and git snapshots (`GitContextMenu` → `GitModal`). Active-task items are produced by `PanelLogic.getTaskMenuItems(task)` (dropping copy-notes without notes and open-codebase without a local path: <kbd>y</kbd> copy for LLM, <kbd>t</kbd> copy title, <kbd>n</kbd> copy notes, <kbd>o</kbd> open codebase, <kbd>e</kbd> edit in modal, <kbd>r</kbd> edit title, <kbd>x</kbd> hold-delete); archived-task items by `PanelLogic.getArchiveMenuItems(task)`. Clipboard copy operations across `PanelContent`, `ArchiveModal`, and `GitModal` stream content directly through a `Process` standard input (`stdin`) pipe to `wl-copy` (`stdinEnabled = true`, `write(text)`, `stdinEnabled = false`) with queued restart protection (`clipboardRestartPending` / `copyHashRestartPending` / `copyTitleRestartPending`) so rapid copy keypresses never race or drop updates, without command arguments or shell execution. Visual confirmation is delivered synchronously (0ms latency) via in-panel footer feedback pills and a brief 320ms accent flash on the copied row, avoiding external `notify-send` latency and desktop notification dependencies. **Non-modal & one-way selection invariant**: it never takes `focus: true` (keeping key routing intact for `PanelKeyCatcher` / `PanelLogic` in the default panel) and **never imperatively assigns `selectedIndex`**; mouse hover and its canonical `handleKey(event)` / `handleKeyRelease(event)` controller (used by `ArchiveModal` and `GitContextMenu`) emit `selectionRequested(index)` so host bindings (`selectedIndex: root.taskMenuIndex` / `root.menuIndex` / `root.selectedMenuIndex`) are never broken. All three contextual menus share identical navigation: <kbd>j</kbd>/<kbd>k</kbd>/<kbd>↓</kbd>/<kbd>↑</kbd> (clamped), <kbd>Tab</kbd>/<kbd>Shift+Tab</kbd> (cyclic wrap-around without leaking to panel sections or Qt focus traversal), <kbd>g</kbd>/<kbd>G</kbd> (first/last), <kbd>Enter</kbd>/<kbd>Space</kbd> (activate or charge hold item), item shortcuts, and <kbd>Escape</kbd>/<kbd>q</kbd> dismiss. Opening a contextual menu always reclaims focus from any active text field (`releaseFocus()` in `PanelContent`, `forceActiveFocus()` in `ArchiveModal` / `GitModal`), and `Panel.qml`/`PanelContent.qml` skip the Return→Activate frame suppression while `showTaskMenu` is true so <kbd>Enter</kbd> reliably activates the selected menu item. The card is anchored beside the focused row (`item.mapToItem(root, item.width, item.height/2)`) and clamped to the panel with an 8px margin, flipping left when needed, with a full-coverage click-away scrim.
- **`ui/ArchiveModal.qml`**: Two-tab **Archive & Trash** browser (opened with <kbd>d</kbd> or the header Archive button `󰋚`) with **Completed (`1`)** and **Deleted (`2`)** tabs for searching and restoring both cleared completed tasks and deleted tasks back into the active store. Built for large histories (>2,000 items): both `archived[]` and `deleted[]` in `todos-archive.json` are parsed **once on open** (`TodoStore.getArchivedTasks` / `TodoStore.getDeletedTasks`, within the store's existing 100ms/5,000-item budget) and rendered through dedicated **virtualized `ListView`s** (`archiveList` and `deletedList`, never a `Repeater`) so only visible delegates instantiate; filtering (`TodoStore.filterArchivedTasks` and `TodoStore.filterDeletedTasks`, multi-token AND over title/notes/profile/repo/tags/location/id) runs over the in-memory arrays on query change, never per frame. Tab badges display live match counts across both tabs (highlighting cross-tab hits while searching), and pressing <kbd>Enter</kbd> in the search field automatically switches to the other tab when the current tab has 0 hits and the other has matches. The **Deleted** tab seamlessly combines local lossless Trash (`todos-archive.json` → `deleted[]`, preserving notes, tags, location, dueDate, reminders, and subtasks) with deduplicated pre-trash Git-history deletions (`barWidget.gitDeletedTasks`, badged `󰊢 <shortHash>`), scanned asynchronously via `git rev-list` + `git cat-file --batch` without putting query text in process `argv`. Header right actions mirror `GitModal` (`archiveSearchBtn` `󰍉` + `closeBtn` `PanelActionButton` `󰅖`). Footer is framed by a `PanelSeparator` and displays either an instant 0ms feedback pill (`archiveFeedbackPill` for copy, restore, and permanent delete) or an elided shortcut hint (`K options • Enter restore • x hold delete • / filter`) with a truncation `PanelToolTip`. Restoring calls `barWidget.unarchiveTask(id)` (Completed), `barWidget.restoreDeletedTask(id)` (Deleted Trash), or `barWidget.recoverSingleTask(task)` (Git-history-only), preserving original metadata, clearing completion, removing the entry from archive/trash (never duplicated), and committing both files together; the modal then splices the item out of its in-memory list instead of re-parsing. Keys: <kbd>1</kbd>/<kbd>2</kbd> or <kbd>h</kbd>/<kbd>l</kbd>/<kbd>Tab</kbd> switch tabs, <kbd>j</kbd>/<kbd>k</kbd>/<kbd>g</kbd>/<kbd>G</kbd>, <kbd>Enter</kbd>/<kbd>r</kbd> restore, <kbd>K</kbd> or right-click opens the shared `ui/ContextActionMenu.qml` (`PanelLogic.getArchiveMenuItems` / `PanelLogic.getDeletedMenuItems`), <kbd>x</kbd> (hold) permanently deletes from Completed or Trash (read-only notice for immutable Git-history entries), <kbd>y</kbd> copy for LLM (with instant row flash + footer feedback pill), <kbd>e</kbd> open the raw JSON, <kbd>/</kbd> filter (also the header magnifier button for mouse users; <kbd>Down</kbd>/<kbd>Tab</kbd>/<kbd>Enter</kbd> focus the list and two-stage <kbd>Escape</kbd> clears non-empty query before closing search). Mounted inside `PanelContent` (with `contentMargin: 0` inside `KeyboardPanel`, hiding underlying `content` via `opacity: 0`, single-pass `_initForOpen()` preserving the `isOpen` binding, bottom-anchored footer, and scrollbar clearance on both lists) and shares the panel's uniform generous dimensions (`~480×680px` outer card, screen-clamped) so opening, filtering, or restoring tasks never resizes the UI.
  - **Data-loss safeguards (airtight soft-delete, restore, purge & sync protection).** Active task deletion (`BarWidget.removeTodo`) writes the lossless Trash copy into `todos-archive.json`'s `deleted[]` **before** removing the task from `todos.json` (crash-safe: a crash between writes leaves a duplicate that `reconcileArchive` self-heals on load). `BarWidget.unarchiveTask` / `restoreDeletedTask` / `purgeArchivedTask` / `purgeDeletedTask` read **both files fresh from disk** via a `cat` `Process` (never the possibly-stale `lastArchiveText`), then write in a loss-proof order: the **active store is written and confirmed** (`FileView.saved`/`saveFailed`, then a read-back asserting the id is present) **before** the archive/trash entry is removed. The archive write is verified by reading it back (`_archiveHasId` / `_deletedHasId`) and retried up to three times. Any failure leaves the archive/trash untouched, so a task can never vanish; the worst case is a duplicate. On load, `TodoStore.reconcileArchive(store, archive)` self-heals duplicates across both `archived[]` and `deleted[]`, and during multi-device sync `TodoStore.mergeStores(local, remote, mergedArch)` respects `deletedAt` / `completedAt` timestamps so tasks deleted or archived on one device are not resurrected as zombies by another device (while a restored task with a newer `updatedAt` stays active). Permanent delete is hold-to-confirm via the shared `ui/HoldActionButton.qml` (menu item press-and-hold, or hold <kbd>x</kbd> on the selected row), and is irreversible except through git history (`gitRecover` / rollback in `GitModal`). Deleted tasks in `deleted[]` are strictly excluded from tag autocomplete (`getAllTags`) and workspace-profile MRU (`resolveDefaultProfile`).
- **`ui/TaskCheck.qml`**: Circular checkbox button serving as the primary per-row status and severity indicator. Late tasks tint and border in the theme's **warning** amber (supplied by the host via `warningColor`; it has no `urgentColor` any more, so red cannot creep back into task severity), due-today stays accent, completed keeps the accent checkmark, and normal pending is a muted border.
- **`ui/ArdoiseIcon.qml`**: The shared task-slate brand mark, rendered as a Nerd Font MD glyph (Private Use Area) rather than a vector. Optically centered with `TextMetrics.tightBoundingRect` horizontal correction (the same technique omarchy's own `Ui/OpticalGlyph.qml` uses) so it sits on the same optical centre as the icons beside it in the bar. The glyph is a **stateful ladder rung** resolved by `TodoStore.getArdoiseIconState()`, and the component is used at all three brand surfaces (status bar widget, panel brand header, QuickAdd header) so the plugin reports load identically everywhere. See §5 *Task-Slate Icon Ladder* for the rung table.
  - Properties: `store` (drives the ladder), `bar` (optional shell root, supplies `foreground` / `urgent` / `fontFamily`), `iconSize` (defaults to `Style.bar.iconFont` = 13 px), `forcedKey` (pin a rung, used by `tools/preview.qml`), `colorOverride` (flat color override, used for the panel brand-row hover), `foregroundOverride` / `accentOverride` / `warningOverride` (replace only the base color of the `foreground` / `accent` / `warning` roles so a host surface can supply its own text color while escalation still reads). The `*Override` properties are typed `var`, not `color`, on purpose: a typed `color` coerces the `undefined` sentinel to a transparent QColor on every assignment and logs a warning.
  - Also owns the **theme warning lookup** (`warningColor`) described in §5 *Warning color sourcing*. It is the single reader of the theme's `colors.toml`; `PanelContent` reads it back off this component and passes it to `TaskCheck`, so no second file watch is created.
  - **Replaces** the previous `ui/InboxIcon.qml` (Canvas 2D inbox tray). It was drawn at 16 px as a 1.75/24 stroke while every other Omarchy bar widget paints a 13 px solid font glyph, so it read lighter, wider, and less optically centred than its neighbours.
- **`ui/ReminderPills.qml`**: Reusable horizontal scrollable reminder preset pill row (`+30m`, `+1h`, `Tomorrow 9am`, `Tomorrow 6pm`, `󰃭 Custom...`, and conditionally `󰅖 Clear` / `󰅖 Clear All`) with navigation cursor scaling, dynamic timestamp recalculation at selection time, edge breathing room (`leftPadding: Style.space(6)`, `rightPadding: Style.space(6)`) preventing edge chips from cropping on scale, smooth auto-scroll (`ensureVisible`) keeping the active pill centered in view, single-hue alpha fade gradient overlays (`fadeColor`, `z: 1`, 24 px left / 32 px right) cleanly dissolving overflowing content, and a thin 3 px horizontal `ScrollBar` (`policy: AsNeeded`) for mouse users.
  - **Single & Multi-Reminder Layout Modes**:
    - **Single Selection Mode (e.g. Due Dates)**: When a single active value is selected (`hasReminder && !reminders.length`), an active custom pill with formatted date/time (e.g. `󰃭 Oct 4, 15:30`) is positioned **first** (visual index 0), followed by presets at indices 1–4, and Clear at index 5.
    - **Multi-Reminder Mode (e.g. Task Reminders)**: When tasks have multiple scheduled alerts (`reminders: [...]`), active reminders are rendered as primary accent chips at visual indices `0 .. N-1` with formatted time (e.g. `󰥔 Today 18:00`) and a dedicated per-chip removal button (`󰅖`, emitting `removeReminderRequested(id, index)`). Presets follow immediately at visual indices `N .. N+3` allowing users to quickly schedule additional alerts (`+30m`, `+1h`, `+3h`, `Tomorrow 9am`). The `󰃭 Custom...` button follows at index `N+4` to add arbitrary dates, and a `󰅖 Clear All` action follows at index `N+5`. Keyboard motions (<kbd>h</kbd>/<kbd>l</kbd>), activation (<kbd>Space</kbd>/<kbd>Enter</kbd>), and deletion (<kbd>x</kbd>/<kbd>Delete</kbd>) operate directly across active chips, presets, and action pills. Activating an existing active reminder pill (`0 .. N-1`) opens `openCustomReminderPicker(task, item.time)` prefilled for editing, while activating `󰃭 Custom...` opens the picker blank (`initialIso: ""`) to schedule an additional reminder without colliding with existing alerts. `implicitHeight: Style.space(26)`.
    - **PanelContent Reminder Lifecycle & Persistence Helpers**: `PanelContent` encapsulates reminder updates via `saveStore(newStore, actionName)` (delegating to `barWidget.saveStore`), `addReminder(taskId, reminderTime, label)`, `removeReminder(taskId, reminderIdOrIdx)`, and `clearReminders(taskId)`, ensuring `filteredTodos` and `todosModel` always receive synchronized `reminders` arrays and `dueDate` fields. Because Qt6's QV4 QML engine wraps nested arrays inside `property var` / `Repeater.model` items as `QVariantList` (`QV4::Sequence`, where `Array.isArray(seq)` returns `false`), `TodoStore`, `PanelLogic`, `Service`, `QuickAdd`, and `ReminderPills` check sequence length via `isList` (`typeof val === "object" && typeof val.length === "number"`) so active reminder pills and collapsed row badges (`formatReminderBadge`) always resolve accurately without blank chips or duplicated single-mode pills. `TodoStore.normalizeTask` also migrates `reminders: []` + non-null `reminder` into a populated `reminders` array, and `TodoStore.formatReminder` formats dates with explicit short month names and 24h time (e.g. `Oct 17 09:00`) rather than `toLocaleDateString` Intl options or a `"Due "` prefix, keeping reminder chips unambiguous and visually distinct from due dates (`formatDueDate`).
- **`ui/ReminderPicker.qml`**: Self-contained custom reminder time modal/popover dialog with keyboard-first ergonomics. Combines:
  1. **Direct Input & Natural Language (`Ui.TextField`)**: Supports direct dates (`10/03/2026`, `10.03.2026`, `10-03-2026`, `10/03`), ISO dates (`2026-10-15`), relative durations (`45m`, `2h`, `1.5h`, `1d`), times of day (`14:30`, `14h30`, `14h`, `9am`, `5:30pm` rolling over to tomorrow if past), weekdays (`monday`, `friday 14:00`, `next monday`), and natural dates (`tomorrow 9am`, `today 16:00`).
  2. **Localization & Disambiguation Awareness**: Automatically detects system locale date order via `TodoStore.getLocaleDateOrder(locale)`. European and UK locales (`fr-FR`, `en-GB`, `de-DE`) resolve `10/03/2026` as Day 10, Month 3 (10 March); US locales (`en-US`) resolve `10/03/2026` as Month 10, Day 3 (October 3). Unambiguous numbers (> 12) automatically resolve cleanly regardless of locale setting. In ambiguous cases (`n1 <= 12 && n2 <= 12`, e.g. `06/11/26`), contextual cues like European hour notation (`18h`, `14h30`) or dot notation (`10.06`), as well as future-versus-past checks (favoring upcoming future dates over overdue past dates when scheduling reminders) ensure the intended date is chosen.
  3. **Unambiguous Month-Name Live Preview**: Live preview feedback badge formats dates using short month names (e.g. `󰥔 Fri, Nov 6 at 18:00 (in 18d)`), completely eliminating confusion over which numeric position represents the month versus day. Relative diffs are always anchored to the current execution moment (`new Date()`).
  4. **Quick Adjustment Steppers**: `[-15m]`, `[+15m]`, `[-1h]`, `[+1h]`, `[+1d]`.
  5. **Interactive Hour / Minute Spinners**: Direct 24-hour / minute stepper adjustments with active sub-focus indicator (`hours` vs `minutes`).
  6. **Interactive Visual Mini-Calendar Grid with Full Vim Navigation**:
     - Month header navigation: `<` / `>` buttons or <kbd>[</kbd> / <kbd>]</kbd> keys for previous / next month, displaying explicit full month name and year (e.g. `November 2026`).
     - Vim day motions: <kbd>h</kbd> / <kbd>l</kbd> (±1 day), <kbd>j</kbd> / <kbd>k</kbd> (±1 week / down / up).
     - Bound jumps: <kbd>t</kbd> (jump to today), <kbd>g</kbd> (jump to first day of month), <kbd>G</kbd> (jump to last day of month).
     - Weekday column alignment: Month grid precisely aligns days with the Monday-to-Sunday column headers (`Mo` through `Su`) by keeping leading/trailing slots allocated with `opacity: 0` (preventing QML `Grid` item-skipping which occurs when child items use `visible: false`).
     - Selection & feedback: Selected day displays 2px focus ring; month header displays dynamic shortcut cue badge (`hjkl · [/] · t`) whenever the calendar section is active.
     - Section jump shortcuts: Press <kbd>c</kbd> for calendar, <kbd>s</kbd> for steppers, <kbd>t</kbd> for time spinners, <kbd>i</kbd> / <kbd>a</kbd> for text input.
  7. **Strict Two-Stage Escape Compliance**: in `manualInput`, <kbd>Escape</kbd> dismisses the modal if text is empty; if non-empty, it blurs to normal (motion) mode on the container (`card`) **preserving draft text and parsed feedback without losing data**. In container mode, <kbd>Escape</kbd> dismisses the modal, <kbd>i</kbd> / <kbd>a</kbd> re-enters insert mode on `manualInput`, motion keys (<kbd>Tab</kbd> / <kbd>Shift+Tab</kbd>, <kbd>j</kbd>/<kbd>k</kbd>, <kbd>h</kbd>/<kbd>l</kbd>) navigate sections, and <kbd>Enter</kbd> confirms and sets reminder.
  8. **Reusability & Extensibility**: Configurable properties (`title`, `icon`, `confirmLabel`, `clearLabel`, `allowClear`, `allowPastDates`, `showTime`, `showSteppers`, `mode: "reminder" | "dueDate" | "generic"`, `locale`) and generalized signals (`confirmed(iso)`, `cleared()`, `dateConfirmed(iso)`, `dateCleared()`) enabling usage beyond reminders.
- **`ui/DatePicker.qml`**: Reusable standalone generic date and time picker component built upon `ReminderPicker`. Preconfigured for due dates, milestones, and generic date selection (`title: "Select Date"`, `icon: "󰃭"`, `confirmLabel: "Confirm Date"`, `clearLabel: "Clear Date"`, `mode: "dueDate"`, `allowPastDates: true`). Emits `dateConfirmed(isoString)` and `dateCleared()`.
- **`ui/ProfileSelector.qml`**: Profile pill selector with profile glyphs, elided labels, active pop, supporting both responsive multi-line Flow wrapping (`wrap: true`) and horizontal scrollable flickable mode (`wrap: false`, default). In scrollable mode, includes edge breathing room (`leftPadding: Style.space(6)`, `rightPadding: Style.space(6)`) preventing edge chips from cropping on scale, fade-aware smooth auto-scroll (`ensureVisible`) with gradient mask clearance (`leftFadeEdge.width + 4px` on the left, `rightFadeEdge.width + 4px` on the right) preventing edge chips from being partially clipped or blurred, programmatic scroll reset (`resetScroll()`), single-hue alpha fade gradient overlays (`fadeColor`, `z: 1`, 24 px left / 32 px right), and a thin 3 px horizontal `ScrollBar` (`policy: AsNeeded`) for mouse users. `implicitHeight: wrap ? (profileFlow.implicitHeight + Style.space(4)) : Style.space(26)`.
  - In expanded task drawer, `fadeColor` must be the **opaque composite** of `Color.menu.selectedBackground` (8% alpha tint) over `Color.popups.background`, computed as `root.expandedCardColor` in `PanelContent`. Passing the semi-transparent `selectedBackground` directly results in invisible gradients.
- **`ui/TagProfileSearchBox.qml`**: Reusable interactive search and autocomplete component for quickly finding and assigning profiles and tags in the expanded item drawer, replicating Quick Add autocompletion aesthetics. Features instant filtering as you type, mode badges (`󰭤 Profiles` / `󰓹 Tags`), task and usage count indicators (`N tasks` / `N used`), current assignment checkmark (`󰄬`), dynamic "+ Add #name" option for creating new profiles/tags on the fly, keyboard arrow cycling, Enter commit, reliable focus transfer via `onVisibleChanged`, two-stage Escape dismiss, and clean unblocking of `PanelKeyCatcher` on closure via `returnFocusRequested`.
- **`ui/MarqueeText.qml`**: Reusable `Text`-compatible title label (`text`, `color`, `font`, `wrapMode`, `elide`, `verticalAlignment`, `lineCount`, `truncated`, `contentWidth`, defaulting to `textFormat: Text.PlainText`) that keeps cropped titles readable across both mouse and keyboard workflows without expanding or overflowing layout geometry:
  - **Mouse vs. Keyboard Separation**: Mouse hover reveals the full text via `PanelToolTip` (lazy-loaded on hover when `tooltipEnabled: true`, or host-provided in `PanelContent`), while sustained keyboard focus (`marqueeActive` driven by `keyboardNavActive`) smoothly scrolls the cropped title left. Moving or clicking the mouse clears `keyboardNavActive` so the tooltip and marquee never compete or overlap.
  - **Motion Choreography**: At rest, renders crisp `Text.ElideRight` (`...`) with zero active timers. After a `650ms` dwell delay on a focused truncated title, switches to clipped unelided rendering and pans left at a constant reading velocity (`~52 px/s`, `Easing.Linear`, gently ramping up 25% only on very large >350px overflows) until the tail clears with `10px` right breathing margin (`endPadding`), pauses `1300ms` at the end, glides briskly back to `x = 0` (`240–420ms`, `Easing.OutCubic`), rests `1400ms`, and loops gently while focused. Losing focus glides smoothly back to `x = 0` (`180ms`, `Easing.OutCubic`) and restores `...`.
  - **Soft Edge Fades**: Renders narrow (`14–16px`) horizontal gradient edge fades over the leading and trailing edges while actively panning, composited with the opaque focused-row color (`fadeColor`) so characters dissolve cleanly over translucent row tints without shaders or FBO overhead.
  - **Safety & Accessibility**: Honors `Style.reduceMotion` and `Style.duration(...)` (zero scrolling when animations are disabled), mirrors pan direction under `LayoutMirroring.enabled` (RTL), and immediately stops and resets on drawer expansion, inline editing, context menu / modal open, hold-to-delete, delegate pooling text swaps (`onTextChanged`), or panel close.
  - **Coverage**: Used across all cropped title surfaces — main collapsed task rows (`PanelContent.qml`), Completed and Deleted rows in `ui/ArchiveModal.qml`, snapshot commit titles and inspected preview task rows in `ui/GitModal.qml`, and mouse hover tooltip on the cropped header title of `ui/ContextActionMenu.qml` (`marqueeActive: false`, `tooltipEnabled: true`).
- **`ui/EmptyStateBuddy.qml`**: Lightweight, pure-QtQuick (`import QtQuick` + `qs.Commons`, zero binary assets, zero `Canvas`/`ShaderEffect`/`MultiEffect`) empty-tab companion ("Capsule Buddy") rendered over the trailing edge of `emptyStateText` so the sentence acts as a dock ledge (`dockY: 63 * u`, `dockAnchorX: 33.5 * u`) while the character swings its legs freely past the trailing punctuation without touching letters.
  - **Choreography**: Alternates calmly between a `"thinking"` phase (soft rounded thought pill with sequentially bobbing `· · ·` dots and relaxed straight arms aligned with the upper arms) and an `"idea"` phase (optically centered Nerd Font `󰛨` `\u{F06E8}` `md-lightbulb_on` in the live theme's `warningColor` amber with zero-shader pulsing concentric low-alpha glow rings, directional linear-gradient laptop screen light, subtle keycap ticks, and active alternating forearm typing taps with a steady head), while both shins swing out-of-phase in `Easing.InOutSine` with backward angle capped so legs never cross back into the text.
  - **Quick Add Typing Reaction (`userTyping`)**: Driven by `newTodoField.text.trim().length > 0` in `PanelContent.qml`; typing a task immediately lights up the `󰛨` bulb and triggers active laptop typing, then smoothly returns to `"thinking"` once cleared or submitted.
  - **Zero Idle Cost & Accessibility**: Mounted strictly through a lazy `Loader` (`emptyBuddyLoader`) gated on `showEmptyBuddy` (empty non-search tab + `panelOpen: true` from `Panel.qml`'s `root.opened` + no overlay/picker modal open) so 0 timers or animations exist when tasks are present, search has no matches, modals are open, or the panel is closed. Honors `Style.reduceMotion` and `Style.duration(...)` (calm static resting pose with optically centered Nerd Font outline bulb `󰌶` `\u{F0336}` and 0 running timers), mirrors horizontally for RTL (`LayoutMirroring.enabled`), sets `textFormat: Text.PlainText`, and keeps `enabled: false` / `focus: false` so it never intercepts clicks or focus.
- **`ui/KeyBadge.qml`**: Reusable keyboard shortcut badge component rendering key representations with pixel-perfect parity to the help guide (`Util.alpha(badgeColor, 0.15)` background fill, `badgeColor` border, monospace bold font, `radius: Style.space(4)`).
- **Hold-to-Confirm Deletion & Clear**: Eliminates confirmation modals for destructive and batch actions (task deletion and clear completed) without sizing anomalies or optical misalignment. Features a 800ms hold timer with hardware-timed progress charging (0.0 -> 1.0) and smooth 180ms cancellation drain. For task deletion, holding <kbd>x</kbd> or pressing the remove button charges a 3px glowing red laser bar (`deleteLaserBar`, `Color.urgent`) along the bottom edge of the task card, accompanies it with a subtle warning card tint (`deleteTintOverlay`, `opacity: deleteProgress * 0.16`), and triggers card micro-shake at >60% charge, while keeping the delete button icon (`󰅙`) cleanly centered inside a standard 22x22 `PanelActionButton`. For clear completed, holding <kbd>c</kbd> or pressing Clear charges a 3px glowing accent laser bar along the bottom edge of `clearBtn` accompanied by a subtle accent surface tint, while simultaneously sweeping a 3px accent laser bar (`clearLaserBar`, `Color.accent`) with surface tint (`clearTintOverlay`) and micro-shake across all completed task cards targeted by the clear action, providing immediate, satisfying batch visual feedback across the entire list.

---

## 3. Surface Specifications & Component Trees

### A. Quick Add Modal (`QuickAdd.qml`)

Fullscreen overlay (`WlrLayer.Overlay`) with keyboard exclusivity. Centered card styled with `Color.menu.background`.

#### Visual Hierarchy (Top to Bottom)
1. **Header Row**: Ardoise Task-Slate Mark (`ui/ArdoiseIcon.qml`, ladder rung at `Style.font.subtitle`, `foregroundOverride: Color.menu.text`) + "Quick Add Task" Title (`Style.font.subtitle`, bold).
2. **Separator**: Top dividing line (`PanelSeparator`).
3. **Title Input Field (`taskInput`)**:
   - In **insert mode** (`activeFocus === true`): 2px solid `Color.accent` border + soft accent tint fill (`Util.alpha(Color.accent, 0.08)`): clear "I am typing" indicator.
   - In **nav/normal mode** (`isNavFocused === true`, `activeFocus === false`): 1px solid `Color.accent` border, no fill tint: field is selected in keyboard nav but not being edited.
   - **Clean & Empty by Default**: Field opens completely empty with placeholder `"What needs to be done? (e.g. #work Fix navbar #ui)"`. Tasks can be typed directly (e.g. `test` or `Fix navbar`) without any mandatory `#` prefix, and will be assigned to `selectedProfile`.
   - **Intelligent 3-Tier Context MRU Profile Resolution (`TodoStore.resolveDefaultProfile`)**:
     - **Tier 1 (Persisted Context MRU, History & Name Matching)**: If a codebase context is detected (`context.repo || context.localPath`):
       - **Tier 1a (`contextProfiles` MRU)**: Checks the persisted, capped (64-entry) `store.contextProfiles` map in strict specificity order: exact `repo:<repo>` → exact repo-root `path:<rootPath>` → nearest non-sensitive ancestor directory `path:<ancestor>` (never matching `~`, `/`, `/home/<user>`, or sensitive credential/system paths). Updated automatically on task creation (`addTodo`) and task profile/location reassignment (`updateTodo`) whenever a location is attached; never updated when the location chip is detached or Quick Add is cancelled. Survives archiving/clearing all tasks for a repo and syncs across devices via `mergeStores()` (latest `updatedAt` wins).
       - **Tier 1b (Active & Archived Task History)**: Backfills pre-existing workspaces by scanning `store.todos` and `archiveStore.archived` for matching `location.repo` or root `location.localPath`.
       - **Tier 1c (Name Matching)**: Checks if repo name, repo owner, `repoName`, or folder basename matches a known profile in `store.profiles`.
     - **Tier 2 (Unrecognized Workspace Recency)**: If an active workspace was detected with no matching MRU entry, task history, or profile name, falls back to the most recently used workspace profile (`contextProfiles` MRU or latest task activity across `store.todos`).
     - **Tier 3 (Non-Workspace & Global Default)**: When outside of any coding workspace (e.g. web browser, communication tools, media apps where `context` is null) or when no tasks exist, directly falls back to `store.activeProfile` (or `"personal"`). This ensures non-work / everyday tasks created outside the IDE are not erroneously tagged with the last-touched project profile.
     - The resolved default is pre-selected and visibly highlighted in `quickAddProfileSelector` at launch, giving instant clarity on destination before typing. Fast typing while `detectContextProc` is in flight does not block context profile autoselection (`profileManuallySelected` only locks the profile on explicit user pill/search/autocomplete selection).
   - **Hashtag Override & Tag Extraction**: Typing an explicit `#profile` (or `#profile/repo`) sets the task profile (e.g. `#work Fix navbar`). Additional hashtags (either immediately following the profile, like `#work #ui Fix navbar`, or placed after the task title, like `#work Fix navbar #ui`) are automatically parsed into subsystem `#tags`. Issue numbers (e.g. `#42`) are preserved as title text.
   - <kbd>Escape</kbd>: dismisses if empty; enters normal (motion) mode on `"title"` if text is present without closing or losing draft. Pressing <kbd>j</kbd>/<kbd>Down</kbd> moves to `options`; pressing <kbd>i</kbd>/<kbd>a</kbd>/<kbd>Enter</kbd> re-enters edit mode.
   - **Title Validation & Error State**: When input contains only hashtags/profile/repo (e.g. `#ardoise/widget`) or when submission is attempted without an actual title, `taskInput` preserves distinct visual feedback across all four interaction states so focus and hover remain unmistakable while errored:
     - **Insert mode** (`activeFocus === true`): 2px solid `Color.urgent` border (`Border.flat(errorColor, 2)`) + 10% urgent background tint.
     - **Nav/normal mode** (`isNavFocused === true`, `activeFocus === false`): 1px solid `Color.accent` border (`Border.flat(Color.accent, 1)`) so keyboard navigation back to the title highlights identically to the non-error state, paired with a persistent soft urgent tint fill (6%, or 10% when also hovered) so the error state remains visible.
     - **Mouse hover** (`hovered === true`, idle): 1px full-opacity `Color.urgent` border + 8% urgent hover fill.
     - **Idle / unfocused**: 1px muted `Color.urgent` border (`Util.alpha(errorColor, 0.5)`) + 3% urgent fill, clearly distinguishing resting error chrome from hovered or nav-focused states.
     - Clicking directly into `taskInput` or `descNotesArea` synchronizes `focusSection` (`"title"` / `"notes"`), preventing stale highlight bleed on another section; `clearDraft()` resets `showTitleError`.
4. **Hashtag Autocomplete Suggestions (`autocompleteBox`)** (Conditional: `autocompleteActive && autocompleteMatches.length > 0`):
   - Positioned immediately below `taskInput`, seamlessly expanding the card height without overlay bleed or clipping.
   - **Semantic Role Separation**:
     - **First Hashtag Token**: Queries profiles via `TodoStore.searchProfiles(store, query)` (`autocompleteMode = "profile"`). Selecting an item sets `selectedProfile` and updates the active profile pill in `quickAddProfileSelector`.
     - **Subsequent Hashtag Tokens**: Queries tags across all store tasks via `TodoStore.searchTags(store, query)` (`autocompleteMode = "tag"`). Selecting an item inserts `#<tag> ` into the task title text without modifying `selectedProfile`.
   - **Keyboard Navigation**:
     - <kbd>↓</kbd> / <kbd>↑</kbd>: Cycle suggested matches (`autocompleteIndex`) with auto-scrolling (`Flickable`).
     - <kbd>Tab</kbd> / <kbd>Enter</kbd>: Commit suggestion (`applyAutocomplete`), replacing query with `#<item> `, advancing cursor, and keeping focus in `taskInput`.
     - <kbd>Shift+Tab</kbd>: Cycle matches backward.
     - <kbd>Escape</kbd>: Dismisses autocomplete popup without blurring `taskInput` or dismissing Quick Add.
   - **Styling & Indicators**: Opaque surface (`Color.popups.background || Color.menu.background`), mode badge (`󰭤 Profiles` / `󰓹 Tags`), profile glyph or tag icon (`󰓹`), `#name`, and right-aligned count (`N tasks` pending for profiles, `N used` for tags). Hovering highlights row; mouse click applies suggestion.
5. **Inline Validation Cue (`titleErrorRow`)**:
   - Displayed immediately below `taskInput` (or `autocompleteBox`) whenever the title is missing while hashtags/tags are present, or when submission is attempted with an empty title.
   - Renders an error icon (`󰅚`) and clear actionable message in `Color.urgent`: `"Title required: add task name after hashtag (e.g. #ardoise/widget My task)"` or `"Task title is required"`. Automatically hides as soon as a non-empty title is typed.
6. **Draft Notice Banner** (Conditional: `!isEditMode && hasDraft === true`):
   - Glyph `󰁯` + "Draft restored" caption + clickable "Clear" action (<kbd>Ctrl+⌫</kbd> / <kbd>Ctrl+Del</kbd>). Hidden in Task Edit Mode so an unrelated saved add-draft never leaks into an existing-task edit session.
   - **Universal Draft Discard (<kbd>Ctrl+Backspace</kbd> / <kbd>Ctrl+Delete</kbd>)**: Works consistently across insert mode in `taskInput` (`Keys.priority: Keys.BeforeItem`), insert mode inside `descNotesArea`'s inner `TextArea` (via opt-in `TaskNotesArea.interceptClearShortcut` / `clearShortcutPressed`, leaving `PanelContent`'s `TaskNotesArea` native word-deletion untouched), and normal/navigation mode on `card` across every section (intercepted before section-local `Delete`/`Backspace` handlers). Resets all draft state—title, note text and open panel, due date, reminders, tags (`editTags`), manual profile override, option toggles, and `showTitleError`—and returns focus to `taskInput`. Disabled while `isEditMode === true` or while any sub-modal (`datePicker`, `reminderPicker`, `profileIconPicker`, `quickAddProfileSearchBox`, `quickAddTagSearchBox`) is open so word deletion inside those inputs stays intact.
7. **Option Toggles Row**:
   - Button 0: **Add Note** (`󰏫`): toggles `showNote`. When active, displays clean accent tint (`Util.alpha(Color.accent, 0.12)`), 1px accent border, and accent text/icon. During keyboard navigation (`hasCursor`), scales by 1.05 with a crisp 2px accent focus ring and prominent focus fill. When pressed via <kbd>Enter</kbd>/<kbd>Space</kbd> or clicked open, auto-focuses `descNotesArea`; when clicked closed, returns focus cleanly to `card` (`applySectionFocus()`) so keyboard shortcuts never lose focus.
   - Button 1: **Set Due Date** (`󰃭`): toggles `showDueDateOptions`. When active with a chosen due date, displays accent tint, 1px accent border, and formatted due date string (`Due: <date>`). During keyboard navigation (`hasCursor`), scales by 1.05 with a crisp 2px accent focus ring. Clicking updates `focusSection` and focuses `card`; activating presets opens `Ui.DatePicker`.
   - Button 2: **Set Reminder** (`󰥔`): toggles `showReminderOptions`. When active with one or more scheduled alerts, displays accent tint, 1px accent border, and formatted reminder string (e.g. `Remind: in 30m` or `Remind: in 30m (+1)`). During keyboard navigation (`hasCursor`), scales by 1.05 with a crisp 2px accent focus ring. Clicking updates `focusSection` and focuses `card`.
   - All buttons use `bordered: true`, scale popping, and explicit accent focus rings, ensuring navigation focus is always noticeably brighter and higher-contrast than resting active states.
8. **Notes Editor Area (`descNotesArea`)** (Conditional: `showNote === true`):
   - Multi-line `TaskNotesArea` (min 56px, max 130px, auto-scroll).
   - **Insert mode** (`activeFocus === true`): 2px solid accent border + accent tint fill: clear editing indicator.
   - **Nav mode** (`isNavFocused === true`, `activeFocus === false`): 1px solid accent border, no tint: field is selected in keyboard nav but not being edited.
   - <kbd>Escape</kbd>: blurs textarea and enters normal (motion) mode on `"notes"`, keeping draft text safe. Pressing <kbd>j</kbd>/<kbd>Down</kbd> continues navigation down to `dueDate`/`reminders`/`profiles`; pressing <kbd>k</kbd>/<kbd>Up</kbd> navigates up to `options`; pressing <kbd>i</kbd>/<kbd>a</kbd>/<kbd>Enter</kbd> (or typing any printable character) re-enters edit mode on notes.
9. **Due Date Presets Row** (Conditional: `showDueDateOptions === true`):
   - Prefixed with clear `󰃭 Due:` row header label matching the drawer. Presets: `Today`, `Tomorrow`, `In 3 Days`, `Next Week`, `󰃭 Custom...`, plus "Clear" (when a due date is set). Rendered with `Ui.ReminderPills` (`iconText: "󰃭"`). Activating `󰃭 Custom...` opens the interactive `Ui.DatePicker` modal.
10. **Reminder Presets Row** (Conditional: `showReminderOptions === true`):
    - Prefixed with clear `󰥔 Reminder:` (or `󰥔 Reminders:` when multiple alerts are scheduled) row header label matching the drawer. Displays active scheduled alerts as removable chips (`[󰥔 Time 󰅖]`), followed by presets (`+30m`, `+1h`, `Tomorrow 9am`, `Tomorrow 6pm`), `󰥔 Custom...`, and `󰅖 Clear` / `󰅖 Clear All`. Rendered with `Ui.ReminderPills` (`iconText: "󰥔"`). Clicking or pressing <kbd>Enter</kbd>/<kbd>Space</kbd> on presets or Custom schedules additional alerts (accumulating in `selectedReminders`). Pressing <kbd>x</kbd> / <kbd>Delete</kbd> or clicking `󰅖` removes individual scheduled alerts. Activating `󰥔 Custom...` opens the interactive `Ui.ReminderPicker` modal for natural-language time typing, steppers, and visual calendar date selection. All scheduled alerts are preserved in `draftReminders` and restored if the modal is dismissed. Presets and selected timestamps are dynamically recomputed at open and click/selection time relative to current local execution time rather than startup time. Bordered focus styling via `Ui.ReminderPills`.
11. **Profile Selector Container (`quickAddProfileContainer`)**:
    - Displays `Profile:` followed by a search icon chip (`quickAddProfileSearchChip` `󰍉`) at index `-1` separated by a subtle vertical divider, followed by single-line horizontally scrollable profile pills (`Ui.ProfileSelector`, `wrap: false`) anchored across the remaining width, matching the panel drawer layout. Left/right edge alpha fade gradients (`Color.menu.background`) provide seamless overflow affordance while keeping the row on a single compact line (`implicitHeight: Style.space(26)`).
    - **Unified Search Experience**: Activating index `-1` (<kbd>Enter</kbd> / <kbd>Space</kbd> / <kbd>/</kbd>) opens `Ui.TagProfileSearchBox` in profile mode for searching existing profiles or creating new profiles on the fly with live `(N tasks)` indicators, matching the panel drawer experience.
    - **Profile Icon Customizer (`Ui.ProfileIconPicker`)**:
      - **Trigger**: Selecting any profile chip and pressing <kbd>e</kbd> or <kbd>Shift+I</kbd>, or right-clicking any profile pill.
      - **Initial Focus & Preselection**: Opens directly focused on the icon grid, with the target profile's current icon preselected and scrolled into view.
      - **Three Categories (Recent vs Presets vs All Glyphs)**:
        - **Recent**: Most recently applied profile icons (MRU order, capped at 18 items / 3 rows of 6), seeded automatically from active profile custom icons so existing profile glyphs are immediately accessible on launch.
        - **Presets**: 45 curated, labelled profile icons across Web, DevOps, Testing, Finance, Productivity, Lifestyle, and Gaming/Strategy (Castle `󰄚`, Shield `󰒘`, Sword `󰓥`, Gaming `󰊖`, Rocket `󰑣`, Docker `󰡨`, Helm `󰠳`, Receipt `󰑉`, Calculator ``, Wallet `󰕘`, etc.) with 6-column labeled layout.
        - **All Glyphs**: Expansive library of 270+ verified standard Nerd Font glyphs with 7-column compact layout, verified 1:1 against font table names and descriptive tooltips, including comprehensive Castle Defender, RTS & strategy icons (Wall `󰟾`, Crossed Battle Swords `󰞇`, Shield with Sword `󱢾`, Shield with Crown `󱢼`, Chess Rook/Tower ``/``, Bow & Arrow `󱡁`, Battle Axe `󱡂`, Pickaxe `󰢷`, Gold `󱉏`, Crown `󰆥`, Chess Knight ``, Chess Pawn ``, Target `󰓾`, Bomb `󰚑`, Scroll ``, Magic Staff `󱡄`, D20 ``, Minimap ``, etc.).
        - **Category Tab Bar with `KeyBadge` Cues**: Flanked by panel-matching `KeyBadge` components (`[` and `]`) visually communicating tab cycling shortcuts.
        - **Category Switching & Search Scope**: Seamlessly toggle between categories via pill clicks or keyboard shortcuts (<kbd>[</kbd> for previous tab, <kbd>]</kbd> for next tab in grid mode). When a search query is typed while in the `Recent` tab, search queries the full library (`ALL_GLYPHS_CATALOG`) while boosting matching recent icons to the top of the results, so users can find any icon without having to manually switch tabs; clearing the search immediately returns to the 18-item Recent tab grid.
      - **Optical Centering & Visual Refinements**: Symmetrically centered cell distribution with equal margins, optical glyph centering via `qs.Ui.OpticalGlyph` (mathematical horizontal correction via `TextMetrics.tightBoundingRect` eliminating asymmetric font bearing offsets across all Nerd Font icons in both All Glyphs and Presets/Recent modes), rigid upper/lower balanced containers (`4px` top, `24px` icon box, `2px` gap, `14px` label box, `4px` bottom), exact 3-row viewport height with row-snapped keyboard tracking and wheel scrolling (no sliced rows), fixed placeholder alignment inside the search field, and unclipped 2px focus outlines with ample padding.
      - **Keyboard Navigation & Modal Trapping**:
        - **Grid Mode**: Full vim motions (<kbd>h</kbd>/<kbd>j</kbd>/<kbd>k</kbd>/<kbd>l</kbd>, <kbd>g</kbd>/<kbd>G</kbd>, arrows) navigate the grid; <kbd>[</kbd>/<kbd>]</kbd> switches categories; <kbd>/</kbd> activates search; <kbd>Enter</kbd> / <kbd>Space</kbd> applies the selected icon; <kbd>r</kbd>/<kbd>d</kbd> resets to default.
        - **Modal Focus Trapping**: <kbd>Tab</kbd> and <kbd>Shift+Tab</kbd> cycle strictly within the modal (`grid` ⇄ `actions` ⇄ `search`) with `event.accepted = true` preventing any keystroke leakage to Quick Add below.
        - **Two-Stage Escape**: <kbd>Esc</kbd> in search blurs to grid (or clears search query); <kbd>Esc</kbd> in grid or actions closes the icon picker.
      - **Auto-Scroll & Tracking**: Smooth row-snapped `ensureVisible()` keyboard tracking, step wheel scrolling, and vertical scrollbar indicator.
    - Features profile glyphs, active pop, automatic viewport centering (`ensureProfileVisible`), and full keyboard/mouse profile selection.
    - **Dynamic Input Field Synchronization**: Typing an explicit `#profile` anywhere in the title input field (`taskInput`) instantly synchronizes `selectedProfile` and updates the profile selection row. Brand new profile names typed with `#name` are dynamically injected into `Ui.ProfileSelector` via `TodoStore.getSortedProfiles(store, false, currentFilter)` so that the new profile pill is immediately rendered, badged, selected, and focused. Erasing the hashtag instantly reverts `selectedProfile` to `baseProfile` (the auto-detected repository profile in add mode, or the existing task profile in edit mode).
    - **Auto-Focus & Viewport Centering**: When opening Quick Add (in both new task add mode and task edit mode), `root.profileChipIndex` is auto-synchronized to the index of the currently used profile, and `ensureVisible` automatically scrolls the target profile pill into view so it is never hidden offscreen. When the user navigates into the profiles section (<kbd>Tab</kbd> or <kbd>Down</kbd>), focus lands directly on the currently used profile pill with lateral navigation (<kbd>h</kbd> / <kbd>l</kbd> / arrows) and icon customization (<kbd>e</kbd>) seamlessly positioned.
    - Lateral navigation (<kbd>h</kbd> / <kbd>l</kbd> / arrows) navigates between the search chip (index `-1`) and profile presets (`0..N-1`). Pressing <kbd>/</kbd> while in the profiles section opens profile search; pressing <kbd>e</kbd> opens the icon picker.
11. **Tags Selector & Chips Row (`quickAddTagsContainer`)** (Conditional: `isEditMode || activeTags.length > 0 || showTagSearchBox`):
    - Displays `󰓹 Tags:` followed by an add/search icon chip (`quickAddTagSearchChip` `󰍉`) at index `-1` separated by a subtle vertical divider, followed by assigned tag chips rendered with `Ui.Chip` (`variant: "tag"`, `removable: true`).
    - **Dynamic Task Input Synchronization**: In Quick Add mode, the tags row only appears when tags are created in `taskInput` (e.g. typing `#tag1 #tag2`) or assigned via search (`activeTags.length > 0`), keeping the interface minimalist until needed. When tags are deleted from `taskInput` or dismissed via chip removal, the row disappears automatically.
    - **Contextual Autocomplete (Profiles vs Tags)**:
      - Leading hashtags (`#profile Title`) at the start of `taskInput` trigger **Profiles Autocomplete** (`autocompleteMode = "profile"`) and synchronize `selectedProfile`.
      - Trailing and embedded hashtags (`Title #tag`) after task title text trigger **Tags Autocomplete** (`autocompleteMode = "tag"`), querying existing tags across both active tasks and archived tasks (`todos-archive.json`) via `TodoStore.searchTags(store, query, archive)`.
      - **MRU Ordering**: When no search query is typed (e.g. typing `#` alone), tags are listed in **MRU (Most Recently Used)** order based on latest task activity timestamps (`updatedAt` / `completedAt` / `createdAt`), with frequency descending and alphabetical tie-breaking.
      - **Option 1 Inline Suggestions**: When typing a brand-new tag or profile (not yet present in active or archived stores), the autocomplete dropdown dynamically offers `󰓹 #<tag>` badged with `"new tag"` (or `󰭤 #<profile>` badged with `"new profile"`), enabling immediate selection, preview, and completion via <kbd>Tab</kbd> or <kbd>Enter</kbd>.
      - When profile is already established (`baseProfile`), embedded hashtags in `taskInput` are preserved as subsystem tags rather than overriding the profile, dynamically populating `activeTags` and rendering removable tag chips.
    - **Unified Search Experience**: Activating index `-1` (<kbd>Enter</kbd> / <kbd>Space</kbd> / <kbd>/</kbd>) opens `Ui.TagProfileSearchBox` in tag mode for searching existing tags or creating new tags on the fly with live `(N used)` indicators, matching the panel drawer experience.
    - **Keyboard Deletion (<kbd>x</kbd>)**: In normal navigation mode on `"tags"`, <kbd>h</kbd>/<kbd>l</kbd> moves selection across chips; pressing <kbd>x</kbd>, <kbd>Del</kbd>, or <kbd>Backspace</kbd> on a highlighted tag chip removes it immediately and synchronizes `taskInput.text`.
    - **Tag Deletion Isolation & Lifecycle**: Deleting a tag on a task strictly modifies that task's tag array; tasks sharing the same tag remain untouched. If a tag is no longer used across any task, `TodoStore.getAllTags` dynamically purges it so no orphan ghost tags linger. Tag history in completed/archived tasks remains accessible in `todos-archive.json`.
    - **Scalability & Index Caching**: To guarantee fluid 60fps typing latency across databases containing thousands of active and archived tasks, `TodoStore` maintains an internal tag index cache (`_tagCache`). Active keystrokes filter the pre-indexed tag set in under 0.01ms, while `TodoStore.getTagCounts` provides an $O(1)$ dictionary lookup for delegate count badges, preventing nested $O(M \times N)$ scans during UI rendering.
12. **Auto-Detected Codebase Context Chip (`locationPill`)** (Conditional: `detectedContext && attachLocation`):
    - Positioned above actions and divider.
    - Displays repository icon (`󰊤`) or directory icon (`󰉋`) + repository identifier / subpath + clickable dismiss `󰅖` icon + `(auto-detected)` caption.
    - In normal mode, navigated via <kbd>j</kbd>/<kbd>Down</kbd> after tags/profiles (or <kbd>k</kbd>/<kbd>Up</kbd> backward from actions). Pressing <kbd>x</kbd>, <kbd>Del</kbd>, <kbd>Backspace</kbd>, or <kbd>Enter</kbd> removes location and advances to actions.
    - **Edit Mode Context Synchronization**: When opening an existing task in edit mode, `locationPill` initializes from `targetTask.location` (or falls back to `targetTask.repo`). Removing the context pill sets `attachLocation = false`, which clears both `location` and `repo` upon submission so panel badges and expanded context rows cleanly disappear without retaining stale context. If the task title is modified to include a new `#owner/repo`, both `task.repo` and `task.location.repo` synchronize simultaneously.
13. **Separator**: Bottom dividing line (`PanelSeparator`).
14. **Footer Actions Item**:
    - Left: Hint shortcuts (`󰌑 Enter • Tab/Vim Nav • Esc Dismiss • Ctrl+⌫ Discard`) anchored to action buttons with automatic right elision and a `PanelToolTip` revealed on hover when truncated (`hintHover.hovered && hintText.truncated`). When in edit mode, displays `"󰌑 Enter Save Changes • Tab/Vim Nav • Esc Cancel"`. When profiles are focused, displays `"󰍉 / Search Profile • Tab/Vim Nav • Esc Cancel"`. When tags are focused, displays `"󰆴 x/Del Tag • / Search • Tab/Vim Nav • Esc Cancel"`.
    - Right: Action buttons [Cancel] and [Add] / [Save]:
      - When in **Task Edit Mode** (`mode: "edit"`, `taskId`), header title adapts to **"Edit Task"** and the primary action button adapts to **"Save"** (`iconText: "󰆓"`), saving updates through `TodoStore.updateTodo(...)` without overwriting uncommitted new-task drafts.
      - Both buttons use `bordered: true`, 2px `Color.accent` focus border on navigation, and dynamically bind `hasCursor` and `selected` strictly to `(root.focusSection === "actions") && (root.actionIndex === ...)`.
      - When Cancel is navigated to (`actionIndex === 0`), Cancel receives 2px accent focus border, selected fill, and an animated 1.05 scale pop, while Add/Save remains at neutral unselected rest state.
      - When Add/Save is navigated to (`actionIndex === 1`), Add/Save receives 2px accent focus border, selected fill, and an animated 1.05 scale pop.
      - At neutral rest state (e.g. while typing title or notes), neither button is selected, preventing misleading highlights.
      - **Submit Button Disabled State**: When the task title is missing (`canSubmit === false`), the primary button is visibly disabled (`enabled: false`, `opacity: 0.4`), preventing accidental submission. Clicking or pressing <kbd>Enter</kbd> on a disabled button blocks action, sets `showTitleError: true`, and refocuses `taskInput`.

#### Navigation State Flow (`focusSection`)
```
[title] ──Tab/Down──► [options] ──Tab/Down──► [(notes)] ──Tab/Down──► [(reminders)] ──Tab/Down──► [profiles] ──Tab/Down──► [(tags)] ──Tab/Down──► [(location)] ──Tab/Down──► [actions]
   ▲                                                                                                                                                                          │
   └──────────────────────────────────────────────────────────Tab/Down (Loops around)─────────────────────────────────────────────────────────────────────────────────────────┘
```

---

### B. Main Panel (`PanelContent.qml` & `Panel.qml`)

Attached dropdown panel (`WlrLayer.Top`) launched from bar widget click, desktop shortcut (`SUPER + SHIFT + ALT + T` / dynamic detection), or `omarchy-shell tablerase.ardoise toggle`.

#### Visual Hierarchy (Top to Bottom)
1. **Header Item**:
   - Left: Ardoise Task-Slate Mark (`ui/ArdoiseIcon.qml` at `Style.font.subtitle`, ladder rung) + Title ("Ardoise") + Pending Task Count badge.
     - Brand mark and title form an interactive group: hovering smoothly transitions both to `Color.accent` with a pointer cursor and a `PanelToolTip` linking to the GitHub repository (`https://github.com/Tablerase/omarchy-ardoise`). Clicking it opens the GitHub repository in the user's default browser. The hover accent is applied via the component's `colorOverride`, which suppresses the ladder role for that frame only.
   - Right: Grouped overlay & tool triggers (`headerRightActions`): In-Panel Search (`󰍉`, `/ or Ctrl+F`) + Archive browser (`󰋚`, `d`) + Git Snapshots & Undo (`󰊢`, `u`) + Shortcuts Help Toggle (`󰞋` / `?`, with subtle accent notification dot `helpReleaseDot` when unread release highlights are available) + Dual Desktop Shortcuts copy pill (`󰌌`, tracking Panel Toggle and Quick Add). Clicking the shortcuts pill copies the appropriate Hyprland keybinding snippets (formatted with real newlines via `printf '%b\n'`, pasteable as-is) to the clipboard (`wl-copy`), triggers a system notification, and opens the configuration file (`bindings.lua` or `bindings.conf`) in the default editor.
2. **Release Highlights Banner (`releaseBanner`, conditional on `hasNewRelease && !dismissedReleaseBanner`)**:
   - Slim, non-intrusive notification banner rendered directly beneath the header and above profile filter pills.
   - Displays release badge `󰞋`, version highlights text (`v1.0.0 highlights available`), an interactive `[View]` button (opens the Help modal), and a `[✕]` dismiss button.
   - Activating `[View]` or clicking dismiss acknowledges the release in the store (`markReleaseSeen`), ensuring banners never nag repeatedly across sessions.
3. **Top Filter Pills Row (`visibleProfiles`)**:
   - "All" pill + active/pending profile pills sorted by pending count and recency, with counts served from a single-pass `profilePendingCounts` map (`TodoStore.getPendingCountsByProfile`).
   - `syncVisibleProfiles()` stabilizes `visibleProfiles` by comparing elements before reassigning so switching `currentFilter` between already-visible tabs never destroys or recreates profile tab pills.
   - Auto-scrollable flickable with clean single-hue alpha edge fade gradients (`Qt.rgba(r, g, b, 0)`).
   - "+" button to quickly create a new profile inline.
4. **Quick Input Row**:
   - `newTodoField`: Task title entry with high-contrast 2px `Color.accent` focus ring and soft accent tint wrapped in `BorderSurface`.
   - Visual focus outline displayed when focused in normal navigation mode (`focusSection === "input"`).
   - **Universal Escape**: Pressing <kbd>Escape</kbd> while typing blurs the text field into normal motion mode on the `"input"` section without closing the panel or discarding text. In normal mode, pressing <kbd>j</kbd>/<kbd>Down</kbd> moves into `tasks`, <kbd>k</kbd>/<kbd>Up</kbd> moves into `profiles`, and pressing <kbd>Enter</kbd>, <kbd>Space</kbd>, or typing any printable character re-enters edit mode.
   - Profile badge showing currently active filter tag.
   - Add button.
5. **In-Panel Search Tool (`searchRow`, `/` and `Ctrl+F`)**:
   - Sleek expandable search bar positioned below the new task input row and above the task list.
   - **Activation**:
     - Pressing <kbd>/</kbd> in normal list/motion mode.
     - Pressing <kbd>Ctrl+F</kbd> globally across the panel (from tasks, input, or key catcher).
     - Clicking the search button `󰍉` in header right actions.
   - **Live Query Scope**:
     - Filters `filteredTodos` in real time as the user types without lag.
     - Matches:
       1. Task titles (`task.title`).
       2. Task notes and descriptions (`task.description`).
       3. Repository names (`task.repo` or `task.location.repo`).
       4. Subsystem tags (`task.tags`).
       5. Hashtag queries (`#profile`): searches across all profiles regardless of active profile filter. Pressing <kbd>Enter</kbd> while on a `#profile` query sets `currentFilter` to that profile and dismisses search.
   - **Two-Stage Escape**:
     - Non-empty query: Pressing <kbd>Escape</kbd> clears `searchField.text = ""` and `searchQuery = ""`, preserving the search bar in normal mode.
     - Empty query: Pressing <kbd>Escape</kbd> collapses the search bar and returns focus to the task list in normal motion mode.
   - **Quick Motion Dropdown**:
     - Pressing <kbd>Down</kbd>, <kbd>Enter</kbd>, or <kbd>Tab</kbd> drops focus cleanly onto the first filtered task in the list (`focusSection = "tasks"`, `cursorIndex = 0`).
   - **Empty State**:
     - When no tasks match an active search query (`searchActive && searchQuery.trim().length > 0`), displays text-only feedback:
       `󰍉 No tasks matching "<query>"` with a hint `Press Esc to clear search` (no companion animation).
     - When a profile tab or `All` has no tasks (`isEmptyTabState`) and the panel is open with no modal active (`showEmptyBuddy`), `emptyBuddyLoader` lazy-loads `ui/EmptyStateBuddy.qml` anchored directly on the trailing edge of `emptyStateText` (`dockY` aligned to `emptyStateText.y + emptyStateText.topPadding`, clamped to `taskViewport` bounds and mirrored under `LayoutMirroring.enabled`). Typing into `newTodoField` sets `userTyping: true` so the buddy's lightbulb (`󰛨`) illuminates and it types along on its laptop. `Panel.qml` binds `panelOpen: root.opened` so closing the panel unloads the companion completely without changing `PanelContent.implicitHeight`.
6. **Task List View (`taskListView`)**:
   - Vertically flickable column of tasks (`itemRow`).
   - Auto-scroll viewport alignment (`ensureTaskVisible`): normal cursor motion keeps the focused task within bounds; expanding a task drawer automatically aligns the expanded task to the top of the list viewport (`alignTop: true`) so the entire drawer (notes, reminders, and profile pills) remains fully visible.
     - **Too-tall focused item**: an expanded drawer can be taller than the list viewport. Motion onto such an item (`j`/`k` and the other `ensureTaskVisible(..., false)` call sites) keeps its **top** in view instead of the generic bottom-align, because bottom-aligning a too-tall row pushes its top (and the wrapped title's first line) above the viewport where the Flickable's `clip` cuts it off. The drawer is allowed to overflow the bottom edge; the title always stays readable. Regression-guarded by the local-only "Quickshell Drawer Fit" test in `tests/qml-windowed.test.mts` (expand → move up → move back down).
   - Individual task row:
     - **OmaTasks-Inspired Item Layout**:
       - Sizing is deterministic, content-driven, and dynamically compact:
         `implicitHeight: isExpanded ? (expandedContent.implicitHeight + Style.space(16)) : (Style.space(34) + (hasNotes ? Style.space(18) : 0) + (hasBadges ? Style.space(22) : 0))`
        - **Line 1 (Title Row)**: Circular checkmark button (`checkBtn`) + Full-Width Title + Inline Profile badge (`profInlineLabel`, shown in "all" view when the task has no chips) + Action buttons on the right (Expand chevron `󰅀`/`󰅃`, Edit title `󰏫`, and Hold-to-Delete `󰅙` via standard `PanelActionButton`). Task deletion requires holding for 800ms (<kbd>Hold x</kbd> or pointer press), charging a 2px glowing red laser line (`deleteLaserBar`, `Color.urgent`) along the card's bottom edge, applying a subtle warning card tint (`deleteTintOverlay`), and initiating a horizontal micro-shake at >60% charge, canceling cleanly with smooth 180ms drain if released early.
        - **Expanded Drawer Title Reveal (`titleRowItem`)**:
          - Collapsed rows render `titleLabel` through `Ui.MarqueeText` on one line (`wrapMode: Text.NoWrap`, `elide: Text.ElideRight`, `verticalAlignment: Text.AlignVCenter`) so the list stays scannable; mouse hover reveals full text via `PanelToolTip`, sustained keyboard focus (`keyboardNavActive && itemRow.isHeaderFocused`) smoothly pans cropped titles left after a 650ms dwell with opaque-composited `focusedRowColor` edge fades, and `r`/`F2` opens the inline title editor.
          - Expanded rows switch the title to `wrapMode: Text.Wrap` + `elide: Text.ElideNone` + `verticalAlignment: Text.AlignTop`, stopping any active marquee immediately so a long title is revealed in full across the drawer's width instead of being truncated. The row grows through the existing content-driven height chain (`titleLabel.implicitHeight` → `titleRowItem` → `itemHeaderCol` → `expandedContent` → `itemRow.implicitHeight`).
          - `titleRowItem.titleWraps` (`titleLabel.lineCount > 1`) drives first-line alignment: the checkbox, action buttons, inline profile badge, and title editor all carry `anchors.verticalCenterOffset: titleRowItem.firstLineCenterOffset`, so they stay pinned to the **first** line of the wrapped title instead of floating to the paragraph's vertical center. `firstLineHeight` is derived from measured geometry (`titleLabel.height / titleLabel.lineCount`), never from font metrics.
          - The hover tooltip is suppressed while expanded (`!itemRow.isExpanded && ... && titleLabel.truncated`) because the full title is already on screen.
          - The animated strikethrough (`strikeLine`) is suppressed while the title wraps: a single rule cannot strike a paragraph, so a completed multi-line title relies on the dimmed text, the filled `TaskCheck`, and the row completion tint.

       - **Line 2 (Note Preview Line)**: Rendered when collapsed and task has notes (`hasNotes === true`):
         - Single-line elided text preview (`Text.ElideRight`, italic, `Color.textMuted`), indented cleanly below the title.
         - Hover tooltip displaying the full multiline note text.
       - **Line 3 (Metadata & Chips Row)**: Sub-line rendered when chips exist (`hasBadges === hasChips === true`, i.e., has repo, tags, or reminder):
         - Bounded strictly between the checkbox margin and the right edge (with docked profile indicator when viewing "all"), with `Style.space(20)` height ensuring chip borders and pills are never cropped vertically.
         - Profile badge (`profLabel`): Docked cleanly to the right when viewing "all" (`#profile`, elided). If the task has no other chips, the profile label moves inline to Line 1 instead, eliminating the empty 3rd row.
         - Sub-line chips (`chipsRow`): Indented under title text with clear semantic differentiation between temporal deadlines and spatial codebase context:
           - **Time / Due Ticket (`variant: "time"`)**: Squircle ticket badge (`radius: Style.space(4)`) with bold proportional digits, dynamic urgency coloring (amber with `󱫌` when overdue, vibrant accent with `󰥔` when due today, subtle neutral-accent when scheduled in the future). Clicking directly expands the task drawer into the reminder presets row without toggling task completion.
           - **Repo / Location Code Capsule (`variant: "location"`)**: Rounded pill capsule (`radius: implicitHeight / 2`) with `monospace` typography, accent git icon (`󰊤`), and developer code surface (`Color.menu.selectedBackground`). Clicking directly launches the codebase in the configured editor via `openCodebase()` when a local path is detected. In addition, pressing <kbd>o</kbd> on any focused task in the list (matching the contextual menu <kbd>K</kbd> → <kbd>o</kbd> and expanded codebase sub-section) immediately launches the codebase.
           - **Tag Pills (`variant: "tag"`)**: Subtle pill capsule (`radius: implicitHeight / 2`) in muted neutral tone (`#tag`).
       - When an item has no notes or chips: Single-line layout (`Style.space(34)`), with title, checkbox, inline profile (in "all" view), and action buttons mathematically and visually centered with comfortable vertical padding.
       - Collapsed row content is vertically centered across 1-line, 2-line, and 3-line items via explicit height propagation on `expandedContent` and `itemHeaderCol`.
       - **Row Separators**: A light section separator (`PanelSeparator`, 1px, `strength: 0.08`) is rendered between adjacent item rows in the list to enhance readability.
     - **Repo Name Display Formatting**:
       - In item badges, repository strings strip any owner/organization prefix (e.g. `Tablerase/omarchy-ardoise` displays cleanly as `omarchy-ardoise`) to save space and reduce cognitive clutter, while strictly preserving the full remote repository and local path in data and hover tooltips.
       - Target codebase context chip remains strictly located within the expanded drawer to avoid crowding the collapsed task list.
   - **Item Ordering Algorithm & Satisfying Task Completion Flow**:
     - **Micro-Animation & Dwell Time (Satisfying Completion)**:
       - Toggling an active task via <kbd>Space</kbd> or clicking the checkbox icon (`Ui.TaskCheck`) triggers an immediate, rewarding micro-interaction:
         - Checkbox (`Ui.TaskCheck`): Plays a bouncy pop scale animation (`1.0 -> 1.25 -> 1.0` with `Easing.OutBack`), checkmark spring scales in from `0.2` to `1.0`, and background/border smoothly transition to accent colors.
         - Animated Strikethrough (`strikeLine`): Rather than abruptly flashing on, a custom strikethrough line sweeps smoothly from **left to right** across the task title text (`0 -> Math.min(contentWidth, width)` in 260ms with `Easing.OutCubic`). Undoing within the grace period smoothly retracts the line from right to left. Suppressed while the title wraps across several lines in the expanded drawer (see **Expanded Drawer Title Reveal**), where dimming plus the filled checkbox carry completion instead.
         - Task Title & Background: Title dims to `0.55` opacity with an animated transition, and row background gains a subtle accent completion tint (`alpha(Color.accent, 0.08)`).
         - **Grace Period & Downward Slide Transition**:
           - 0ms–350ms: The item stays stationary in its active list position (`pendingCompletionIds`), giving immediate confirmation without disorienting movement.
           - 350ms–600ms: The task begins smoothly **sliding down** (`y` translates +24px) while gently fading, and its container height collapses to 0 over 250ms, allowing active tasks below to glide smoothly upward into its place.
           - 600ms: `flushPendingCompletions()` commits `done: true` to the store. The task arrives in the dedicated completed fold, sliding in from above (`-16px -> 0px` with `Easing.OutBack`) with a subtle settling bounce.
       - **Instant In-Place Undo**: Pressing <kbd>Space</kbd> or clicking the checkbox again during the initial dwell window instantly reverts the task to active state without moving or reordering.
       - **Commit & Flush**: When the 600ms timer fires (or immediately when switching filter tags, closing the panel, or archiving completed tasks), `flushPendingCompletions()` commits `done: true` to the store.
     - **Dedicated Completed Fold (`── 󰅃 Completed (N) ──`)**:
       - Completed tasks reside at the bottom of the list under a dedicated fold divider with a centered interactive pill: `── 󰅃 Completed (N) ──`.
       - Clicking the fold pill toggles `completedFoldOpen` (chevron flips between `󰅃` and `󰅀`).
       - When collapsed (`completedFoldOpen === false`), completed task rows smoothly collapse to zero height, leaving only the fold header visible. Keyboard navigation (<kbd>j</kbd>/<kbd>k</kbd>/<kbd>G</kbd>) automatically respects fold collapse, skipping hidden completed tasks and transitioning directly into the footer bar.
     - **Item Partitioning**:
       1. **Due / Reminder Tasks (Top Tier)**: Incomplete tasks with scheduled reminders or due dates, sorted chronologically ascending (earliest due and most overdue appear at the very top).
       2. **Active Incomplete Tasks (Middle Tier)**: Incomplete tasks without reminders, sorted by recency descending (newest tasks appear first).
       3. **Completed Tasks (Bottom Tier / Fold)**: Completed tasks sink into the completed fold, sorted by "last completed" descending (most recently completed tasks appear at the top of the completed section).
   - **Expanded Task Drawer (`itemRow.isExpanded`)**:
     - Strictly explicit expansion via keyboard (<kbd>Enter</kbd>), clicking the expand chevron button (`󰅀`), or clicking the time/due chip (`remBadge`) to open reminders. The legacy hover-to-expand timer mechanic has been removed entirely, ensuring that moving the mouse across tasks, reading chip tooltips, or resting the cursor never causes unexpected drawer expansion, layout shifts, or accordion bouncing.
     - Explicit keyboard expansion (<kbd>Enter</kbd>) keeps drawer open until explicitly toggled or closed, auto-aligning item to the top of the viewport.
     - **Expanded Drawer Viewport Height (`Style.space(420)`)**: The task list viewport cap (`todoListFlickable.implicitHeight`) dynamically accommodates up to `Style.space(420)` (`Math.min(Style.space(420), todoListCol.implicitHeight)`). This ensures full-featured expanded drawers (containing notes, reminders, profile reassignment, target paths, codebase buttons, and wrapping tag chips, ~240–290px tall) fit completely within the panel alongside neighboring tasks without vertical clipping, while keeping short lists compact.
     - **Synchronized Row Expansion & Fluid Motion**: Expanding/collapsing a task drawer (`itemRowHeightAnim`, 200ms `OutCubic`) strictly clips the row (`clip: true`) and fades in drawer details (`expandedDetailsCol`, 180ms `OutCubic`). The outer delegate wrapper height updates in the exact same frame (bypassing secondary filters during expand/collapse), ensuring tasks below translate down synchronously in lockstep without visual overlap or delay.
     - Separator.
     - **Pooled Delegates, Lazy Drawers & In-Place List Synchronization (`syncFilteredTodos`)**:
       - **Delegate Slot Pooling (`taskSlotCount` & `tagSlotCount`)**: `todoListRepeater` mounts a reusable slot pool (`model: root.taskSlotCount`, backed by a unique non-colliding `_emptyTask` sentinel with `id: "__ardoise_empty__"`) and each row pools its collapsed tag chip slots (`tagSlotCount`). Switching profile tabs (`All` ↔ `#project` ↔ `#personal`) or typing in live search updates existing slots in-place with zero delegate destruction or creation, while temporarily setting `_suppressRowTransitions = true` so row heights, `TaskCheck` (`animateTransitions: false`), and strikethrough bars snap cleanly in 0ms without spurious animations. `onCurrentFilterChanged` commits pending notes and completions before running a single `syncFilteredTodos(true)` pass, avoiding redundant multi-pass syncs.
       - **Lazy Drawer, Editor & Tooltip Loading**: Each task row's expanded drawer (`expandedDetailsLoader` wrapping `expandedDetailsCol`), inline title editor (`titleEditorLoader` wrapping `titleEditor`), and drawer search popups (`profSearchBoxLoader`, `tagSearchBoxLoader`) mount strictly on demand via `Loader`, keeping collapsed rows lightweight. `ui/Chip.qml` similarly lazy-loads `PanelToolTip` on hover (`chipTooltipLoader`) and `removeBtnLoader` only when `removable: true`, `ui/TagProfileSearchBox.qml` returns `[]` while hidden and uses O(1) cached `getTagCounts`/`getPendingCountsByProfile`, and `TodoStore.getReadableSecondary` memoizes WCAG contrast results per theme palette tuple.
       - **In-Place Metadata Updates**: When saving notes, reminders, or profiles on an expanded task without changing list structure (item count, IDs, and completion states), metadata is synced in-place on existing model objects and delegates (`updateModelData` with `_filteredEpoch` tracking) without resetting slot bindings or unloading the expanded drawer. Saving task notes explicitly preserves the task's existing `updatedAt` timestamp to prevent active tasks from jumping order within Tier 2, and `onFilteredTodosChanged` synchronizes `cursorIndex` to `expandedTaskId`. This preserves the delegate's active lifecycle, prevents jarring drawer collapse/re-expansion visual glitches, and ensures keyboard focus cleanly returns to `PanelKeyCatcher` without losing navigation motions.
     - `TaskNotesArea` multi-line notes editor (directly placed within the column without misaligned outer wrappers, using `isNavFocused` to draw the control's native focus border when active in sub-section navigation).
     - **Drawer & QuickAdd Row Label Alignment Invariant (`Style.space(66)`)**: Row header labels (`dueDateLabelRow`, `reminderLabelRow`, and `profLabelRow` in the drawer; `qaDueDateLabelRow`, `qaReminderLabelRow`, and `quickAddProfileLabelRow` in QuickAdd) share a standardized fixed width (`width: Style.space(66)`). This guarantees that preset pills, custom triggers, search buttons, and chip carousels all align at the exact same horizontal position across rows, eliminating optical stagger.
     - **Compact Due Date Presets Row (`dueDateContainer`)**: Single-line horizontal scrollable row (`Style.space(22)`) with auto-scroll (`ensureVisible`), displaying `󰃭 Due:` header and `Ui.ReminderPills` preconfigured with `iconText: "󰃭"`, preset date pills (`Today`, `Tomorrow`, `In 3 Days`, `Next Week`, `Next Month`), `󰃭 Custom...` date picker modal trigger, and `󰅖 Clear` if set.
     - **Compact Reminder Presets Row (`reminderContainer`)**: Single-line horizontal scrollable row (`Style.space(22)`) with auto-scroll (`ensureVisible`) matching profile selector ergonomics, keeping the active reminder preset pill smoothly centered in view on <kbd>h</kbd> / <kbd>l</kbd> keypress and eliminating horizontal layout overflow past the panel card borders. Displays `󰥔 Remind:` / `󰥔 Reminders:` header and `Ui.ReminderPills` preconfigured with `iconText: "󰥔"`. Renders active multiple reminders as individual removable chips with inline `󰅖` delete buttons, preset pills (`+30m`, `+1h`, `Tomorrow 9am`, `Tomorrow 6pm`), `󰥔 Custom...` reminder picker trigger, and `󰅖 Clear All`.
     - **Compact Profile Reassignment Row (`profReassignContainer`)**: Single-line horizontal scrollable row (`Style.space(22)`) featuring a prominent search icon chip (`profSearchChip` `󰍉`) at index `-1` separated by a subtle vertical divider (`profDivider`), followed by the scrollable list of profile chips (`profReassignFlickable`). Auto-scroll (`ensureVisible`) keeps the currently navigated profile pill smoothly centered in view on <kbd>h</kbd> / <kbd>l</kbd> keypress. Activating index `-1` (<kbd>Enter</kbd> / <kbd>Space</kbd> / <kbd>/</kbd>) opens the inline `Ui.TagProfileSearchBox` in profile mode for fast autocomplete and search.
     - **Location & Codebase Context Row (`locRow`)**:
       - Displays `󰉋 Target:` with repository identifier (`󰊤 repo/subpath`) or directory path (`󰉋 localPath`), paired with a right-aligned **[Codebase]** action button (`openLocBtn`) that launches `omarchy-launch-editor` directly in the target repository directory.
       - **Dynamic Context Synchronization & Visibility**: Visible when `Boolean(itemRow.modelData.location || itemRow.modelData.repo)`. When context is removed or modified via Quick Add edit modal or `TodoStore.updateTodo`, `syncFilteredTodos` updates delegate properties in-place, instantly hiding `locRow` and repo chips on the collapsed item header, and gracefully falling back focus to `"header"` if `"codebase"` was currently focused.
     - **Tags Context Row (`tagsContainer`)**:
       - Always visible in expanded drawer. Displays `󰓹 Tags:` followed by an add/search icon chip (`tagSearchChip` `󰍉`, explicit dimensions) at index `-1` separated by a subtle vertical divider in a dedicated non-anchored item wrapper (`tagDividerWrapper`), followed by assigned tag chips rendered with `Ui.Chip` (`width: implicitWidth`, `removable: true`). Activating index `-1` (<kbd>Enter</kbd> / <kbd>Space</kbd> / <kbd>/</kbd>) opens `Ui.TagProfileSearchBox` in tag mode for searching existing tags or adding new tags. Activating or pressing <kbd>x</kbd> / <kbd>Delete</kbd> on an existing tag chip removes it.
   - **Expanded Sub-Section Keyboard State Machine (`expandedSubSection`)**:
     - When a task is expanded, focus is hierarchical:
       1. `"header"` (default): Item row header is focused. <kbd>Enter</kbd> collapses the drawer; <kbd>Space</kbd> toggles `done`.
       2. `"notes"`: Notes editor area is focused. Pressing <kbd>i</kbd>, <kbd>Enter</kbd>, or typing any printable character enters insert mode and appends into the notes field; <kbd>Escape</kbd> or <kbd>Enter</kbd> commits text, cleanly releases `activeFocus`, unblocks the panel's keyboard dispatcher (`PanelKeyCatcher.blocked = false`), stops hover fold timers, sets `expandedViaKeyboard = true`, and returns to normal motion mode on the `"notes"` sub-section without losing draft text. Clicking directly into the notes field focuses the editor without toggling task status. Subsequent navigation motions (<kbd>j</kbd>/<kbd>k</kbd>/<kbd>Tab</kbd>) immediately resume normal drawer navigation.
       3. `"dueDate"`: Due date presets row is focused. Lateral motion (<kbd>h</kbd> / <kbd>l</kbd>) cycles presets (`Today`, `Tomorrow`, `In 3 Days`, `Next Week`, `󰃭 Custom...`, and `󰅖 Clear` if set); <kbd>Space</kbd> / <kbd>Enter</kbd> applies the selected preset or opens the custom date picker modal; <kbd>x</kbd> / <kbd>Delete</kbd> clears the due date.
       4. `"reminders"`: Reminder presets row is focused. Lateral motion (<kbd>h</kbd> / <kbd>l</kbd>) cycles presets (`+30m`, `+1h`, `Tomorrow 9am`, `Tomorrow 6pm`, `󰃭 Custom...`, and `󰅖 Clear` if set); <kbd>Space</kbd> / <kbd>Enter</kbd> applies the preset.
       5. `"profiles"`: Profile reassignment row is focused. Lateral motion (<kbd>h</kbd> / <kbd>l</kbd>) navigates between the search chip (index `-1`) and profile presets (`0..N-1`); <kbd>Space</kbd> / <kbd>Enter</kbd> reassigns task profile or opens the profile search box; pressing <kbd>/</kbd> opens the profile search box.
       6. `"codebase"` (conditional on location): Codebase launch button is focused. <kbd>Enter</kbd> / <kbd>Space</kbd> opens editor. If location context is removed while the drawer is expanded, `syncFilteredTodos` automatically drops `"codebase"` and resets `expandedSubSection` to `"header"`.
       7. `"tags"`: Tags row is focused. Lateral motion (<kbd>h</kbd> / <kbd>l</kbd>) navigates between the add/search chip (index `-1`) and existing tag chips (`0..N-1`); <kbd>Space</kbd> / <kbd>Enter</kbd> opens tag search (on chip `-1`) or removes the tag (on tag chips); <kbd>x</kbd> / <kbd>Delete</kbd> removes the focused tag; pressing <kbd>/</kbd> opens the tag search box.
     - Navigating with <kbd>Tab</kbd> / <kbd>j</kbd> / <kbd>↓</kbd> steps sequentially through sub-sections, then continues to the next task in the list.
     - **Inline Title Editor (`titleEditor`)**:
       - Initiated by pressing <kbd>r</kbd> or <kbd>F2</kbd> while focused on a task (or the `"header"` sub-section of an expanded task), double-clicking the title text (`titleClickArea`), or clicking the dedicated edit button (`rowEditBtn` `󰏫`) in `rowActions`.
       - Text field replaces static `titleLabel` in-place, styled with 1.5px accent `BorderSurface`, auto-focused, and text pre-selected.
       - While editing, `activeFocusBlocked` sets `PanelKeyCatcher.blocked = true` to allow freeform text entry without triggering vim motion keys.
       - Committing (<kbd>Enter</kbd> or blur) trims input and saves via `updateTodo`. If hashtags are embedded (e.g. `#work Title` or `#repo/tag Title`), `parseTaskInput` updates the profile, repository, and tags simultaneously. Empty titles are rejected, preserving the existing title.
       - Two-Stage Escape: pressing <kbd>Escape</kbd> while editing cancels editing, restores the original title, clears `editingTaskId`, unblocks `PanelKeyCatcher`, and returns focus to the task row in normal motion mode without closing the drawer or dismissing the panel.
     - Two-stage escape: <kbd>Escape</kbd> in any expanded sub-section returns focus to `"header"`; <kbd>Escape</kbd> on `"header"` collapses the drawer; <kbd>Escape</kbd> on a collapsed task dismisses the panel.
7. **Footer Bar (`footerContainer`, consistent across all profile tabs)**:
   - Framed by a `PanelSeparator` with fixed, non-jittering button geometry across every profile filter tab (`footerButtonIndex` `0..1`; no width-snapping icon-only toggle).
   - Left (`footerButtonIndex === 0`): `[󰃢 Clear]` (`clearBtn`, `Ui.HoldActionButton`) with constant `"Clear"` label (tooltip communicates `#<profile>` scope). Disabled and muted (`opacity: 0.45`) when `completedCount === 0`; when enabled, holding <kbd>Hold c</kbd> or pointer press for 800ms charges a 3px `Color.accent` laser line along the bottom of the button and across all targeted completed task cards with subtle surface tint to archive and clear completed tasks in the current profile.
   - Center (`footerCenterSlot`): Displays either an instant 0ms in-panel feedback pill (`footerFeedbackPill`, e.g. `󰅍 Copied for LLM`, `󰅍 Title copied`, `󰅍 Notes copied`, `󰃢 Cleared N done`, paired with a 320ms `copyFlashOverlay` pulse on the copied task row) or a subtle elided shortcut hint (`K options • y copy • ? help`, with `PanelToolTip` when truncated).
   - Right (`footerButtonIndex === 1`): `[󰐕 Quick Add]` (`quickAddBtn`, <kbd>A</kbd> / detected shortcut). Per-task editing remains accessible via <kbd>e</kbd> (Quick Add Edit modal), <kbd>r</kbd>/<kbd>F2</kbd> (inline title edit), row click (drawer), row `󰏫`, and context menu (<kbd>K</kbd> / right-click), while Archive (<kbd>d</kbd>) lives beside Git (<kbd>u</kbd>) in the header.
8. **Searchable Help Overlay Modal (`showKeyHelp`)**:
   - Fuzzy filter text field (`keySearchField`) wrapped in `BorderSurface`.
   - **Universal Input Handling**:
     - Follows project-wide input convention: padded, custom font/color styling, and active navigation focus border (`isNavFocused`).
     - **Two-Stage Escape**:
       - When `keySearchField.text` is empty: pressing <kbd>Escape</kbd> (or <kbd>Backspace</kbd>) dismisses the modal and restores focus to the panel.
       - When `keySearchField.text` has content: pressing <kbd>Escape</kbd> blurs the field into normal motion navigation mode on `"search"` with active `BorderSurface` focus outline, preserving draft search queries.
       - In normal motion mode: pressing <kbd>Escape</kbd> dismisses; pressing <kbd>Enter</kbd>, <kbd>Space</kbd>, <kbd>i</kbd>, <kbd>a</kbd>, or typing any character re-enters text edit mode; pressing <kbd>j</kbd>/<kbd>Down</kbd>/<kbd>Tab</kbd> moves into the shortcuts list (`helpFlickable`); pressing <kbd>k</kbd>/<kbd>Up</kbd>/<kbd>Shift+Tab</kbd> moves to `closeHelpBtn`.
     - When navigating the shortcuts list: pressing <kbd>k</kbd> or <kbd>Up</kbd> at the top item moves back up to the search field in motion mode without swallowing keystrokes; typing any character redirects into search.
   - **Release Highlights Card (`whatsNewCard`)**:
     - Pinned to the top of the shortcuts list (`helpListCol`) when the search query is empty.
     - Displays version title (`What's New in v1.0`), summary, and key feature highlights directly from `TodoStore.RELEASE_HIGHLIGHTS`.
     - Automatically hides as soon as a search query is entered to avoid pushing search results down.
   - Keyboard shortcut directory grouped by category (Global, Navigation, Task Actions, Input & Create, Modals). Lists <kbd>/</kbd> / <kbd>Ctrl+F</kbd> for searching tasks, notes & profiles and <kbd>i</kbd> / <kbd>a</kbd> for focusing the new task input field, and dynamically lists the active desktop keybinding (`root.detectedShortcut`).

#### Navigation State Flow (`focusSection`)
```
[profiles] ◄──Up/Down──► [input] ◄──Up/Down──► [tasks (header ◄──► notes ◄──► rem ◄──► prof ◄──► code ◄──► tags)] ◄──Up/Down──► [footer]
```
- At task index `0`, pressing <kbd>Up</kbd> or <kbd>k</kbd> transitions focus directly into `input`.
- In `input`, pressing <kbd>Down</kbd> or <kbd>Tab</kbd> moves into `tasks`.
- In `input`, pressing <kbd>Escape</kbd> releases focus and returns to `tasks`.

---

### C. Bar Widget (`BarWidget.qml`)

Quickshell taskbar widget placed in the status bar.
- **Icon, Color & Badge (one signal)**: The whole readout (glyph, color, and count) is a single `TodoStore.getArdoiseIconState()` resolution. The mark renders at `Style.bar.iconFont` and the badge count takes the *same* rung subset and the *same* color role as the glyph, so the number always answers "how many tasks are in the state this icon depicts". The badge is hidden when the rung count is 0 and on vertical bars. See §5 *Task-Slate Icon Ladder* for the rung table and the invariants.
  - Total pending is deliberately **not** what the badge shows; it remains available in the tooltip and via the `count` IPC command.
- **Interactions**:
  - Left click: Toggles main panel (`tablerase.ardoise toggle`).
  - Right click: Opens the Quick Add modal. The bar widget closes the panel and then calls `bar.shell.summon(moduleName, "{}")` to mount the plugin's `overlay` entry point. There is **no `quickadd` IPC function**: the scripted route is the shell-level `omarchy-shell shell summon tablerase.ardoise '{}'`, not a plugin command. (An earlier revision of this document advertised a `quickadd` plugin command that resolves to `Function not found.`; the IPC contract test now guards against re-introducing it.)
  - Scroll: Cycles active profile filter.
- **Shell IPC Contract (`IpcHandler: tablerase.ardoise`)**:
  - `omarchy-shell tablerase.ardoise list`: Returns full JSON array of active tasks.
  - `omarchy-shell tablerase.ardoise get "<id>"`: Returns single task JSON matching ID from active tasks, completed archive, Trash (`deleted`), or cached Git-history deleted tasks, or `not_found`.
  - `omarchy-shell tablerase.ardoise count`: Returns **total** pending task count string. Deliberately *not* rung-scoped: it is a data/scripting contract, whereas the bar badge is a display signal. Do not "fix" this to match the badge; `list` already exposes the full breakdown if a script needs urgency detail.
  - `omarchy-shell tablerase.ardoise add "<title> [#profile]"`: Adds task with optional `#profile`.
  - `omarchy-shell tablerase.ardoise addDetailed "<title>" "<notes>" "<reminder>" "[dueDate]"`: Adds task with explicit notes/description, optional reminder (e.g. preset `+30m`, `+1h`, `tomorrow 9am` or ISO string; pass `""` if none), and optional due date (e.g. preset `today`, `tomorrow`, `in 3 days`, `next week` or ISO string).
  - `omarchy-shell tablerase.ardoise setDueDate "<id>" "<date>"`: Sets or updates task due date (preset or ISO date).
  - `omarchy-shell tablerase.ardoise clearDueDate "<id>"`: Clears task due date.
  - `omarchy-shell tablerase.ardoise addReminder "<id>" "<reminderTime>"`: Adds a reminder to task (preset or ISO timestamp).
  - `omarchy-shell tablerase.ardoise removeReminder "<id>" "<reminderIdOrIndex>"`: Removes a reminder by ID or zero-based index.
  - `omarchy-shell tablerase.ardoise clearReminders "<id>"`: Clears all reminders for the task.
  - `omarchy-shell tablerase.ardoise toggleTodo "<id>"`: Toggles task completion (`done`).
  - `omarchy-shell tablerase.ardoise update "<id>" '<fieldsJson>'`: Updates task properties (e.g. dueDate, reminder, reminders, notes, profile).
  - `omarchy-shell tablerase.ardoise remove "<id>"`: Soft-deletes task by ID (moves a lossless copy with `deletedAt` to `todos-archive.json` → `deleted[]`).
  - `omarchy-shell tablerase.ardoise clear`: Archives and clears completed tasks.
  - `omarchy-shell tablerase.ardoise profiles`: Returns array of available profiles.
  - `omarchy-shell tablerase.ardoise searchProfiles "<query>"`: Returns structured JSON array of profile names matching substring query.
  - `omarchy-shell tablerase.ardoise setProfile "<profile>"`: Sets active profile filter.
  - `omarchy-shell tablerase.ardoise setProfileIcon "<profile>" "<glyph>"`: Configures a custom Nerd Font icon glyph for a profile (or removes custom override if glyph is empty).
  - `omarchy-shell tablerase.ardoise getProfileIcons`: Returns JSON object mapping profile names to custom glyphs.
  - `omarchy-shell tablerase.ardoise open` / `close` / `toggle`: Controls main panel visibility. In multi-monitor environments, `open` and `toggle` dynamically discover the `BarWidget` on the compositor-focused output via `root.bar.moduleWidgets()` and `Hyprland.focusedMonitor` to summon the panel on the active monitor, while `close` and `toggle` (when already open) target the currently open instance.
  - `omarchy-shell tablerase.ardoise archived`: Returns archived tasks JSON.
  - `omarchy-shell tablerase.ardoise archiveCount`: Returns count of archived tasks.
  - `omarchy-shell tablerase.ardoise unarchive "<id>"`: Restores one archived task to the active store (id/createdAt/notes/profile/repo preserved, removed from the archive, never duplicated). Accepted asynchronously: returns `ok` (accepted) or `busy` (another archive operation is in flight).
  - `omarchy-shell tablerase.ardoise purgeArchived "<id>"`: Permanently removes one task from the archive (irreversible except via git history). Accepted asynchronously: returns `ok` (accepted) or `busy`.
  - `omarchy-shell tablerase.ardoise deleted`: Returns JSON array of soft-deleted tasks in Trash (`todos-archive.json` → `deleted[]`).
  - `omarchy-shell tablerase.ardoise deletedCount`: Returns count of soft-deleted tasks in Trash.
  - `omarchy-shell tablerase.ardoise searchDeleted "<query>"`: Returns JSON array of deleted tasks matching multi-token AND query across local Trash and cached Git-history deleted tasks (deduplicated).
  - `omarchy-shell tablerase.ardoise restoreDeleted "<id>"`: Restores one deleted task from Trash (or cached Git history) back to the active store with notes, tags, location, dueDate, reminders, and subtasks preserved. Accepted asynchronously: returns `ok` (accepted) or `busy`.
  - `omarchy-shell tablerase.ardoise purgeDeleted "<id>"`: Permanently removes one task from Trash (`deleted[]`, irreversible except via git history). Accepted asynchronously: returns `ok` (accepted) or `busy`.
  - `omarchy-shell tablerase.ardoise gitHistory`: Returns structured JSON array of Git snapshots from `~/.config/omarchy/tablerase.ardoise/`.
  - `omarchy-shell tablerase.ardoise gitRollback "<hash>"`: Reverts `todos.json` and `todos-archive.json` to the specified commit snapshot.
  - `omarchy-shell tablerase.ardoise gitRecover "<hash>"`: Selectively recovers missing tasks from snapshot into active store.
  - `omarchy-shell tablerase.ardoise gitSync`: Silently fetches remote (`syncWithRemote(true)`), performs conflict-free 3-way store merge if diverged, and pushes to remote without triggering desktop notifications.
  - `omarchy-shell tablerase.ardoise gitSetRemote "<url>"`: Configures or removes Git remote URL.
  - `omarchy-shell tablerase.ardoise gitGetRemote`: Returns configured Git remote URL.
  - `omarchy-shell tablerase.ardoise gitSearch "<query>"`: Returns filtered JSON array of snapshots matching the query against commit messages, device names (supports `#device` / `[device]` syntax), commit hashes, and author names. Multi-token AND matching; returns all snapshots on empty query.
  - `omarchy-shell tablerase.ardoise gitSnapshotWarning`: Returns the current snapshot failure warning string if background commits or signing failed, or empty string when healthy.
  - `omarchy-shell tablerase.ardoise gitDisableSigning`: Disables `commit.gpgsign` locally on the Ardoise data directory and triggers an immediate snapshot retry.
  - `omarchy-shell tablerase.ardoise gitRefresh`: Refreshes the cached git snapshot history from disk.
  - `omarchy-shell tablerase.ardoise autoSetupGitRemote` / `gitAutoSetup`: Automatically creates a private GitHub repository via `gh` CLI, initializes origin, and pushes local task data. Accepts optional repo name argument (defaults to `ardoise-tasks`).
  - `omarchy-shell tablerase.ardoise seedTutorial`: Seeds interactive onboarding quest tasks into the active store.
  - `omarchy-shell tablerase.ardoise whatsNew`: Returns release highlights and version metadata JSON.
  - `omarchy-shell tablerase.ardoise markReleaseSeen`: Marks the current release highlights as seen in store metadata.
  - `omarchy-shell tablerase.ardoise resetReleaseHighlights`: Resets release highlights acknowledgment state (`lastSeenVersion = "0.9.0"`) so the release banner and Help notification dot re-appear.
  - `omarchy-shell tablerase.ardoise help`: Returns human-readable command reference and usage signatures for all IPC endpoints.

---

## 4. Keybinding & Interaction Matrix

| Context | Key | Action |
| :--- | :--- | :--- |
| **Global Desktop** | `SUPER + ALT + T` (or custom hyprland bind) | Summon Quick Add Modal (`{ panel = "tablerase.ardoise" }` / `omarchy-shell shell toggle tablerase.ardoise '{}'`) |
| **Global Desktop** | `SUPER + SHIFT + ALT + T` (or custom hyprland bind) | Toggle Main Panel (`omarchy-shell tablerase.ardoise toggle`) |
| **Panel** | `j` / `↓` | Move cursor down (tasks, drawer sub-sections, footer, input) |
| **Panel** | `k` / `↑` | Move cursor up (drawer sub-sections, tasks; at task 0, transitions to `input`) |
| **Panel** | `Tab` / `Shift+Tab` | Advance / reverse major sections and expanded task sub-sections |
| **Panel** | `Space` | Toggle task completion (`done`), or apply selected reminder/profile |
| **Panel** | `Enter` / `Return` | Expand / collapse task details (drawer), or enter editor on notes |
| **Panel (Drawer)** | `h` / `l` / `←` / `→` | Cycle due date presets, reminder presets, or profile reassignments |
| **Panel (Drawer)** | `i` / `Enter` | Enter notes text editor (insert mode) |
| **Panel (Drawer)** | `Escape` | Return from sub-section to task header, or collapse drawer |
| **Panel** | `r` / `F2` | Edit title of selected task in-place |
| **Panel** | `K` | Open the focused task's context menu (copy for LLM, copy title/notes, open codebase, edit, delete) |
| **Panel (Task Menu)** | `j` / `k` / `↓` / `↑` | Move the context menu selection (clamped) |
| **Panel (Task Menu)** | `Tab` / `Shift+Tab` | Cycle the context menu selection (wraps around) |
| **Panel (Task Menu)** | `g` / `G` | Jump to first / last context menu item |
| **Panel (Task Menu)** | `y` / `t` / `n` / `o` / `r` / `e` | Copy for LLM / copy title / copy notes / open codebase / edit title / edit in modal |
| **Panel (Task Menu)** | `x` (hold 800ms) | Delete the task (hold-to-confirm charge on the menu row) |
| **Panel (Task Menu)** | `Enter` / `Space` | Activate the selected item; on the delete item, hold to charge |
| **Panel (Task Menu)** | `Escape` / `q` | Dismiss the context menu |
| **Panel (Title Editor)** | `Enter` | Commit edited title (trims input; updates profile/tags if hashtag included) |
| **Panel (Title Editor)** | `Escape` | Cancel title edit, restore original title, and return to task row |
| **Panel** | `e` | Edit selected task in Quick Add modal (or open `todos.json` in editor if no task selected) |
| **Panel** | `u` | Toggle Git Snapshots & Undo modal (`ui/GitModal.qml`) |
| **Panel** | `Hold c` / `C` | Archive and clear completed tasks in current profile (hold 800ms) |
| **Panel** | `d` | Open the Archive & Trash browser (`ui/ArchiveModal.qml`) to search and restore completed or deleted tasks |
| **Archive Modal** | `1` / `2` / `h` / `l` / `Tab` | Switch between **Completed** (1) and **Deleted** (2) tabs |
| **Archive Modal** | `j` / `k` / `↓` / `↑` | Move the archived/deleted-task selection |
| **Archive Modal** | `g` / `G` | Jump to first / last item in the active tab |
| **Archive Modal** | `Enter` / `r` | Restore the selected completed or deleted task to the active list |
| **Archive Modal** | `y` | Copy the selected archived/deleted task for an LLM |
| **Archive Modal** | `e` | Open `todos-archive.json` in the editor |
| **Archive Modal** | `/` / `Ctrl+F` / magnifier button | Activate the archive & trash filter bar (auto-switches tab on `Enter` if only the other tab matches) |
| **Archive Modal** | `K` / Right-Click / `󰇙` button | Open the contextual menu (restore, copy, open file, permanent delete) |
| **Archive Modal (Menu)** | `j` / `k` / `↓` / `↑` / `Tab` / `Shift+Tab` / `g` / `G` / `Enter` / `Space` / `Esc` / `q` | Navigate the menu (clamped vim/arrows, wrapping Tab), jump ends, activate, or dismiss |
| **Archive Modal** | `x` / `Delete` (hold 800ms) | Permanently delete the selected Completed or Trash task (hold-to-confirm; immutable Git-history rows notify read-only) |
| **Archive Modal (Menu)** | `x` (hold) | Permanently delete via the menu's hold-to-confirm item |
| **Archive Modal** | `Escape` | Two-stage: close the menu/filter first, then dismiss the modal |
| **Panel** | `i`, `a`, `<slash>` | Jump focus into new task input field |
| **Panel** | `A` | Open Quick Add overlay modal |
| **Panel** | `Hold x` / `Delete` | Delete highlighted task (hold 800ms) |
| **Panel** | `y` | Copy selected task for LLM (compact markdown) |
| **Panel** | `g` | Jump to first task |
| **Panel** | `G` | Jump to last task |
| **Panel** | `?` / `Backspace` (empty search) | Toggle or dismiss searchable keyboard shortcuts modal |
| **Git Modal** | `1` / `2` | Switch between Snapshots (1) and Sync Settings (2) tabs |
| **Git Modal** | `Tab` / `Shift+Tab` | Advance / reverse major sections (`snapshots` list ⇄ `preview` tasks drawer ⇄ `actions` buttons) |
| **Git Modal (Snapshots)** | `/` / `Ctrl+F` | Activate snapshot search filter bar |
| **Git Modal (Snapshots, Search)** | `Escape` (non-empty query) | Clear search query (search bar stays open) |
| **Git Modal (Snapshots, Search)** | `Escape` (empty query) | Close search bar and restore full unfiltered list |
| **Git Modal (Snapshots, Search)** | `Enter` / `↓` | Jump focus from search bar to first filtered snapshot |
| **Git Modal (Snapshots)** | `j` / `k` / `↓` / `↑` | Navigate snapshot list (at bottom of list, `j` / `↓` transitions to `preview` tasks drawer) |
| **Git Modal (Snapshots)** | `g` / `G` | Jump to first / last snapshot |
| **Git Modal (Snapshots)** | `K` / `Space` / `Enter` / Right-Click | Open snapshot contextual menu (Rollback, Recover, Copy Hash) |
| **Git Modal (Snapshots)** | `r` | Direct shortcut to rollback tasks to selected snapshot |
| **Git Modal (Snapshots)** | `c` | Direct shortcut to recover missing/deleted tasks from selected snapshot |
| **Git Modal (Snapshots)** | `y` | Direct shortcut to copy commit hash of selected snapshot |
| **Git Modal (Preview)** | `j` / `k` / `↓` / `↑` | Navigate inspected snapshot tasks / diff list (at bottom transitions to `actions`, at top returns to `snapshots`) |
| **Git Modal (Preview)** | `g` / `G` | Jump to first / last task in snapshot preview |
| **Git Modal (Preview)** | `c` / `Enter` / `Space` | Recover focused recoverable / deleted task (or recover missing tasks from commit) |
| **Git Modal (Preview)** | `y` | Copy title of focused task to clipboard (or commit hash if no task selected) |
| **Git Modal (Preview)** | `r` | Rollback to snapshot commit |
| **Git Modal (Actions)** | `h` / `l` / `←` / `→` | Cycle between Rollback and Recover Deleted buttons |
| **Git Modal (Actions)** | `k` / `↑` | Return focus to `preview` tasks drawer (or `snapshots` list if preview empty) |
| **Git Modal (Actions)** | `Enter` / `Space` | Activate focused button |
| **Git Modal (Actions)** | `r` | Direct shortcut to rollback to selected snapshot |
| **Git Modal (Actions)** | `c` | Direct shortcut to recover from selected snapshot |
| **Git Modal (Actions)** | `y` | Direct shortcut to copy commit hash of selected snapshot |
| **Git Modal (Context Menu)**| `j` / `k` / `↓` / `↑` / `Tab` / `Shift+Tab` / `g` / `G` / `Enter` / `Space` / `Esc` / `q` | Navigate menu items (clamped vim/arrows, wrapping Tab), jump ends, activate, or dismiss |
| **Git Modal (Sync Remote)** | `Tab` / `Shift+Tab` | Cycle through controls (`remoteField` ⇄ `autoCreateRemoteBtn` ⇄ `saveRemoteBtn` ⇄ `syncNowBtn`) |
| **Git Modal (Sync Remote)** | `h` / `l` / `←` / `→` | Navigate horizontally between action buttons (Create GitHub Repo ⇄ Save Remote ⇄ Sync Now) or return to tab 0 |
| **Git Modal (Sync Remote)** | `j` / `k` / `↓` / `↑` | Move vertically between remote URL field and action buttons row |
| **Git Modal (Sync Remote)** | `i` / `a` / `<slash>` / `Enter` | Enter insert mode in remote URL input field |
| **Git Modal (Sync Remote)** | `Enter` / `Space` | Activate focused button (Create GitHub Repo / Save Remote / Sync Now) or focus input |
| **Git Modal (Sync Remote)** | `s` | Quick-sync with configured remote |
| **Git Modal (Sync Remote)** | `Escape` (insert mode) | Blur remote URL field and return to normal motion mode without closing modal |
| **Git Modal** | `Escape` / `q` / `u` (normal mode) | Two-stage: if search is active, first Escape closes search; second Escape dismisses modal |
| **Panel (Input)** | `Escape` | Blur text field to normal motion mode on `input` without discarding text |
| **Panel (Input Normal)** | `i` / `a` / `Enter` / `Space` | Enter text edit mode in input field |
| **Panel (Input Normal)** | `j` / `↓` | Move down to task list |
| **Panel (Input Normal)** | `k` / `↑` | Move up to profile filter bar |
| **Quick Add (Autocomplete)** | `↓` / `↑` | Cycle suggested profile or tag matches |
| **Quick Add (Autocomplete)** | `Tab` / `Enter` | Commit selected match (`#<item> `) and advance cursor |
| **Quick Add (Autocomplete)** | `Shift + Tab` | Cycle suggested matches backward |
| **Quick Add (Autocomplete)** | `Escape` | Dismiss autocomplete popup (retains input focus and text) |
| **Quick Add** | `Escape` | If title empty: dismiss modal. If non-empty: leave insert mode to `options`. |
| **Quick Add (Normal)**| `Escape` | Dismiss modal |
| **Quick Add (Normal)**| `i` / `a` | Enter insert mode into title input (or notes if on notes) |
| **Quick Add (Normal)**| `j` / `k` / `Tab` | Advance / reverse section |
| **Quick Add (Normal)**| `h` / `l` / `←` / `→` | Cycle profiles, option toggles, or action buttons |
| **Quick Add (Normal)**| `Enter` / `Space` | Activate selected section (Add Note auto-focuses notes field) |
| **Quick Add** | `Ctrl + Backspace` / `Ctrl + Delete` | Clear draft task, note & options (title, notes, or normal mode; disabled in Edit Mode & sub-modals) |
| **Notes Editor** | `Shift + Enter` | Insert newline |
| **Notes Editor** | `Enter` | Save and commit note |
| **Notes Editor** | `Escape` | Save note and blur to normal mode |

### Custom User Keybindings (`bindings.lua`)

Users can customize in-panel navigation and action shortcuts using a Lua file following Omarchy Quattro conventions.

#### File Location & Auto-Seeding
- Location: `~/.config/omarchy/tablerase.ardoise/bindings.lua` (or `$ARDOISE_DATA_DIR/bindings.lua` if customized).
- **Auto-Seeding**: On first run, Ardoise automatically creates `bindings.lua` by copying the self-documenting template from [`tools/default-bindings.lua`](./tools/default-bindings.lua). The template lists all supported action names, modifier tokens, and syntax examples. It returns an empty table `{}` by default so all standard shortcuts remain active until customized.

#### Sandboxing & Security Invariants
Evaluation is executed via the standalone runner [`tools/load-bindings.lua`](./tools/load-bindings.lua):
- **Hermetic Sandbox**: Evaluated in a stripped Lua 5.5 environment with no access to `os`, `io`, `debug`, `package`, `coroutine`, or `load`. Only safe deterministic primitives (`tostring`, `tonumber`, `type`, `pairs`, `ipairs`, `table.*`, `string.*`, `math.*`) are accessible.
- **Fail-Safe Fallback**: Any syntax error, execution error, or missing file automatically and silently falls back to standard `DEFAULT_BINDINGS` without UI interruption.
- **Invariant Protection**: The two-stage escape behavior is inviolable. Attempts to bind `Escape` / `esc` to other actions are rejected.

#### Supported Configuration Syntax
Both declarative table returns and imperative `ardoise.bind()` function calls are supported:

**1. Declarative Table Return**:
```lua
return {
  open_editor = "o",
  quick_add = "a",
  search = "ctrl+s",
  jump_top = { "t", "Home" },
  cycle_left = "Left",
  cycle_right = "Right"
}
```

**2. Imperative `ardoise.bind()`**:
```lua
ardoise.bind("open_editor", "o")
ardoise.bind("search", "Ctrl+S")
-- Keys and actions may be supplied in either order
ardoise.bind("a", "quick_add")
```

#### Action Catalog
| Action Name | Default Key(s) | Description |
| :--- | :--- | :--- |
| `next_task` | `j`, `Down` | Move to next task in list |
| `prev_task` | `k`, `Up` | Move to previous task in list |
| `cycle_left` | `h`, `Left` | Cycle active profiles or footer buttons left |
| `cycle_right` | `l`, `Right` | Cycle active profiles or footer buttons right |
| `jump_top` | `g` | Jump to first task |
| `jump_bottom` | `G` | Jump to last task |
| `toggle_done` | `Space` | Toggle task completion status |
| `toggle_expand` | `Return` | Expand / collapse task details drawer |
| `delete_task` | `x` | Delete selected task (hold 800ms) |
| `copy_task` | `y` | Copy task for LLM (compact markdown) |
| `edit_title` | `r`, `F2` | In-place edit of task title |
| `open_codebase` | `o` | Open the task's codebase directory in default editor (when local path is detected) |
| `task_menu` | `K` | Open the focused task's context menu |
| `open_editor` | `e` | Edit selected task in Quick Add modal, or open `todos.json` in default editor |
| `git_undo` | `u` | Toggle Git Snapshots & Undo modal |
| `clear_completed` | `c` | Archive and clear completed tasks in current profile (hold 800ms) |
| `open_archive` | `d` | Open the Archive & Trash browser (completed & deleted tasks) |
| `focus_input` | `i`, `a` | Focus new task input field |
| `search` | `/` | Activate panel search bar |
| `quick_add` | `A` | Open Quick Add overlay modal |
| `help` | `?` | Toggle Help modal |

#### LLM Compact Markdown Format (`y` / `copy_task`)
When a task is copied using <kbd>y</kbd> or through the contextual menu, `TodoStore.formatTaskForLLM()` produces a compact, self-contained markdown block designed for direct paste into an AI assistant (Antigravity, Claude, ChatGPT, Cursor).
- **Direct Action Directive**: An HTML comment contains the exact shell commands to query the task and mark it complete upon resolution:
  - Active: `<!-- ardoise:<id> | find: omarchy-shell tablerase.ardoise get <id> | plan & complete: omarchy-shell tablerase.ardoise toggleTodo <id> -->`
  - Completed: `<!-- ardoise:<id> | find: omarchy-shell tablerase.ardoise get <id> | status: completed -->`
  - Deleted: `<!-- ardoise:<id> | find: omarchy-shell tablerase.ardoise get <id> | status: deleted -->`
- **Metadata**: Line 2 contains `id:<id>`, `#<profile>`, `repo:<repo>`, `tags:<tags>`, `due:<reminder>`.
- **Token Efficiency**: The directive and metadata add only ~22–25 tokens, while remaining invisible in markdown preview renderers (hidden HTML comment).

#### Dynamic UI Reflection & Live Reload
- Custom keybindings are watched with `FileView` (`watchChanges: true`), triggering live reload on disk save without restarting Quickshell.
- The Help Modal (`HelpModal.qml`) dynamically formats and displays active user bindings. Its bottom dismiss prompt (`Press Esc or <key> to close`) and keyboard dismiss handlers dynamically match the active `help` binding.

#### Git Tracking Strategy
`bindings.lua` is explicitly excluded from the task snapshot git repository via `.gitignore` (`bindings.lua` and `*.tmp`):
- **Conflict Prevention**: `GitSync.js` provides automatic three-way merging exclusively for structured task JSON (`todos.json` / `todos-archive.json`) based on task timestamps. Arbitrary Lua code cannot be three-way merged across machines and would produce git merge conflict markers that break parsing.
- **Hardware Independence**: Keeps keybindings machine-local, avoiding overwriting shortcuts across disparate keyboards (e.g. laptop layout vs. desktop keyboard).
- **Snapshot Isolation**: Restoring task snapshots via rollback never affects local keybinding configurations.

---

## 5. Design Tokens, Glyphs & Styling Guidelines

### Task-Slate Icon Ladder (the Ardoise brand mark)

The mark is a **stateful** Nerd Font MD glyph (Private Use Area) resolved by `TodoStore.getArdoiseIconState()` from `getTaskUrgencyBreakdown()`. Rungs are driven by **urgency, not raw count**, using the same approach omarchy's own battery, wifi, and volume widgets take: "5-9 tasks" is not actionable, but "nothing is overdue" is.

| Rung | Condition | Glyph | Name | Codepoint | Color role | Badge count |
|---|---|---|---|---|---|---|
| `clear` | `total === 0` | `󰗠` | `check_circle` | `\U000f05e0` | foreground | hidden (0) |
| `pending` | nothing time-critical | `󰝖` | `format_list_checks` | `\U000f0756` | foreground | `total` |
| `due` | `dueToday > 0`, `overdue === 0` | `󱖫` | `list_status` | `\U000f15ab` | accent | `dueToday` |
| `overdue` | `overdue > 0` | `󱫌` | `timer_alert` | `\U000f1acc` | **warning** | `overdue` |

**Precedence:** `overdue` > `due` > `pending` > `clear`. A store with nothing pending is always `clear`, regardless of reminder history, because completed tasks are excluded from the breakdown.

#### Severity ramp

The **colour ramp is the severity channel**, in increasing salience:

```
foreground  →  foreground  →  accent  →  warning
 (clear)       (pending)      (due)      (overdue)
```

- A task **due today is on track**, so `due` stays informational (accent) and does *not* escalate past it. Only a genuinely **late** task escalates to warning.
- **`urgent` (red) is deliberately not a rung colour.** Red is the shell's error channel, and using it for a late task would train the eye to ignore it. Orange means *late*; red means *broken*, so red stays on real failure surfaces (QuickAdd's title-required cue, GitModal errors, invalid input). Guarded by a test asserting no rung uses `urgent`.
- `timer_alert` is used for the late rung rather than a clock glyph (`clock_alert` is U+F0955, adjacent to the plain `󰥔 clock` U+F0954 already reserved for reminders) so a late task cannot be misread as a reminder at 13 px.

#### Warning color sourcing

Omarchy exposes **no warning role**: `Color.qml` parses only `accent`, `urgent` (the theme's `red`), `muted`, and `color0/4/7/8`, and **silently ignores the `yellow` key every theme ships**. So `ui/ArdoiseIcon.qml` reads the active theme's `colors.toml` itself.

Resolution order: host `warningOverride` → user theme `bar.warning` (`Color.pick`) → the theme's own `yellow` → hardcoded `#df8e1d` fallback.

- **`yellow`, not `orange`:** several themes' `orange` is a coral/salmon that collides with urgent red (catppuccin `orange #f6b6ab` vs `red #f38ba8`; catppuccin-latte `orange #d84e2b` vs `red #d20f39`), which would collapse the warning/error distinction. Every theme's `yellow` reads as amber.
- **Why not derive or hardcode it?** Measured across all 22 shipped themes: hue-rotating `urgent` to amber lands close to the theme's own `yellow` on only 15 of 22: it breaks on `lumon` (blue → brown), `lupine` (magenta → muddy), and `solitude` (grey → no contrast against foreground at all). A hardcoded amber is right for exactly one theme, since dark themes need a much lighter value (`#f9e2af` / `#e0af68` vs latte's `#df8e1d`). Reading the theme's own key is correct in all 22.
- **Known degradation:** `solitude` (`yellow #d9dbdc`, near-white) and `hackerman` (`yellow #50f7d4`, cyan) ship no usable amber, so the warning is low-salience there. That reflects the theme author's palette; do not special-case it.
- **Theme-switch freshness:** `omarchy-theme-set` swaps themes with `rm -rf current/theme` + `mv next-theme current/theme`, which destroys the watched `colors.toml` inode, causing a `FileView` with `watchChanges: true` to go deaf. The component therefore watches `current/theme.name` instead: a regular file *outside* the swapped directory, rewritten in place **last** (after the swap), so it emits a reliable inotify `MODIFY`. On change it calls `reload()` on the `colors.toml` reader, which parses in `onLoaded`, mirroring `Color.qml`'s own `onFileChanged → reload() → onLoaded` pattern, since `text()` is stale inside the change signal. `onLoadFailed` keeps the last good value rather than flashing the fallback.

#### Other design constraints (guarded by tests in `tests/TodoStore.test.mts`)
- **Glyph, color, and badge number are one resolution.** All three come from a single `getArdoiseIconState()` call, so the mark and its count cannot describe different states. Never derive the badge from a separate count call: that is exactly the drift the rung-scoped `count` field exists to prevent.
- The badge count is always the **rung's own subset**, never the total pending. A reader glancing at the bar sees "3 overdue", not "12 tasks with 3 overdue"; total pending is one hover away in the tooltip. Because the `due` rung is only reachable when `overdue === 0`, and `overdue` outranks `due`, the count is never ambiguous at any rung.
- `count <= total` always, and `count > 0` on every non-`clear` rung.
- Every rung carries a **distinct glyph**: a stateful mark must not silently repeat an icon, or the widget appears to flicker between two meanings.
- ~~The two extremes deliberately **share a filled-circle silhouette** (`check_circle` ↔ `alert_circle`) so the mark keeps a stable identity while only the interior glyph and color change. The middle rungs are lists.~~ **Void as of the warning ramp.** The late rung became `timer_alert`, which shares no silhouette with `check_circle`, so this invariant no longer holds and was replaced by the colour-ramp rule above: the ramp carries severity, and the glyphs carry *what* the state is. Do not reintroduce red as a rung colour to recover a shared silhouette.
- `check_all` (`\U000f012d`) is **rejected** as the `clear` rung: it is a bare diagonal tick with no enclosure and rasterizes to a near-invisible speck at 13 px.
- Ladder rungs must **not** be built from near-identical gray list glyphs (e.g. `format_list_bulleted` → `playlist_check` → `view_list`). At 13 px those are indistinguishable; escalation has to change shape.

**Consistency contract:** the same ladder renders at the bar (`Style.bar.iconFont` = 13 px), the panel brand header, and the QuickAdd header (`Style.font.subtitle`). Do not pin a static brand glyph at any of the three surfaces.

**Scope boundary:** the ladder governs the *brand mark and the bar badge*. The panel's "All" filter-pill count and its `"N pending"` header label stay total/filter-scoped, because they describe the active filter rather than the urgency state. The panel brand mark may escalate to warning while its header reads "12 pending"; that is acceptable because the panel body renders per-task urgency markers.

**Task rows follow the same ramp** via `ui/TaskCheck.qml`: a late task's checkbox tints and borders in the same `warningColor`, a due-today row stays `accent`, and a completed row stays accent. `PanelContent.qml` sources `root.warningColor` from the header `ArdoiseIcon` (`brandIcon.warningColor`) and passes it down, so panel rows, brand mark and bar all render one amber from a single theme lookup. `TaskCheck` intentionally has **no** `urgentColor` property any more; do not reintroduce red for late rows. `ProfileSelector.qml` and `ui/ReminderPills.qml` use `accent` for **selection and focus**, not urgency, and must stay accent.

### Other Icon Glyphs (Nerd Font MD)
- **Due Date / Calendar**: `󰃭` (`\U000f00ed`)
- **Clock / Active Reminder**: `󰥔` (`\U000f0954`). *Never use avatar `󰀉` for reminders!*
- **Fired / Settled Reminder**: `󰂛` (`\U000f009b`, bell-off)
- **Pen / Notes**: `󰏫` (`\U000f03eb`)
- **Personal Profile**: `󰀉` (`\U000f0009`). *Reserved exclusively for user profile identity.*
- **Tag / Profile Category**: `󰓹` (`\U000f04f9`)
- **Draft Restored**: `󰁯` (`\U000f006f`)
- **Keyboard / Enter**: `󰌑` (`\U000f0311`)
- **Add / Plus**: `󰐕` (`\U000f0415`)
- **Remove / Trash**: `󰆴` (`\U000f01b4`)
- **Check Complete**: `󰄬` (`\U000f012c`). *Task-row completion indicator only. Not the brand mark; the brand mark is the ladder above.*
- **Check Empty**: `󰄱` (`\U000f0131`)
- **Git Branch / Snapshots**: `󰊢` (`\U000f02a2`)
- **Codebase / Editor Launch**: `󰅩` (`\U000f0169`). *Distinct from Pen / Notes `󰏫` (`\U000f03eb`). Used in task context menu and expanded drawer codebase button.*

### Spacing & Metrics
- Main Panel dimensions (`Panel.qml`): Uniform `contentWidth: panel.fittedContentWidth(Style.space(480))` and `contentHeight: panel.fittedContentHeight(Style.space(648))` (`~480×680px` outer card, screen-clamped automatically on smaller displays). `PanelContent.qml` pins `topSection` and `bottomSection` while `taskViewport` fills the middle, and passes `contentMargin: 0` to in-panel modals (`HelpModal`, `GitModal`, `ArchiveModal`) so switching tabs, filtering, expanding drawers, or opening/closing/restoring in modals causes zero UI size changes.
- Standard padding: `Style.space(8)`, `Style.space(12)`, `Style.space(16)`.
- Pill height: `Style.space(20)` (compact) to `Style.space(24)` (standard).
- Pill max-width: Elide right at `Style.space(80)` to `Style.space(90)`.
- Quick Add Card width: `Math.min(Style.space(560), panel.width - Style.space(32))` (expanded from 480px to accommodate bottom shortcut hints without overlapping action buttons).
- Urgency progress gradient: Maximum width capped at `35%` (approx `110px`) to prevent visual bloat.

### Dynamic Text Contrast & Theme Adaptation (`secondaryText`)
- **Theme-Agnostic Mathematical Contrast**: Rather than relying on static or theme-specific hardcoded colors, secondary and muted text across all UI surfaces is derived through `TodoStore.getReadableSecondary(background, muted, foreground, targetContrast)`.
- **Dynamic Headroom Scaling**: When `targetContrast` is not explicitly provided, the target ratio scales dynamically based on available foreground contrast headroom: `Math.max(3.15, Math.min(3.75, 3.0 + Math.max(0, fgRatio - 6.0) * 0.05))`.
  - For narrow-spectrum themes (e.g. *Everforest* where raw `muted` `#475258` has 1.55:1 contrast, or *Catppuccin Latte* where `muted` `#acb0be` has 1.91:1 contrast), secondary text dynamically targets ~3.15:1–3.25:1. This satisfies the WCAG 3:1+ threshold for secondary UI text while strictly preventing secondary chips/details from encroaching on or colliding with primary task titles (maintaining a contrast distance > 2.0x from foreground titles).
  - For high-contrast themes (e.g. *Flexoki Light*, *Vantablack*), the target ratio scales up towards 3.75:1 to utilize available contrast headroom without visual harshness.
- **Binary Search Interpolation**: When the raw `muted` color fails the target contrast ratio against `background`, a 20-iteration binary search identifies the minimal blend factor towards `foreground` that achieves readability. This strictly preserves the theme author's original color temperature and hue.
- **Universal Secondary Coverage**: Elements rendered with `secondaryText` include `#profile` indicators (`profInlineLabel`), completed task titles (with an opacity floor of 0.85 to avoid washing out below readable contrast), strikethrough lines (`strikeLine`), unselected profile filter pills, empty list hints, drawer target location labels, modal footers, and chip borders/delete buttons.

---

## 6. Verification Checklist for UI Changes
Before committing any UI or navigation change:
1. Run `npm run check` (typecheck, `qmllint`, `omarchy plugin validate`, runtime unit tests).
2. Verify with tests in `tests/qml-windowed.test.mts` and `tests/qml-static.test.mts` that keyboard navigation did not break.
3. Test with live shell: `omarchy-restart-shell` and verify interactive motions.
4. Verify all changes are documented in this `DESIGN.md`.
5. Run `npm run test:docker` to reproduce CI exactly, including the `CI=1`
   strict guards that turn a missing prerequisite into a failure rather than a
   silent skip. See `AGENTS.md` § *Test Tiers*.

### Reloading the shell after a QML / JS change
`omarchy-shell shell rescanPlugins` exits 0 but does **not** re-instantiate an
already-mounted bar widget, so a changed ladder or color can keep rendering the
previous build. A real restart is required:

```bash
timeout 20 bash -c 'while timeout 5 quickshell kill -p /usr/share/omarchy/shell --any-display; do :; done'
hyprctl dispatch 'hl.dsp.exec_cmd("omarchy-launch-shell")'
omarchy-shell shell ping     # expect: ok
```

`omarchy-restart-shell` performs the same steps but can block when invoked
outside the Hyprland session; running them by hand avoids that.

### Verifying the icon ladder
Drive a rung with the plugin's own IPC and screenshot the bar. Two gotchas:
- **End of day is computed in local time** (`TodoStore.js` `getTaskUrgencyBreakdown`), so a reminder set to `23:00Z` on a CEST machine lands on the *next* local day and resolves to `upcoming`, not `due`. Pick a UTC time comfortably inside the local day.
- **Monitors may be scaled.** Screenshot rasters come out at the monitor scale (e.g. 1.6x), so a 13 px logical glyph is ~21 physical px. Compare against a reference rendered at the matching size, or the glyph identity is ambiguous at 13 px.

Theme-swap freshness is covered automatically by
`tests/qml-theme.test.mts` → *"ArdoiseIcon: warning color reads the theme's
yellow and follows a live theme switch"*, which sandboxes `HOME`, swaps
`colors.toml` on a live component, and asserts the color follows. No need to
switch the live theme to verify it.

---

## 7. Data & Integration Reference

The user-facing README links here rather than duplicating this material, so
there is a single source of truth for schemas and layout.

### 7.1 Task Schema (`todos.json`)

Stored at `~/.config/omarchy/tablerase.ardoise/todos.json` (override the
directory with the `ARDOISE_DATA_DIR` environment variable).

```json
{
  "version": 1,
  "activeProfile": "personal",
  "profiles": ["personal", "work"],
  "todos": [
    {
      "id": 1789992760433,
      "title": "Fix database query performance",
      "description": "Index the user_id column on orders table",
      "profile": "work",
      "repo": "omarchy-ardoise",
      "tags": ["perf", "sql"],
      "location": { "repo": "Tablerase/omarchy-ardoise", "subpath": "ui/", "localPath": "~/Work/omarchy-ardoise" },
      "done": false,
      "createdAt": 1789992760433,
      "updatedAt": 1789992800000,
      "dueDate": null,
      "reminder": "2026-09-22T09:00:00.000Z",
      "notified": false
    }
  ]
}
```

| Field | Type | Description |
| :--- | :--- | :--- |
| `version` | `number` | Schema version. `CURRENT_SCHEMA_VERSION` is `1` in `TodoStore.js`. |
| `activeProfile` | `string` | Currently active default profile. |
| `profiles` | `string[]` | Registered profiles. |
| `profileIcons` | `Record<string, string>?` | Custom icon glyph mapping per profile name. |
| `recentIcons` | `string[]?` | Most recently applied icon glyphs (capped to 18). |
| `contextProfiles` | `Record<string, { profile: string, updatedAt: number }>?` | Persisted MRU workspace-to-profile map (capped to 64; strictly keyed by `repo:<id>` or sanitized non-sensitive `path:<root>`). Auto-backfilled from existing `todos` on first load of a pre-upgrade store (`contextProfiles === undefined`) with zero manual migration; schema `version` remains `1` for seamless downgrade and mixed-version sync. |
| `todos[].id` | `number\|string` | Unique identifier (timestamp, or string when assigned by a client). |
| `todos[].title` | `string` | Task title. |
| `todos[].description` | `string` | Notes / details. |
| `todos[].profile` | `string` | Profile or project name. |
| `todos[].repo` | `string?` | Repository or component within the project. |
| `todos[].tags` | `string[]?` | Subsystem tags / labels. |
| `todos[].location` | `object\|null` | Where the work lives (see 7.2). |
| `todos[].done` | `boolean` | Completion state. |
| `todos[].createdAt` | `number` | Creation epoch ms. |
| `todos[].updatedAt` | `number?` | Last-updated epoch ms. Drives skew resolution in `mergeStores`. |
| `todos[].dueDate` | `string\|null` | Optional due date (ISO 8601). |
| `todos[].reminders` | `Array<{ id: string, time: string, notified?: boolean, label?: string }>` | Scheduled multi-reminder list (backfilled automatically from legacy `reminder` on load). |
| `todos[].reminder` | `string\|null` | Primary active reminder mirror (ISO 8601) for backward compatibility. |
| `todos[].notified` | `boolean?` | Whether all scheduled desktop notifications have fired. |

#### Versioning & forward compatibility

`normalize()` never downgrades a store it does not recognise:

```js
var resolvedVersion = Math.max(CURRENT_SCHEMA_VERSION, rawVersion)
```

A file written by a **newer** Ardoise keeps its higher `version` and passes
through untouched, so a newer build's data survives an older install. Merges
take `Math.max(local.version, remote.version, CURRENT_SCHEMA_VERSION)`,
preserve higher `lastSeenVersion`, `tutorialSeeded`, and unknown root
properties across mixed-version syncs, and resolve per-task conflicts on the
newer `updatedAt` (falling back to `createdAt`), so a merge is safe even when
the two sides ran different versions. This is deliberate: a task list must not
be silently truncated because a rollback happened.

#### Storage permissions & data privacy
All task data and archives are kept strictly local to the user session at
`~/.config/omarchy/tablerase.ardoise/`. The directory is created with mode `0700`
(accessible only by the user), and task stores (`todos.json`, `todos-archive.json`)
are initialized with mode `0600` to prevent cross-user visibility on multi-user systems.
On first launch, `BarWidget.qml` provisions `todos.json` (seeded with onboarding quests),
`todos-archive.json`, `bindings.lua` (from default template), and `.gitignore`. It initializes
a local Git repository on the `main` branch (`git init -b main`) and creates the root commit
snapshot (`[<device>] Initial task repository`), ensuring instant recovery and history tracking
from moment zero.

### 7.2 Task Location & Data Minimization

`location` is nullable; every field is optional.

| Field | Type | Description |
| :--- | :--- | :--- |
| `location.repo` | `string\|null` | Git repository identifier (e.g. `Tablerase/omarchy-ardoise`). |
| `location.subpath` | `string\|null` | Relative subpath within the repo. |
| `location.localPath` | `string\|null` | Local filesystem path. |

Populated automatically by `tools/detect-context.sh` from the focused Hyprland
window, and overridable by hand. To ensure data minimization:
- Context detection is restricted to recognized development environments (editors and terminals). Non-dev applications (browsers, chat, markdown notes) yield `null`.
- Sensitive credential and system directories (`~/.ssh`, `~/.gnupg`, `~/.aws`, `~/.password-store`, root, `/etc`) are strictly ignored and yield `null`.
- Task titles and private notes are excluded from process argument lists (`argv`) and Git commit messages to prevent process table leakage. Commit subjects strictly adhere to a semantic grammar without user-generated text: `[<device>] <Action Verb> #<profile> task (<N> pending)` (e.g. `[omarchy] Complete #work task (3 pending)`). Historical snapshot task details are inspected on-demand locally via `git show <hash>:todos.json` in `ui/GitModal.qml`.
- **Remote privacy enforcement**: Prior to executing any Git push operation, `BarWidget` validates the remote repository visibility via `tools/check-remote-privacy.sh`. If the remote repository on GitHub or GitLab is detected as public, push actions are halted with `DESTINATION_NOT_PRIVATE` to prevent accidental public disclosure of personal tasks.
- **Scope confinement & zero hook tampering**: The plugin never creates, installs, or modifies Git hooks (such as `.git/hooks/pre-push` or `.git/hooks/post-commit`) and never writes outside `~/.config/omarchy/tablerase.ardoise/`. All security validations execute strictly within the plugin's own managed processes.

### 7.3 Archive & Trash Schema (`todos-archive.json`)

Completed tasks are moved to `archived[]` by `clear` / the footer's `Clear` action
(`c`) with a `completedAt` stamp. Deleted tasks (`hold x` / IPC `remove`) are
soft-deleted losslessly into `deleted[]` with a `deletedAt` stamp (zero-touch
migration: missing `deleted` defaults to `[]`).

```json
{
  "version": 1,
  "archived": [
    {
      "id": 1789992760433,
      "title": "Fix database query performance",
      "description": "Index the user_id column on orders table",
      "profile": "work",
      "repo": "omarchy-ardoise",
      "tags": ["perf"],
      "location": { "repo": "Tablerase/omarchy-ardoise" },
      "createdAt": 1789992760433,
      "completedAt": 1789999999999
    }
  ],
  "deleted": [
    {
      "id": 1789995000000,
      "title": "Investigate flaky webhook",
      "description": "Check retry backoff settings",
      "profile": "work",
      "repo": "omarchy-ardoise",
      "tags": ["backend"],
      "location": { "repo": "Tablerase/omarchy-ardoise" },
      "done": false,
      "createdAt": 1789995000000,
      "updatedAt": 1789995000000,
      "dueDate": "2026-10-12T23:59:00.000Z",
      "reminders": [],
      "reminder": null,
      "notified": false,
      "deletedAt": 1790001111111
    }
  ]
}
```

| Field | Type | Description |
| :--- | :--- | :--- |
| `version` | `number` | Archive schema version (`CURRENT_ARCHIVE_VERSION`). |
| `archived[].id` | `number\|string` | Original task identifier. |
| `archived[].title` | `string` | Task title. |
| `archived[].description` | `string` | Task notes. |
| `archived[].profile` | `string` | Profile at completion time. |
| `archived[].repo` | `string?` | Repository / component. |
| `archived[].tags` | `string[]?` | Subsystem tags. |
| `archived[].location` | `object\|null` | Location, per 7.2. |
| `archived[].createdAt` | `number` | Epoch ms when created. |
| `archived[].completedAt` | `number` | Epoch ms when archived. |
| `deleted[]` | `DeletedTask[]` | Lossless soft-deleted tasks (all `Task` fields plus `deletedAt` epoch ms). Excluded from tag autocomplete and workspace MRU; prevents sync resurrection via `deletedAt` comparison in `mergeStores`. |

### 7.4 Reactive Storage

Both files are watched with `FileView` (`watchChanges: true`), so external
writers (Nextcloud, Syncthing, git hooks, AI agents, shell scripts) are
reflected in the bar and panel without a restart. Writes are atomic
(temp file + rename) to avoid a partially-read file.

### 7.5 Background Reminder Service

`Service.qml` is declared with kind `"service"` and `keepLoaded: true`.

- **Lifecycle**: loaded by `shell.qml` at startup; runs headless 24/7.
- **Monitoring**: polls `todos.json` on a 15 s `Timer` for tasks where `reminder <= now` and `notified == false`.
- **Notification & Privacy**: calls `$OMARCHY_PATH/bin/omarchy-notification-send` with the profile's icon glyph (`TodoStore.getProfileGlyph(prof, root.store)`, respecting custom profile icons or default fallback), clear profile-badged headline (`[<profile>] Task Reminder`, e.g. `[personal] Task Reminder` or `[work] Task Reminder`) and body (`Scheduled reminder is due in #<profile>`), strictly keeping private task titles and complete reminder notes out of system process arguments (`argv`). Click action: `omarchy-shell shell toggle tablerase.ardoise '{}'` to view details securely within the panel.
- **Deduplication**: sets `notified: true` and writes back, so a task never alerts twice. An in-memory guard also covers the window where a write is still in flight.
- **Silent Hourly Git Sync**: triggers `omarchy-shell tablerase.ardoise gitSync` every 3600 s in the background (`isBackgroundSync = true`), keeping tasks synchronized across devices with zero desktop notification noise.

### 7.6 Project Structure

```text
.
├── manifest.json          # Plugin manifest (bar-widget, overlay, service)
├── package.json           # Test & validation scripts
├── tsconfig.json
├── BarWidget.qml          # Bar readout, mouse gestures, IpcHandler, panel loader
├── Panel.qml              # Wayland layer-shell wrapper around Ui.KeyboardPanel
├── PanelContent.qml       # Panel UI: filters, search, scrollbar, task rows
├── PanelLogic.js          # Pure focus/navigation state machine
├── QuickAdd.qml           # Fullscreen overlay for keyboard capture
├── Service.qml            # Headless reminder service
├── TaskNotesArea.qml      # Notes editor surface
├── TodoStore.js           # Typed store: schema, normalization, merging, archives
├── GitSync.js             # Snapshot, rollback, recovery, remote sync
├── ui/                    # Component library
│   ├── ArdoiseIcon.qml    # Stateful task-slate mark (ladder rung, theme-aware)
│   ├── Chip.qml           # Compact pill/badge
│   ├── DatePicker.qml     # Generic reusable date/time picker (due dates & milestones)
│   ├── GitContextMenu.qml # Snapshot action popover
│   ├── GitModal.qml       # Snapshot review, rollback, remote sync
│   ├── HelpModal.qml      # Searchable shortcut directory
│   ├── KeyBadge.qml       # Keyboard shortcut badge
│   ├── ProfileSelector.qml# Scrollable profile pill row
│   ├── ReminderPicker.qml # Custom reminder modal with calendar & steppers
│   ├── ReminderPills.qml  # Scrollable reminder preset row
│   ├── ShortcutToolTip.qml# Description + shortcut badges tooltip
│   └── TaskCheck.qml      # Circular checkbox / severity indicator
├── tools/
│   ├── ci-local.sh        # Reproduce CI in a container
│   ├── default-bindings.lua # Template for user keybinding customization
│   ├── demo.sh            # Reproducible demo scenario runner & data-safety manager
│   ├── detect-context.sh  # Hyprland focused-window CWD/editor detection
│   ├── load-bindings.lua  # Sandboxed Lua keybindings runner
│   ├── omarchy-ref        # Pinned Omarchy commit for CI
│   ├── preview.qml        # Offscreen render definition for banner & feature screenshots
│   └── render-preview.sh  # Headless capture pipeline for preview & feature screenshots
├── tests/                 # Tiered suite (see AGENTS.md "Test Tiers")
│   ├── helpers/qml-test-utils.mts
│   ├── TodoStore.test.mts
│   ├── PanelLogic.test.mts
│   ├── GitSync.test.mts
│   ├── detect-context.test.mts
│   ├── qml-static.test.mts
│   ├── qml-core.test.mts
│   ├── qml-theme.test.mts
│   ├── qml-windowed.test.mts
│   └── qml-live-shell.test.mts
├── .github/workflows/ci.yml
├── DESIGN.md
├── AGENTS.md
└── README.md
```

The QML tests are split **one file per tier** so each declares its own
prerequisites: `qml-static` needs only repo files, `qml-core` needs quickshell
plus `shell/Commons`/`shell/Ui`, `qml-theme` adds the theme-file watch, and
`qml-windowed` / `qml-live-shell` need a real compositor and are local-only.

---

## 8. Onboarding Tutorial & Release Highlights System

### 8.1 Interactive Onboarding Quests (First-Run / Init)

On fresh installation (when initializing `todos.json` via `BarWidget.qml` or `TodoStore.createInitialStore()`), Ardoise seeds **8 interactive quest tasks** directly into the active store. Rather than presenting passive documentation walls, these tasks teach the core keyboard invariants and workflow patterns interactively:

1. **`󰞔 Navigate with j / k (or ↓ / ↑)`**: Teaches directional navigation down the task list.
2. **`󰄬 Press Space to complete this task (not Enter!)`**: Reinforces the fundamental key separation invariant (<kbd>Space</kbd> for toggle, <kbd>Enter</kbd> for drawer expansion).
3. **`󰭤 Press h / l (or ← / →) to switch between profiles`**: Teaches instant profile switching without touching the mouse (with bracket motions <kbd>[</kbd> / <kbd>]</kbd> supported as aliases; <kbd>/</kbd> is reserved for search).
4. **`󰅂 Press Enter to open notes & explore reminders`**: Teaches hierarchical drawer expansion, markdown notes editing, and preset reminder scheduling.
5. **`󰌌 Set up global shortcuts for Panel & QuickAdd (expand for setup)`**: Guides configuring `SUPER + ALT + T` (Quick Add, `{ panel = "tablerase.ardoise" }`) and `SUPER + SHIFT + ALT + T` (Panel Toggle) in `~/.config/hypr/bindings.lua` or copying bindings directly from the header shortcut button (`󰌌`).
6. **`󰐕 Press Shift+A (or Super+Alt+T) to open Quick Add modal`**: Teaches summoning the Quick Add modal directly from the panel using <kbd>Shift+A</kbd> (<kbd>A</kbd>) or the global shortcut.
7. **`󰋖 Press ? to view all keybindings & Lua overrides`**: Teaches opening the keybinding directory modal and configuring `~/.config/omarchy/tablerase.ardoise/bindings.lua`.
8. **`󰅙 Hold x to permanently delete this tutorial task`**: Teaches hold-to-delete safety on tasks.

**Invariants & Tooling**:
- Seeded tasks are sorted chronologically descending so Task 1 appears at the very top of the pending list.
- Store metadata sets `tutorialSeeded: true` and `lastSeenVersion: CURRENT_RELEASE_VERSION`.
- Existing user tasks are never overwritten or clobbered.
- Users can re-seed the onboarding tutorial at any time via the shell IPC:
  ```bash
  omarchy-shell tablerase.ardoise seedTutorial
  ```
- Users or reviewers can also test the tutorial safely in an isolated sandbox with automatic backup and restore via the demo runner:
  ```bash
  tools/demo.sh tuto   # or npm run demo:tuto
  ```

### 8.2 Release Highlights & "What's New" Invariants

When new releases or updates occur, Ardoise strictly adheres to the **Zero Task List Pollution Invariant**: release notes and changelogs are never injected as tasks into `todos.json`.

Instead, new release awareness is conveyed through unobtrusive UI indicators:
1. **Header Help Notification Dot (`helpReleaseDot`)**: A subtle accent dot on the header Help button (`󰞋`) indicates unread release updates.
2. **Dismissible In-Panel Banner (`releaseBanner`)**: A slim, non-blocking highlight bar positioned between the header and profile pills displaying the version and a `[View]` action.
3. **Dedicated "What's New" Highlight Card (`whatsNewCard`)**: Pinned to the top of `ui/HelpModal.qml` when the search query is empty, detailing major release pillars and architectural enhancements directly from `TodoStore.RELEASE_HIGHLIGHTS`.
   - **Collapsible & Dismissible**: Starts expanded when unread or opened via `[View]`; starts collapsed as a slim 1-line title bar (`󰞋 What's New in v1.0 󰅀`) once seen. Clicking the header row or pressing <kbd>Space</kbd>/<kbd>Enter</kbd> (in `"release"` section) toggles collapse/expand. Clicking `󰅖` or pressing <kbd>x</kbd>/<kbd>Delete</kbd> hides the card for the session.
4. **Automatic Acknowledgment**: Opening the Help modal (<kbd>?</kbd> or `[View]`), clicking `[✕]` dismiss on the banner, or invoking the IPC endpoint marks the release as seen in `todos.json` (`lastSeenVersion: CURRENT_RELEASE_VERSION`), preventing repetitive notification alerts:
   ```bash
   omarchy-shell tablerase.ardoise whatsNew
   omarchy-shell tablerase.ardoise markReleaseSeen
   ```

