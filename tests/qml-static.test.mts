import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawnSync, execFileSync } from "node:child_process";
import { extractHandler, findOnPath, repoDir } from "./helpers/qml-test-utils.mts";

test("Static QML Analysis: All QQC2 and custom UI components have required imports", () => {
  const rootFiles = fs
    .readdirSync(repoDir)
    .filter((f) => f.endsWith(".qml"))
    .map((f) => path.join(repoDir, f));
  const uiSubDir = path.join(repoDir, "ui");
  const uiFiles = fs.existsSync(uiSubDir)
    ? fs.readdirSync(uiSubDir).filter((f) => f.endsWith(".qml")).map((f) => path.join(uiSubDir, f))
    : [];
  const qmlFiles = [...rootFiles, ...uiFiles];

  assert.ok(qmlFiles.length >= 4, "Found core QML files in repository");

  const qqc2Controls = [
    "ToolTip",
    "TextArea",
    "TextField",
    "ScrollView",
    "Button",
    "RoundButton",
    "Popup",
    "Dialog",
    "SpinBox",
    "ComboBox",
    "ProgressBar",
    "Slider",
    "Switch",
    "TabBar",
    "TabButton"
  ];

  for (const file of qmlFiles) {
    const filename = path.basename(file);
    const content = fs.readFileSync(file, "utf8");

    // Remove single-line and multi-line comments for syntax checking
    const stripped = content
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\/\/.*$/gm, "");

    // Check QQC2 controls: if used as a QML type declaration (e.g. `ToolTip {` or `TextArea {`),
    // the file MUST import QtQuick.Controls
    for (const ctrl of qqc2Controls) {
      const typeDeclRegex = new RegExp(`\\b${ctrl}\\s*\\{`, "g");
      if (typeDeclRegex.test(stripped)) {
        const hasControlsImport = /import\s+QtQuick\.Controls\b/.test(stripped);
        assert.ok(
          hasControlsImport,
          `File ${filename} uses '${ctrl}' but is missing 'import QtQuick.Controls'`
        );
      }
    }

    // Naked ToolTip check: Omarchy plugins should use PanelToolTip instead of raw ToolTip
    // unless explicitly needed. But if ToolTip is declared, it must have import QtQuick.Controls.
    const nakedToolTip = /\bToolTip\s*\{/.test(stripped);
    if (nakedToolTip) {
      assert.ok(
        /import\s+QtQuick\.Controls\b/.test(stripped),
        `File ${filename} uses bare 'ToolTip' without 'import QtQuick.Controls'`
      );
    }

    // Check qs.Commons usage: Color.*, Style.*, Border.* require import qs.Commons
    if (/\b(Color|Style|Border)\.[a-zA-Z0-9_]/.test(stripped)) {
      assert.ok(
        /import\s+qs\.Commons\b/.test(stripped),
        `File ${filename} uses Color/Style/Border but is missing 'import qs.Commons'`
      );
    }

    // Check qs.Ui usage: PanelToolTip, PanelActionButton, etc. require import qs.Ui
    if (/\b(PanelToolTip|PanelActionButton|PanelSectionHeader|KeyboardPanel|PanelKeyCatcher)\s*\{/.test(stripped)) {
      assert.ok(
        /import\s+qs\.Ui\b/.test(stripped),
        `File ${filename} uses Omarchy Ui components but is missing 'import qs.Ui'`
      );
    }
  }
});

test("UI Ergonomics & Shortcuts Integrity: Action buttons focus, help Backspace dismiss, and GitHub brand link", () => {
  const quickAddContent = fs.readFileSync(path.join(repoDir, "QuickAdd.qml"), "utf8");
  const panelContent = fs.readFileSync(path.join(repoDir, "PanelContent.qml"), "utf8");
  const panelLogicContent = fs.readFileSync(path.join(repoDir, "PanelLogic.js"), "utf8");
  const panelQmlContent = fs.readFileSync(path.join(repoDir, "Panel.qml"), "utf8");
  const taskNotesAreaContent = fs.readFileSync(path.join(repoDir, "TaskNotesArea.qml"), "utf8");
  const designContent = fs.readFileSync(path.join(repoDir, "DESIGN.md"), "utf8");
  const uiSubDir = path.join(repoDir, "ui");
  const uiFilesContent = fs.existsSync(uiSubDir)
    ? fs.readdirSync(uiSubDir).filter((f) => f.endsWith(".qml")).map((f) => fs.readFileSync(path.join(uiSubDir, f), "utf8")).join("\n")
    : "";
  const allUiContent = panelContent + "\n" + uiFilesContent;

  // 1. QuickAdd action buttons: Add button must NOT have hardcoded 'selected: true',
  // and both buttons must link 'selected' and 'hasCursor' to the active actionIndex.
  const actionButtonsStart = quickAddContent.indexOf("id: actionButtons");
  assert.ok(actionButtonsStart !== -1, "Found actionButtons row in QuickAdd.qml");
  const actionButtonsCode = quickAddContent.slice(actionButtonsStart);
  assert.ok(
    !/selected:\s*true\b/.test(actionButtonsCode),
    "QuickAdd action buttons must not have hardcoded selected: true"
  );
  assert.ok(
    quickAddContent.includes('selected: (root.focusSection === "actions") && (root.actionIndex === 0)'),
    "cancelBtn must bind selected state to actionIndex === 0"
  );
  assert.ok(
    quickAddContent.includes('selected: (root.focusSection === "actions") && (root.actionIndex === 1)'),
    "addBtn must bind selected state to actionIndex === 1"
  );

  // 1b. Title validation & disabled state when title is missing
  assert.ok(
    quickAddContent.includes("readonly property bool hasValidTitle:") &&
      quickAddContent.includes("readonly property bool canSubmit: hasValidTitle"),
    "QuickAdd must declare hasValidTitle and canSubmit properties"
  );
  assert.ok(
    quickAddContent.includes("enabled: root.canSubmit") &&
      quickAddContent.includes("opacity: root.canSubmit ? 1.0 : 0.4"),
    "addBtn must visibly disable with opacity 0.4 when title is missing"
  );
  assert.ok(
    quickAddContent.includes("id: titleErrorRow") &&
      quickAddContent.includes("visible: root.showTitleError || (taskInput.text.trim().length > 0 && !root.hasValidTitle)"),
    "QuickAdd must display inline titleErrorRow cue when title is missing"
  );
  assert.ok(
    quickAddContent.includes("if (!root.canSubmit)") &&
      quickAddContent.includes("root.showTitleError = true"),
    "QuickAdd submit must block execution and focus title field when canSubmit is false"
  );
  assert.ok(
    panelContent.includes("var parsed = TodoStore.parseTaskInput(text)") &&
      panelContent.includes("if (parsed.title && parsed.title.trim().length > 0)"),
    "PanelContent onAccepted must validate parsed title before adding"
  );

  // 1c. QuickAdd #profile and #tag autocomplete popup & key interception
  assert.ok(
    quickAddContent.includes("property bool autocompleteActive:") &&
      quickAddContent.includes('property string autocompleteMode: "profile"') &&
      quickAddContent.includes("readonly property var autocompleteMatches:"),
    "QuickAdd must declare autocompleteActive, autocompleteMode, and autocompleteMatches"
  );
  assert.ok(
    quickAddContent.includes("function checkAutocompleteAtCursor()") &&
      quickAddContent.includes("function applyAutocomplete(item)") &&
      quickAddContent.includes("function closeAutocomplete()"),
    "QuickAdd must declare checkAutocompleteAtCursor, applyAutocomplete, and closeAutocomplete"
  );
  assert.ok(
    quickAddContent.includes("id: autocompleteBox") &&
      quickAddContent.includes("visible: root.autocompleteActive && root.autocompleteMatches.length > 0"),
    "QuickAdd must render autocompleteBox conditionally on active state and matches"
  );
  assert.ok(
    quickAddContent.includes("if (root.autocompleteActive && root.autocompleteMatches.length > 0)"),
    "QuickAdd taskInput key handlers must intercept Down, Up, Tab, Backtab, Return, and Escape when autocomplete is active"
  );
  assert.ok(
    quickAddContent.includes("TodoStore.resolveDefaultProfile"),
    "QuickAdd must call TodoStore.resolveDefaultProfile for intelligent default profile selection"
  );
  assert.ok(
    quickAddContent.includes("quickAddProfileSelector.resetScroll") &&
      quickAddContent.includes("root.ensureProfileVisible(root.selectedProfile)"),
    "QuickAdd must reset profile selector scroll offset and synchronize profile visibility on open and draft clearing"
  );



  // 2. Help search & shortcuts: Backspace on empty text dismisses modal
  assert.ok(
    allUiContent.includes("event.key === Qt.Key_Backspace && keySearchField.text.length === 0"),
    "keySearchField must handle Backspace when empty to dismiss help modal"
  );
  assert.ok(
    allUiContent.includes('keySearchField.text.trim().length === 0'),
    "keySearchField must implement two-stage escape checking for empty text"
  );
  assert.ok(
    allUiContent.includes('readonly property bool isNavFocused: (root.focusSection === "search") && !keySearchField.activeFocus'),
    "keySearchField BorderSurface must reflect navigation focus when blurred in search section"
  );
  assert.ok(
    !panelLogicContent.includes('"i / a / /"'),
    "keybindingsList must avoid ambiguous 'i / a / /' notation"
  );
  assert.ok(
    panelLogicContent.includes('"i / a"'),
    "keybindingsList must list 'i / a' for task input focus"
  );
  assert.ok(
    panelLogicContent.includes('"/ / Ctrl+F"'),
    "keybindingsList must list '/ / Ctrl+F' for search"
  );
  assert.ok(
    panelContent.includes("root.detectedPanelShortcut") || panelContent.includes("root.detectedShortcut"),
    "keybindingsList must include the detected desktop shortcut"
  );

  // 3. Panel header brand logo linking to GitHub repo
  assert.ok(
    panelContent.includes("https://github.com/Tablerase/omarchy-ardoise"),
    "Panel header brand link must point to Tablerase/omarchy-ardoise"
  );
  assert.ok(
    panelContent.includes("ArdoiseIcon") && panelContent.includes("id: brandRow"),
    "Panel header must feature the ArdoiseIcon brand mark beside the Ardoise title"
  );
  assert.ok(
    panelContent.includes("id: searchBtn") && panelContent.includes('"󰍉"'),
    "Panel header must feature searchBtn with magnifying glass icon"
  );
  assert.ok(
    panelContent.includes("id: searchRow") && panelContent.includes("id: searchField"),
    "PanelContent must include expandable searchRow and searchField"
  );
  assert.ok(
    panelContent.includes('placeholderText: "Search tasks, notes, tags, #profiles..."'),
    "searchField must describe comprehensive search capabilities in placeholder"
  );
  assert.ok(
    quickAddContent.includes('placeholderText: "What needs to be done? (e.g. #work Fix navbar #ui)"'),
    "QuickAdd taskInput must feature clear placeholder with #profile, title, and #tag example"
  );
  assert.ok(
    panelContent.includes('shortcut: "/ or Ctrl+F"'),
    "searchBtn tooltip must document '/ or Ctrl+F' shortcuts"
  );

  // 4. Codebase & Multi-Repo Context
  assert.ok(
    quickAddContent.includes("id: detectContextProc"),
    "QuickAdd must feature detectContextProc for Hyprland CWD auto-detection"
  );
  assert.ok(
    quickAddContent.includes("TodoStore.addTodo(root.store, rawText, desc, root.selectedProfile, rem, loc)"),
    "QuickAdd submit must pass location context to TodoStore.addTodo"
  );
  assert.ok(
    panelContent.includes("id: repoBadge"),
    "PanelContent must display repoBadge for multi-repo task identification"
  );
  assert.ok(
    panelContent.includes("id: openLocBtn") && panelContent.includes("Codebase") && panelContent.includes('iconText: "󰅩"'),
    "PanelContent must display openLocBtn with code glyph 󰅩 to launch editor directly in target codebase"
  );
  assert.ok(
    quickAddContent.includes('if (Boolean(root.detectedContext && root.attachLocation)) secs.push("location")'),
    "QuickAdd must include location in getActiveSections when location is detected and attached"
  );
  assert.ok(
    quickAddContent.includes('if (root.focusSection === "location")') &&
      quickAddContent.includes("root.attachLocation = false"),
    "QuickAdd must allow detaching location via x/Del/Backspace/Enter key navigation"
  );
  assert.ok(
    quickAddContent.includes("id: locationPill") &&
      quickAddContent.includes('(root.focusSection === "location")'),
    "QuickAdd location pill must display focus styling when active"
  );
  assert.ok(
    panelContent.includes("id: itemHeaderCol") && panelContent.includes("id: chipsRow"),
    "PanelContent must feature a two-line layout separating title and chips when badges are present"
  );

  // 4b. QuickAdd Task Edit Mode, Tag Management, and Shell Summon Bridge
  assert.ok(
    quickAddContent.includes("property var editingTaskId:") &&
      quickAddContent.includes("readonly property bool isEditMode:") &&
      quickAddContent.includes("property var editTags:"),
    "QuickAdd must declare editingTaskId, isEditMode, and editTags state properties"
  );
  assert.ok(
    quickAddContent.includes("function removeEditTag(tag)") &&
      quickAddContent.includes("function addEditTag(tag)"),
    "QuickAdd must provide removeEditTag and addEditTag helper functions"
  );
  assert.ok(
    quickAddContent.includes('text: root.isEditMode ? "Edit Task" : "Quick Add Task"') &&
      quickAddContent.includes('text: root.isEditMode ? "Save" : "Add"'),
    "QuickAdd must adapt header title and primary action button for edit mode"
  );
  assert.ok(
    quickAddContent.includes("TodoStore.updateTodo(root.store, root.editingTaskId,") &&
      quickAddContent.includes("tags: mergedTags"),
    "QuickAdd submit must update existing task via TodoStore.updateTodo including tags in edit mode"
  );
  assert.ok(
    quickAddContent.includes("id: quickAddTagsContainer") &&
      quickAddContent.includes("id: quickAddTagSearchBox") &&
      quickAddContent.includes("Ui.TagProfileSearchBox"),
    "QuickAdd must integrate quickAddTagsContainer and Ui.TagProfileSearchBox for tag management"
  );
  assert.ok(
    quickAddContent.includes("id: quickAddProfileSearchChip") &&
      quickAddContent.includes("id: quickAddProfileSearchBox") &&
      quickAddContent.includes('mode: "profile"'),
    "QuickAdd must integrate quickAddProfileSearchChip and Ui.TagProfileSearchBox in profile mode for profile management"
  );
  assert.ok(
    quickAddContent.includes('if (root.focusSection === "tags")') &&
      quickAddContent.includes("root.removeEditTag(root.activeTags[root.tagChipIndex])"),
    "QuickAdd must support deleting tags via x/Del/Backspace when tags section is focused"
  );
  assert.ok(
    panelContent.includes('mode: "edit"') &&
      panelContent.includes('bar.shell.summon(root.moduleName, JSON.stringify({ mode: "edit", taskId: taskId }))'),
    "PanelContent must summon QuickAdd overlay in edit mode when editing a task"
  );
  assert.ok(
    panelContent.includes('id === "edit_task"') &&
      panelContent.includes("root.openEditor(task.id)"),
    "PanelContent must support edit_task in task context menu to open task editor"
  );
  assert.ok(
    panelContent.includes("cleanRepoName") &&
      panelContent.includes("root.cleanRepoName(itemRow.modelData.repo)"),
    "PanelContent must format repo chip to strip repo owner for display without modifying location"
  );
  assert.ok(
    panelContent.includes("id: profReassignContainer") &&
      panelContent.includes("id: profReassignFlickable"),
    "PanelContent must feature a compact horizontal scrollable profile reassignment bar in expanded view"
  );
  assert.ok(
    panelContent.includes('property string expandedSubSection: "header"') &&
      panelContent.includes("root.expandedSubSection === ") &&
      panelContent.includes("checkExpandedSubSectionValidity"),
    "PanelContent must support navigable sub-sections in expanded tasks and validate sub-section validity when task context changes"
  );
  assert.ok(
    quickAddContent.includes("else if (targetTask.repo)") &&
      quickAddContent.includes("repo: finalRepo"),
    "QuickAdd must support fallback repo context detection and pass finalRepo to updateTodo on edit submit"
  );
  assert.ok(
    panelQmlContent.includes("panelContent.handleEscape && panelContent.handleEscape()"),
    "Panel.qml must delegate escape handling to panelContent.handleEscape for two-stage escape"
  );
  assert.ok(
    taskNotesAreaContent.includes("property bool isNavFocused: false") &&
      taskNotesAreaContent.includes("textArea.activeFocus") &&
      taskNotesAreaContent.includes("root.isNavFocused"),
    "TaskNotesArea must support isNavFocused for differentiated nav (1px) vs insert (2px) focus border"
  );
  assert.ok(
    panelContent.includes("function focusNotesEditor()") &&
      (panelContent + panelLogicContent).includes("root.focusNotesEditor()"),
    "PanelContent must provide robust focusNotesEditor helper for notes navigation"
  );
  assert.ok(
    allUiContent.includes("function ensureVisible(idx)") &&
      panelContent.includes("itemRow.ensureReassignProfileVisible"),
    "profReassignFlickable must support ensureVisible auto-scrolling on profile navigation"
  );
  assert.ok(
    panelContent.includes("id: profSearchChip") &&
      panelContent.includes("id: profDivider") &&
      panelContent.includes("id: tagSearchChip") &&
      panelContent.includes("id: tagDividerWrapper") &&
      panelContent.includes("TagProfileSearchBox") &&
      panelContent.includes("openTaskSearch") &&
      panelContent.includes("root.returnFocusRequested()"),
    "PanelContent must feature separate search chips (󰍉), unanchored tag divider wrapper, TagProfileSearchBox autocompletion, and returnFocusRequested on close"
  );
  const tagSearchBoxContent = fs.readFileSync(path.join(repoDir, "ui", "TagProfileSearchBox.qml"), "utf8");
  assert.ok(
    tagSearchBoxContent.includes("onVisibleChanged:") &&
      tagSearchBoxContent.includes("function reset()") &&
      tagSearchBoxContent.includes("searchInput.forceActiveFocus()"),
    "TagProfileSearchBox must acquire focus on visible changed to prevent shortcut freezes"
  );

  // 4b. Task Completion Satisfaction & Dedicated Completed Fold
  const taskCheckContent = fs.readFileSync(path.join(repoDir, "ui", "TaskCheck.qml"), "utf8");
  assert.ok(
    taskCheckContent.includes("id: popAnimation") &&
      taskCheckContent.includes("SequentialAnimation") &&
      taskCheckContent.includes("Easing.OutBack"),
    "TaskCheck must feature bouncy pop scale animation on completion toggle"
  );
  assert.ok(
    panelContent.includes("id: strikeLine") &&
      panelContent.includes("Behavior on width") &&
      panelContent.includes("Math.min(titleLabel.contentWidth, titleLabel.width)"),
    "PanelContent must feature left-to-right animated strikethrough line across title"
  );
  assert.ok(
    panelContent.includes("pendingCompletionIds") &&
      panelContent.includes("completionGraceTimer") &&
      panelContent.includes("slideStartTimer") &&
      panelContent.includes("slidingOutTaskIds") &&
      panelContent.includes("flushPendingCompletions"),
    "PanelContent must implement 600ms grace period, slideStartTimer, and pending completion dwell state"
  );
  assert.ok(
    panelContent.includes("id: rowSlideTranslate") &&
      panelContent.includes("id: justCompletedAnim") &&
      panelContent.includes("justCompletedTaskIds"),
    "PanelContent must animate completed items sliding down into the completed fold"
  );
  assert.ok(
    panelContent.includes("id: completedHeader") &&
      panelContent.includes("id: foldPill") &&
      panelContent.includes("completedFoldOpen"),
    "PanelContent must feature dedicated completed fold divider and toggle pill"
  );

  // 4c. Synchronized Row Expansion & Fluid Motion
  assert.ok(
    panelContent.includes("enabled: !root._suppressRowTransitions && (delegateRoot.isSlidingOut || delegateRoot.isHiddenByFold)"),
    "delegateRoot Behavior on implicitHeight must be disabled during expand/collapse and tab switches to prevent double-animation lag"
  );
  assert.ok(
    panelContent.includes("id: itemRowHeightAnim") &&
      panelContent.includes("clip: (itemRowHeightAnim && itemRowHeightAnim.running) || delegateRoot.isSlidingOut"),
    "itemRow must strictly clip during height animation to avoid content rendering over adjacent items"
  );
  assert.ok(
    panelContent.includes("id: expandedDetailsCol") &&
      panelContent.includes("Behavior on opacity"),
    "expandedDetailsCol must smoothly fade in with opacity transition"
  );

  // 4d. Inline Task Title Editing
  assert.ok(
    panelContent.includes("id: titleEditor") &&
      panelContent.includes("id: rowEditBtn") &&
      panelContent.includes("id: titleClickArea") &&
      panelContent.includes("property var editingTaskId: -1") &&
      panelContent.includes("startEditingTask(") &&
      panelContent.includes("commitEditingTask(") &&
      panelContent.includes("cancelEditingTask("),
    "PanelContent must implement inline title editor (titleEditor, rowEditBtn, titleClickArea, and editingTaskId state)"
  );

  // 4d. Dynamic Reminder Presets (Real-time recalculation)
  assert.ok(
    quickAddContent.includes("refreshReminderPresets") &&
      quickAddContent.includes("TodoStore.computePresetReminder"),
    "QuickAdd must support dynamic reminder preset refreshing and computePresetReminder"
  );
  assert.ok(
    panelContent.includes("refreshReminderPresets") &&
      panelContent.includes("TodoStore.computePresetReminder"),
    "PanelContent must refresh reminder presets dynamically and use computePresetReminder"
  );
  assert.ok(
    quickAddContent.includes("Ui.ReminderPicker") &&
      quickAddContent.includes("onCustomSelected") &&
      panelContent.includes("Ui.ReminderPicker") &&
      panelContent.includes("openCustomReminderPicker"),
    "QuickAdd and PanelContent must integrate Ui.ReminderPicker and handle onCustomSelected"
  );
  const reminderPillsContent = fs.readFileSync(path.join(repoDir, "ui", "ReminderPills.qml"), "utf8");
  assert.ok(
    reminderPillsContent.includes("customBtn") &&
      reminderPillsContent.includes("customBtnTrailing") &&
      reminderPillsContent.includes("getItemAtVisualIndex") &&
      reminderPillsContent.includes("customSelected") &&
      reminderPillsContent.includes("showCustomPill"),
    "ReminderPills must support custom reminder pill, leading/trailing layout, and customSelected signal"
  );
  assert.ok(
    reminderPillsContent.includes("leftPadding: Style.space(6)") &&
      reminderPillsContent.includes("rightPadding: Style.space(6)"),
    "ReminderPills must include left and right padding to avoid edge chip scale cropping"
  );
  assert.ok(
    reminderPillsContent.includes("property var reminders:") &&
      reminderPillsContent.includes("activeRemindersRepeater") &&
      reminderPillsContent.includes("removeReminderRequested") &&
      reminderPillsContent.includes("remRemoveBtn"),
    "ReminderPills must support active reminders list, removal button, and removeReminderRequested signal"
  );
  assert.ok(
    quickAddContent.includes("property var selectedReminders:") &&
      quickAddContent.includes("property var draftReminders:") &&
      panelContent.includes("onRemoveReminderRequested:"),
    "QuickAdd and PanelContent must integrate multiple reminders state and removal signal"
  );
  const profileSelectorContent = fs.readFileSync(path.join(repoDir, "ui", "ProfileSelector.qml"), "utf8");
  assert.ok(
    profileSelectorContent.includes("leftPadding: Style.space(6)") &&
      profileSelectorContent.includes("rightPadding: Style.space(6)"),
    "ProfileSelector must include left and right padding to avoid edge chip scale cropping"
  );
  assert.ok(
    profileSelectorContent.includes("function resetScroll()") &&
      profileSelectorContent.includes("padLeft = leftFadeEdge.width") &&
      profileSelectorContent.includes("padRight = rightFadeEdge.width") &&
      profileSelectorContent.includes("if (profileFlickable.width <= 0 || profileFlickable.contentWidth <= 0) return"),
    "ProfileSelector must implement resetScroll, clearance padding for left and right fade edges, and geometry readiness guards in ensureVisible"
  );
  assert.ok(
    quickAddContent.includes("property string baseProfile:") &&
      quickAddContent.includes("TodoStore.parseTaskInput(text, root.baseProfile, { treatEmbeddedAsTags: true })") &&
      quickAddContent.includes("root.selectedProfile = parsed.explicitProfile") &&
      quickAddContent.includes("root.profileChipIndex = idx"),
    "QuickAdd must maintain baseProfile and synchronize selectedProfile and profileChipIndex from parsedInput hashtags"
  );
  assert.ok(
    profileSelectorContent.includes("property bool wrap: false") &&
      profileSelectorContent.includes("Flow {") &&
      profileSelectorContent.includes("id: profileFlow") &&
      quickAddContent.includes("id: quickAddProfileSelector") &&
      quickAddContent.includes("wrap: false"),
    "ProfileSelector must support Flow wrapping mode and QuickAdd must configure wrap: false for single-line horizontal scrolling"
  );
  const reminderPickerContent = fs.readFileSync(path.join(repoDir, "ui", "ReminderPicker.qml"), "utf8");
  assert.ok(
    reminderPickerContent.includes("TodoStore.parseCustomReminder") &&
      reminderPickerContent.includes("calGrid") &&
      reminderPickerContent.includes("adjustMinutes") &&
      reminderPickerContent.includes("reminderConfirmed"),
    "ReminderPicker must implement natural language parsing, mini-calendar grid, time adjustments, and confirmation"
  );
  assert.ok(
    !reminderPickerContent.includes('text = ""') &&
      reminderPickerContent.includes("card.forceActiveFocus()") &&
      reminderPickerContent.includes("isNavFocused") &&
      reminderPickerContent.includes("manualInput.forceActiveFocus()"),
    "ReminderPicker must adhere to Two-Stage Escape: never wipe draft text on Escape, blur to card container mode, support re-entry via i/a, and provide nav focus styling"
  );
  assert.ok(
    reminderPickerContent.includes("adjustCalendarDay") &&
      reminderPickerContent.includes("jumpToToday") &&
      reminderPickerContent.includes("jumpToMonthBound") &&
      reminderPickerContent.includes('"calendar"') &&
      reminderPickerContent.includes("dateConfirmed") &&
      reminderPickerContent.includes("TodoStore.getMonthName") &&
      reminderPickerContent.includes("defaultTime") &&
      reminderPickerContent.includes("opacity: dayCell.modelData.isCurrentMonth ? 1 : 0") &&
      !reminderPickerContent.includes("visible: dayCell.modelData.isCurrentMonth"),
    "ReminderPicker must support full keyboard Vim navigation for calendar grid, month name header formatting, and preserve grid column alignment via opacity: 0"
  );
  const datePickerPath = path.join(repoDir, "ui", "DatePicker.qml");
  assert.ok(fs.existsSync(datePickerPath), "ui/DatePicker.qml must exist for reusable due-date / milestone picking");
  const datePickerContent = fs.readFileSync(datePickerPath, "utf8");
  assert.ok(
    datePickerContent.includes("ReminderPicker {") &&
      datePickerContent.includes('mode: "dueDate"') &&
      datePickerContent.includes("allowPastDates: true"),
    "DatePicker must inherit ReminderPicker and default to dueDate mode with allowPastDates: true"
  );

  // 4e. Expanded Drawer Title Reveal (long titles must be readable, not truncated)
  assert.ok(
    panelContent.includes("wrapMode: itemRow.isExpanded ? Text.Wrap : Text.NoWrap") &&
      panelContent.includes("elide: itemRow.isExpanded ? Text.ElideNone : Text.ElideRight") &&
      panelContent.includes("verticalAlignment: itemRow.isExpanded ? Text.AlignTop : Text.AlignVCenter"),
    "PanelContent title must stay single-line and elided when collapsed, and wrap to reveal the full title when the drawer is expanded"
  );
  assert.ok(
    panelContent.includes("readonly property bool titleWraps: titleLabel.visible && titleLabel.lineCount > 1") &&
      panelContent.includes(
        "readonly property real firstLineHeight: titleLabel.lineCount > 0 ? (titleLabel.height / titleLabel.lineCount) : Style.space(22)"
      ) &&
      panelContent.includes("readonly property real firstLineCenterY: titleLabel.y + firstLineHeight / 2"),
    "titleRowItem must derive wrap state and the first-line center from measured title geometry, never from font metrics"
  );
  assert.ok(
    (panelContent.match(/anchors\.verticalCenterOffset: titleRowItem\.firstLineCenterOffset/g) || []).length === 4,
    "Checkbox, action buttons, inline profile badge, and title editor must all align to the first title line when it wraps"
  );
  assert.ok(
    panelContent.includes("!itemRow.isExpanded && (titleHover.hovered || titleClickArea.containsMouse) && titleLabel.truncated"),
    "Title hover tooltip must be suppressed while expanded, where the full title is already visible"
  );
  assert.ok(
    panelContent.includes(
      "visible: opacity > 0.01 && root.editingTaskId !== itemRow.modelData.id && !titleRowItem.titleWraps"
    ),
    "Strikethrough must be suppressed for wrapped multi-line titles in the drawer"
  );
  assert.ok(
    designContent.includes("Expanded Drawer Title Reveal") &&
      designContent.includes("wrapMode: Text.Wrap") &&
      designContent.includes("titleRowItem.titleWraps"),
    "DESIGN.md must document the expanded drawer multi-line title reveal"
  );

  // 4f. Too-Tall Focused Row Keeps Its Top In View
  // Motion onto an expanded drawer used to bottom-align it; because the drawer
  // is taller than the list viewport, that pushed its top (and the wrapped
  // title) above the viewport where the Flickable's clip cut it off.
  assert.ok(
    panelContent.includes("var itemFitsViewport = item.height + Style.space(8) <= todoListFlickable.height") &&
      panelContent.includes("var target = itemFitsViewport") &&
      panelContent.includes("? itemBottom - todoListFlickable.height + Style.space(6)") &&
      panelContent.includes(": itemTop - Style.space(2)"),
    "ensureTaskVisible must keep the top of a focused item that is taller than the viewport in view"
  );
  assert.ok(
    designContent.includes("Too-tall focused item"),
    "DESIGN.md must document the too-tall focused item alignment rule"
  );

  const barWidgetContent = fs.readFileSync(path.join(repoDir, "BarWidget.qml"), "utf8");
  assert.ok(
    barWidgetContent.includes('target: "tablerase.ardoise"') &&
      barWidgetContent.includes("function toggleTodo(") &&
      barWidgetContent.includes("function update(") &&
      barWidgetContent.includes("function remove(") &&
      barWidgetContent.includes("function gitHistory(") &&
      barWidgetContent.includes("function gitRollback(") &&
      barWidgetContent.includes("function gitRecover(") &&
      barWidgetContent.includes("function gitSync(") &&
      barWidgetContent.includes("function gitSetRemote("),
    "BarWidget must declare IpcHandler with target 'tablerase.ardoise' and Git snapshot/sync methods"
  );
  assert.ok(
    panelContent.includes("id: gitBtn") &&
      panelContent.includes("id: gitModal") &&
      panelContent.includes("id: helpModal") &&
      panelContent.includes("property bool showGitModal"),
    "PanelContent must implement Git button, GitModal, HelpModal, and showGitModal state"
  );

  // 5. Multi-Engine Context Detection Tool (Prioritizing VS Code)
  const detectScript = path.join(repoDir, "tools", "detect-context.sh");
  assert.ok(fs.existsSync(detectScript), "tools/detect-context.sh must exist");
  const detectScriptSource = fs.readFileSync(detectScript, "utf8");
  assert.ok(
    detectScriptSource.includes("get_vscode_dir") && detectScriptSource.includes("storage.json"),
    "detect-context.sh must inspect VS Code/Cursor/VSCodium storage.json"
  );
  assert.ok(
    detectScriptSource.includes("Priority 0: Default Editor in Omarchy") &&
      detectScriptSource.indexOf("Priority 0: Default Editor") < detectScriptSource.indexOf("Priority 1: VS Code"),
    "Omarchy default editor (Priority 0) must precede Priority 1 (VS Code)"
  );
});

test("UI Tooltip Badges & Shortcut Parity: KeyBadge and ShortcutToolTip components render keyboard badges with consistent styling across buttons and help modal", () => {
  const keyBadgePath = path.join(repoDir, "ui", "KeyBadge.qml");
  const shortcutToolTipPath = path.join(repoDir, "ui", "ShortcutToolTip.qml");
  const helpModalPath = path.join(repoDir, "ui", "HelpModal.qml");
  const panelContentPath = path.join(repoDir, "PanelContent.qml");

  assert.ok(fs.existsSync(keyBadgePath), "ui/KeyBadge.qml must exist");
  assert.ok(fs.existsSync(shortcutToolTipPath), "ui/ShortcutToolTip.qml must exist");

  const keyBadgeContent = fs.readFileSync(keyBadgePath, "utf8");
  const shortcutToolTipContent = fs.readFileSync(shortcutToolTipPath, "utf8");
  const helpModalContent = fs.readFileSync(helpModalPath, "utf8");
  const panelContent = fs.readFileSync(panelContentPath, "utf8");

  // 1. KeyBadge styling invariants
  assert.ok(keyBadgeContent.includes('property string keyText: ""'), "KeyBadge must have keyText property");
  assert.ok(keyBadgeContent.includes('property color badgeColor: Color.accent'), "KeyBadge must default badgeColor to Color.accent");
  assert.ok(keyBadgeContent.includes('font.family: "monospace"'), "KeyBadge must use monospace font");

  // 2. ShortcutToolTip multi-key and styling invariants
  assert.ok(shortcutToolTipContent.includes("KeyBadge {"), "ShortcutToolTip must instantiate KeyBadge component");
  assert.ok(shortcutToolTipContent.includes('split(" / ")'), "ShortcutToolTip must split multiple key combinations for badges");
  assert.ok(shortcutToolTipContent.includes("BorderSurface {"), "ShortcutToolTip background must use BorderSurface");
  assert.ok(
    shortcutToolTipContent.includes("anchors.horizontalCenter: parent.horizontalCenter"),
    "ShortcutToolTip must center shortcut and description in its line"
  );

  // 3. HelpModal parity
  assert.ok(helpModalContent.includes("KeyBadge {"), "HelpModal must render shortcut items using KeyBadge");
  assert.ok(helpModalContent.includes("ShortcutToolTip {"), "HelpModal closeHelpBtn must use ShortcutToolTip");
  assert.ok(
    helpModalContent.includes("Keys.onPressed: function(event) {") &&
      helpModalContent.includes('event.key === Qt.Key_J || event.text === "j"') &&
      helpModalContent.includes('root.focusSection = "search"'),
    "HelpModal closeHelpBtn must support vim motion navigation down to search"
  );

  const gitModalPath = path.join(repoDir, "ui", "GitModal.qml");
  const gitModalContent = fs.readFileSync(gitModalPath, "utf8");
  const barWidgetContent = fs.readFileSync(path.join(repoDir, "BarWidget.qml"), "utf8");
  assert.ok(
    gitModalContent.includes("ListView {") &&
      gitModalContent.includes("id: snapshotList") &&
      gitModalContent.includes("loadMoreGitHistory") &&
      gitModalContent.includes("positionViewAtIndex"),
    "GitModal must use virtualized ListView with lazy-loaded pagination and positionViewAtIndex"
  );
  assert.ok(
    barWidgetContent.includes("function loadMoreGitHistory(") &&
      barWidgetContent.includes("property int gitLogLimit:"),
    "BarWidget must declare gitLogLimit and loadMoreGitHistory for lazy-loading snapshots"
  );
  assert.ok(
    gitModalContent.includes("syncFocusIndex") &&
      gitModalContent.includes("saveRemoteBtn") &&
      gitModalContent.includes("syncNowBtn") &&
      gitModalContent.includes("hasCursor: (root.activeTab === 1)"),
    "GitModal must support full vim motion navigation and cursor highlighting in Tab 1"
  );
  assert.ok(
    gitModalContent.includes("Keys.priority: Keys.BeforeItem") &&
      gitModalContent.includes("remoteField.focus = false") &&
      !/if\s*\(\s*remoteField\.text\.trim\(\)\.length\s*===\s*0\s*\)\s*\{\s*root\.close\(\)/.test(gitModalContent),
    "GitModal remoteField must implement two-stage escape (switch from insert to normal mode) without dismissing the modal on empty text"
  );
  assert.ok(
    gitModalContent.includes("snapshotSection") &&
      gitModalContent.includes("actionButtonIndex") &&
      gitModalContent.includes("hasCursor: (root.activeTab === 0) && (root.snapshotSection === \"actions\") && (root.actionButtonIndex === 0)") &&
      gitModalContent.includes("hasCursor: (root.activeTab === 0) && (root.snapshotSection === \"actions\") && (root.actionButtonIndex === 1)"),
    "GitModal must support full vim motion section navigation and cursor highlighting on action buttons in Tab 0"
  );
  assert.ok(
    gitModalContent.includes("GitContextMenu {") &&
      gitModalContent.includes("id: contextMenu") &&
      gitModalContent.includes("openContextMenuForSelected"),
    "GitModal must mount GitContextMenu for snapshot context actions"
  );
  const contextMenuPath = path.join(repoDir, "ui", "GitContextMenu.qml");
  assert.ok(fs.existsSync(contextMenuPath), "ui/GitContextMenu.qml must exist");
  const contextMenuContent = fs.readFileSync(contextMenuPath, "utf8");
  assert.ok(
    contextMenuContent.includes("signal rollbackRequested") &&
      contextMenuContent.includes("signal recoverRequested") &&
      contextMenuContent.includes("signal copyHashRequested"),
    "GitContextMenu must define rollbackRequested, recoverRequested, and copyHashRequested signals"
  );
  const contextActionMenuContent = fs.readFileSync(path.join(repoDir, "ui", "ContextActionMenu.qml"), "utf8");
  assert.ok(
    contextMenuContent.includes("ContextActionMenu {") &&
      contextMenuContent.includes("property alias card: menu.card") &&
      contextActionMenuContent.includes("implicitHeight: card.contentTopInset + card.contentBottomInset + menuContent.implicitHeight") &&
      contextActionMenuContent.includes("height: implicitHeight"),
    "GitContextMenu must delegate to ContextActionMenu whose card defines explicit height derived from menuContent"
  );

  // 4. Chip variant design system and interactions
  const chipPath = path.join(repoDir, "ui", "Chip.qml");
  assert.ok(fs.existsSync(chipPath), "ui/Chip.qml must exist");
  const chipContent = fs.readFileSync(chipPath, "utf8");
  assert.ok(
    chipContent.includes('property string variant: "default"') &&
      chipContent.includes("width: implicitWidth") &&
      chipContent.includes("height: implicitHeight") &&
      chipContent.includes("effectiveRadius") &&
      chipContent.includes("isMonospace: variant === \"location\"") &&
      chipContent.includes('variant === "time"'),
    "Ui.Chip must support width bound to implicitWidth, 'time' and 'location' variants with distinct radius and monospace properties"
  );
  assert.ok(
    panelContent.includes('variant: "time"') &&
      panelContent.includes('variant: "location"'),
    "PanelContent must use variant 'time' for reminders and 'location' for repositories/codebase chips"
  );
  assert.ok(
    panelContent.includes('root.expandedSubSection = "reminders"') &&
      panelContent.includes("root.openCodebase(itemRow.modelData)"),
    "PanelContent chips must provide click interactions to expand reminders and launch codebase"
  );

  // 5. PanelContent button tooltips using ShortcutToolTip
  const expectedButtons = [
    { id: "helpBtn", shortcut: "?" },
    { id: "shortcutBtn", shortcut: "root.detectedPanelShortcut" },
    { id: "addBtn", shortcut: "Enter" },
    { id: "rowExpandBtn", shortcut: "Enter" },
    { id: "rowDeleteBtn", shortcut: "x" },
    { id: "clearBtn", shortcut: "c" },
    { id: "archiveBtn", shortcut: "d" },
    { id: "quickAddBtn", shortcut: "A / " }
  ];

  for (const btn of expectedButtons) {
    assert.ok(
      panelContent.includes(`id: ${btn.id}`) || panelContent.includes(`id: ${btn.id}\n`),
      `PanelContent must contain button ${btn.id}`
    );
  }

  assert.ok(
    panelContent.includes("Ui.ShortcutToolTip {"),
    "PanelContent must use Ui.ShortcutToolTip for rich tooltips with badges"
  );
  assert.ok(
    panelContent.includes("root.detectedPanelShortcut") && panelContent.includes("root.detectedQuickAddShortcut"),
    "PanelContent must track both panel toggle and quick add shortcuts"
  );

  // Strictly explicit drawer expansion (no hover auto-expand timers)
  assert.ok(!panelContent.includes("hoverExpandTimer"), "PanelContent must not contain hoverExpandTimer");
  assert.ok(!panelContent.includes("hoverFoldTimer"), "PanelContent must not contain hoverFoldTimer");
  assert.ok(!panelContent.includes("listFoldTimer"), "PanelContent must not contain listFoldTimer");

  // Row click-to-expand and checkbox-to-complete separation
  assert.ok(panelContent.includes("function toggleExpand()"), "itemRow must implement toggleExpand()");

  // Locate rowMouseArea's onClicked handler by brace matching. A non-greedy
  // regex would stop at the first `}`, which is an inner block (e.g. the
  // `onPositionChanged` guard) rather than the handler's own closing brace.
  const rowClick = extractHandler(panelContent, "id: rowMouseArea", "onClicked");
  assert.ok(rowClick, "PanelContent must define an onClicked handler on rowMouseArea");
  assert.ok(
    rowClick.includes("itemRow.toggleExpand()"),
    "rowMouseArea.onClicked must invoke itemRow.toggleExpand()"
  );
  assert.ok(
    !rowClick.includes("root.toggleTodo"),
    "rowMouseArea.onClicked must not call root.toggleTodo (that is the checkbox's job)"
  );

  // QuickAdd hint text truncation tooltip
  const quickAddContent = fs.readFileSync(path.join(repoDir, "QuickAdd.qml"), "utf8");
  assert.ok(
    quickAddContent.includes("id: hintText") &&
      quickAddContent.includes("id: hintHover") &&
      quickAddContent.includes("PanelToolTip {") &&
      quickAddContent.includes("visible: hintHover.hovered && hintText.truncated"),
    "QuickAdd hintText must display PanelToolTip on hover when text is truncated"
  );
});

test("IPC Contract: documented commands match the IpcHandler in DESIGN.md and README", () => {
  // Static contract check. The live-shell IPC test can only run on a real
  // Omarchy desktop, so this catches command drift on every platform -
  // including CI. Both docs are user-facing, so both are held to the handler.
  const barWidget = fs.readFileSync(path.join(repoDir, "BarWidget.qml"), "utf8");
  const designDoc = fs.readFileSync(path.join(repoDir, "DESIGN.md"), "utf8");
  const readme = fs.readFileSync(path.join(repoDir, "README.md"), "utf8");

  const handlerStart = barWidget.indexOf("IpcHandler {");
  assert.ok(handlerStart !== -1, "BarWidget must declare an IpcHandler");
  const handlerBlock = barWidget.slice(handlerStart);

  const implemented = new Set(
    [...handlerBlock.matchAll(/^\s*function\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/gm)].map((m) => m[1])
  );

  /** `... ardoise <cmd>` and slash lists (`... ardoise open` / `close`). */
  const prefixForm = (doc: string) => {
    const found = new Set<string>();
    for (const line of doc.split("\n")) {
      if (!line.includes("tablerase.ardoise")) continue;
      const direct = /tablerase\.ardoise\s+([A-Za-z_][A-Za-z0-9_]*)/.exec(line);
      if (direct) found.add(direct[1]);
      for (const cont of line.matchAll(/\/\s*`([A-Za-z_][A-Za-z0-9_]*)`/g)) {
        found.add(cont[1]);
      }
    }
    return found;
  };

  /** Every backticked identifier in a slice of the doc. */
  const backticked = (doc: string, from: string, to?: string) => {
    const start = doc.indexOf(from);
    assert.notEqual(start, -1, `expected to find "${from}"`);
    const slice = to ? doc.slice(start, doc.indexOf(to, start)) : doc.slice(start);
    return new Set([...slice.matchAll(/`([A-Za-z_][A-Za-z0-9_]*)`/g)].map((m) => m[1]));
  };

  // DESIGN.md documents the full contract, so it must be exhaustive in both
  // directions. Payload values in the same sentence - e.g. the `done` field of
  // toggleTodo - are deliberately not matched by prefixForm.
  const designCommands = prefixForm(designDoc);
  assert.ok(designCommands.size > 0, "DESIGN.md must document the IPC command surface");

  for (const cmd of designCommands) {
    assert.ok(
      implemented.has(cmd),
      `DESIGN.md documents \`${cmd}\` but BarWidget's IpcHandler does not implement it`
    );
  }
  for (const cmd of implemented) {
    assert.ok(
      designCommands.has(cmd),
      `BarWidget implements IPC command \`${cmd}\` but DESIGN.md does not document it`
    );
  }

  // The README is user-facing, so it must document every command too - but
  // its grouping table is prose-heavy, so it is matched by backticked token
  // rather than by the shell prefix.
  const readmeCommands = new Set<string>([
    ...backticked(readme, "### All commands", "\n---"),
    ...prefixForm(readme),
  ]);

  for (const cmd of implemented) {
    assert.ok(
      readmeCommands.has(cmd),
      `BarWidget implements IPC command \`${cmd}\` but README.md does not document it`
    );
  }

  // Reverse check for the README, scoped to the grouping table. That section
  // contains command names only, so anything backticked there is meant to be a
  // command and a typo becomes a "Function not found" for the user.
  for (const cmd of backticked(readme, "### All commands", "\n---")) {
    assert.ok(
      implemented.has(cmd),
      `README.md lists \`${cmd}\` as a command but BarWidget's IpcHandler does not implement it`
    );
  }

  assert.ok(
    implemented.has("toggle") && implemented.has("list") && implemented.has("count"),
    "Core IPC entry points (toggle/list/count) must remain available"
  );
  assert.ok(
    implemented.has("addDetailed") && implemented.has("searchProfiles"),
    "New IPC entry points (addDetailed/searchProfiles) must be available in BarWidget"
  );
  assert.ok(
    implemented.has("setProfileIcon") && implemented.has("getProfileIcons"),
    "Profile icon IPC entry points (setProfileIcon/getProfileIcons) must be available in BarWidget"
  );
  assert.ok(
    implemented.has("gitSearch"),
    "gitSearch IPC entry point must be available in BarWidget (Phase 2 snapshot search)"
  );
});

test("Lua Keybindings Sandbox: tools/load-bindings.lua evaluates config and blocks unsafe calls", () => {
  const loadBindingsScript = path.join(repoDir, "tools", "load-bindings.lua");
  assert.ok(fs.existsSync(loadBindingsScript), "tools/load-bindings.lua must exist");

  const luaPath = findOnPath("lua");
  if (!luaPath) {
    if (process.env.CI) throw new Error("lua must be installed in CI");
    return;
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ardoise-lua-test-"));
  try {
    // 1. Declarative table return
    const tableFile = path.join(tmpDir, "table_bindings.lua");
    fs.writeFileSync(tableFile, 'return { open_editor = "o", search = "ctrl+s", jump_top = { "t", "Home" } }');
    const tableRes = spawnSync(luaPath, [loadBindingsScript, tableFile], { encoding: "utf8" });
    assert.equal(tableRes.status, 0);
    const tableJson = JSON.parse(tableRes.stdout.trim());
    assert.equal(tableJson.open_editor, "o");
    assert.equal(tableJson.search, "ctrl+s");
    assert.deepEqual(tableJson.jump_top, ["t", "Home"]);

    // 2. Imperative ardoise.bind syntax
    const imperativeFile = path.join(tmpDir, "imperative_bindings.lua");
    fs.writeFileSync(imperativeFile, 'ardoise.bind("o", "open_editor")\nardoise.bind("Ctrl+S", "search")');
    const impRes = spawnSync(luaPath, [loadBindingsScript, imperativeFile], { encoding: "utf8" });
    assert.equal(impRes.status, 0);
    const impJson = JSON.parse(impRes.stdout.trim());
    assert.equal(impJson.open_editor, "o");
    assert.equal(impJson.search, "Ctrl+S");

    // 3. Malicious attempt to use os.execute / io.open
    const evilFile = path.join(tmpDir, "evil.lua");
    const markerFile = path.join(tmpDir, "pwned.txt");
    fs.writeFileSync(evilFile, `os.execute("touch ${markerFile}")\nreturn { open_editor = "o" }`);
    const evilRes = spawnSync(luaPath, [loadBindingsScript, evilFile], { encoding: "utf8" });
    // Sandbox should block execution: os is nil, error caught, marker file must NOT exist
    assert.ok(!fs.existsSync(markerFile), "Sandbox must prevent os.execute from creating marker file");
    const evilJson = JSON.parse(evilRes.stdout.trim());
    assert.deepEqual(evilJson, {}, "Unsafe script execution error must safely return empty object");

    // 4. File extension scope enforcement: non-.lua files must be rejected
    const nonLuaFile = path.join(tmpDir, "secret.conf");
    fs.writeFileSync(nonLuaFile, "return { open_editor = 'p' }");
    const nonLuaRes = spawnSync(luaPath, [loadBindingsScript, nonLuaFile], { encoding: "utf8" });
    assert.deepEqual(JSON.parse(nonLuaRes.stdout.trim()), {}, "load-bindings.lua must refuse to read non-.lua files");

    // 5. Malformed syntax
    const malformedFile = path.join(tmpDir, "syntax_error.lua");
    fs.writeFileSync(malformedFile, "return { incomplete table");
    const syntaxRes = spawnSync(luaPath, [loadBindingsScript, malformedFile], { encoding: "utf8" });
    const syntaxJson = JSON.parse(syntaxRes.stdout.trim());
    assert.deepEqual(syntaxJson, {}, "Syntax errors must safely resolve to empty object");

    // 6. Non-existent file
    const nonExistentRes = spawnSync(luaPath, [loadBindingsScript, path.join(tmpDir, "missing.lua")], { encoding: "utf8" });
    assert.equal(nonExistentRes.status, 0);
    assert.deepEqual(JSON.parse(nonExistentRes.stdout.trim()), {});

    // 7. Sensitive system/credential path rejection
    const sensitiveFile = path.join(tmpDir, ".ssh", "id_rsa.lua");
    fs.mkdirSync(path.join(tmpDir, ".ssh"), { recursive: true });
    fs.writeFileSync(sensitiveFile, "return { open_editor = 's' }");
    const sensitiveRes = spawnSync(luaPath, [loadBindingsScript, sensitiveFile], { encoding: "utf8" });
    assert.deepEqual(JSON.parse(sensitiveRes.stdout.trim()), {}, "load-bindings.lua must refuse to read paths in sensitive credential directories");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("Default Bindings Template: tools/default-bindings.lua is valid and documents all actions", () => {
  const templatePath = path.join(repoDir, "tools", "default-bindings.lua");
  const loadBindingsScript = path.join(repoDir, "tools", "load-bindings.lua");
  assert.ok(fs.existsSync(templatePath), "tools/default-bindings.lua must exist");

  const templateContent = fs.readFileSync(templatePath, "utf8");
  const panelLogicContent = fs.readFileSync(path.join(repoDir, "PanelLogic.js"), "utf8");

  // Extract action names from DEFAULT_BINDINGS in PanelLogic.js
  const defaultBindingsMatch = panelLogicContent.match(/var DEFAULT_BINDINGS = {([^}]+)}/s);
  assert.ok(defaultBindingsMatch, "PanelLogic.js must declare DEFAULT_BINDINGS");
  const actionKeys = [...defaultBindingsMatch[1].matchAll(/([a-z_]+)\s*:/g)].map((m) => m[1]);
  assert.ok(actionKeys.length >= 15, "DEFAULT_BINDINGS must contain expected action catalog");
  assert.ok(actionKeys.includes("open_codebase"), "DEFAULT_BINDINGS must contain open_codebase");

  for (const action of actionKeys) {
    assert.ok(
      templateContent.includes(action),
      `default-bindings.lua template must document action '${action}'`
    );
  }

  // Ensure BarWidget and PanelContent have wired the template for auto-seeding
  const barWidgetContent = fs.readFileSync(path.join(repoDir, "BarWidget.qml"), "utf8");
  const panelContent = fs.readFileSync(path.join(repoDir, "PanelContent.qml"), "utf8");
  assert.ok(barWidgetContent.includes("default-bindings.lua"), "BarWidget.qml must reference default-bindings.lua");
  assert.ok(panelContent.includes("default-bindings.lua"), "PanelContent.qml must reference default-bindings.lua");

  const luaPath = findOnPath("lua");
  if (!luaPath) {
    if (process.env.CI) throw new Error("lua must be installed in CI");
    return;
  }

  const res = spawnSync(luaPath, [loadBindingsScript, templatePath], { encoding: "utf8" });
  assert.equal(res.status, 0, "Evaluation of default-bindings.lua must succeed with exit code 0");
  const parsed = JSON.parse(res.stdout.trim());
  assert.deepEqual(parsed, {}, "Default template must return an empty object so defaults remain active");
});

test("Keybindings Architecture Invariant: 5-way cross-file contract synchronization", () => {
  const panelLogicContent = fs.readFileSync(path.join(repoDir, "PanelLogic.js"), "utf8");
  const loadBindingsContent = fs.readFileSync(path.join(repoDir, "tools", "load-bindings.lua"), "utf8");
  const defaultBindingsContent = fs.readFileSync(path.join(repoDir, "tools", "default-bindings.lua"), "utf8");
  const designContent = fs.readFileSync(path.join(repoDir, "DESIGN.md"), "utf8");

  // 1. DEFAULT_BINDINGS in PanelLogic.js
  const defaultBindingsMatch = panelLogicContent.match(/var DEFAULT_BINDINGS = {([^}]+)}/s);
  assert.ok(defaultBindingsMatch, "PanelLogic.js must declare DEFAULT_BINDINGS");
  const panelLogicActions = [...defaultBindingsMatch[1].matchAll(/([a-z_]+)\s*:/g)].map((m) => m[1]).sort();

  // 2. KNOWN_ACTIONS in tools/load-bindings.lua
  const knownActionsMatch = loadBindingsContent.match(/local KNOWN_ACTIONS = \{([^}]+)\}/s);
  assert.ok(knownActionsMatch, "tools/load-bindings.lua must declare KNOWN_ACTIONS");
  const loadBindingsActions = [...knownActionsMatch[1].matchAll(/([a-z_]+)\s*=\s*true/g)].map((m) => m[1]).sort();

  // 3. tools/default-bindings.lua
  const templateActions = [...defaultBindingsContent.matchAll(/--\s*([a-z_]+)\s*=/g)].map((m) => m[1]).sort();

  // 4. DESIGN.md Action Catalog table
  const designCatalogMatch = designContent.match(/#### Action Catalog\s*\|[^\n]+\|[^\n]+\|([\s\S]+?)####/);
  assert.ok(designCatalogMatch, "DESIGN.md must have #### Action Catalog table");
  const designActions = [...designCatalogMatch[1].matchAll(/\|\s*`([a-z_]+)`\s*\|/g)].map((m) => m[1]).sort();

  // 5. getKeybindingsList() formatted actions in PanelLogic.js
  const getKeybindingsListMatch = panelLogicContent.match(/function getKeybindingsList\([^{]+\{([\s\S]+?)\n\}/);
  assert.ok(getKeybindingsListMatch, "PanelLogic.js must declare getKeybindingsList");
  const catalogFmtActions = [...new Set([...getKeybindingsListMatch[1].matchAll(/fmt\("([a-z_]+)"/g)].map((m) => m[1]))].sort();

  // All 5 sets must match exactly with zero skew
  assert.deepEqual(loadBindingsActions, panelLogicActions, "tools/load-bindings.lua KNOWN_ACTIONS must match PanelLogic.js DEFAULT_BINDINGS");
  assert.deepEqual(templateActions, panelLogicActions, "tools/default-bindings.lua must document all PanelLogic.js DEFAULT_BINDINGS actions");
  assert.deepEqual(designActions, panelLogicActions, "DESIGN.md Action Catalog must match PanelLogic.js DEFAULT_BINDINGS");
  assert.deepEqual(catalogFmtActions, panelLogicActions, "PanelLogic.js getKeybindingsList() must include all DEFAULT_BINDINGS");
});

test("HelpModal: dynamic dismiss key hint and key handling", () => {
  const helpModalContent = fs.readFileSync(path.join(repoDir, "ui", "HelpModal.qml"), "utf8");
  assert.ok(helpModalContent.includes("helpShortcutHint"), "HelpModal must declare helpShortcutHint");
  assert.ok(helpModalContent.includes("isHelpDismissKey"), "HelpModal must declare isHelpDismissKey");
  assert.ok(
    helpModalContent.includes('"Press Esc or " + root.helpShortcutHint + " to close"'),
    "HelpModal footer prompt must dynamically use helpShortcutHint"
  );
  assert.ok(
    helpModalContent.includes("root.isHelpDismissKey(event)"),
    "HelpModal Keys.onPressed must delegate to isHelpDismissKey"
  );
});

test("Git Ignore Policy: BarWidget provisions .gitignore for bindings.lua", () => {
  const barWidgetContent = fs.readFileSync(path.join(repoDir, "BarWidget.qml"), "utf8");
  assert.ok(
    barWidgetContent.includes(".gitignore") && barWidgetContent.includes("bindings.lua"),
    "BarWidget must ensure .gitignore excludes bindings.lua from task git repository"
  );
});

test("Demo & Scenario Runner: tools/demo.sh exists, is executable, and supports hero scenario", () => {
  const demoScript = path.join(repoDir, "tools", "demo.sh");
  assert.ok(fs.existsSync(demoScript), "tools/demo.sh must exist");

  const stat = fs.statSync(demoScript);
  assert.ok(Boolean(stat.mode & 0o111), "tools/demo.sh must be executable");

  const listRes = spawnSync(demoScript, ["list"], { encoding: "utf8" });
  assert.equal(listRes.status, 0, "tools/demo.sh list must succeed with exit code 0");
  assert.ok(listRes.stdout.includes("hero"), "tools/demo.sh list must include hero scenario");
  assert.ok(listRes.stdout.includes("tutorial"), "tools/demo.sh list must include tutorial scenario");
  assert.ok(listRes.stdout.includes("ladder"), "tools/demo.sh list must include ladder scenario");
  assert.ok(listRes.stdout.includes("empty"), "tools/demo.sh list must include empty scenario");

  const helpRes = spawnSync(demoScript, ["--help"], { encoding: "utf8" });
  assert.equal(helpRes.status, 0, "tools/demo.sh --help must succeed with exit code 0");
  assert.ok(helpRes.stdout.includes("hero"), "tools/demo.sh --help must document usage");
});

test("Automated GitHub Remote Creation: tools/setup-git-remote.sh and UI/IPC wiring", () => {
  const setupScript = path.join(repoDir, "tools", "setup-git-remote.sh");
  assert.ok(fs.existsSync(setupScript), "tools/setup-git-remote.sh must exist");

  const stat = fs.statSync(setupScript);
  assert.ok(Boolean(stat.mode & 0o111), "tools/setup-git-remote.sh must be executable");

  const scriptContent = fs.readFileSync(setupScript, "utf8");
  assert.ok(scriptContent.includes("check-remote-privacy.sh"), "setup-git-remote.sh must delegate privacy checks to check-remote-privacy.sh");
  const privacyScriptContent = fs.readFileSync(path.join(repoDir, "tools", "check-remote-privacy.sh"), "utf8");
  assert.ok(privacyScriptContent.includes("isPrivate"), "check-remote-privacy.sh must inspect repository privacy via isPrivate");
  assert.ok(scriptContent.includes("destination_not_private"), "setup-git-remote.sh must reject non-private destinations");

  // Functional test: ensure fallback to an existing public repo is rejected
  const tmpTestDir = fs.mkdtempSync(path.join(os.tmpdir(), "ardoise-remote-test-"));
  try {
    const mockBinDir = path.join(tmpTestDir, "bin");
    const testDataDir = path.join(tmpTestDir, "data");
    fs.mkdirSync(mockBinDir, { recursive: true });
    fs.mkdirSync(testDataDir, { recursive: true });

    // Mock gh that reports public repo on view
    const mockGhScript = [
      "#!/bin/sh",
      'if [ "$1" = "auth" ]; then exit 0; fi',
      'if [ "$1" = "repo" ] && [ "$2" = "create" ]; then exit 1; fi',
      'if [ "$1" = "repo" ] && [ "$2" = "view" ]; then printf "false\\tgit@github.com:test/public-repo.git\\n"; exit 0; fi',
      "exit 0\n"
    ].join("\n");
    const mockGhPath = path.join(mockBinDir, "gh");
    fs.writeFileSync(mockGhPath, mockGhScript, { mode: 0o755 });

    const isolatedGitEnv: NodeJS.ProcessEnv = {
      ...process.env,
      HOME: tmpTestDir,
      GH_BIN: mockGhPath,
      // Never contact real github.com or touch the user's SSH keys / global gitconfig
      GIT_SSH_COMMAND: "false",
      GIT_TERMINAL_PROMPT: "0",
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_AUTHOR_NAME: "TestUser",
      GIT_AUTHOR_EMAIL: "test@example.com",
      GIT_COMMITTER_NAME: "TestUser",
      GIT_COMMITTER_EMAIL: "test@example.com"
    };

    const rejectRes = spawnSync("bash", [setupScript, "public-target", testDataDir], {
      encoding: "utf8",
      env: isolatedGitEnv
    });
    assert.equal(rejectRes.status, 0);
    const parsedReject = JSON.parse(rejectRes.stdout.trim());
    assert.equal(parsedReject.success, false);
    assert.equal(parsedReject.error, "destination_not_private");

    // Origin must not be set
    const gitRemoteCheck = spawnSync("git", ["-C", testDataDir, "remote", "get-url", "origin"], { encoding: "utf8" });
    assert.notEqual(gitRemoteCheck.status, 0, "Origin must not be configured for public destination");

    // Mock gh that reports private repo on view
    const mockGhPrivateScript = [
      "#!/bin/sh",
      'if [ "$1" = "auth" ]; then exit 0; fi',
      'if [ "$1" = "repo" ] && [ "$2" = "create" ]; then exit 1; fi',
      'if [ "$1" = "repo" ] && [ "$2" = "view" ]; then printf "true\\tgit@github.com:test/private-repo.git\\n"; exit 0; fi',
      "exit 0\n"
    ].join("\n");
    fs.writeFileSync(mockGhPath, mockGhPrivateScript, { mode: 0o755 });

    const acceptRes = spawnSync("bash", [setupScript, "private-target", testDataDir], {
      encoding: "utf8",
      env: isolatedGitEnv
    });
    assert.equal(acceptRes.status, 0);
    const parsedAccept = JSON.parse(acceptRes.stdout.trim());
    assert.equal(parsedAccept.success, true);
    assert.equal(parsedAccept.remoteUrl, "git@github.com:test/private-repo.git");
  } finally {
    fs.rmSync(tmpTestDir, { recursive: true, force: true });
  }

  const gitModalContent = fs.readFileSync(path.join(repoDir, "ui", "GitModal.qml"), "utf8");
  assert.ok(gitModalContent.includes("autoCreateRemoteBtn"), "GitModal.qml must declare autoCreateRemoteBtn");
  assert.ok(
    gitModalContent.includes("Create GitHub Repo"),
    "GitModal.qml must have 'Create GitHub Repo' button"
  );
  assert.ok(
    gitModalContent.includes("autoSetupGitRemote"),
    "GitModal.qml must invoke autoSetupGitRemote"
  );
  assert.ok(
    gitModalContent.includes("root.syncFocusIndex = (root.syncFocusIndex + 1) % 4"),
    "GitModal.qml must cycle across 4 controls in Tab 1"
  );

  const barWidgetContent = fs.readFileSync(path.join(repoDir, "BarWidget.qml"), "utf8");
  assert.ok(barWidgetContent.includes("setupGitRemoteProc"), "BarWidget.qml must declare setupGitRemoteProc");
  assert.ok(barWidgetContent.includes("setup-git-remote.sh"), "BarWidget.qml must invoke setup-git-remote.sh");
  assert.ok(
    barWidgetContent.includes("function autoSetupGitRemote"),
    "BarWidget.qml must define autoSetupGitRemote function"
  );
});

test("Hold-to-Confirm Deletion & Clear Integrity: HoldActionButton laser bar, card tint overlay, and key release wiring", () => {
  const holdButtonPath = path.join(repoDir, "ui", "HoldActionButton.qml");
  assert.ok(fs.existsSync(holdButtonPath), "ui/HoldActionButton.qml must exist");

  const holdBtn = fs.readFileSync(holdButtonPath, "utf8");
  assert.ok(holdBtn.includes("signal confirmed()"), "HoldActionButton must emit confirmed() signal on completion");
  assert.ok(holdBtn.includes("function startCharging()"), "HoldActionButton must implement startCharging()");
  assert.ok(holdBtn.includes("function stopCharging()"), "HoldActionButton must implement stopCharging()");
  assert.ok(holdBtn.includes("id: laserBar"), "HoldActionButton must implement bottom laser bar");
  assert.ok(holdBtn.includes("id: tintOverlay"), "HoldActionButton must implement surface tint overlay");
  assert.ok(holdBtn.includes("readonly property real progress:"), "HoldActionButton must expose progress");
  assert.ok(holdBtn.includes("drainAnim"), "HoldActionButton must implement drainAnim for 180ms cancellation drain");

  const panelContent = fs.readFileSync(path.join(repoDir, "PanelContent.qml"), "utf8");

  // Task row delete: laser bar and tint on itemRow, driven by rowDeleteBtn.progress
  assert.ok(panelContent.includes("id: deleteLaserBar"), "PanelContent must implement deleteLaserBar on task row");
  assert.ok(panelContent.includes("id: deleteTintOverlay"), "PanelContent must implement deleteTintOverlay on task row");
  assert.ok(panelContent.includes("rowDeleteBtn.progress"), "PanelContent laser and tint must bind to rowDeleteBtn.progress");
  assert.ok(panelContent.includes("rowShakeTranslate"), "PanelContent must include micro-shake transform on task row");

  // clearBtn is a HoldActionButton with its own laserBar via visualsEnabled
  assert.ok(
    /Ui\.HoldActionButton\s*\{\s*id:\s*clearBtn/.test(panelContent),
    "PanelContent must use HoldActionButton for clearBtn"
  );
  // Clear completed: laser bar, tint, and shake across all completed tasks targeted by clear
  assert.ok(panelContent.includes("id: clearLaserBar"), "PanelContent must implement clearLaserBar on task row");
  assert.ok(panelContent.includes("id: clearTintOverlay"), "PanelContent must implement clearTintOverlay on task row");
  assert.ok(
    panelContent.includes("readonly property bool isTargetedByClear:"),
    "PanelContent must explicitly declare isTargetedByClear on delegateRoot"
  );
  assert.ok(
    panelContent.includes("readonly property real clearProgress:"),
    "PanelContent must explicitly declare clearProgress on root Item"
  );
  assert.ok(
    panelContent.includes("readonly property color clearChargeColor:"),
    "PanelContent must explicitly declare clearChargeColor on root Item"
  );
  assert.ok(panelContent.includes("root.clearProgress"), "PanelContent clearLaserBar must bind to root.clearProgress");

  assert.ok(
    panelContent.includes("function startDeleteHold") && panelContent.includes("function stopDeleteHold"),
    "PanelContent must implement startDeleteHold and stopDeleteHold"
  );
  assert.ok(
    panelContent.includes("function startClearHold") && panelContent.includes("function stopClearHold"),
    "PanelContent must implement startClearHold and stopClearHold"
  );

  const panelQml = fs.readFileSync(path.join(repoDir, "Panel.qml"), "utf8");
  assert.ok(panelQml.includes("Keys.onReleased:"), "Panel.qml must implement Keys.onReleased on keyCatcher");
  assert.ok(panelQml.includes('panelContent.handleKeyRelease("x")'), "Panel.qml must dispatch key release for x");
  assert.ok(panelQml.includes('panelContent.handleKeyRelease("c")'), "Panel.qml must dispatch key release for c");
});

test("Task Context Menu & Archive Browser: contracts for components, IPC, and large-archive handling", () => {
  const panelContent = fs.readFileSync(path.join(repoDir, "PanelContent.qml"), "utf8");
  const panelLogic = fs.readFileSync(path.join(repoDir, "PanelLogic.js"), "utf8");
  const barWidget = fs.readFileSync(path.join(repoDir, "BarWidget.qml"), "utf8");
  const taskMenu = fs.readFileSync(path.join(repoDir, "ui", "ContextActionMenu.qml"), "utf8");
  const archiveModal = fs.readFileSync(path.join(repoDir, "ui", "ArchiveModal.qml"), "utf8");
  const design = fs.readFileSync(path.join(repoDir, "DESIGN.md"), "utf8");
  const readme = fs.readFileSync(path.join(repoDir, "README.md"), "utf8");
  const bindingsTemplate = fs.readFileSync(path.join(repoDir, "tools", "default-bindings.lua"), "utf8");

  // Task context menu: rendered by the component, driven by PanelLogic.
  assert.ok(
    taskMenu.includes("function clampedX()") &&
      taskMenu.includes("function clampedY()") &&
      taskMenu.includes("x: root.clampedX()") &&
      taskMenu.includes("y: root.clampedY()") &&
      taskMenu.includes("KeyBadge"),
    "ContextMenu must clamp its card inside the panel and render key badges"
  );
  assert.ok(
    !/^\s*focus:\s*true/m.test(taskMenu),
    "ContextMenu must stay non-modal so PanelKeyCatcher keeps routing keys to PanelLogic"
  );
  assert.ok(
    panelLogic.includes("task_menu: [\"K\"]") &&
      panelLogic.includes("copy_task: [\"y\"]") &&
      panelLogic.includes("var TASK_MENU_ITEMS = [") &&
      panelLogic.includes("function getTaskMenuItems(task)") &&
      panelLogic.includes("function taskMenuActionForKey(text)"),
    "PanelLogic must own the task menu action model and key mapping"
  );
  assert.ok(
    panelLogic.includes("if (root.showTaskMenu) {") &&
      panelLogic.includes("if (root.showTaskMenu) return;") &&
      panelLogic.includes("root.activateTaskMenuItem(\"delete_task\")"),
    "PanelLogic must route move/return/delete/escape through the open task menu"
  );
  assert.ok(
    panelContent.includes("function openTaskMenu()") &&
      panelContent.includes("function copySelectedTask()") &&
      panelContent.includes("function activateTaskMenuItem(actionId)") &&
      panelContent.includes("TodoStore.formatTaskForLLM(task)") &&
      panelContent.includes('command: ["wl-copy"]') &&
      panelContent.includes("stdinEnabled: true") &&
      panelContent.includes("clipboardProc.write(root.pendingClipboardText)") &&
      panelContent.includes("clipboardProc.stdinEnabled = false") &&
      panelContent.includes("Ui.ContextActionMenu {") &&
      panelContent.includes("onItemActivated: function(actionId) { root.activateTaskMenuItem(actionId) }"),
    "PanelContent must open the menu, dispatch actions, and copy via wl-copy with feedback"
  );

  // Archive browser: virtualized list + restore IPC + large-archive strategy.
  assert.ok(
    archiveModal.includes("ListView {") &&
      archiveModal.includes("model: root.filteredArchived") &&
      archiveModal.includes("positionViewAtIndex") &&
      archiveModal.includes("cacheBuffer") &&
      !archiveModal.includes("Repeater {"),
    "ArchiveModal must render through a virtualized ListView, never a Repeater, for large archives"
  );
  assert.ok(
    archiveModal.includes("TodoStore.getArchivedTasks(raw)") &&
      archiveModal.includes("TodoStore.filterArchivedTasks(root.archivedTasks, root.searchQuery)") &&
      archiveModal.includes("barWidget.unarchiveTask(task.id)") &&
      archiveModal.includes("Splice instead of re-parsing"),
    "ArchiveModal must parse once on open, filter in memory, and splice after a restore"
  );
  assert.ok(
    barWidget.includes("function unarchiveTask(id)") &&
      barWidget.includes("function unarchive(id: string): string"),
    "BarWidget must expose the unarchive IPC that restores and commits both files"
  );
  assert.ok(
    panelContent.includes("function openArchiveModal()") &&
      panelContent.includes("Ui.ArchiveModal {") &&
      panelContent.includes("onShowArchiveModalChanged:") &&
      panelContent.includes("archiveModal.open()") &&
      panelContent.includes("root.showArchiveModal ||") &&
      panelContent.includes("onClicked: root.openArchiveModal()"),
    "PanelContent must mount the archive modal, sync onShowArchiveModalChanged, block keys while open, and wire the footer button"
  );
  assert.ok(
    archiveModal.includes("typeof purgeHold !== \"undefined\" && purgeHold") &&
      archiveModal.includes("purgeHold.startCharging") &&
      archiveModal.includes("purgeHold.stopCharging"),
    "ArchiveModal must defensively guard purgeHold access against uninitialized or missing references"
  );
  assert.ok(
    readme.includes("`unarchive`") && readme.includes("`purgeArchived`") && readme.includes("`restoreDeleted`") && readme.includes("`purgeDeleted`") && readme.includes("**48 shell commands**"),
    "README must document the archive and trash commands and the updated command count"
  );
  assert.ok(
    design.includes("ui/ContextActionMenu.qml") &&
      design.includes("ui/ArchiveModal.qml") &&
      design.includes("virtualized `ListView`"),
    "DESIGN.md must document both new components and the archive virtualization strategy"
  );
  assert.ok(
    bindingsTemplate.includes("task_menu"),
    "the bindings template must document the task_menu action"
  );
});

test("Right-click, archive menu/delete, and data-loss safeguards: contracts", () => {
  const panelContent = fs.readFileSync(path.join(repoDir, "PanelContent.qml"), "utf8");
  const archiveModal = fs.readFileSync(path.join(repoDir, "ui", "ArchiveModal.qml"), "utf8");
  const contextMenu = fs.readFileSync(path.join(repoDir, "ui", "ContextActionMenu.qml"), "utf8");
  const gitModal = fs.readFileSync(path.join(repoDir, "ui", "GitModal.qml"), "utf8");
  const barWidget = fs.readFileSync(path.join(repoDir, "BarWidget.qml"), "utf8");
  const todoStore = fs.readFileSync(path.join(repoDir, "TodoStore.js"), "utf8");
  const panelLogicContent = fs.readFileSync(path.join(repoDir, "PanelLogic.js"), "utf8");
  const design = fs.readFileSync(path.join(repoDir, "DESIGN.md"), "utf8");

  // Right-click opens the task menu; openTaskMenuAt is the single entry point.
  assert.ok(
    panelContent.includes("function openTaskMenuAt(index, x, y)") &&
      panelContent.includes("acceptedButtons: Qt.RightButton") &&
      panelContent.includes("root.openTaskMenuAt(delegateRoot.index, p.x, p.y)"),
    "PanelContent must open the task context menu on right-click at the click point"
  );

  // Reused, renamed context menu component.
  assert.ok(
    archiveModal.includes("ContextActionMenu {") &&
      contextMenu.includes("function clampedX()") &&
      contextMenu.includes("HoldActionButton {") &&
      contextMenu.includes("modelData.hold"),
    "the shared ContextActionMenu must render hold items and be reused by the archive modal"
  );

  // Archive search button for mouse users.
  assert.ok(
    archiveModal.includes("id: archiveSearchBtn") &&
      archiveModal.includes('iconText: "󰍉"') &&
      archiveModal.includes("root.activateSearch()"),
    "ArchiveModal must expose a magnifier button that activates search"
  );

  // Permanent delete: hold-to-confirm via HoldActionButton, plus x/Delete hold.
  assert.ok(
    archiveModal.includes("id: purgeHold") &&
      archiveModal.includes("purgeHold.startCharging()") &&
      !archiveModal.includes("root.purgeHold") &&
      archiveModal.includes("Keys.onReleased") &&
      archiveModal.includes("if (event.isAutoRepeat) return") &&
      archiveModal.includes("purgeHold.stopCharging()") &&
      archiveModal.includes("holdDuration: 800"),
    "ArchiveModal must wire a HoldActionButton state machine to x/Delete press and release with auto-repeat guard and 800ms duration"
  );
  assert.ok(
    barWidget.includes("root.store = result.updatedStore") &&
      barWidget.includes("root.lastArchiveText = archiveJson"),
    "BarWidget must synchronize root.store and root.lastArchiveText upon unarchive / purge operations"
  );

  // The menu-level hold is centralized in ContextActionMenu and driven by both
  // hosts for mouse and keyboard.
  assert.ok(
    contextMenu.includes("function startSelectedHold()") &&
      contextMenu.includes("function startHoldFor(actionId)") &&
      contextMenu.includes("function stopHold()") &&
      contextMenu.includes("readonly property real holdProgress") &&
      contextMenu.includes("id: holdState"),
    "ContextActionMenu must own the menu-level hold state machine"
  );
  assert.ok(
    panelLogicContent.includes("root.taskMenu.startSelectedHold()") &&
      panelLogicContent.includes("root.taskMenu.startHoldFor(\"delete_task\")") &&
      panelLogicContent.includes("root.taskMenu.stopHold()"),
    "PanelLogic must route Enter/x/release through the task menu hold"
  );
  assert.ok(
    panelLogicContent.includes('{ id: "delete_task", icon: "󰅙", label: "Delete task", shortcut: "hold x", desc: "Hold to confirm", hold: true }'),
    "the task menu's delete item must be a hold-to-confirm item"
  );
  assert.ok(
    archiveModal.includes("contextMenu.handleKey(event)") &&
      archiveModal.includes("contextMenu.handleKeyRelease(event)") &&
      contextMenu.includes("function startSelectedHold()") &&
      contextMenu.includes("root.startHoldAt(index)") &&
      contextMenu.includes("root.stopHold()"),
    "ArchiveModal must delegate menu key/hold handling through ContextActionMenu"
  );

  // GitModal / ArchiveModal context menus open with uppercase K only.
  // A bare `event.key === Qt.Key_K` would also match lowercase k, which is
  // list navigation - the bug this guards.
  const shiftedK = '(event.key === Qt.Key_K && (event.modifiers & Qt.ShiftModifier))';
  assert.ok(
    gitModal.includes('event.text === "K" || ' + shiftedK),
    "GitModal must open its contextual menu with uppercase K only"
  );
  assert.ok(
    archiveModal.includes('event.text === "K" || ' + shiftedK),
    "ArchiveModal must open its contextual menu with uppercase K only"
  );
  assert.ok(
    !archiveModal.includes('if (event.key === Qt.Key_K || event.text === "K")'),
    "ArchiveModal must not open the menu on lowercase k (navigation)"
  );
  assert.ok(
    !gitModal.includes('if (event.key === Qt.Key_K || event.key === Qt.Key_Up || event.text === "k")'),
    "GitModal must not allow bare Key_K to swallow uppercase K contextual menu trigger"
  );

  // Data-loss safeguards: pure store helpers + durable BarWidget path.
  assert.ok(
    todoStore.includes("function purgeArchived(archiveRawText, id)") &&
      todoStore.includes("function reconcileArchive(store, archiveRawText)"),
    "TodoStore must expose purgeArchived and reconcileArchive"
  );
  assert.ok(
    barWidget.includes("function readFile(path, cb)") &&
      barWidget.includes("function _writeArchiveUntilGone(") &&
      barWidget.includes("function maybeReconcileArchive()") &&
      barWidget.includes("root._storeHasId(id, function(present)") &&
      barWidget.includes("function purgeArchivedTask(id)") &&
      barWidget.includes("function purgeArchived(id: string): string"),
    "BarWidget must read files fresh, confirm the active write before removing from the archive, and reconcile on load"
  );
  assert.ok(
    design.includes("purgeArchived") && design.includes("reconcileArchive"),
    "DESIGN.md must document the archive data-loss safeguards"
  );
});

test("Onboarding Tutorial Quests & Release Highlights: contracts and UI indicators", () => {
  const barWidget = fs.readFileSync(path.join(repoDir, "BarWidget.qml"), "utf8");
  const panelContent = fs.readFileSync(path.join(repoDir, "PanelContent.qml"), "utf8");
  const helpModal = fs.readFileSync(path.join(repoDir, "ui", "HelpModal.qml"), "utf8");
  const todoStore = fs.readFileSync(path.join(repoDir, "TodoStore.js"), "utf8");
  const design = fs.readFileSync(path.join(repoDir, "DESIGN.md"), "utf8");

  // 1. Initial Store Seeding on Install
  assert.ok(
    barWidget.includes("TodoStore.createInitialStore()") &&
      barWidget.includes("initialStoreJson") &&
      barWidget.includes("cat << 'EOF' >") &&
      !barWidget.includes("EOF\\n;"),
    "BarWidget must seed the initial store using createInitialStore via heredoc on fresh install without bash syntax errors"
  );

  // 2. BarWidget IPC contracts
  assert.ok(
    barWidget.includes("function seedTutorial()") &&
      barWidget.includes("function markReleaseSeen()") &&
      barWidget.includes("function seedTutorial(): string") &&
      barWidget.includes("function whatsNew(): string") &&
      barWidget.includes("function markReleaseSeen(): string"),
    "BarWidget must expose seedTutorial, whatsNew, and markReleaseSeen methods and IPC endpoints"
  );

  // 3. PanelContent Indicators
  assert.ok(
    panelContent.includes("property bool hasNewRelease: TodoStore.hasNewRelease(root.store)") &&
      panelContent.includes("property bool dismissedReleaseBanner:") &&
      panelContent.includes("function acknowledgeRelease()") &&
      panelContent.includes("helpReleaseDot") &&
      panelContent.includes("releaseBanner"),
    "PanelContent must implement hasNewRelease, acknowledgeRelease, helpReleaseDot, and releaseBanner"
  );

  // 4. HelpModal What's New Card
  assert.ok(
    helpModal.includes('import "../TodoStore.js" as TodoStore') &&
      helpModal.includes("whatsNewCard") &&
      helpModal.includes("TodoStore.RELEASE_HIGHLIGHTS") &&
      helpModal.includes("property bool releaseNotesCollapsed:") &&
      helpModal.includes("property bool releaseNotesHidden:") &&
      helpModal.includes("toggleCollapseBtn") &&
      helpModal.includes("hideReleaseBtn") &&
      helpModal.includes('root.focusSection === "release"'),
    "HelpModal must import TodoStore and display collapsible & dismissible whatsNewCard with full keyboard navigation"
  );
  assert.ok(
    panelContent.includes("hasNewRelease: root.hasNewRelease"),
    "PanelContent must pass hasNewRelease to helpModal"
  );

  // 5. TodoStore Catalog & Seeding
  assert.ok(
    todoStore.includes("CURRENT_RELEASE_VERSION") &&
      todoStore.includes("RELEASE_HIGHLIGHTS") &&
      todoStore.includes("getTutorialTasks") &&
      todoStore.includes("createInitialStore") &&
      todoStore.includes("seedTutorialTasks") &&
      todoStore.includes("hasNewRelease") &&
      todoStore.includes("markReleaseSeen"),
    "TodoStore must export CURRENT_RELEASE_VERSION, RELEASE_HIGHLIGHTS, getTutorialTasks, createInitialStore, seedTutorialTasks, hasNewRelease, markReleaseSeen"
  );

  // 6. Documentation in DESIGN.md
  assert.ok(
    design.includes("Onboarding Tutorial & Release Highlights System") &&
      design.includes("seedTutorial") &&
      design.includes("whatsNew") &&
      design.includes("markReleaseSeen"),
    "DESIGN.md must document the onboarding tutorial and release highlights system"
  );
});

test("Security & Privacy Baseline: Git commit shell safety and notification argv hygiene", () => {
  const barWidget = fs.readFileSync(path.join(repoDir, "BarWidget.qml"), "utf8");
  const service = fs.readFileSync(path.join(repoDir, "Service.qml"), "utf8");
  const gitModal = fs.readFileSync(path.join(repoDir, "ui/GitModal.qml"), "utf8");
  const panelContent = fs.readFileSync(path.join(repoDir, "PanelContent.qml"), "utf8");
  const archiveModal = fs.readFileSync(path.join(repoDir, "ui/ArchiveModal.qml"), "utf8");
  const todoStore = fs.readFileSync(path.join(repoDir, "TodoStore.js"), "utf8");

  // 1. Commit action must use semantic verbs and profile names without interpolating user title or notes
  assert.ok(
    barWidget.includes('function addTodo(title, description, profile, reminder) {') &&
      barWidget.includes('saveStore(TodoStore.addTodo(root.store, title, description, profile, reminder), "Add " + prof + "task")') &&
      !barWidget.includes('"Add task: " + title') &&
      !barWidget.includes('saveStore(TodoStore.addTodo(root.store, title, description, profile, reminder), "Add task: "'),
    "BarWidget.addTodo must not concatenate user task title into commit action name"
  );
  assert.ok(
    barWidget.includes('var verb = (task && task.done) ? "Reopen " : "Complete "') &&
      barWidget.includes('saveStore(TodoStore.toggleTodo(root.store, id), verb + prof + "task")') &&
      barWidget.includes('TodoStore.softDeleteTodo(root.store, root.getArchiveText(), id)') &&
      barWidget.includes('saveStore(result.updatedStore, "Delete " + prof + "task")'),
    "BarWidget task mutations must use semantic verbs and profile tags without leaking titles"
  );

  // 2. CommitProcess must pass commit message as data outside shell source and via stdin
  assert.ok(
    barWidget.includes("git commit -F -") &&
      barWidget.includes('"$1"') &&
      barWidget.includes('"$2"') &&
      barWidget.includes('"_"') &&
      barWidget.includes('root.dataDirPath') &&
      barWidget.includes('GitSync.buildCommitMessage(root.deviceName, root.lastCommitAction, root.pendingCount)'),
    "BarWidget.commitProcess must pass data outside shell source and use stdin for git commit"
  );

  // 3. Local snapshot inspector must be safely scoped and wired
  assert.ok(
    barWidget.includes('command: ["git", "-C", root.dataDirPath, "show", root._activeInspectHash + ":todos.json"]') &&
      barWidget.includes('/^[0-9a-fA-F]{4,40}$/.test(h)') &&
      barWidget.includes('property var inspectedSnapshotTasks: []'),
    "BarWidget must safely scope git show inspection and validate hash input"
  );
  assert.ok(
    gitModal.includes('id: previewBox') &&
      gitModal.includes('model: root.inspectedTasks') &&
      gitModal.includes('+ Recoverable') &&
      gitModal.includes('root.snapshotSection = "preview"') &&
      gitModal.includes('ensurePreviewVisible') &&
      gitModal.includes('- Deleted') &&
      gitModal.includes('+ Added') &&
      gitModal.includes('font.strikeout: taskItemDelegate.status === "removed" && !taskItemDelegate.isArchivedInStore'),
    "GitModal must provide snapshot task preview drawer with recoverable indicator, diff status, and vim/tab navigation"
  );
  assert.ok(
    barWidget.includes('property var inspectedSnapshotDiff: null') &&
      barWidget.includes('function recoverSingleTask(task) {') &&
      barWidget.includes('signal gitRecoverCompleted(int count, string message, bool success)') &&
      barWidget.includes('reinspectCurrentSnapshot()') &&
      barWidget.includes('echo "---ARDOISE_SPLIT---"') &&
      todoStore.includes('function cloneTask('),
    "BarWidget and TodoStore must implement complete deleted task recovery inspecting both commit and parent with completion signaling"
  );
  assert.ok(
    barWidget.includes('signal gitRollbackCompleted('),
    "BarWidget must declare gitRollbackCompleted signal"
  );
  assert.ok(
    gitModal.includes('id: feedbackPill') &&
      gitModal.includes('id: syncFeedbackPill') &&
      gitModal.includes('feedbackIcon') &&
      gitModal.includes('function onGitRecoverCompleted') &&
      gitModal.includes('function onGitRollbackCompleted') &&
      gitModal.includes('function onGitSyncStatusChanged') &&
      gitModal.includes('function showFeedback('),
    "GitModal must listen to gitRecoverCompleted, gitRollbackCompleted, gitSyncStatusChanged and render visual feedback pills"
  );
  assert.ok(
    gitModal.includes('readonly property color secondaryText: TodoStore.getReadableSecondary') &&
      gitModal.includes(': (itemHover.containsMouse ? Color.menu.selectedBackground : "transparent")'),
    "GitModal must compute dynamic contrast-safe secondaryText and only fill snapshot item background on hover or selection"
  );

  // 4. Git snapshot error handling & non-intrusive warning banner
  assert.ok(
    barWidget.includes("property string gitSnapshotWarning") &&
      barWidget.includes("GitSync.diagnoseSnapshotError") &&
      barWidget.includes("function disableLocalSigning()") &&
      barWidget.includes("function gitSnapshotWarning(): string"),
    "BarWidget must capture commit errors, diagnose signing failures, and provide remediation methods"
  );
  assert.ok(
    gitModal.includes("id: snapshotWarningBanner") &&
      gitModal.includes("root.barWidget.gitSnapshotWarning") &&
      gitModal.includes("id: signingFixBtn") &&
      gitModal.includes("Disable Signing") &&
      gitModal.includes("id: retryBtn"),
    "GitModal must render a non-intrusive warning banner with retry and signing fix actions when snapshot fails"
  );

  // 4. Service.qml must NOT pass private titles or reminder descriptions in argv, but must clearly identify profile and its icon
  assert.ok(
    !service.includes('headline = "Todo: " + t.title') &&
      !service.includes('t.description') &&
      !service.includes('t.title') &&
      service.includes('var prof = TodoStore.cleanProfileName(t.profile)') &&
      service.includes('var glyph = TodoStore.getProfileGlyph(prof, root.store)') &&
      service.includes('var headline = "[" + prof + "] Task Reminder"') &&
      service.includes('var desc = "Scheduled reminder is due in #" + prof'),
    "Service.qml must not expose private task titles or reminder descriptions in notification process arguments while maintaining profile clarity and custom glyph resolution"
  );
  // 5. BarWidget must enforce restrictive permissions on data directory and files
  assert.ok(
    barWidget.includes('chmod 700 "$1"') &&
      barWidget.includes('chmod 600 "$2"') &&
      barWidget.includes('chmod 600 "$3"'),
    "BarWidget.initFileProc must enforce restrictive permissions (0700 dir, 0600 store files)"
  );

  // 6. Clipboard operations must pass text via stdin to wl-copy and NEVER in command arguments or shell strings
  assert.ok(
    !panelContent.includes("Util.shellQuote(text)") &&
      !panelContent.includes('["bash", "-c", "printf %s " + Util.shellQuote(text)') &&
      panelContent.includes('command: ["wl-copy"]') &&
      panelContent.includes("clipboardProc.stdinEnabled = false") &&
      !archiveModal.includes("Util.shellQuote(text)") &&
      archiveModal.includes('command: ["wl-copy"]') &&
      archiveModal.includes("archiveClipboardProc.stdinEnabled = false") &&
      !gitModal.includes("Util.shellQuote(hash)") &&
      gitModal.includes('command: ["wl-copy"]') &&
      gitModal.includes("copyHashProc.stdinEnabled = false"),
    "Clipboard operations must pass private contents via stdin to wl-copy and never expose them in process command arguments"
  );

  // 7. Remote Privacy Protection: BarWidget must invoke checkRemotePrivacyPath before pushing
  assert.ok(
    barWidget.includes("readonly property string checkRemotePrivacyPath:") &&
      barWidget.includes('! "$2" "$1" origin') &&
      barWidget.includes("root.checkRemotePrivacyPath") &&
      barWidget.includes("DESTINATION_NOT_PRIVATE"),
    "BarWidget must validate remote repository privacy before sync and block pushes to public repos"
  );

  // 8. Invariant: Plugin must never modify git hooks or sensitive locations
  assert.ok(
    !barWidget.includes(".git/hooks") &&
      !barWidget.includes("pre-push") &&
      !barWidget.includes("post-commit"),
    "BarWidget must never install, modify or touch user git hooks"
  );
});

test("Keybindings setup clipboard formatting: expands newlines without literal \\n", () => {
  const panelQml = fs.readFileSync(path.join(repoDir, "Panel.qml"), "utf8");
  const match = panelQml.match(/id:\s*copyAndOpenProc[\s\S]*?command:\s*\[\s*"bash",\s*"-c",\s*"((?:[^"\\]|\\.)*)"\s*\]/);
  assert.ok(match, "copyAndOpenProc command found in Panel.qml");

  const bashScript = JSON.parse(`"${match[1]}"`);
  assert.ok(bashScript.includes("| wl-copy"), "Command pipes snippet into wl-copy");

  // Test snippet generation without running wl-copy or opening editors
  const snippetEvalBase = bashScript.split("| wl-copy")[0].trim();

  // Test Lua branch
  const luaScript = snippetEvalBase.replace('[ -f "$HOME/.config/hypr/bindings.lua" ]', '[ 1 -eq 1 ]');
  const luaOutput = execFileSync("bash", ["-c", luaScript], { encoding: "utf8" });
  assert.ok(!luaOutput.includes("\\n"), "Lua keybindings output must not contain literal \\n string");
  assert.strictEqual(luaOutput.trim().split("\n").length, 2, "Lua output must have 2 lines");
  assert.ok(luaOutput.includes("o.bind"), "Lua output contains o.bind");
  assert.ok(
    luaOutput.includes('o.bind("SUPER + ALT + T", "Ardoise Quick Add", { panel = "tablerase.ardoise" })'),
    "Lua Quick Add binding must use SUPER + ALT + T with Omarchy panel helper"
  );
  assert.ok(
    luaOutput.includes('o.bind("SUPER + SHIFT + ALT + T", "Ardoise Panel Toggle", "omarchy-shell tablerase.ardoise toggle")'),
    "Lua Panel Toggle binding must use SUPER + SHIFT + ALT + T"
  );

  // Test Conf branch
  const confScript = snippetEvalBase.replace('[ -f "$HOME/.config/hypr/bindings.lua" ]', '[ 1 -eq 0 ]');
  const confOutput = execFileSync("bash", ["-c", confScript], { encoding: "utf8" });
  assert.ok(!confOutput.includes("\\n"), "Conf keybindings output must not contain literal \\n string");
  assert.strictEqual(confOutput.trim().split("\n").length, 2, "Conf output must have 2 lines");
  assert.ok(confOutput.includes("bindd = "), "Conf output contains bindd =");
  assert.ok(
    confOutput.includes('bindd = SUPER ALT, T, Ardoise Quick Add, exec, omarchy-shell shell toggle tablerase.ardoise "{}"'),
    "Conf Quick Add binding must use SUPER ALT, T"
  );
  assert.ok(
    confOutput.includes("bindd = SUPER SHIFT ALT, T, Ardoise Panel Toggle, exec, omarchy-shell tablerase.ardoise toggle"),
    "Conf Panel Toggle binding must use SUPER SHIFT ALT, T"
  );
});

test("Task notes edit & Escape navigation invariants: preserves task position and returns focus cleanly", () => {
  const panelContent = fs.readFileSync(path.join(repoDir, "PanelContent.qml"), "utf8");
  const taskNotesArea = fs.readFileSync(path.join(repoDir, "TaskNotesArea.qml"), "utf8");

  // 1. TaskNotesArea onEscapePressed must save before releasing focus / emitting escapePressed
  const escHandlerMatch = taskNotesArea.match(/Keys\.onEscapePressed:\s*function\(event\)\s*\{([\s\S]*?)\}/);
  assert.ok(escHandlerMatch, "TaskNotesArea must define Keys.onEscapePressed");
  const escBody = escHandlerMatch[1];
  const saveIdx = escBody.indexOf("root.save()");
  const relFocusIdx = escBody.indexOf("root.releaseFocus()");
  const escSignalIdx = escBody.indexOf("root.escapePressed()");
  assert.ok(saveIdx !== -1 && relFocusIdx !== -1 && escSignalIdx !== -1, "TaskNotesArea escape handler must call save, releaseFocus, and escapePressed");
  assert.ok(saveIdx < relFocusIdx, "root.save() must execute before root.releaseFocus() in TaskNotesArea onEscapePressed");
  assert.ok(saveIdx < escSignalIdx, "root.save() must execute before root.escapePressed() in TaskNotesArea onEscapePressed");

  // 2. PanelContent descArea onSaved must preserve itemRow.modelData.updatedAt
  assert.ok(
    panelContent.includes("updatedAt: itemRow.modelData.updatedAt"),
    "PanelContent descArea onSaved must pass existing updatedAt to preserve list ordering"
  );

  // 3. PanelContent onFilteredTodosChanged must track expandedTaskId to update cursorIndex
  assert.ok(
    panelContent.includes("expandedTaskId !== -1 && filteredTodos") &&
      panelContent.includes("filteredTodos[i].id === expandedTaskId") &&
      panelContent.includes("cursorIndex = i"),
    "PanelContent onFilteredTodosChanged must keep cursorIndex synchronized with expandedTaskId"
  );
});

test("Fresh install git snapshot initialization: BarWidget provisions data directory, files, and initial commit", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ardoise-fresh-install-"));
  const todoPath = path.join(tmpDir, "todos.json");
  const archivePath = path.join(tmpDir, "todos-archive.json");
  const bindingsPath = path.join(tmpDir, "bindings.lua");
  const defaultTemplatePath = path.resolve(repoDir, "tools", "default-bindings.lua");
  const deviceName = "test-device";
  const userName = "test-user";

  const barWidget = fs.readFileSync(path.join(repoDir, "BarWidget.qml"), "utf8");
  const match = barWidget.match(/id:\s*initFileProc[\s\S]*?command:\s*\[([\s\S]*?)\]\s*onExited:/);
  assert.ok(match, "BarWidget must define initFileProc with command array");

  const { createRequire } = await import("node:module");
  const req = createRequire(import.meta.url);
  const TodoStore = req("../TodoStore.js");
  const GitSync = req("../GitSync.js");

  // Dynamically evaluate command construction using TodoStore.createInitialStore()
  const initialStoreJson = JSON.stringify(TodoStore.createInitialStore(), null, 2);
  const evalCommandCode = `
    const Quickshell = { env: (k) => process.env[k] || "" };
    const root = {
      initialStoreJson: ${JSON.stringify(initialStoreJson)},
      dataDirPath: ${JSON.stringify(tmpDir)},
      todoFilePath: ${JSON.stringify(todoPath)},
      archiveFilePath: ${JSON.stringify(archivePath)},
      bindingsFilePath: ${JSON.stringify(bindingsPath)},
      defaultBindingsTemplatePath: ${JSON.stringify(defaultTemplatePath)},
      deviceName: ${JSON.stringify(deviceName)}
    };
    [${match[1]}];
  `;
  const evaluatedArgs: string[] = eval(evalCommandCode);
  assert.strictEqual(evaluatedArgs[0], "bash");
  assert.strictEqual(evaluatedArgs[1], "-c");

  const bashScript = evaluatedArgs[2];
  const procRes = execFileSync(
    "bash",
    [
      "-c",
      bashScript,
      "_",
      tmpDir,
      todoPath,
      archivePath,
      bindingsPath,
      defaultTemplatePath,
      deviceName,
      userName
    ],
    { encoding: "utf8", env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null" } }
  );

  try {
    // 1. todos.json exists, is valid JSON, contains tutorial tasks
    assert.ok(fs.existsSync(todoPath), "todos.json must be created");
    const todosData = JSON.parse(fs.readFileSync(todoPath, "utf8"));
    assert.strictEqual(todosData.version, 1);
    assert.ok(Array.isArray(todosData.todos) && todosData.todos.length > 0, "todos.json must have initial seeded tasks");

    // 2. todos-archive.json and bindings.lua and .gitignore exist
    assert.ok(fs.existsSync(archivePath), "todos-archive.json must be created");
    assert.ok(fs.existsSync(bindingsPath), "bindings.lua must be initialized from template");
    assert.ok(fs.existsSync(path.join(tmpDir, ".gitignore")), ".gitignore must be created");

    // 3. Restrictive permissions (0700 dir, 0600 files)
    const dirStat = fs.statSync(tmpDir);
    assert.strictEqual((dirStat.mode & 0o777).toString(8), "700", "Data directory permissions must be 0700");
    const todoStat = fs.statSync(todoPath);
    assert.strictEqual((todoStat.mode & 0o777).toString(8), "600", "todos.json permissions must be 0600");
    const archiveStat = fs.statSync(archivePath);
    assert.strictEqual((archiveStat.mode & 0o777).toString(8), "600", "todos-archive.json permissions must be 0600");

    // 4. Git repository is initialized with initial commit snapshot
    const gitLogOut = execFileSync(
      "git",
      ["-C", tmpDir, "log", "-n", "5", "--pretty=format:%H|%an|%ae|%at|%s"],
      { encoding: "utf8" }
    );
    assert.ok(gitLogOut.includes(`[${deviceName}] Initial task repository`), "Git log must contain device-tagged initial commit");

    // 5. GitSync.parseGitLog parses snapshot correctly
    const snapshots = GitSync.parseGitLog(gitLogOut);
    assert.strictEqual(snapshots.length, 1);
    assert.strictEqual(snapshots[0].deviceName, deviceName);
    assert.strictEqual(snapshots[0].cleanMessage, "Initial task repository");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("ProfileIconPicker: focus trapping, initial grid focus, vim motions, and scroll tracking", () => {
  const pickerPath = path.join(repoDir, "ui", "ProfileIconPicker.qml");
  const pickerContent = fs.readFileSync(pickerPath, "utf8");

  assert.ok(pickerContent.includes('property string selectedCategory: "presets"'), "Must define selectedCategory");
  assert.ok(pickerContent.includes('property string focusSection: "grid"'), "Default focus section must be grid");
  assert.ok(pickerContent.includes('property int actionIndex: 2'), "Default action button index must be Apply");
  assert.ok(pickerContent.includes("function ensureVisible("), "ProfileIconPicker must define ensureVisible for auto-scrolling");
  assert.ok(pickerContent.includes('text === "/"'), "Must support / to jump to search");
  assert.ok(pickerContent.includes('text === "j"'), "Must support vim j motion");
  assert.ok(pickerContent.includes('text === "k"'), "Must support vim k motion");
  assert.ok(pickerContent.includes('text === "h"'), "Must support vim h motion");
  assert.ok(pickerContent.includes('text === "l"'), "Must support vim l motion");
  assert.ok(pickerContent.includes('text === "g"'), "Must support vim g motion");
  assert.ok(pickerContent.includes("anchors.horizontalCenter: parent.horizontalCenter"), "Grid must be centered");
  assert.ok(pickerContent.includes("KeyBadge"), "Must use KeyBadge for category cycling cues");
  assert.ok(pickerContent.includes("cycleCategory"), "Must implement cycleCategory for [ and ]");
  assert.ok(pickerContent.includes("OpticalGlyph"), "Must use OpticalGlyph for optical centering of glyphs");

  const quickAddPath = path.join(repoDir, "QuickAdd.qml");
  const quickAddContent = fs.readFileSync(quickAddPath, "utf8");
  assert.ok(
    quickAddContent.includes("profileIconPicker.isOpen") && quickAddContent.includes("event.accepted = true"),
    "QuickAdd must trap keys and set event.accepted = true when profileIconPicker is open"
  );
});

test("QuickAdd Task Input Tag Autocompletion & Dynamic Tags Row Contract", () => {
  const quickAddContent = fs.readFileSync(path.join(repoDir, "QuickAdd.qml"), "utf8");

  // Autocomplete mode distinction (leading hash vs subsequent hash)
  assert.ok(
    quickAddContent.includes("var isLeadingHash = (hashIndex === 0 || textBeforeHash.trim().length === 0)") &&
      quickAddContent.includes('autocompleteMode = isLeadingHash ? "profile" : "tag"'),
    "QuickAdd must switch autocompleteMode between profile (leading hash) and tag (subsequent hash)"
  );

  // Active tags reactive property
  assert.ok(
    quickAddContent.includes("readonly property var activeTags:") &&
      quickAddContent.includes("if (parsedInput && Array.isArray(parsedInput.tags))"),
    "QuickAdd must maintain activeTags property dynamically populating from parsedInput tags"
  );

  // Tags container visibility tied to activeTags
  assert.ok(
    quickAddContent.includes("visible: root.isEditMode || (root.activeTags && root.activeTags.length > 0) || root.showTagSearchBox"),
    "quickAddTagsContainer must dynamically show when activeTags are created in taskInput"
  );

  // Autocomplete search integration
  assert.ok(
    quickAddContent.includes('if (autocompleteMode === "tag")') &&
      quickAddContent.includes("TodoStore.searchTags(root.store, autocompleteQuery"),
    "QuickAdd must query TodoStore.searchTags when autocompleteMode is tag"
  );

  // Archive integration & Option 1 (new tag offer) & Scalable O(1) tagCounts lookup
  assert.ok(
    quickAddContent.includes("archiveStore") &&
      quickAddContent.includes("archiveFilePath") &&
      quickAddContent.includes("TodoStore.getTagCounts") &&
      quickAddContent.includes('"new tag"'),
    "QuickAdd must connect archiveStore, query getTagCounts in O(1), and offer 'new tag' for uncatalogued tags"
  );

  // Tag removal synchronizes with taskInput text
  assert.ok(
    quickAddContent.includes("taskInput.text.replace(new RegExp("),
    "QuickAdd removeEditTag must remove tag from taskInput text when present as hashtag"
  );
});

test("QuickAdd Due Date Integration & DatePicker Contract", () => {
  const quickAddContent = fs.readFileSync(path.join(repoDir, "QuickAdd.qml"), "utf8");
  const designContent = fs.readFileSync(path.join(repoDir, "DESIGN.md"), "utf8");

  // 1. Due date state & presets
  assert.ok(
    quickAddContent.includes("property string selectedDueDate:") &&
      quickAddContent.includes("property bool showDueDateOptions:") &&
      quickAddContent.includes("property var dueDatePresets: TodoStore.getDueDatePresets()") &&
      quickAddContent.includes("property int dueDatePresetIndex:"),
    "QuickAdd must maintain selectedDueDate, showDueDateOptions, dueDatePresets, and dueDatePresetIndex"
  );

  // 2. Draft retention
  assert.ok(
    quickAddContent.includes("property string draftDueDate:") &&
      quickAddContent.includes("draftDueDate.trim().length > 0") &&
      quickAddContent.includes("root.draftDueDate = root.selectedDueDate"),
    "QuickAdd must track and restore draftDueDate across dismissals"
  );

  // 3. Option toggle button
  assert.ok(
    quickAddContent.includes("id: dueDateBtn") &&
      quickAddContent.includes('iconText: "󰃭"') &&
      quickAddContent.includes("TodoStore.formatDueDate(root.selectedDueDate)"),
    "QuickAdd must render dueDateBtn with calendar icon and formatDueDate preview"
  );

  // 4. Modal date picker instance
  assert.ok(
    quickAddContent.includes("Ui.DatePicker {") &&
      quickAddContent.includes("id: datePicker"),
    "QuickAdd must embed Ui.DatePicker modal"
  );

  // 5. Documentation in DESIGN.md
  assert.ok(
    designContent.includes("Button 1: **Set Due Date** (`󰃭`)"),
    "DESIGN.md must document Set Due Date option button in QuickAdd"
  );
});

test("GitModal Action Wiring, Context Menu & Visual Feedback Invariants", () => {
  const gitModal = fs.readFileSync(path.join(repoDir, "ui", "GitModal.qml"), "utf8");
  const barWidget = fs.readFileSync(path.join(repoDir, "BarWidget.qml"), "utf8");
  const gitContextMenu = fs.readFileSync(path.join(repoDir, "ui", "GitContextMenu.qml"), "utf8");

  // 1. Tab 0: Action Buttons & Keybindings
  // Rollback button & shortcut 'r'
  assert.ok(
    gitModal.includes("id: rollbackBtn") &&
      gitModal.includes("root.barWidget.rollbackToCommit(root.selectedSnapshot.hash)") &&
      gitModal.includes('event.key === Qt.Key_R || event.text === "r"') &&
      gitModal.includes("rollbackBtn.clicked()"),
    "GitModal must wire rollbackBtn and key 'r' to barWidget.rollbackToCommit"
  );

  // Recover button, shortcut 'c', and preview task recover
  assert.ok(
    gitModal.includes("id: recoverBtn") &&
      gitModal.includes("root.barWidget.recoverFromCommit(root.selectedSnapshot.hash)") &&
      gitModal.includes('event.key === Qt.Key_C || event.text === "c"') &&
      gitModal.includes("recoverBtn.clicked()") &&
      gitModal.includes("root.barWidget.recoverSingleTask(root.selectedPreviewTask)"),
    "GitModal must wire recoverBtn, shortcut 'c', and preview item recovery to barWidget"
  );

  // Context Menu trigger: uppercase K opens, bare k navigates
  assert.ok(
    gitModal.includes('event.text === "K" || (event.key === Qt.Key_K && (event.modifiers & Qt.ShiftModifier))') &&
      gitModal.includes("root.openContextMenuForSelected()") &&
      gitModal.includes('event.key === Qt.Key_K && !(event.modifiers & Qt.ShiftModifier)') &&
      gitModal.includes("root.selectedIndex = Math.max(0, root.selectedIndex - 1)"),
    "GitModal must trigger GitContextMenu exclusively on uppercase Shift+K while lowercase k navigates"
  );

  // Clipboard copy actions with visual feedback icon '󰅍' outside contextual menu
  assert.ok(
    gitModal.includes("id: copyHashProc") &&
      gitModal.includes('root.showFeedback("Copied hash: " + root.pendingCopyHash.slice(0, 7), false, "󰅍")') &&
      gitModal.includes("id: copyTitleProc") &&
      gitModal.includes('root.showFeedback("Copied: " + root.pendingCopyTitle.substring(0, 25), false, "󰅍")'),
    "GitModal must trigger copyHashProc and copyTitleProc and display feedback with copy icon '󰅍'"
  );

  // Direct 'y' shortcut must work outside contextual menu across snapshots, preview, and actions sections
  const snapshotsSectionBlock = gitModal.slice(
    gitModal.indexOf('if (root.snapshotSection === "snapshots") {\n        if (event.key === Qt.Key_J'),
    gitModal.lastIndexOf('} else if (root.snapshotSection === "preview") {')
  );
  const previewSectionBlock = gitModal.slice(
    gitModal.lastIndexOf('} else if (root.snapshotSection === "preview") {'),
    gitModal.lastIndexOf('} else { // snapshotSection === "actions"')
  );
  const actionsSectionBlock = gitModal.slice(
    gitModal.lastIndexOf('} else { // snapshotSection === "actions"'),
    gitModal.lastIndexOf('} else if (root.activeTab === 1) {')
  );

  assert.ok(
    snapshotsSectionBlock.includes('event.key === Qt.Key_Y || event.text === "y"') &&
      snapshotsSectionBlock.includes("root.copyHash(root.selectedSnapshot.hash)"),
    "GitModal snapshots list must handle key 'y' to copy commit hash directly outside contextual menu"
  );
  assert.ok(
    previewSectionBlock.includes('event.key === Qt.Key_Y || event.text === "y"') &&
      previewSectionBlock.includes("root.copyTaskTitle(root.selectedPreviewTask.title)") &&
      previewSectionBlock.includes("root.copyHash(root.selectedSnapshot.hash)"),
    "GitModal preview drawer must handle key 'y' to copy task title or commit hash directly outside contextual menu"
  );
  assert.ok(
    actionsSectionBlock.includes('event.key === Qt.Key_Y || event.text === "y"') &&
      actionsSectionBlock.includes("root.copyHash(root.selectedSnapshot.hash)"),
    "GitModal action buttons must handle key 'y' to copy commit hash directly outside contextual menu"
  );

  // Snapshot warning banner actions
  assert.ok(
    gitModal.includes("id: signingFixBtn") &&
      gitModal.includes("root.barWidget.disableLocalSigning()") &&
      gitModal.includes('root.showFeedback("Commit signing disabled", false, "󰄲")') &&
      gitModal.includes("id: retryBtn") &&
      gitModal.includes('root.barWidget.triggerAutoCommit("Manual retry snapshot")') &&
      gitModal.includes('root.showFeedback("Retrying snapshot...", false, "󰑐")'),
    "GitModal warning banner must wire signingFixBtn and retryBtn to show immediate visual feedback"
  );

  // 2. Tab 1: Remote Configuration & Sync Actions
  assert.ok(
    gitModal.includes("id: autoCreateRemoteBtn") &&
      gitModal.includes("root.barWidget.autoSetupGitRemote(remoteField.text)") &&
      gitModal.includes('root.showFeedback("Setting up GitHub repo...", false, "󰊤")') &&
      gitModal.includes("id: saveRemoteBtn") &&
      gitModal.includes("root.barWidget.setRemoteUrl(remoteField.text)") &&
      gitModal.includes('root.showFeedback("Remote URL saved", false, "󰄲")') &&
      gitModal.includes("id: syncNowBtn") &&
      gitModal.includes("root.barWidget.syncWithRemote()") &&
      gitModal.includes('root.showFeedback("Syncing with remote...", false, "󰁯")'),
    "GitModal Tab 1 must wire autoCreateRemoteBtn, saveRemoteBtn, and syncNowBtn with action-specific visual feedback"
  );

  // Remote field enter / return key confirms and triggers visual feedback
  assert.ok(
    gitModal.includes("Keys.onReturnPressed: function(event) {") &&
      gitModal.includes("Keys.onEnterPressed: function(event) {") &&
      gitModal.includes('root.showFeedback("Remote URL saved", false, "󰄲")'),
    "GitModal remoteField must trigger visual feedback when saving via Return or Enter"
  );

  // 3. Visual Feedback Parity: Pill indicators in Tab 0 and Tab 1
  assert.ok(
    gitModal.includes("id: feedbackPill") &&
      gitModal.includes("id: syncFeedbackPill") &&
      gitModal.includes("text: root.feedbackIcon") &&
      gitModal.includes("text: root.feedbackMessage"),
    "Both Tab 0 and Tab 1 must render feedback pills bound to feedbackIcon and feedbackMessage"
  );

  // 4. BarWidget completion signals & GitModal Connections
  assert.ok(
    barWidget.includes("signal gitRecoverCompleted(int count, string message, bool success)") &&
      barWidget.includes("signal gitRollbackCompleted(string hash, string message, bool success)") &&
      barWidget.includes("root.gitRollbackCompleted(h, rollbackMsg, true)"),
    "BarWidget must declare and emit gitRecoverCompleted and gitRollbackCompleted signals"
  );
  assert.ok(
    gitModal.includes("function onGitRecoverCompleted(count, message, success)") &&
      gitModal.includes("function onGitRollbackCompleted(hash, message, success)") &&
      gitModal.includes("function onGitSyncStatusChanged()") &&
      gitModal.includes("if (!root.barWidget || root.barWidget.isBackgroundSync || !root.isOpen) return") &&
      gitModal.includes("if (!root.isOpen) return") &&
      !gitModal.includes('"notify-send"') &&
      barWidget.includes("property bool isBackgroundSync: false") &&
      barWidget.includes("function syncWithRemote(silent)") &&
      barWidget.includes("root.isBackgroundSync = Boolean(silent)") &&
      barWidget.includes("function gitSync(): string { root.syncWithRemote(true); return \"ok\" }"),
    "GitModal Connections must handle gitRecoverCompleted, gitRollbackCompleted, and gitSyncStatusChanged using in-panel feedback without notify-send while suppressing feedback during background syncs or when closed"
  );

  // 5. GitContextMenu Signal Handlers in GitModal
  assert.ok(
    gitContextMenu.includes("signal rollbackRequested(string hash)") &&
      gitContextMenu.includes("signal recoverRequested(string hash)") &&
      gitContextMenu.includes("signal copyHashRequested(string hash)") &&
      gitModal.includes("onRollbackRequested: function(hash) {") &&
      gitModal.includes("root.barWidget.rollbackToCommit(hash)") &&
      gitModal.includes("onRecoverRequested: function(hash) {") &&
      gitModal.includes("root.barWidget.recoverFromCommit(hash)") &&
      gitModal.includes("onCopyHashRequested: function(hash) {") &&
      gitModal.includes("root.copyHash(hash)"),
    "GitContextMenu signals must be cleanly connected to BarWidget and GitModal actions"
  );
});

test("Unified ContextActionMenu: one-way selectionRequested binding, vim/Tab nav, and Enter passthrough", () => {
  const contextMenu = fs.readFileSync(path.join(repoDir, "ui", "ContextActionMenu.qml"), "utf8");
  const panelQml = fs.readFileSync(path.join(repoDir, "Panel.qml"), "utf8");
  const panelContent = fs.readFileSync(path.join(repoDir, "PanelContent.qml"), "utf8");
  const panelLogic = fs.readFileSync(path.join(repoDir, "PanelLogic.js"), "utf8");
  const archiveModal = fs.readFileSync(path.join(repoDir, "ui", "ArchiveModal.qml"), "utf8");
  const gitContextMenu = fs.readFileSync(path.join(repoDir, "ui", "GitContextMenu.qml"), "utf8");

  // Regression guard: ContextActionMenu must NEVER imperatively assign root.selectedIndex
  // (which permanently destroys host QML bindings like `selectedIndex: root.taskMenuIndex`).
  const contextMenuNoComments = contextMenu.replace(/\/\/[^\n]*/g, "");
  assert.ok(
    !/root\.selectedIndex\s*=(?!=)/.test(contextMenuNoComments),
    "ContextActionMenu must never imperatively assign root.selectedIndex; emit selectionRequested instead"
  );
  assert.ok(
    contextMenu.includes("signal selectionRequested(int index)") &&
      contextMenu.includes("onEntered: root.selectionRequested(menuItem.index)") &&
      contextMenu.includes("function handleKey(event)") &&
      contextMenu.includes("function handleKeyRelease(event)") &&
      contextMenu.includes("Qt.Key_Tab") &&
      contextMenu.includes("Qt.Key_Backtab") &&
      contextMenu.includes("function stepSelection(delta, wrap)"),
    "ContextActionMenu must emit selectionRequested on hover and own canonical vim/Tab handleKey"
  );

  // All three hosts must wire onSelectionRequested back to their index property.
  assert.ok(
    panelContent.includes("onSelectionRequested: function(idx) { root.taskMenuIndex = idx }") &&
      archiveModal.includes("onSelectionRequested: function(idx) { root.menuIndex = idx }") &&
      gitContextMenu.includes("onSelectionRequested: function(idx) { root.selectedMenuIndex = idx }"),
    "PanelContent, ArchiveModal, and GitContextMenu must all sync selectedIndex via onSelectionRequested"
  );

  // Default panel must handle Tab while showTaskMenu is true, reclaim focus on openTaskMenuAt,
  // and NOT suppress Enter -> Activate when the task menu is open.
  assert.ok(
    panelLogic.includes("function stepContextMenuIndex(") &&
      panelLogic.slice(panelLogic.indexOf("function handleTab("), panelLogic.indexOf("function handleTextKey(")).includes("if (root.showTaskMenu)"),
    "PanelLogic.handleTab must cycle taskMenuIndex when showTaskMenu is true"
  );
  assert.ok(
    panelQml.includes("if (keyCatcher.blocked) return") &&
      panelQml.includes("if (panelContent.showTaskMenu) {\n          panelContent.handleReturn()\n          return\n        }") &&
      panelContent.includes("if (root.showTaskMenu) {\n      Logic.handleReturn(root, TodoStore)\n      return\n    }"),
    "Panel.qml and PanelContent.qml must guard blocked keys and allow Enter to activate task menu items"
  );
  assert.ok(
    panelContent.slice(panelContent.indexOf("function openTaskMenuAt("), panelContent.indexOf("function openTaskMenu(")).includes("root.releaseFocus()") &&
      archiveModal.slice(archiveModal.indexOf("function openMenuAt("), archiveModal.indexOf("function openMenu(")).includes("root.forceActiveFocus()"),
    "Opening task or archive context menus must reclaim focus from any active text field"
  );
});

test("Due Date & Reminder Chip Visual Cues and QVariantList Safety Contracts", () => {
  const chipQml = fs.readFileSync(path.join(repoDir, "ui", "Chip.qml"), "utf8");
  const reminderPillsQml = fs.readFileSync(path.join(repoDir, "ui", "ReminderPills.qml"), "utf8");
  const panelContent = fs.readFileSync(path.join(repoDir, "PanelContent.qml"), "utf8");

  // Chip.qml must support isMuted & isSecondaryWeight, keep future 'time' text neutral (secondaryText),
  // and compute implicitWidth from root properties (never child textLabel.visible, which causes binding loops).
  assert.ok(
    chipQml.includes("property bool isMuted: false") &&
      chipQml.includes("property bool isSecondaryWeight: false") &&
      chipQml.includes("root.effectiveIconText.length > 0") &&
      chipQml.includes("root.text.length > 0 ? textLabel.implicitWidth : 0") &&
      !chipQml.includes("textLabel.visible ? textLabel.implicitWidth"),
    "Chip.qml must support isMuted/isSecondaryWeight and compute implicitWidth without child-visibility binding loops"
  );

  // PanelContent dueBadge & remBadge must resolve independent states, distinguish pill vs ticket shape,
  // guard against empty reminders[] shadowing scalar reminder, and expose detailed reminder tooltips.
  assert.ok(
    panelContent.includes("TodoStore.getDueDateState(itemRow.modelData.dueDate, itemRow.isDone)") &&
      panelContent.includes("TodoStore.getReminderChipState(itemRow.modelData)") &&
      panelContent.includes("TodoStore.formatReminderTooltip(itemRow.modelData)") &&
      panelContent.includes("TodoStore.isTaskDueToday(itemRow.modelData)") &&
      panelContent.includes("(itemRow.modelData.reminders && itemRow.modelData.reminders.length > 0)") &&
      panelContent.includes("cornerRadius: implicitHeight / 2") &&
      panelContent.includes("isSecondaryWeight: true") &&
      panelContent.includes("isMuted: itemRow.reminderState.isFired") &&
      panelContent.includes('itemRow.reminderState.isFired ? "󰂛" : "󰥔"'),
    "PanelContent dueBadge and remBadge must use independent state helpers, pill vs ticket differentiation, and rich tooltips"
  );

  // ReminderPills must not rely on Array.isArray (fails on Qt6 QVariantList sequences)
  assert.ok(
    !reminderPillsQml.includes("Array.isArray(root.reminders)") &&
      reminderPillsQml.includes('typeof root.reminders.length === "number"'),
    "ReminderPills.qml must recognize Qt6 QVariantList sequences without Array.isArray"
  );

  // All Quickshell runtime test tiers must isolate desktop notifications/clipboard/D-Bus
  // so running tests never pops real notifications on the developer's desktop.
  for (const testFile of ["qml-core.test.mts", "qml-windowed.test.mts", "qml-theme.test.mts"]) {
    const content = fs.readFileSync(path.join(repoDir, "tests", testFile), "utf8");
    assert.ok(
      content.includes("isolateDesktopEnv("),
      `${testFile} must wrap Quickshell child env with isolateDesktopEnv() to prevent live desktop notification leaks`
    );
  }
});

test("Footer Consistency & Instant In-Panel Copy Feedback Contracts", () => {
  const panelContent = fs.readFileSync(path.join(repoDir, "PanelContent.qml"), "utf8");
  const panelLogic = fs.readFileSync(path.join(repoDir, "PanelLogic.js"), "utf8");
  const archiveModal = fs.readFileSync(path.join(repoDir, "ui", "ArchiveModal.qml"), "utf8");
  const gitModal = fs.readFileSync(path.join(repoDir, "ui", "GitModal.qml"), "utf8");
  const helpModal = fs.readFileSync(path.join(repoDir, "ui", "HelpModal.qml"), "utf8");
  const holdActionButton = fs.readFileSync(path.join(repoDir, "ui", "HoldActionButton.qml"), "utf8");

  // 1. PanelContent footer has fixed geometry across all profile tabs (no wrapNeeded, no editBtn, archiveBtn in header)
  assert.ok(!panelContent.includes("wrapNeeded"), "PanelContent must not use wrapNeeded width-snapping heuristic");
  assert.ok(!panelContent.includes("id: editBtn"), "PanelContent footer must not duplicate per-task editBtn");
  assert.ok(!panelContent.includes('"Clear #"'), "clearBtn label must stay constant 'Clear' across profile tabs");

  const headerMatch = panelContent.match(/id:\s*headerRightActions[\s\S]*?(?=\n\s*\/\/ Release highlight banner)/);
  assert.ok(headerMatch, "PanelContent must declare headerRightActions");
  assert.ok(
    headerMatch[0].includes("id: searchBtn") &&
      headerMatch[0].includes("id: archiveBtn") &&
      headerMatch[0].includes("id: gitBtn") &&
      headerMatch[0].includes("id: helpBtn") &&
      headerMatch[0].includes("id: shortcutBtn"),
    "headerRightActions must group Search, Archive, Git, Help, and Shortcut triggers together"
  );

  // 2. Footer has 2 buttons (0: Clear, 1: Quick Add) with disabled clearBtn when completedCount === 0
  assert.ok(
    panelContent.includes("enabled: root.completedCount > 0") &&
      panelContent.includes("(root.footerButtonIndex === 0)") &&
      panelContent.includes("(root.footerButtonIndex === 1)") &&
      !panelContent.includes("(root.footerButtonIndex === 2)") &&
      !panelContent.includes("(root.footerButtonIndex === 3)"),
    "PanelContent footer must expose exactly 2 buttons (Clear=0, Quick Add=1) with Clear disabled when completedCount === 0"
  );
  assert.ok(
    panelLogic.includes("Math.max(0, Math.min(1, root.footerButtonIndex + dx))"),
    "PanelLogic must clamp footerButtonIndex to [0, 1]"
  );
  assert.ok(
    holdActionButton.includes("if (!root.enabled) return") &&
      holdActionButton.includes("enabled: root.enabled"),
    "HoldActionButton must respect root.enabled in both startCharging() and MouseArea"
  );

  // 3. Instant 0ms in-panel copy feedback + queued wl-copy restart (no notify-send latency/dependency)
  assert.ok(
    panelContent.includes("id: footerFeedbackPill") &&
      panelContent.includes("id: copyFlashOverlay") &&
      panelContent.includes("property bool clipboardRestartPending: false") &&
      panelContent.includes("root.showFeedback(") &&
      !panelContent.includes('"notify-send"'),
    "PanelContent must provide instant in-panel copy feedback with row flash, queued wl-copy restart, and no notify-send"
  );
  assert.ok(
    archiveModal.includes("id: archiveFeedbackPill") &&
      archiveModal.includes("id: archiveFooterSep") &&
      archiveModal.includes("property bool clipboardRestartPending: false") &&
      archiveModal.includes("root.showFeedback(") &&
      !archiveModal.includes('"notify-send"'),
    "ArchiveModal must provide instant in-panel copy feedback, footer PanelSeparator, queued wl-copy restart, and no notify-send"
  );
  assert.ok(
    /PanelActionButton\s*\{\s*id:\s*closeBtn[\s\S]*?iconText:\s*"󰅖"/.test(archiveModal),
    "ArchiveModal header closeBtn must use PanelActionButton with standard 󰅖 glyph"
  );
  assert.ok(
    !archiveModal.includes("1/2 tabs") &&
      archiveModal.includes('text: "K options  •  Enter restore  •  x hold delete  •  / filter"'),
    "ArchiveModal footer hint must omit ambiguous '1/2 tabs' (tabs already display 1/2 KeyBadges)"
  );
  assert.ok(
    gitModal.includes("id: tab0FooterSep") &&
      gitModal.includes("id: syncFooterColumn") &&
      gitModal.includes('iconText: "󰜉"') &&
      gitModal.includes('iconText: "󰅍"') &&
      gitModal.includes('iconText: "󰊤"') &&
      gitModal.includes('iconText: "󰆓"') &&
      gitModal.includes('iconText: "󰁯"') &&
      gitModal.includes("property bool copyHashRestartPending: false") &&
      gitModal.includes("property bool copyTitleRestartPending: false") &&
      !gitModal.includes('"notify-send"'),
    "GitModal must frame both tabs with consistent icon-labeled footers, queued wl-copy restarts, and no notify-send"
  );
  assert.ok(
    helpModal.includes("id: helpFooterSep"),
    "HelpModal must frame its footer hint with a PanelSeparator"
  );
});

test("QuickAdd Context MRU Wiring: passes archiveStore and avoids fast-typing race condition", () => {
  const quickAdd = fs.readFileSync(path.join(repoDir, "QuickAdd.qml"), "utf8");
  assert.ok(
    quickAdd.includes("property bool profileManuallySelected: false"),
    "QuickAdd must track explicit manual profile selection separately from automatic context init"
  );
  assert.ok(
    quickAdd.includes("TodoStore.resolveDefaultProfile(root.store, res, root.archiveStore)"),
    "QuickAdd must pass archiveStore into TodoStore.resolveDefaultProfile for archived workspace fallback"
  );
  assert.ok(
    quickAdd.includes("if (!hasExplicit && !root.profileManuallySelected)"),
    "QuickAdd context detection must not be blocked by fast typing before detectContextProc finishes"
  );
});

test("Panel Tab-Switch Performance Contracts: delegate pooling, lazy drawers/editors/tooltips, and stable visibleProfiles", () => {
  const panelContent = fs.readFileSync(path.join(repoDir, "PanelContent.qml"), "utf8");
  const tagSearchBox = fs.readFileSync(path.join(repoDir, "ui", "TagProfileSearchBox.qml"), "utf8");
  const chipQml = fs.readFileSync(path.join(repoDir, "ui", "Chip.qml"), "utf8");
  const taskCheckQml = fs.readFileSync(path.join(repoDir, "ui", "TaskCheck.qml"), "utf8");

  // 1. Pooled task delegates & pooled tag chips (no Repeater destruction on tab switch)
  assert.ok(
    panelContent.includes('id: "__ardoise_empty__"\n') || panelContent.includes('id: "__ardoise_empty__",'),
    "PanelContent must use a unique non-colliding _emptyTask sentinel ID (never -1)"
  );
  assert.ok(
    panelContent.includes("property int taskSlotCount: 0") &&
      panelContent.includes("model: root.taskSlotCount") &&
      panelContent.includes("property int tagSlotCount: 0") &&
      panelContent.includes("model: itemRow.tagSlotCount"),
    "PanelContent must pool both task row slots and collapsed tag chip slots across tab switches"
  );
  assert.ok(
    panelContent.includes("property bool _suppressRowTransitions: false") &&
      panelContent.includes("animateTransitions: !root._suppressRowTransitions"),
    "PanelContent must suppress row height/check/strikethrough transitions during instant tab-switch slot swaps"
  );

  // 2. Lazy-loaded expanded drawers, inline title editor, and inline search boxes
  assert.ok(
    panelContent.includes("id: expandedDetailsLoader") &&
      panelContent.includes("id: titleEditorLoader") &&
      panelContent.includes("id: profSearchBoxLoader") &&
      panelContent.includes("id: tagSearchBoxLoader"),
    "PanelContent must lazy-load expandedDetailsCol, titleEditor, profSearchBox, and tagSearchBox via Loader"
  );

  // 3. Stable visibleProfiles & single-pass profilePendingCounts (no tab bar rebuild on filter switch)
  assert.ok(
    panelContent.includes("function syncVisibleProfiles()") &&
      panelContent.includes("TodoStore.getPendingCountsByProfile(root.store)") &&
      panelContent.includes("readonly property var allSortedProfiles: TodoStore.getSortedProfiles(root.store, false, \"\")"),
    "PanelContent must stabilize visibleProfiles and share allSortedProfiles + profilePendingCounts across pills and drawers"
  );

  // 4. TagProfileSearchBox must skip work when hidden and use O(1) cached counts
  assert.ok(
    tagSearchBox.includes("if (!root.visible) return []") &&
      tagSearchBox.includes("TodoStore.getTagCounts(root.store)") &&
      tagSearchBox.includes("TodoStore.getPendingCountsByProfile(root.store)"),
    "TagProfileSearchBox must return empty matches when hidden and use O(1) count maps"
  );

  // 5. Chip lazy-loads PanelToolTip and removeBtn; TaskCheck supports animateTransitions gating
  assert.ok(
    chipQml.includes("id: chipTooltipLoader") &&
      chipQml.includes("id: removeBtnLoader"),
    "Chip must lazy-load PanelToolTip on hover and removeBtn only when removable"
  );
  assert.ok(
    taskCheckQml.includes("property bool animateTransitions: true") &&
      taskCheckQml.includes("if (root.checked && root.animateTransitions)"),
    "TaskCheck must support animateTransitions gating to prevent spurious pop animations on pooled tab switches"
  );
});

test("Soft-Delete Trash, Archive Tabs & Git Deleted-History Contracts", () => {
  const barWidget = fs.readFileSync(path.join(repoDir, "BarWidget.qml"), "utf8");
  const archiveModal = fs.readFileSync(path.join(repoDir, "ui", "ArchiveModal.qml"), "utf8");
  const gitModal = fs.readFileSync(path.join(repoDir, "ui", "GitModal.qml"), "utf8");
  const todoStore = fs.readFileSync(path.join(repoDir, "TodoStore.js"), "utf8");
  const gitSync = fs.readFileSync(path.join(repoDir, "GitSync.js"), "utf8");
  const design = fs.readFileSync(path.join(repoDir, "DESIGN.md"), "utf8");

  // 1. Crash-safe soft-delete writes archiveFile BEFORE removing from todos.json
  const removeIdx = barWidget.indexOf("function removeTodo(id)");
  const removeEnd = barWidget.indexOf("function updateTodo(", removeIdx);
  const removeBody = barWidget.slice(removeIdx, removeEnd);
  assert.ok(
    removeBody.includes("TodoStore.softDeleteTodo") &&
      removeBody.indexOf("archiveFile.setText(archiveJson)") !== -1 &&
      removeBody.indexOf("archiveFile.setText(archiveJson)") < removeBody.indexOf("saveStore(result.updatedStore"),
    "BarWidget.removeTodo must soft-delete by writing todos-archive.json BEFORE removing the task from todos.json"
  );

  // 2. Durable Trash restore & purge + Git history scan without query text in argv
  assert.ok(
    barWidget.includes("function restoreDeletedTask(id)") &&
      barWidget.includes("function purgeDeletedTask(id)") &&
      barWidget.includes("function _deletedHasId(id, cb)") &&
      barWidget.includes("id: gitDeletedScanProc") &&
      barWidget.includes("git cat-file --batch") &&
      barWidget.includes("GitSync.extractDeletedTasksFromBatch"),
    "BarWidget must wire durable Trash restore/purge and privacy-safe git cat-file --batch deleted-task scanning"
  );

  // 3. Multi-device sync passes mergedArch to mergeStores to prevent deletion resurrection
  assert.ok(
    barWidget.includes("var mergedStore = TodoStore.mergeStores(root.store, remoteTodos, mergedArch)") &&
      barWidget.includes("TodoStore.filterMissingTasks(root.store, { todos: candidateTasks }, root.getArchiveText())"),
    "BarWidget must guard sync against deletion resurrection and guard gitRecover against resurrecting archived completed tasks"
  );

  // 4. ArchiveModal two-tab virtualization (Completed + Deleted) without Repeater
  assert.ok(
    archiveModal.includes("property int activeTab: 0") &&
      archiveModal.includes("id: completedTab") &&
      archiveModal.includes("id: deletedTab") &&
      archiveModal.includes("id: deletedList") &&
      archiveModal.includes("model: root.filteredDeleted") &&
      archiveModal.includes("TodoStore.getDeletedTasks(raw)") &&
      archiveModal.includes("TodoStore.filterDeletedTasks(root.allDeletedTasks, root.searchQuery)") &&
      archiveModal.includes("barWidget.restoreDeletedTask(task.id)") &&
      archiveModal.includes("barWidget.purgeDeletedTask(task.id)") &&
      archiveModal.includes("Logic.getDeletedMenuItems(task)") &&
      !archiveModal.includes("Repeater {"),
    "ArchiveModal must implement Completed & Deleted tabs via virtualized ListViews with zero Repeaters"
  );

  // 5. GitModal content search & Archived vs Recoverable distinction
  assert.ok(
    gitModal.includes("root.barWidget.gitDeletedTasks") &&
      gitModal.includes("id: archivedBadge") &&
      gitModal.includes("isArchivedInStore"),
    "GitModal must integrate gitDeletedTasks into snapshot search and badge archived tasks separately from recoverable deleted tasks"
  );

  // 6. Core pure helpers & DESIGN.md sync
  assert.ok(
    todoStore.includes("function softDeleteTodo(") &&
      todoStore.includes("function restoreDeleted(") &&
      todoStore.includes("function purgeDeleted(") &&
      gitSync.includes("function extractDeletedTasksFromBatch(") &&
      design.includes("restoreDeleted") &&
      design.includes("searchDeleted") &&
      design.includes("purgeDeleted"),
    "TodoStore, GitSync, and DESIGN.md must expose and document the full deleted-task recovery contract"
  );
});

test("QuickAdd Title Error Focus & Hover Distinction Contract", () => {
  const quickAdd = fs.readFileSync(path.join(repoDir, "QuickAdd.qml"), "utf8");
  const design = fs.readFileSync(path.join(repoDir, "DESIGN.md"), "utf8");

  const bgStart = quickAdd.indexOf("id: taskInputBg");
  assert.ok(bgStart !== -1, "QuickAdd taskInput must define taskInputBg BorderSurface");
  const bgEnd = quickAdd.indexOf("onAccepted:", bgStart);
  const bgBlock = quickAdd.slice(bgStart, bgEnd);

  // When hasError is true, borderSpec must distinguish activeFocus, isNavFocused, hovered, and idle
  assert.ok(
    bgBlock.includes("? Border.flat(errorColor, 2)") &&
      bgBlock.includes("? Border.flat(Color.accent, 1)") &&
      bgBlock.includes("? Border.flat(errorColor, 1)") &&
      bgBlock.includes(": Border.flat(Util.alpha(errorColor, 0.5), 1)"),
    "QuickAdd taskInputBg must differentiate activeFocus (2px urgent), isNavFocused (1px accent), hovered (1px full urgent), and idle (1px muted urgent) when hasError is true"
  );

  // Fill color must also keep a visible urgent tint on error states and step up on nav/hover
  assert.ok(
    bgBlock.includes("(isNavFocused && taskInput.hovered) ? 0.10 : (taskInput.hovered ? 0.08 : (isNavFocused ? 0.06 : 0.03))"),
    "QuickAdd taskInputBg must preserve urgent fill progression across idle, nav-focused, and hovered error states"
  );

  // Direct pointer focus on title or notes must sync focusSection; clearDraft must clear showTitleError
  assert.ok(
    quickAdd.includes("showTitleError = false\n    draftTitle = \"\""),
    "QuickAdd clearDraft() must reset showTitleError"
  );
  assert.ok(
    quickAdd.includes('onActiveFocusChanged:\n            if (activeFocus)') ||
      quickAdd.includes('onActiveFocusChanged: {\n            if (activeFocus) {\n              root.focusSection = "title"'),
    "QuickAdd taskInput.onActiveFocusChanged must synchronize root.focusSection = 'title'"
  );
  assert.ok(
    quickAdd.includes('onEditorActiveFocusChanged: {\n              if (editorActiveFocus) {\n                root.focusSection = "notes"'),
    "QuickAdd descNotesArea.onEditorActiveFocusChanged must synchronize root.focusSection = 'notes'"
  );

  // DESIGN.md must document the 4-state error border/fill contract
  assert.ok(
    design.includes("Border.flat(Color.accent, 1)") &&
      design.includes("Util.alpha(errorColor, 0.5)"),
    "DESIGN.md must stay synced with QuickAdd taskInput's 4-state error focus/hover styling"
  );
});

test("QuickAdd Ctrl+Backspace & Ctrl+Delete Draft Clear Contract", () => {
  const quickAdd = fs.readFileSync(path.join(repoDir, "QuickAdd.qml"), "utf8");
  const notesArea = fs.readFileSync(path.join(repoDir, "TaskNotesArea.qml"), "utf8");
  const design = fs.readFileSync(path.join(repoDir, "DESIGN.md"), "utf8");

  // 1. TaskNotesArea must intercept Ctrl+Backspace/Ctrl+Delete directly on its inner TextArea
  //    with Keys.priority: Keys.BeforeItem behind opt-in interceptClearShortcut so Panel notes keep word-delete
  assert.ok(
    notesArea.includes("property bool interceptClearShortcut: false") &&
      notesArea.includes("signal clearShortcutPressed()"),
    "TaskNotesArea.qml must declare opt-in interceptClearShortcut (default false) and clearShortcutPressed() signal"
  );
  const taIdx = notesArea.indexOf("id: textArea");
  assert.ok(taIdx !== -1, "TaskNotesArea.qml must define inner TextArea id: textArea");
  const taBlock = notesArea.slice(taIdx);
  assert.ok(
    notesArea.includes("function handleTextAreaKeyPress(event)") &&
      notesArea.includes("root.interceptClearShortcut") &&
      notesArea.includes("Qt.Key_Backspace") &&
      notesArea.includes("Qt.Key_Delete") &&
      notesArea.includes("Qt.ControlModifier") &&
      notesArea.includes("root.clearShortcutPressed()") &&
      taBlock.includes("Keys.priority: Keys.BeforeItem") &&
      taBlock.includes("root.handleTextAreaKeyPress(event)"),
    "TaskNotesArea.qml must handle Ctrl+Backspace/Ctrl+Delete directly inside textArea with Keys.BeforeItem"
  );

  // 2. QuickAdd must define shared clear-draft shortcut logic & guards (edit mode, sub-modals, full draft state)
  assert.ok(
    quickAdd.includes("readonly property bool hasSubModalOpen:") &&
      quickAdd.includes("readonly property bool canClearDraft:") &&
      quickAdd.includes("function isClearDraftShortcut(event)") &&
      quickAdd.includes("function handleClearDraftShortcut(event)") &&
      quickAdd.includes("function handleTitleKeyPress(event)") &&
      quickAdd.includes("function handleCardKeyPress(event)"),
    "QuickAdd.qml must define hasSubModalOpen, canClearDraft, isClearDraftShortcut, handleClearDraftShortcut, handleTitleKeyPress, and handleCardKeyPress"
  );
  assert.ok(
    quickAdd.includes("if (root.isEditMode || root.hasSubModalOpen) return false"),
    "QuickAdd handleClearDraftShortcut must guard against Edit Mode and open sub-modals/search boxes"
  );

  // 3. QuickAdd must wire handleClearDraftShortcut in handleCardKeyPress BEFORE Escape and section Delete handlers
  const cardFnStart = quickAdd.indexOf("function handleCardKeyPress(event)");
  const cardEscIdx = quickAdd.indexOf("if (event.key === Qt.Key_Escape)", cardFnStart);
  const cardClearIdx = quickAdd.indexOf("if (root.handleClearDraftShortcut(event))", cardFnStart);
  const cardItemStart = quickAdd.indexOf("id: card");
  const cardItemEnd = quickAdd.indexOf("MouseArea {", cardItemStart);
  const cardItemBlock = quickAdd.slice(cardItemStart, cardItemEnd);
  assert.ok(
    cardFnStart !== -1 && cardClearIdx !== -1 && cardClearIdx < cardEscIdx &&
      cardItemBlock.includes("root.handleCardKeyPress(event)"),
    "QuickAdd card.Keys.onPressed must delegate to handleCardKeyPress which checks handleClearDraftShortcut before Escape and section Delete handlers"
  );

  // 4. QuickAdd taskInput must intercept Ctrl+Backspace/Ctrl+Delete with Keys.BeforeItem
  const taskInputIdx = quickAdd.indexOf("id: taskInput");
  const taskInputEnd = quickAdd.indexOf("onActiveFocusChanged:", taskInputIdx);
  const taskInputBlock = quickAdd.slice(taskInputIdx, taskInputEnd);
  assert.ok(
    taskInputBlock.includes("Keys.priority: Keys.BeforeItem") &&
      taskInputBlock.includes("root.handleTitleKeyPress(event)"),
    "QuickAdd taskInput must use Keys.BeforeItem and delegate Ctrl+Backspace/Ctrl+Delete to handleTitleKeyPress"
  );

  // 5. QuickAdd descNotesArea must use opt-in interceptClearShortcut/onClearShortcutPressed (no dead outer Keys.onPressed)
  const notesIdx = quickAdd.indexOf("id: descNotesArea");
  const notesEnd = quickAdd.indexOf("id: quickAddDueDateRow", notesIdx);
  const notesBlock = quickAdd.slice(notesIdx, notesEnd);
  assert.ok(
    notesBlock.includes("interceptClearShortcut: !root.isEditMode && !root.hasSubModalOpen") &&
      notesBlock.includes("onClearShortcutPressed:"),
    "QuickAdd descNotesArea must wire interceptClearShortcut and onClearShortcutPressed"
  );
  assert.ok(
    !notesBlock.includes("Keys.onPressed:"),
    "QuickAdd descNotesArea must not attach a dead outer Keys.onPressed handler on the ScrollView wrapper"
  );

  // 6. Draft banner must stay hidden in Edit Mode and clearDraft() must reset tags, indices, and notes focus
  assert.ok(
    quickAdd.includes("visible: !root.isEditMode && root.hasDraft"),
    "QuickAdd Draft restored banner must be hidden during Edit Mode"
  );
  const clearStart = quickAdd.indexOf("function clearDraft()");
  const clearEnd = quickAdd.indexOf("function open(payloadJson)", clearStart);
  const clearBlock = quickAdd.slice(clearStart, clearEnd);
  assert.ok(
    clearBlock.includes("editTags = []") &&
      clearBlock.includes("tagChipIndex = -1") &&
      clearBlock.includes("showTagSearchBox = false") &&
      clearBlock.includes("descNotesArea.releaseFocus()"),
    "QuickAdd clearDraft() must reset editTags, tagChipIndex, showTagSearchBox, and release notes focus before hiding"
  );

  // 7. DESIGN.md must stay synced with Ctrl+Backspace / Ctrl+Delete draft discard behavior
  assert.ok(
    design.includes("Ctrl + Backspace` / `Ctrl + Delete") &&
      design.includes("TaskNotesArea.interceptClearShortcut"),
    "DESIGN.md must document Ctrl+Backspace/Ctrl+Delete draft discard across title, notes, and normal mode"
  );
});

test("Uniform Panel Sizing, Zero-Double-Padding Modals & Git/Archive Hardening Contracts", () => {
  const panelQml = fs.readFileSync(path.join(repoDir, "Panel.qml"), "utf8");
  const panelContent = fs.readFileSync(path.join(repoDir, "PanelContent.qml"), "utf8");
  const barWidget = fs.readFileSync(path.join(repoDir, "BarWidget.qml"), "utf8");
  const gitModal = fs.readFileSync(path.join(repoDir, "ui", "GitModal.qml"), "utf8");
  const archiveModal = fs.readFileSync(path.join(repoDir, "ui", "ArchiveModal.qml"), "utf8");
  const helpModal = fs.readFileSync(path.join(repoDir, "ui", "HelpModal.qml"), "utf8");
  const design = fs.readFileSync(path.join(repoDir, "DESIGN.md"), "utf8");

  // 1. Uniform, screen-clamped panel dimensions independent of task count or modal state
  assert.ok(
    panelQml.includes("contentWidth: panel.fittedContentWidth(Style.space(480))") &&
      panelQml.includes("contentHeight: panel.fittedContentHeight(Style.space(648))") &&
      !panelQml.includes("Math.max(panelContent.implicitHeight"),
    "Panel.qml must use uniform screen-clamped dimensions (~480x680 outer) without resizing on task count or modal toggles"
  );

  // 2. PanelContent pins top/bottom chrome around taskViewport, hides content for ArchiveModal, and removes modal double-padding
  assert.ok(
    panelContent.includes("id: topSection") &&
      panelContent.includes("id: taskViewport") &&
      panelContent.includes("id: bottomSection") &&
      panelContent.includes("opacity: (root.showKeyHelp || root.showGitModal || root.showArchiveModal) ? 0 : 1"),
    "PanelContent must anchor topSection/bottomSection around flexible taskViewport and hide content behind ArchiveModal"
  );
  for (const modalId of ["id: helpModal", "id: gitModal", "id: archiveModal"]) {
    const start = panelContent.indexOf(modalId);
    const slice = panelContent.slice(start, start + 220);
    assert.ok(
      slice.includes("contentMargin: 0"),
      `PanelContent must pass contentMargin: 0 to ${modalId} to prevent double padding inside KeyboardPanel`
    );
  }
  assert.ok(
    gitModal.includes("property real contentMargin: Style.space(12)") &&
      archiveModal.includes("property real contentMargin: Style.space(12)") &&
      helpModal.includes("property real contentMargin: Style.space(12)"),
    "GitModal, ArchiveModal, and HelpModal must declare configurable contentMargin defaulting to Style.space(12) for standalone use"
  );

  // 3. BarWidget race-free snapshot inspection & Process-backed rollback
  assert.ok(
    barWidget.includes("property bool isInspectingSnapshot: false") &&
      barWidget.includes("property string _activeInspectHash:") &&
      barWidget.includes("property string _pendingInspectHash:") &&
      barWidget.includes("id: rollbackProc") &&
      barWidget.includes('git cat-file -e "$2:todos-archive.json"'),
    "BarWidget must queue rapid inspectSnapshot calls without mixing commits and execute rollback via tracked Process handling optional todos-archive.json"
  );

  // 4. GitModal anchored layout, non-overflowing preview header, loading/empty state, archived-vs-deleted styling, search/pagination/remote guards
  assert.ok(
    gitModal.includes("id: tab0BottomSection") &&
      gitModal.includes("anchors.bottom: tab0BottomSection.top") &&
      gitModal.includes("id: diffPillsFlow") &&
      gitModal.includes("summary.reopened > 0") &&
      gitModal.includes("readonly property bool isArchivedRemoval: status === \"removed\" && isArchivedInStore") &&
      gitModal.includes("visible: !root.isInspecting && root.previewTasks.length > 0") &&
      gitModal.includes("Loading snapshot diff…") &&
      gitModal.includes("snapshotList.contentHeight > snapshotList.height ? Style.space(10) : 0") &&
      gitModal.includes("if (atYEnd && !root.searchActive && count > 0") &&
      gitModal.includes('if (res === "invalid_url")') &&
      gitModal.includes('if (setupRes === "invalid_repo_name")') &&
      gitModal.includes("function _initForOpen()"),
    "GitModal must enforce anchored non-clipping layout, wrapping diff pills, archived-vs-deleted distinction, loading/empty preview states, scrollbar clearance, search pagination guard, remote return validation, and binding-safe open"
  );

  // 5. ArchiveModal anchored layout, scrollbar clearance, two-stage search Esc + Down/Tab, and binding-safe open
  assert.ok(
    archiveModal.includes("id: archiveListContainer") &&
      archiveModal.includes("id: archiveBottomSection") &&
      archiveModal.includes("archiveList.contentHeight > archiveList.height ? Style.space(10) : 0") &&
      archiveModal.includes("deletedList.contentHeight > deletedList.height ? Style.space(10) : 0") &&
      archiveModal.includes("if (searchField.text.length > 0)") &&
      archiveModal.includes("Keys.onDownPressed:") &&
      archiveModal.includes("Keys.onTabPressed:") &&
      archiveModal.includes("function _initForOpen()"),
    "ArchiveModal must enforce anchored layout, scrollbar clearance, two-stage search Escape with Down/Tab list jump, and binding-safe open"
  );

  // 6. DESIGN.md sync
  assert.ok(
    design.includes("Style.space(480)") &&
      design.includes("Style.space(648)") &&
      design.includes("contentMargin: 0") &&
      design.includes("BarWidget.rollbackProc"),
    "DESIGN.md must document uniform panel sizing, zero modal double-padding, and GitModal/ArchiveModal hardening"
  );
});

test("Title Marquee & Mouse/Keyboard Reveal: MarqueeText component, panel/modal wiring, and DESIGN.md sync", () => {
  const marqueePath = path.join(repoDir, "ui", "MarqueeText.qml");
  assert.ok(fs.existsSync(marqueePath), "ui/MarqueeText.qml must exist");

  const marquee = fs.readFileSync(marqueePath, "utf8");
  const panelContent = fs.readFileSync(path.join(repoDir, "PanelContent.qml"), "utf8");
  const archiveModal = fs.readFileSync(path.join(repoDir, "ui", "ArchiveModal.qml"), "utf8");
  const gitModal = fs.readFileSync(path.join(repoDir, "ui", "GitModal.qml"), "utf8");
  const contextMenu = fs.readFileSync(path.join(repoDir, "ui", "ContextActionMenu.qml"), "utf8");
  const design = fs.readFileSync(path.join(repoDir, "DESIGN.md"), "utf8");

  // 1. MarqueeText safety, motion choreography, edge fades, reduceMotion, RTL, and lazy tooltip
  assert.ok(
    marquee.includes("property int textFormat: Text.PlainText") &&
      marquee.includes("textFormat: root.textFormat"),
    "MarqueeText must default to Text.PlainText for untrusted task titles"
  );
  assert.ok(
    marquee.includes("!Style.reduceMotion") &&
      marquee.includes("Style.duration(root._panDurationMs)") &&
      marquee.includes("Style.duration(root._returnDurationMs)") &&
      marquee.includes("Style.duration(root.resetDurationMs)") &&
      marquee.includes("easing.type: Easing.Linear") &&
      marquee.includes("easing.type: Easing.OutCubic"),
    "MarqueeText must honor Style.reduceMotion and Style.duration with Linear pan and OutCubic return/reset"
  );
  assert.ok(
    marquee.includes("LayoutMirroring.enabled") &&
      marquee.includes("id: leftFade") &&
      marquee.includes("id: rightFade") &&
      marquee.includes("property color fadeColor:") &&
      marquee.includes("onTextChanged:") &&
      marquee.includes("root._resetImmediate()"),
    "MarqueeText must support RTL mirroring, opaque fadeColor edge fades, and immediate reset on pooled text changes"
  );
  assert.ok(
    marquee.includes("id: tooltipLoader") &&
      marquee.includes("active: root._wantsTooltip") &&
      marquee.includes("PanelToolTip {"),
    "MarqueeText must lazy-load its optional PanelToolTip on hover"
  );

  // 2. PanelContent uses Ui.MarqueeText for task titles with keyboardNavActive and opaque focusedRowColor
  assert.ok(
    panelContent.includes("property bool keyboardNavActive: false") &&
      panelContent.includes("readonly property color focusedRowColor:") &&
      panelContent.includes("Ui.MarqueeText {") &&
      panelContent.includes("fadeColor: root.focusedRowColor") &&
      panelContent.includes("&& root.keyboardNavActive") &&
      panelContent.includes("&& !(titleHover.hovered || titleClickArea.containsMouse)"),
    "PanelContent must render titleLabel via Ui.MarqueeText gated on keyboardNavActive and non-hover mouse state"
  );

  // 3. ArchiveModal (Completed + Deleted) and GitModal (Snapshots + Preview) wire MarqueeText with keyboard marquee + mouse tooltip
  assert.ok(
    (archiveModal.match(/\bMarqueeText\s*\{/g) || []).length === 2 &&
      archiveModal.includes("property bool keyboardNavActive: false") &&
      archiveModal.includes("readonly property color selectedRowColor:") &&
      archiveModal.includes("tooltipEnabled: true"),
    "ArchiveModal must use MarqueeText on both Completed and Deleted tabs with keyboardNavActive and hover tooltips"
  );
  assert.ok(
    (gitModal.match(/\bMarqueeText\s*\{/g) || []).length === 2 &&
      gitModal.includes("property bool keyboardNavActive: false") &&
      gitModal.includes("readonly property color selectedRowColor:") &&
      gitModal.includes("readonly property color previewSelectedRowColor:") &&
      gitModal.includes("tooltipEnabled: true"),
    "GitModal must use MarqueeText on both snapshot commit titles and preview task rows with keyboardNavActive and hover tooltips"
  );
  assert.ok(
    contextMenu.includes("MarqueeText {") &&
      contextMenu.includes("marqueeActive: false") &&
      contextMenu.includes("tooltipEnabled: true"),
    "ContextActionMenu header must use MarqueeText for mouse hover tooltip without unsolicited header motion"
  );

  // 4. DESIGN.md documentation sync
  assert.ok(
    design.includes("ui/MarqueeText.qml") &&
      design.includes("keyboardNavActive") &&
      design.includes("focusedRowColor"),
    "DESIGN.md must document ui/MarqueeText.qml, keyboard-focus marquee, and mouse-hover tooltip separation"
  );
});

test("Empty Tab Companion: EmptyStateBuddy contracts, lazy Loader gating, reduced motion, and DESIGN.md sync", () => {
  const buddyPath = path.join(repoDir, "ui", "EmptyStateBuddy.qml");
  assert.ok(fs.existsSync(buddyPath), "ui/EmptyStateBuddy.qml must exist");

  const buddySize = fs.statSync(buddyPath).size;
  assert.ok(
    buddySize < 24 * 1024,
    `ui/EmptyStateBuddy.qml should stay lightweight (<24 KB, got ${buddySize} bytes)`
  );

  const buddy = fs.readFileSync(buddyPath, "utf8");
  const buddyStripped = buddy.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  const panelQml = fs.readFileSync(path.join(repoDir, "Panel.qml"), "utf8");
  const panelContent = fs.readFileSync(path.join(repoDir, "PanelContent.qml"), "utf8");
  const design = fs.readFileSync(path.join(repoDir, "DESIGN.md"), "utf8");

  // 1. Pure QtQuick implementation: zero Canvas/shaders/raster animation assets
  for (const forbidden of ["Canvas", "ShaderEffect", "MultiEffect", "AnimatedImage", "Image {"]) {
    assert.ok(
      !buddyStripped.includes(forbidden),
      `ui/EmptyStateBuddy.qml must stay pure QtQuick without '${forbidden}'`
    );
  }

  // 2. Safety, theme tokens, Nerd Font bulb glyphs, motion compliance, RTL, non-interactive
  assert.ok(
    buddy.includes("textFormat: Text.PlainText") &&
      buddy.includes("\\u{F06E8}") &&
      buddy.includes("\\u{F0336}") &&
      buddy.includes("tightBoundingRect") &&
      buddy.includes("property bool reducedMotion: Style.reduceMotion") &&
      buddy.includes("Style.duration(") &&
      buddy.includes("LayoutMirroring.enabled") &&
      buddy.includes("enabled: false") &&
      buddy.includes("focus: false") &&
      buddy.includes("property bool userTyping: false") &&
      !/\bscale:\s*0(?:\.0+)?(?![.\d])/.test(buddyStripped),
    "EmptyStateBuddy must use PlainText Nerd Font bulbs with optical centering, Style.reduceMotion, Style.duration, RTL mirroring, userTyping reaction, non-interactive flags, and never scale from 0"
  );

  // 3. Panel.qml passes panelOpen: root.opened so closed panels unload the companion
  assert.ok(
    panelQml.includes("panelOpen: root.opened"),
    "Panel.qml must bind panelOpen: root.opened on PanelContent so closed panels unload EmptyStateBuddy"
  );

  // 4. PanelContent.qml lazy-loads via Loader gated on empty non-search open non-modal state
  assert.ok(
    panelContent.includes("property bool panelOpen: true") &&
      panelContent.includes("readonly property bool isEmptyTabState:") &&
      panelContent.includes("readonly property bool showEmptyBuddy:") &&
      panelContent.includes("id: emptyBuddyLoader") &&
      panelContent.includes("active: root.showEmptyBuddy") &&
      panelContent.includes("Ui.EmptyStateBuddy {") &&
      panelContent.includes("userTyping: newTodoField.text.trim().length > 0") &&
      panelContent.includes("bulbColor: root.warningColor") &&
      panelContent.includes("LayoutMirroring.enabled"),
    "PanelContent must lazy-load Ui.EmptyStateBuddy via emptyBuddyLoader gated on showEmptyBuddy and wired to newTodoField typing"
  );

  // 5. DESIGN.md documentation sync
  assert.ok(
    design.includes("ui/EmptyStateBuddy.qml") &&
      design.includes("emptyBuddyLoader") &&
      design.includes("userTyping"),
    "DESIGN.md must document ui/EmptyStateBuddy.qml, lazy emptyBuddyLoader unloading, and userTyping reaction"
  );
});

test("External-Write Auto-Snapshots & Dirty-Tree Sync/Rollback Contract", () => {
  const gitSync = fs.readFileSync(path.join(repoDir, "GitSync.js"), "utf8");
  const barWidget = fs.readFileSync(path.join(repoDir, "BarWidget.qml"), "utf8");
  const gitModal = fs.readFileSync(path.join(repoDir, "ui", "GitModal.qml"), "utf8");
  const design = fs.readFileSync(path.join(repoDir, "DESIGN.md"), "utf8");

  assert.ok(
    gitSync.includes("function describeStoreChange(prevStore, nextStore)") &&
      gitSync.includes("describeStoreChange,"),
    "GitSync.js must implement and export describeStoreChange for privacy-safe external-write commit subjects"
  );

  assert.ok(
    barWidget.includes("function primaryWidget()") &&
      barWidget.includes("function isPrimaryWidget()") &&
      barWidget.includes("function flushPendingCommit(") &&
      barWidget.includes("function maybeFlushStartupSnapshot()") &&
      barWidget.includes("function _recordSelfTodoWrite(") &&
      barWidget.includes("GitSync.describeStoreChange(prevStore, root.store)"),
    "BarWidget.qml must detect external todos.json writes via GitSync.describeStoreChange on the primary widget, flush dirty startup snapshots, and expose flushPendingCommit"
  );

  assert.ok(
    barWidget.includes("COMMIT_OUT=$(printf \\'%s\\\\n\\' \"$3\" | git commit -F - 2>&1)") &&
      barWidget.includes("exit 5;") &&
      barWidget.includes("if (code === 5)") &&
      barWidget.includes('GitSync.buildCommitMessage(root.deviceName, "Snapshot before rollback", root.pendingCount)'),
    "BarWidget.syncProcess and rollbackProc must commit dirty working-tree changes via stdin before syncing or rolling back and diagnose commit failures (exit 5)"
  );

  assert.ok(
    gitModal.includes('typeof root.barWidget.flushPendingCommit === "function"') &&
      gitModal.includes("root.barWidget.flushPendingCommit()"),
    "GitModal._initForOpen must flush pending commits before displaying snapshots"
  );

  assert.ok(
    design.includes("GitSync.describeStoreChange") &&
      design.includes("flushPendingCommit") &&
      design.includes("maybeFlushStartupSnapshot") &&
      design.includes("Snapshot before rollback"),
    "DESIGN.md must stay synced with external-write auto-snapshot, startup/modal flush, dirty-tree sync, and pre-rollback safety snapshot contracts"
  );
});

test("CI Container & Mirror Parity Contract: pinned Arch image matches archive mirror date with full -Syu sync", () => {
  const ciYml = fs.readFileSync(path.join(repoDir, ".github", "workflows", "ci.yml"), "utf8");
  const ciLocal = fs.readFileSync(path.join(repoDir, "tools", "ci-local.sh"), "utf8");
  const omarchyRef = fs.readFileSync(path.join(repoDir, "tools", "omarchy-ref"), "utf8").trim();

  assert.match(omarchyRef, /^[0-9a-f]{40}$/, "tools/omarchy-ref must contain a 40-char commit SHA");
  assert.ok(
    ciYml.includes("tools/omarchy-ref") && ciLocal.includes("tools/omarchy-ref"),
    "Both .github/workflows/ci.yml and tools/ci-local.sh must load the shared Omarchy pin from tools/omarchy-ref"
  );

  // Never mix an unpinned archlinux:latest base image with an Arch Archive snapshot or partial pacman -Sy upgrades
  assert.ok(!/archlinux:latest\b/.test(ciYml), ".github/workflows/ci.yml must pin an immutable archlinux:base-YYYYMMDD.* tag instead of :latest");
  assert.ok(!/archlinux:latest\b/.test(ciLocal), "tools/ci-local.sh must pin an immutable archlinux:base-YYYYMMDD.* tag instead of :latest");
  assert.ok(!/\bpacman\s+-Sy\s/.test(ciYml), ".github/workflows/ci.yml must use pacman -Syu (not partial-upgrade pacman -Sy)");
  assert.ok(!/\bpacman\s+-Sy\s/.test(ciLocal), "tools/ci-local.sh must use pacman -Syu (not partial-upgrade pacman -Sy)");
  assert.ok(/\bpacman\s+-Syu\b/.test(ciYml) && /\bpacman\s+-Syu\b/.test(ciLocal), "Both CI and ci-local.sh must run pacman -Syu");

  const imgRe = /archlinux:base-(\d{8})\.\d+\.\d+/;
  const ciImg = ciYml.match(imgRe);
  const localImg = ciLocal.match(imgRe);
  assert.ok(ciImg, ".github/workflows/ci.yml must specify an immutable archlinux:base-YYYYMMDD.* container image");
  assert.ok(localImg, "tools/ci-local.sh must specify an immutable archlinux:base-YYYYMMDD.* container image");
  assert.equal(ciImg[0], localImg[0], "CI and tools/ci-local.sh must pin the exact same Arch container image tag");

  const mirrorRe = /archive\.archlinux\.org\/repos\/(\d{4})\/(\d{2})\/(\d{2})\//;
  const ciMirror = ciYml.match(mirrorRe);
  const localMirror = ciLocal.match(mirrorRe);
  assert.ok(ciMirror, ".github/workflows/ci.yml must pin a matching archive.archlinux.org snapshot date");
  assert.ok(localMirror, "tools/ci-local.sh must pin a matching archive.archlinux.org snapshot date");
  const ciMirrorDate = `${ciMirror[1]}${ciMirror[2]}${ciMirror[3]}`;
  const localMirrorDate = `${localMirror[1]}${localMirror[2]}${localMirror[3]}`;
  assert.equal(ciMirrorDate, localMirrorDate, "CI and tools/ci-local.sh must pin the exact same Arch Archive mirror date");
  assert.equal(
    ciImg[1],
    ciMirrorDate,
    `Pinned Arch container image date (${ciImg[1]}) must match pinned Arch Archive mirror date (${ciMirrorDate}) to prevent shared-library ABI drift`
  );
});







