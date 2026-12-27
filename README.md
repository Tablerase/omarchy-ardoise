# Ardoise: Task slate for Omarchy

<p align="center">
  <img src="./preview.png" alt="Ardoise Preview for Omarchy" width="960">
</p>

<p align="center">
  A keyboard-first task list that lives in your Omarchy bar, knows what is late,
  and works offline.
</p>

Everything stays in plain JSON on your machine. No account, no sync service, no
lock-in, point any tool you like at the file and it reacts instantly.

<!-- <div align="center"> -->
<!---->
<!-- [![Release](https://img.shields.io/badge/version-1.0.0--initial-blue.svg?style=for-the-badge)](https://github.com/Tablerase/omarchy-ardoise/releases) -->
<!-- [![Status](https://img.shields.io/badge/status-early%20public%20release-amber.svg?style=for-the-badge)](https://github.com/Tablerase/omarchy-ardoise/issues) -->
<!-- [![License: MIT](https://img.shields.io/badge/license-MIT-green.svg?style=for-the-badge)](./LICENSE) -->
<!---->
<!-- </div> -->

> [!NOTE]
> **Ardoise `v1.3.0`**: Fully functional, offline-first, and backed by a comprehensive test suite.
> If you encounter edge cases or have workflow suggestions, please
> [open an issue](https://github.com/Tablerase/omarchy-ardoise/issues)
> or share your thoughts!

---

## Features

<video src="https://github.com/user-attachments/assets/c645fb26-b4c4-4e6a-99e8-7c3e56b5d7d0" controls width="100%">
  Video walkthrough of the Omarchy Ardoise plugin main features
</video>

The essentials, then the rest. Everything under a heading is a bonus you can
ignore until you want it.

<details open>
<summary><img src="https://api.iconify.design/mdi:format-list-checks.svg?color=%2358a6ff" width="14" height="14" alt="" /> <b>Core task slate</b></summary>

- <img src="https://api.iconify.design/mdi:timer-alert-outline.svg?color=%23df8e1d" width="13" height="13" alt="" /> **Bar widget with urgency cues.** The mark escalates as work slips: neutral when
  you're on track, blue when something is due today, amber when something is
  **late**. The badge always counts the state the icon depicts, so a red-free
  "2" means *2 overdue*, not *2 of 12*. Late work never turns red; red is
  reserved for actual errors.
- <img src="https://api.iconify.design/mdi:tooltip-text-outline.svg?color=%2358a6ff" width="13" height="13" alt="" /> **Badge + tooltip.** Pending count on the bar; hover for a per-profile
  breakdown, completion progress, and overdue / due-today detail.
- <img src="https://api.iconify.design/mdi:card-text-outline.svg?color=%2358a6ff" width="13" height="13" alt="" /> **Flyout panel** with instant delegate-pooled profile filters, an auto-hiding filter for empty
  profiles, expandable drawers (<kbd>Enter</kbd>) for notes, due dates, multiple reminder presets, and profile reassignment, keyboard-focus title marquee for cropped titles, and a lightweight empty-tab companion animation.

<p align="center">
  <img src="./screenshots/panel.png" alt="Ardoise Panel with Expanded Task Drawer" width="440" />
</p>

- <img src="https://api.iconify.design/mdi:shield-alert-outline.svg?color=%2358a6ff" width="13" height="13" alt="" /> **Hold to confirm.** Destructive actions (task deletion with <kbd>x</kbd>,
  clearing completed tasks with <kbd>c</kbd>, and purging archives) charge an 800ms glowing progress bar with a subtle card shake.
  Releasing early cancels safely, avoiding accidental deletion without annoying modal popups.

<p align="center">
  <img src="./screenshots/hold-to-confirm.png" alt="Ardoise Hold-to-Confirm Progress Bar" width="440" />
</p>

- <img src="https://api.iconify.design/mdi:lightning-bolt-outline.svg?color=%2358a6ff" width="13" height="13" alt="" /> **Quick Add & task editor**: a fullscreen capture bar and task editor. Type, <kbd>Enter</kbd>, and you're done (press <kbd>Ctrl</kbd>+<kbd>Backspace</kbd> / <kbd>Ctrl</kbd>+<kbd>Delete</kbd> to clear a draft). Press <kbd>e</kbd> on any task in the panel to edit title, profile, tags, notes, due date, and reminders in the Quick Add modal.

<p align="center">
  <img src="./screenshots/quick-add.png" alt="Ardoise Quick Add Capture Modal" width="440">
</p>

- <img src="https://api.iconify.design/mdi:tag-multiple-outline.svg?color=%2358a6ff" width="13" height="13" alt="" /> **Profiles, tags & smart autocompletion.** `#work`, `#space work`, and custom profiles all work.
  Leading `#` suggests profiles; trailing `#tag` suggests tags harvested from active and archived tasks with MRU (most recently used) ranking and $O(1)$ index caching.
  Dedicated search chips (<kbd>/</kbd>) in drawer and Quick Add let you filter or create profiles and tags on the fly.
  Each profile supports custom Nerd Font icon customization with an interactive picker modal (<kbd>e</kbd> on profile) or via CLI.

</details>

<details>
<summary><img src="https://api.iconify.design/mdi:keyboard-outline.svg?color=%2358a6ff" width="14" height="14" alt="" /> <b>Keyboard & search</b></summary>

<p align="center">
  <img src="./screenshots/help-shortcuts.png" alt="Ardoise Searchable Shortcut Directory and Release Highlights" width="440">
</p>

- <img src="https://api.iconify.design/mdi:keyboard.svg?color=%2358a6ff" width="13" height="13" alt="" /> **Fully keyboard-driven.** <kbd>j</kbd>/<kbd>k</kbd>, <kbd>h</kbd>/<kbd>l</kbd>,
  <kbd>g</kbd>/<kbd>G</kbd>, <kbd>Tab</kbd>, <kbd>Enter</kbd>, <kbd>Space</kbd>,
  <kbd>Esc</kbd>. No mouse required for any workflow.
- <img src="https://api.iconify.design/mdi:keyboard-esc.svg?color=%2358a6ff" width="13" height="13" alt="" /> **Two-stage <kbd>Esc</kbd>.** An empty field closes the panel. A field with a draft
  returns to navigation mode without clearing your text.
- <img src="https://api.iconify.design/mdi:magnify.svg?color=%2358a6ff" width="13" height="13" alt="" /> **In-panel search**: <kbd>/</kbd> or <kbd>Ctrl</kbd>+<kbd>F</kbd> filters
  tasks and notes as you type.
- <img src="https://api.iconify.design/mdi:help-circle-outline.svg?color=%2358a6ff" width="13" height="13" alt="" /> **Shortcut directory** (<kbd>?</kbd>) listing every binding, searchable.

</details>

<details>
<summary><img src="https://api.iconify.design/mdi:clock-outline.svg?color=%2358a6ff" width="14" height="14" alt="" /> <b>Reminders & notifications</b></summary>

<p align="center">
  <img src="./screenshots/reminder-picker.png" alt="Ardoise Interactive Custom Reminder Picker" width="360">
</p>

- <img src="https://api.iconify.design/mdi:clock-fast.svg?color=%2358a6ff" width="13" height="13" alt="" /> **Due dates & multiple scheduled reminders** with separate deadline chips (`󰃭`) and per-task reminder lists (`󰥔`) supporting quick presets (`+30m`, `+1h`, `Tomorrow 9am`,
  `Tomorrow 6pm`), dynamically recomputed relative to current execution time.
- <img src="https://api.iconify.design/mdi:calendar-clock.svg?color=%2358a6ff" width="13" height="13" alt="" /> **Interactive Date & Custom Reminder Pickers.** Localized natural-language input
  (`45m`, `2h`, `14:30`, `tomorrow 9am`, `Oct 15 10am`, `DD/MM` or `MM/DD` by system locale) with a live relative countdown preview badge,
  quick step adjustments (`±15m`, `±1h`, `+1d`), hour/minute steppers, and a Vim-navigable mini-calendar month grid.
  Draft-safe: pressing <kbd>Esc</kbd> never loses your text.
- <img src="https://api.iconify.design/mdi:bell-ring-outline.svg?color=%2358a6ff" width="13" height="13" alt="" /> **Desktop notifications**: a headless service watches your file and raises native desktop
  notifications; clicking one opens the panel.
- <img src="https://api.iconify.design/mdi:bell-check-outline.svg?color=%2358a6ff" width="13" height="13" alt="" /> **No duplicate alerts**: tasks only notify once per reminder.

</details>

<details>
<summary><img src="https://api.iconify.design/mdi:source-branch.svg?color=%2358a6ff" width="14" height="14" alt="" /> <b>Git-backed history & sync</b></summary>

<p align="center">
  <img src="./screenshots/git-snapshots.png" alt="Ardoise Git Snapshots and Task Diff Inspector" width="460">
</p>

Your data directory is a git repository, so every change is a snapshot.

> [!NOTE]
> **Offline-first & remote-agnostic**: GitHub (and git remotes in general) are strictly optional. Ardoise is 100% offline-first: local snapshots, task recovery, and point-in-time rollbacks work completely on your machine without an account or internet connection. If you wish to sync across machines, Ardoise works with any Git host (GitHub, GitLab, Codeberg, Forgejo, or a self-hosted SSH server). A 1-click private GitHub helper is provided in the UI as an optional convenience, not a requirement.

- <img src="https://api.iconify.design/mdi:history.svg?color=%2358a6ff" width="13" height="13" alt="" /> **Automatic snapshots & point-in-time rollback**: every panel edit, Quick Add capture, and external file update creates a privacy-safe local snapshot, and rollbacks snapshot dirty state first so nothing is overwritten.
- <img src="https://api.iconify.design/mdi:backup-restore.svg?color=%2358a6ff" width="13" height="13" alt="" /> **Recover deleted tasks** from any snapshot or directly from the Archive & Trash Deleted tab.
- <img src="https://api.iconify.design/mdi:sync.svg?color=%2358a6ff" width="13" height="13" alt="" /> **Remote sync** with automatic dirty-tree commit, silent hourly background sync, and a conflict-free three-way merge that respects deletion and archive timestamps across devices.
- <img src="https://api.iconify.design/mdi:magnify.svg?color=%2358a6ff" width="13" height="13" alt="" /> **Snapshot search & inspection**: search commits by message, device tag, or hash (<kbd>/</kbd> or <kbd>Ctrl</kbd>+<kbd>F</kbd> in Git modal, or <kbd>u</kbd>).

</details>

<details>
<summary><img src="https://api.iconify.design/mdi:folder-open-outline.svg?color=%2358a6ff" width="14" height="14" alt="" /> <b>Context awareness</b></summary>

- <img src="https://api.iconify.design/mdi:code-braces.svg?color=%2358a6ff" width="13" height="13" alt="" /> **Hyprland workspace detection & profile MRU**: Quick Add reads the focused window (including Zed, VS Code, Neovim, terminals, Herdr, and Neovim-in-Herdr), attaches repository and path context, and automatically remembers your most recently used profile per workspace.

</details>

<details>
<summary><img src="https://api.iconify.design/mdi:console-line.svg?color=%2358a6ff" width="14" height="14" alt="" /> <b>Scripting & AI integration</b></summary>

- <img src="https://api.iconify.design/mdi:terminal.svg?color=%2358a6ff" width="13" height="13" alt="" /> **48 shell commands** over `omarchy-shell tablerase.ardoise` (see
  [Scripting](#scripting-automation)).
- <img src="https://api.iconify.design/mdi:file-eye-outline.svg?color=%2358a6ff" width="13" height="13" alt="" /> **React to writes.** The data file is watched, so external tools, git hooks,
  and AI agents can write to it and the UI updates immediately.
- <img src="https://api.iconify.design/mdi:shield-check-outline.svg?color=%2358a6ff" width="13" height="13" alt="" /> **Forward-compatible schema.** A file written by a newer Ardoise is never
  downgraded, so a rollback won't truncate your list.
- <img src="https://api.iconify.design/mdi:content-copy.svg?color=%2358a6ff" width="13" height="13" alt="" /> **Copy a task for an AI agent.** Press <kbd>K</kbd> on a task for a context
  menu, then <kbd>y</kbd> to copy a compact markdown block (title, profile, repo,
  tags, due, notes) to the clipboard, formatted as compact markdown ready for LLMs or notes.

<p align="center">
  <img src="./screenshots/context-menu.png" alt="Ardoise Task Context Action Menu for AI and Quick Actions" width="440">
</p>

- <img src="https://api.iconify.design/mdi:archive-arrow-up-outline.svg?color=%2358a6ff" width="13" height="13" alt="" /> **Restore from Archive & Trash.** Press <kbd>d</kbd> to browse both **Completed** (<kbd>1</kbd>) and **Deleted** (<kbd>2</kbd>) tasks
  (virtualized for large histories, with live cross-tab `/` search and Git-history fallback for older deletions) and restore one back to the active list with
  its original id, notes, tags, due date, reminders, and profile intact. Restores are write-confirmed so a
  task is never lost, and permanent delete (<kbd>x</kbd>, hold) is protected by
  the same hold-to-confirm charge as the task list.

<p align="center">
  <img src="./screenshots/archive.png" alt="Ardoise Task Archive Browser and Recovery" width="440">
</p>

</details>

## Installation

### Requirements & External Dependencies

- **Omarchy Quattro (Omarchy 4.x)**: desktop environment with Hyprland and Quickshell (Qt 6).
- **`git`**: required for local task versioning, history, and snapshot rollbacks. Remote synchronization is entirely optional (compatible with any Git server: GitHub, GitLab, Codeberg, Forgejo, or self-hosted SSH; no GitHub account required).
- **`lua`** *(optional)*: required only if customizing in-panel keyboard shortcuts via `bindings.lua`.

### Via Omarchy Plugin Marketplace (Recommended)

```bash
omarchy plugin clone tablerase.ardoise
omarchy plugin enable tablerase.ardoise right
omarchy-restart-shell
```

### Manual Installation (from Git)

```bash
# 1. Clone into your plugins directory
mkdir -p ~/.config/omarchy/plugins
git clone https://github.com/Tablerase/omarchy-ardoise \
  ~/.config/omarchy/plugins/tablerase.ardoise

# 2. Discover and enable on your bar
omarchy-shell shell rescanPlugins
omarchy plugin enable tablerase.ardoise right

# 3. Reload the shell
omarchy-restart-shell
```

### Upgrading

```bash
omarchy plugin update tablerase.ardoise
omarchy-restart-shell
```

Upgrades are automatic and zero-touch: `todos.json`, `todos-archive.json`, and `bindings.lua` remain schema-compatible (`version: 1`), new fields backfill on load, and any uncommitted local edits are snapshotted automatically on restart.

---

## Removal & Uninstallation

To remove Ardoise safely from your system:

### 1. Disable from the Bar (Temporary)

To take the widget off your bar without removing plugin files or task data:

```bash
omarchy plugin disable tablerase.ardoise
omarchy-restart-shell
```

### 2. Complete Plugin Removal

To completely uninstall the plugin:

```bash
# Disable and remove the plugin directory
omarchy plugin disable tablerase.ardoise
rm -rf ~/.config/omarchy/plugins/tablerase.ardoise
omarchy-shell shell rescanPlugins
omarchy-restart-shell
```

### 3. Optional: Purge Task Data & Keybindings

Ardoise stores your tasks and local Git snapshots in `~/.config/omarchy/tablerase.ardoise/`. To permanently remove all task history and configuration:

```bash
rm -rf ~/.config/omarchy/tablerase.ardoise
```

If you configured Hyprland shortcuts, remove the two Ardoise lines from `~/.config/hypr/bindings.lua` (or `bindings.conf`) and reload Hyprland:

```bash
hyprctl reload
```

### First 30 seconds

```bash
# Add a task from your shell
omarchy-shell tablerase.ardoise add "Ship the release #work"

# Open the panel
omarchy-shell tablerase.ardoise toggle
```

Then set up the two keybindings below so you never need the mouse again.

---

## Keybindings

Ardoise ships with **no default keybinding**: you choose the combination that fits your setup. The panel
header has a keyboard button (`󰌌`) that copies both snippets to your clipboard
and opens the file for you. The indicator tells you where you stand:

> `✓` **Green**: both shortcuts detected in Hyprland.
> `!` **Orange**: one of two active, or the bindings are commented out.
> `✕` **Red**: not configured.

**Omarchy Quattro (Lua)**: add to `~/.config/hypr/bindings.lua`:

```lua
o.bind("SUPER + ALT + T", "Ardoise Quick Add", { panel = "tablerase.ardoise" })
o.bind("SUPER + SHIFT + ALT + T", "Ardoise Panel", "omarchy-shell tablerase.ardoise toggle")
```

**Classic Omarchy (Conf)**: add to `~/.config/hypr/bindings.conf`:

```ini
bindd = SUPER ALT, T, Ardoise Quick Add, exec, omarchy-shell shell toggle tablerase.ardoise "{}"
bindd = SUPER SHIFT ALT, T, Ardoise Panel, exec, omarchy-shell tablerase.ardoise toggle
```

Then `hyprctl reload`.

### Bar mouse shortcuts

| Gesture | Action |
| :--- | :--- |
| **Left click** | Toggle the panel |
| **Right click** | Open Quick Add |
| **Middle click** | Open `todos.json` in your editor |
| **Scroll** | Cycle the active profile filter |

### Customizing panel shortcuts (Lua)

In-panel navigation and action shortcuts can be customized via Lua to match your personal workflow.

Ardoise automatically creates a self-documenting template on first run at:
`~/.config/omarchy/tablerase.ardoise/bindings.lua`

Saving your changes live-reloads shortcuts immediately without restarting Quickshell.

#### Example

Both declarative tables and imperative `ardoise.bind()` syntax are supported:

```lua
-- Remap actions using a declarative table
local config = {
  -- Use arrow keys instead of vim motions
  move_up    = "Up",
  move_down  = "Down",

  -- Custom action shortcuts
  open_editor = "E",
}

-- Or use imperative calls (either argument order works)
ardoise.bind("delete_task", "Ctrl+D")

return config
```

> [!NOTE]
> The Two-Stage <kbd>Esc</kbd> behavior is preserved as an architectural safety invariant and cannot be overridden. Press <kbd>?</kbd> in the panel for a live cheat sheet of your active bindings, or see [`DESIGN.md`](DESIGN.md) for the full action catalog.

---

## Organising with profiles & tags

Profiles are the unit of filtering. Two are built in (`personal`, `work`) and
you can create more from the panel or from Quick Add.

```bash
omarchy-shell tablerase.ardoise add "Review PR #code"
omarchy-shell tablerase.ardoise add "Buy groceries #shopping"
```

Profiles with no pending tasks hide themselves from the filter row, so the
panel stays short no matter how many you accumulate.

---

## Scripting & automation

Everything the UI can do is available from the shell, so you can wire Ardoise
into scripts, hooks, or an AI agent.

```bash
# What's outstanding?
omarchy-shell tablerase.ardoise count
omarchy-shell tablerase.ardoise list | jq '[.[] | select(.done == false)]'

# Add work
omarchy-shell tablerase.ardoise add "Review PR #work"
omarchy-shell tablerase.ardoise addDetailed "Fix flake" "CI is red on main" "+1h"

# Query single task, update, complete, remove
omarchy-shell tablerase.ardoise get "<id>"
omarchy-shell tablerase.ardoise update "<id>" '{"reminder": "tomorrow 18:00"}' # accepts ISO, presets, or natural language
omarchy-shell tablerase.ardoise toggleTodo "<id>"
omarchy-shell tablerase.ardoise remove "<id>"
```

Two commands are built specifically for agents:

```bash
# Create a task with notes and a natural-language or preset reminder in one call
omarchy-shell tablerase.ardoise addDetailed "Refactor parser" "Split tokenizer out" "tomorrow 9am"

# Resolve a profile from free text before using it
omarchy-shell tablerase.ardoise searchProfiles "wor"   # -> ["work"]
```

### All commands

| Group | Commands |
| :--- | :--- |
| **Tasks** | `add`, `addDetailed`, `setDueDate`, `clearDueDate`, `addReminder`, `removeReminder`, `clearReminders`, `toggleTodo`, `update`, `remove`, `clear` |
| **Queries** | `list`, `get`, `count`, `profiles`, `searchProfiles`, `archived`, `archiveCount`, `unarchive`, `purgeArchived`, `deleted`, `deletedCount`, `searchDeleted`, `restoreDeleted`, `purgeDeleted`, `whatsNew`, `markReleaseSeen`, `getProfileIcons` |
| **Profiles** | `setProfile`, `setProfileIcon`, `getProfileIcons` |
| **Panel** | `open`, `close`, `toggle`, `seedTutorial`, `help`, `resetReleaseHighlights` |
| **Git** | `gitHistory`, `gitRollback`, `gitRecover`, `gitSync`, `gitSetRemote`, `gitGetRemote`, `gitSearch`, `autoSetupGitRemote`, `gitAutoSetup`, `gitSnapshotWarning`, `gitDisableSigning`, `gitRefresh` |

Notes:

- `count` returns **total pending**, not the number of late tasks. Use `list`
  and filter if you need urgency.
- Quick Add has no direct plugin command; open it with
  `omarchy-shell shell toggle tablerase.ardoise '{}'`.
- The full contract, including multi-monitor behaviour, lives in
  [`DESIGN.md`](DESIGN.md).

---

## Your data

Plain JSON, written atomically, watched live.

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
      "done": false,
      "createdAt": 1789992760433,
      "reminder": "2026-09-22T09:00:00.000Z",
      "notified": false
    }
  ]
}
```

Stored at `~/.config/omarchy/tablerase.ardoise/`. Optional fields (`repo`,
`tags`, `location`, `updatedAt`, `dueDate`) let you attach coding context.

**Forward compatibility:** a file written by a newer Ardoise keeps its higher
`version` and is passed through untouched, so rolling back never truncates
your list. Merges resolve per task by the most recent `updatedAt`.

Full schema, archive format, and storage details:
[`DESIGN.md` § 7](DESIGN.md).

---

## Troubleshooting

**The widget isn't on my bar.**

```bash
omarchy plugin list                       # is it discovered?
omarchy plugin enable tablerase.ardoise right
omarchy-restart-shell
```

**My keybindings show orange or red.**
The panel detects the bindings in your Hyprland config. Red means neither was
found. Check the file name for your setup (`bindings.lua` on Quattro,
`bindings.conf` on classic) and reload with `hyprctl reload`.

**Reminders aren't firing.**
Confirm the task actually has a `reminder` in the past and `notified: false`.
The service polls every 15 s, so allow a short delay after setting one.

**What did I change?**
Open the snapshot panel with the header button or <kbd>u</kbd> for a commit
history of your list.

**Reading the logs.**

```bash
journalctl --user -f | grep -i ardoise
```

**Starting over.**
Stop the shell plugin, delete `~/.config/omarchy/tablerase.ardoise/` to remove
tasks and their history, then re-enable.

---

## Development

```bash
npm install          # no dependencies; this just primes the scripts
npm run check        # typecheck, lint, validate manifest, full test suite
npm run test:fast    # unit tiers only (< 0.8s)
npm run test:docker  # reproduce CI exactly in a container
```

Tests are tiered by what they need; some are deliberately local-only because
they require a live compositor. See [`AGENTS.md`](AGENTS.md) for the tier table
and the CI contract, and [`DESIGN.md`](DESIGN.md) for the UI specification and
data schemas.

---

## Acknowledgments

- **[OmaTasks for Todoist](https://github.com/crmne/omatasks)** by
  **Carmine Paolino** ([@crmne](https://github.com/crmne)) (MIT), author of the
  multi-kind overlay pattern behind the Quick Add modal, and the headless
  preview pipeline.
- **[Omarchy](https://github.com/omacom/omarchy)**: the bar widget
  architecture, theme tokens, and the desktop this lives on.

---

## License

This project is licensed under the [MIT License](./LICENSE).
