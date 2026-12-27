import QtQuick
import QtQuick.Controls
import Quickshell
import Quickshell.Io
import qs.Commons
import qs.Ui
import "TodoStore.js" as TodoStore
import "PanelLogic.js" as Logic
import "./ui" as Ui

Item {
  id: root

  property var bar: null
  property var barWidget: null
  property bool panelOpen: true
  property var store: (barWidget && barWidget.store) ? barWidget.store : TodoStore.defaultStore()

  onBarWidgetChanged: {
    if (barWidget && barWidget.store) {
      var changed = (root.store !== barWidget.store)
      root.store = barWidget.store
      if (TodoStore.hasNewRelease(root.store)) {
        root.dismissedReleaseBanner = false
      }
      if (!changed) {
        root.syncVisibleProfiles()
        root.syncFilteredTodos()
      }
    }
  }

  Connections {
    target: root.barWidget
    function onStoreChanged() {
      if (root.barWidget && root.barWidget.store) {
        var changed = (root.store !== root.barWidget.store)
        root.store = root.barWidget.store
        if (TodoStore.hasNewRelease(root.store)) {
          root.dismissedReleaseBanner = false
        }
        if (!changed) {
          root.syncVisibleProfiles()
          root.syncFilteredTodos()
        }
      }
    }
  }
  readonly property var todos: store ? (store.todos || []) : []
  readonly property int pendingCount: TodoStore.getPendingCount(store, "all")
  readonly property var profiles: store ? (store.profiles || ["personal", "work"]) : ["personal", "work"]
  property var visibleProfiles: []
  readonly property var allSortedProfiles: TodoStore.getSortedProfiles(root.store, false, "")
  readonly property var profilePendingCounts: TodoStore.getPendingCountsByProfile(root.store)
  property alias gitModal: gitModal
  property alias archiveModal: archiveModal
  property alias taskMenu: taskMenu
  property alias emptyBuddyLoader: emptyBuddyLoader
  property alias newTodoField: newTodoField

  readonly property bool isEmptyTabState: root.filteredTodos.length === 0
    && !(root.searchActive && root.searchQuery.trim().length > 0)
  readonly property bool showEmptyBuddy: root.isEmptyTabState
    && root.panelOpen
    && !root.showKeyHelp
    && !root.showGitModal
    && !root.showArchiveModal
    && !root.showDatePickerModal
    && !root.showReminderPickerModal

  readonly property color barForeground: root.bar ? root.bar.foreground : Color.foreground
  readonly property color secondaryText: TodoStore.getReadableSecondary(root.cardBackground, Color.muted, root.barForeground)
  // Late-task severity, read by the header ArdoiseIcon (which owns the theme
  // lookup) and handed down to every task row so panel rows, brand mark and
  // bar all render the same amber. The literal fallback covers the window
  // before the header exists, and keeps the value a real QColor so it can be
  // assigned to a typed `color` property without a coercion warning.
  readonly property color warningColor: brandIcon ? brandIcon.warningColor : "#df8e1d"
  readonly property color cardBackground: Color.popups.background
  // Opaque composite of selectedBackground tint over the solid card base, used as
  // fadeColor for pill rows inside expanded task drawers so the gradient has real contrast.
  readonly property color expandedCardColor: Qt.rgba(
    Color.popups.background.r * (1 - Color.menu.selectedBackground.a) + Color.menu.selectedBackground.r * Color.menu.selectedBackground.a,
    Color.popups.background.g * (1 - Color.menu.selectedBackground.a) + Color.menu.selectedBackground.g * Color.menu.selectedBackground.a,
    Color.popups.background.b * (1 - Color.menu.selectedBackground.a) + Color.menu.selectedBackground.b * Color.menu.selectedBackground.a,
    1.0
  )
  // Opaque composite of focused-row accent tint (12%) over the card base for
  // title marquee edge fades during keyboard navigation.
  readonly property color focusedRowColor: Qt.rgba(
    Color.popups.background.r * 0.88 + Color.accent.r * 0.12,
    Color.popups.background.g * 0.88 + Color.accent.g * 0.12,
    Color.popups.background.b * 0.88 + Color.accent.b * 0.12,
    1.0
  )

  property string currentFilter: "all"
  property var expandedTaskId: -1
  property bool expandedViaKeyboard: false
  property bool mouseMovementDetected: false
  property bool keyboardNavActive: false
  property bool addingProfile: false
  property string shortcutState: "active"
  property string detectedShortcut: root.detectedPanelShortcut
  property string detectedPanelShortcut: "SUPER + SHIFT + ALT + T"
  property string detectedQuickAddShortcut: "SUPER + ALT + T"
  property bool panelShortcutRegistered: false
  property bool quickAddShortcutRegistered: false
  property bool shortcutRegistered: false
  property string moduleName: "tablerase.ardoise"
  property var descArea: null

  readonly property string dataDirPath: (barWidget && barWidget.dataDirPath) ? barWidget.dataDirPath : (function() {
    var custom = Quickshell.env("ARDOISE_DATA_DIR")
    if (custom && custom.length > 0) return custom
    var home = Quickshell.env("HOME")
    if (home && home.length > 0) return home + "/.config/omarchy/tablerase.ardoise"
    return ""
  })()
  readonly property string bindingsFilePath: dataDirPath ? (dataDirPath + "/bindings.lua") : ""
  readonly property string defaultBindingsTemplatePath: Qt.resolvedUrl("tools/default-bindings.lua").toString().replace(/^file:\/\//, "")
  property var userBindings: ({})
  readonly property var activeBindings: Logic.resolveBindings(root.userBindings)

  onBindingsFilePathChanged: {
    if (root.bindingsFilePath && loadBindingsProc) {
      loadBindingsProc.running = true
    }
  }

  Process {
    id: loadBindingsProc
    command: [
      "bash",
      "-c",
      "SCRIPT=\"$1\"; FILE=\"$2\"; TEMPLATE=\"$3\"; if [ ! -f \"$FILE\" ] && [ -f \"$TEMPLATE\" ]; then mkdir -p \"$(dirname \"$FILE\")\" 2>/dev/null; cp \"$TEMPLATE\" \"$FILE\" 2>/dev/null || true; fi; if command -v lua >/dev/null 2>&1 && [ -f \"$FILE\" ]; then lua \"$SCRIPT\" \"$FILE\" 2>/dev/null || echo '{}'; else echo '{}'; fi",
      "--",
      Qt.resolvedUrl("tools/load-bindings.lua").toString().replace(/^file:\/\//, ""),
      root.bindingsFilePath,
      root.defaultBindingsTemplatePath
    ]
    stdout: StdioCollector {
      waitForEnd: true
      onStreamFinished: {
        try {
          var parsed = JSON.parse(text)
          if (parsed && typeof parsed === "object") {
            root.userBindings = parsed
          } else {
            root.userBindings = ({})
          }
        } catch (e) {
          root.userBindings = ({})
        }
      }
    }
  }

  FileView {
    id: bindingsFileView
    path: root.bindingsFilePath
    watchChanges: true
    printErrors: false
    onLoaded: {
      loadBindingsProc.running = true
    }
    onFileChanged: {
      reload()
      loadBindingsProc.running = true
    }
  }

  property string focusSection: "tasks"
  property int cursorIndex: 0
  property bool cursorActive: false
  property int footerButtonIndex: 0
  property bool showKeyHelp: false
  property bool showGitModal: false
  property bool showArchiveModal: false
  property bool showDatePickerModal: false
  property var datePickerTask: null
  property bool showReminderPickerModal: false
  property var reminderPickerTask: null
  property bool showTaskMenu: false
  property int taskMenuIndex: 0
  property var taskMenuItems: []
  property real taskMenuAnchorX: 0
  property real taskMenuAnchorY: 0
  property string taskMenuTitle: ""
  property string taskMenuMeta: ""
  property string keyHelpSearch: ""
  property string searchQuery: ""
  property bool searchActive: false
  property bool hasNewRelease: TodoStore.hasNewRelease(root.store)
  property bool dismissedReleaseBanner: false

  function acknowledgeRelease() {
    if (root.hasNewRelease) {
      if (root.barWidget && typeof root.barWidget.markReleaseSeen === "function") {
        root.barWidget.markReleaseSeen()
      } else {
        root.store = TodoStore.markReleaseSeen(root.store)
      }
    }
  }

  property string expandedSubSection: "header" // "header" | "notes" | "dueDate" | "reminders" | "profiles" | "codebase" | "tags"
  property int expandedDueDateIndex: 0
  property int expandedReminderIndex: 0
  property int expandedProfileIndex: 0
  property int expandedTagIndex: -1
  property var activeSearchTaskId: null
  property string activeSearchMode: "" // "profile" | "tag" | ""
  property var editingTaskId: -1

  function openTaskSearch(taskId, mode) {
    root.activeSearchTaskId = taskId
    root.activeSearchMode = mode
    root.ensureTaskVisible(root.cursorIndex, true)
  }

  function closeTaskSearch() {
    root.activeSearchTaskId = null
    root.activeSearchMode = ""
    root.returnFocusRequested()
  }

  function addTagToTask(taskId, tag) {
    if (!tag) return
    var cleanTag = TodoStore.cleanProfileName(tag)
    if (!cleanTag) return
    var task = TodoStore.getTaskById(root.store, taskId)
    if (!task) return
    var tags = []
    if (TodoStore.isList(task.tags)) {
      for (var ti = 0; ti < task.tags.length; ti++) tags.push(task.tags[ti])
    }
    if (tags.indexOf(cleanTag) === -1) {
      tags.push(cleanTag)
      root.updateTodo(taskId, { tags: tags })
    }
  }

  function removeTagFromTask(taskId, tag) {
    var task = TodoStore.getTaskById(root.store, taskId)
    if (!task) return
    var tags = []
    if (TodoStore.isList(task.tags)) {
      for (var ti = 0; ti < task.tags.length; ti++) {
        if (task.tags[ti] !== tag) tags.push(task.tags[ti])
      }
    }
    root.updateTodo(taskId, { tags: tags })
  }

  function activateSearch() {
    root.searchActive = true
    Qt.callLater(function() {
      if (typeof searchField !== "undefined" && searchField) {
        searchField.forceActiveFocus()
      }
    })
  }

  function closeSearch() {
    root.searchActive = false
    root.searchQuery = ""
    if (typeof searchField !== "undefined" && searchField) {
      searchField.text = ""
    }
    root.focusSection = "tasks"
    root.cursorActive = true
    root.releaseFocus()
  }

  function clearSearchText() {
    root.searchQuery = ""
    if (typeof searchField !== "undefined" && searchField) {
      searchField.text = ""
    }
  }

  onExpandedSubSectionChanged: {
    if (root.expandedSubSection === "dueDate") {
      root.refreshReminderPresets()
      Qt.callLater(function() {
        root.ensureDueDateVisible(root.expandedDueDateIndex)
      })
    } else if (root.expandedSubSection === "reminders") {
      root.refreshReminderPresets()
      Qt.callLater(function() {
        root.ensureReminderVisible(root.expandedReminderIndex)
      })
    } else if (root.expandedSubSection === "profiles") {
      Qt.callLater(function() {
        root.ensureReassignProfileVisible(root.expandedProfileIndex)
      })
    }
  }

  function cleanRepoName(repo) {
    return Logic.cleanRepoName(repo)
  }

  function openCodebase(task) {
    if (!task || !task.location || !task.location.localPath) return
    root.savePendingNotes()
    root.closeRequested()
    var cmd = Logic.buildCodebaseCommand(task.location.localPath, Quickshell.env("HOME"))
    if (root.bar && cmd) root.bar.run(cmd)
  }

  function getActiveDescArea() {
    if (root.descArea) return root.descArea
    if (root.cursorIndex >= 0 && typeof todoListRepeater !== "undefined" && todoListRepeater && root.cursorIndex < todoListRepeater.count) {
      var item = todoListRepeater.itemAt(root.cursorIndex)
      if (item && item.descAreaInstance) {
        root.descArea = item.descAreaInstance
        return item.descAreaInstance
      }
    }
    return null
  }

  function focusNotesEditor() {
    var area = root.getActiveDescArea()
    if (area) {
      root.descArea = area
      area.forceActiveFocus()
      return true
    }
    return false
  }

  function ensureDueDateVisible(idx) {
    if (root.cursorIndex >= 0 && typeof todoListRepeater !== "undefined" && todoListRepeater && root.cursorIndex < todoListRepeater.count) {
      var item = todoListRepeater.itemAt(root.cursorIndex)
      if (item && item.ensureDueDateVisible) {
        item.ensureDueDateVisible(idx)
      }
    }
  }

  onExpandedDueDateIndexChanged: {
    if (root.expandedSubSection === "dueDate") {
      root.ensureDueDateVisible(root.expandedDueDateIndex)
    }
  }

  function ensureReminderVisible(idx) {
    if (root.cursorIndex >= 0 && typeof todoListRepeater !== "undefined" && todoListRepeater && root.cursorIndex < todoListRepeater.count) {
      var item = todoListRepeater.itemAt(root.cursorIndex)
      if (item && item.ensureReminderVisible) {
        item.ensureReminderVisible(idx)
      }
    }
  }

  onExpandedReminderIndexChanged: {
    if (root.expandedSubSection === "reminders") {
      root.ensureReminderVisible(root.expandedReminderIndex)
    }
  }

  function ensureReassignProfileVisible(idx) {
    if (root.cursorIndex >= 0 && typeof todoListRepeater !== "undefined" && todoListRepeater && root.cursorIndex < todoListRepeater.count) {
      var item = todoListRepeater.itemAt(root.cursorIndex)
      if (item && item.ensureReassignProfileVisible) {
        item.ensureReassignProfileVisible(idx)
      }
    }
  }

  onExpandedProfileIndexChanged: {
    if (root.expandedSubSection === "profiles") {
      root.ensureReassignProfileVisible(root.expandedProfileIndex)
    }
  }

  function handleEscape() {
    var handled = Logic.handleEscape(root)
    if (handled) root.keyboardNavActive = true
    return handled
  }

  onVisibleChanged: {
    if (!visible) {
      cancelEditingTask()
      flushPendingCompletions()
      savePendingNotes()
      expandedTaskId = -1
      expandedViaKeyboard = false
      mouseMovementDetected = false
      keyboardNavActive = false
      cursorActive = false
      focusSection = "tasks"
      showKeyHelp = false
      showGitModal = false
      showArchiveModal = false
      closeTaskMenu()
      searchActive = false
      searchQuery = ""
      if (typeof searchField !== "undefined" && searchField) {
        searchField.text = ""
      }
      expandedSubSection = "header"
      expandedReminderIndex = 0
      expandedProfileIndex = 0
      expandedTagIndex = -1
      closeTaskSearch()
    } else {
      mouseMovementDetected = false
      keyboardNavActive = false
      expandedViaKeyboard = false
      if (root.bindingsFilePath && loadBindingsProc) {
        loadBindingsProc.running = true
      }
    }
  }

  onShowKeyHelpChanged: {
    if (showKeyHelp) {
      root.acknowledgeRelease()
      if (typeof helpModal !== "undefined" && helpModal) {
        helpModal.open()
      }
    } else {
      if (typeof helpModal !== "undefined" && helpModal) {
        helpModal.close()
      }
    }
  }

  onShowGitModalChanged: {
    if (showGitModal) {
      if (typeof gitModal !== "undefined" && gitModal) {
        gitModal.keyboardNavActive = root.keyboardNavActive
        gitModal.open()
      }
    } else {
      if (typeof gitModal !== "undefined" && gitModal) {
        gitModal.close()
      }
    }
  }

  onShowArchiveModalChanged: {
    if (showArchiveModal) {
      if (typeof archiveModal !== "undefined" && archiveModal) {
        archiveModal.keyboardNavActive = root.keyboardNavActive
        archiveModal.open()
      }
    } else {
      if (typeof archiveModal !== "undefined" && archiveModal) {
        archiveModal.close()
      }
    }
  }

  onExpandedTaskIdChanged: {
    expandedSubSection = "header"
    expandedReminderIndex = 0
    expandedProfileIndex = 0
    expandedTagIndex = -1
    closeTaskSearch()
    if (expandedTaskId !== -1) {
      root.refreshReminderPresets()
      Qt.callLater(function() {
        for (var i = 0; i < root.filteredTodos.length; i++) {
          if (root.filteredTodos[i].id === root.expandedTaskId) {
            root.ensureTaskVisible(i, true)
            break
          }
        }
      })
    }
  }

  onFilteredTodosChanged: {
    if (expandedTaskId !== -1 && filteredTodos) {
      for (var i = 0; i < filteredTodos.length; i++) {
        if (filteredTodos[i].id === expandedTaskId) {
          cursorIndex = i
          return
        }
      }
    }
    if (cursorIndex >= filteredTodos.length) {
      cursorIndex = Math.max(0, filteredTodos.length - 1)
    }
  }

  function ensureTaskVisible(taskIndex, alignTop) {
    if (!todoListFlickable || !todoListRepeater || taskIndex < 0 || taskIndex >= todoListRepeater.count) return
    var item = todoListRepeater.itemAt(taskIndex)
    if (!item) return
    var itemTop = item.y
    var itemBottom = item.y + item.height
    var viewTop = todoListFlickable.contentY
    var viewBottom = todoListFlickable.contentY + todoListFlickable.height
    var maxContentY = Math.max(0, todoListFlickable.contentHeight - todoListFlickable.height)

    if (alignTop) {
      var targetY = Math.max(0, itemTop - Style.space(2))
      todoListFlickable.contentY = Math.max(0, Math.min(maxContentY, targetY))
    } else {
      // An expanded drawer can be taller than the viewport. The generic
      // "scroll into view" rule aligns the bottom of a too-tall item, which
      // pushes its top - and the wrapped title - above the viewport where the
      // Flickable's clip cuts it off. Whenever the focused item does not fit,
      // keep its top in view instead; the drawer simply overflows the bottom.
      var itemFitsViewport = item.height + Style.space(8) <= todoListFlickable.height
      if (itemTop < viewTop) {
        todoListFlickable.contentY = Math.max(0, itemTop - Style.space(6))
      } else if (itemBottom > viewBottom) {
        var target = itemFitsViewport
          ? itemBottom - todoListFlickable.height + Style.space(6)
          : itemTop - Style.space(2)
        todoListFlickable.contentY = Math.max(0, Math.min(maxContentY, target))
      }
    }
  }

  function cycleProfileFilter(step) {
    var list = ["all"].concat(root.visibleProfiles)
    var currentIdx = list.indexOf(root.currentFilter)
    if (currentIdx === -1) currentIdx = 0
    var nextIdx = (currentIdx + step + list.length) % list.length
    root.currentFilter = list[nextIdx]
    root.cursorIndex = 0
    Qt.callLater(function() { root.ensureProfileVisible(root.currentFilter) })
  }

  function focusInputField() {
    Qt.callLater(function() {
      if (typeof newTodoField !== "undefined" && newTodoField) {
        newTodoField.forceActiveFocus()
      }
    })
  }

  function handleMove(dx, dy) {
    root.keyboardNavActive = true
    Logic.handleMove(root, dx, dy, TodoStore)
  }

  property bool _suppressActivateOnReturn: false

  function handleActivate() {
    if (root._suppressActivateOnReturn) return
    root.keyboardNavActive = true
    Logic.handleActivate(root, TodoStore)
  }

  function handleReturn() {
    root.keyboardNavActive = true
    if (root.showTaskMenu) {
      Logic.handleReturn(root, TodoStore)
      return
    }
    root._suppressActivateOnReturn = true
    Qt.callLater(function() { root._suppressActivateOnReturn = false })
    Logic.handleReturn(root, TodoStore)
  }

  function insertInputText(txt) {
    if (newTodoField && txt && txt.length === 1) {
      newTodoField.text += txt
      newTodoField.cursorPosition = newTodoField.text.length
    }
  }

  function handleDelete() {
    Logic.handleDelete(root, TodoStore)
  }

  property int holdDuration: 800

  function handleKeyRelease(key) {
    Logic.handleKeyRelease(root, key)
  }

  function startDeleteHold(taskId) {
    if (root.holdDuration <= 0) {
      root.removeTodo(taskId)
      return
    }
    if (root.focusSection === "tasks" && root.cursorIndex >= 0 && todoListRepeater) {
      var item = todoListRepeater.itemAt(root.cursorIndex)
      if (item && item.startDeleteCharge) {
        item.startDeleteCharge()
      }
    }
  }

  function stopDeleteHold() {
    if (root.cursorIndex >= 0 && todoListRepeater) {
      var item = todoListRepeater.itemAt(root.cursorIndex)
      if (item && item.stopDeleteCharge) {
        item.stopDeleteCharge()
      }
    }
  }

  function startClearHold() {
    if (root.completedCount <= 0) return
    if (root.holdDuration <= 0) {
      root.clearCompleted(root.currentFilter)
      return
    }
    if (clearBtn && clearBtn.startCharging) {
      clearBtn.startCharging()
    }
  }

  function stopClearHold() {
    if (clearBtn && clearBtn.stopCharging) {
      clearBtn.stopCharging()
    }
  }

  function handleTextKey(text) {
    root.keyboardNavActive = true
    Logic.handleTextKey(root, text, TodoStore)
  }

  function handleTab(direction) {
    root.keyboardNavActive = true
    return Logic.handleTab(root, direction, TodoStore)
  }

  function triggerFooterButton(idx) {
    if (idx === 0) {
      if (root.completedCount <= 0) return
      if (root.holdDuration <= 0) root.clearCompleted(root.currentFilter)
      else root.startClearHold()
    } else if (idx === 1) {
      root.openQuickAdd()
    }
  }

  readonly property var _emptyTask: ({
    id: "__ardoise_empty__",
    title: "",
    description: "",
    profile: "",
    repo: null,
    tags: [],
    location: null,
    done: false,
    createdAt: 0,
    updatedAt: 0,
    dueDate: null,
    reminders: [],
    reminder: null,
    notified: false
  })
  property var filteredTodos: []
  property int taskSlotCount: 0
  property int _filteredEpoch: 0
  property bool _inFilterSwitch: false
  property bool _suppressRowTransitions: false

  function syncVisibleProfiles() {
    var next = TodoStore.getSortedProfiles(root.store, true, root.currentFilter)
    if (root.visibleProfiles && root.visibleProfiles.length === next.length) {
      var same = true
      for (var i = 0; i < next.length; i++) {
        if (root.visibleProfiles[i] !== next[i]) {
          same = false
          break
        }
      }
      if (same) return
    }
    root.visibleProfiles = next
  }

  function checkExpandedSubSectionValidity(list) {
    if (root.expandedTaskId && root.expandedSubSection === "codebase") {
      var expTask = null
      if (TodoStore.isList(list)) {
        for (var k = 0; k < list.length; k++) {
          if (list[k].id === root.expandedTaskId) {
            expTask = list[k]
            break
          }
        }
      }
      if (!expTask || !expTask.location || !expTask.location.localPath) {
        root.expandedSubSection = "header"
      }
    }
  }

  function syncFilteredTodos(suppressTransitions) {
    var next = TodoStore.getFilteredTodos(root.store, root.currentFilter, "all", "all", root.searchQuery)
    var sameStructure = Boolean(root.filteredTodos && root.filteredTodos.length === next.length)
    if (sameStructure) {
      for (var i = 0; i < next.length; i++) {
        if (root.filteredTodos[i].id !== next[i].id || root.filteredTodos[i].done !== next[i].done) {
          sameStructure = false
          break
        }
      }
    }
    if (sameStructure) {
      // Structure and order unchanged: update properties in-place so Repeater does not rebuild delegates
      for (var j = 0; j < next.length; j++) {
        var cur = root.filteredTodos[j]
        var upd = next[j]
        cur.title = upd.title
        cur.description = upd.description
        cur.profile = upd.profile
        cur.repo = upd.repo
        cur.tags = upd.tags
        cur.location = upd.location
        cur.dueDate = upd.dueDate
        cur.reminders = upd.reminders
        cur.reminder = upd.reminder
        cur.notified = upd.notified
        cur.updatedAt = upd.updatedAt
        if (typeof todoListRepeater !== "undefined" && todoListRepeater && j < todoListRepeater.count) {
          var delegate = todoListRepeater.itemAt(j)
          if (delegate && typeof delegate.updateModelData === "function") {
            delegate.updateModelData(upd)
          }
        }
      }
      root.checkExpandedSubSectionValidity(next)
      return
    }

    var doSuppress = Boolean(suppressTransitions)
    if (doSuppress) {
      root._suppressRowTransitions = true
    }

    root._filteredEpoch++
    root.filteredTodos = next
    if (next.length > root.taskSlotCount) {
      root.taskSlotCount = next.length
    } else if (!doSuppress) {
      var totalStoreTodos = (root.store && TodoStore.isList(root.store.todos)) ? root.store.todos.length : 0
      var cap = Math.max(24, totalStoreTodos)
      if (root.taskSlotCount > cap) {
        root.taskSlotCount = Math.max(next.length, cap)
      }
    }
    if (doSuppress && root.expandedTaskId === -1 && typeof todoListFlickable !== "undefined" && todoListFlickable) {
      todoListFlickable.contentY = 0
    }
    root.checkExpandedSubSectionValidity(next)

    if (doSuppress) {
      Qt.callLater(function() {
        root._suppressRowTransitions = false
      })
    }
  }

  onSearchQueryChanged: syncFilteredTodos(true)
  onStoreChanged: {
    syncVisibleProfiles()
    if (!root._inFilterSwitch) {
      syncFilteredTodos(false)
    }
  }
  Component.onCompleted: {
    syncVisibleProfiles()
    syncFilteredTodos(true)
    if (root.bindingsFilePath && loadBindingsProc) {
      loadBindingsProc.running = true
    }
  }
  property var pendingCompletionIds: []
  property var slidingOutTaskIds: []
  property var justCompletedTaskIds: []
  property bool completedFoldOpen: true

  readonly property real clearProgress: (typeof clearBtn !== "undefined" && clearBtn) ? clearBtn.progress : 0.0
  readonly property color clearChargeColor: (typeof clearBtn !== "undefined" && clearBtn) ? clearBtn.chargeColor : Color.accent

  readonly property int filteredPendingCount: {
    var raw = TodoStore.getPendingCount(root.store, root.currentFilter)
    return Math.max(0, raw - root.pendingCompletionIds.length)
  }

  readonly property int completedCount: {
    var cnt = root.pendingCompletionIds.length
    if (root.filteredTodos) {
      for (var i = 0; i < root.filteredTodos.length; i++) {
        if (root.filteredTodos[i].done && root.pendingCompletionIds.indexOf(root.filteredTodos[i].id) === -1) {
          cnt++
        }
      }
    }
    return cnt
  }

  Timer {
    id: slideStartTimer
    interval: 350
    repeat: false
    onTriggered: {
      if (root.pendingCompletionIds && root.pendingCompletionIds.length > 0) {
        root.slidingOutTaskIds = root.pendingCompletionIds.slice()
      }
    }
  }

  Timer {
    id: completionGraceTimer
    interval: 600
    repeat: false
    onTriggered: root.flushPendingCompletions()
  }

  Timer {
    id: justCompletedClearTimer
    interval: 350
    repeat: false
    onTriggered: {
      root.justCompletedTaskIds = []
    }
  }

  property var reminderPresets: TodoStore.getReminderPresets()
  property var dueDatePresets: TodoStore.getDueDatePresets()

  function refreshReminderPresets() {
    reminderPresets = TodoStore.getReminderPresets()
    dueDatePresets = TodoStore.getDueDatePresets()
  }
  readonly property bool activeFocusBlocked: Boolean(
    (newTodoField && newTodoField.activeFocus) ||
    (typeof searchField !== "undefined" && searchField && searchField.activeFocus) ||
    (descArea && descArea.editorActiveFocus) ||
    addingProfile ||
    root.showKeyHelp ||
    root.showGitModal ||
    root.showArchiveModal ||
    root.showDatePickerModal ||
    root.showReminderPickerModal ||
    (root.editingTaskId !== undefined && root.editingTaskId !== null && root.editingTaskId !== -1) ||
    (root.activeSearchTaskId !== undefined && root.activeSearchTaskId !== null && root.activeSearchTaskId !== -1) ||
    (typeof helpModal !== "undefined" && helpModal && (helpModal.isOpen || helpModal.searchFieldActiveFocus)) ||
    (typeof gitModal !== "undefined" && gitModal && gitModal.isOpen) ||
    (typeof archiveModal !== "undefined" && archiveModal && archiveModal.isOpen) ||
    (typeof datePickerModal !== "undefined" && datePickerModal && datePickerModal.isOpen) ||
    (typeof reminderPickerModal !== "undefined" && reminderPickerModal && reminderPickerModal.isOpen)
  )

  readonly property var keybindingsList: Logic.getKeybindingsList(root.detectedPanelShortcut, root.detectedQuickAddShortcut, root.activeBindings)
  readonly property var filteredKeybindings: Logic.filterKeybindings(root.keybindingsList, root.keyHelpSearch)

  signal closeRequested()
  signal shortcutClicked()
  signal switchPanelRequested(int direction)
  signal returnFocusRequested()

  Keys.onPressed: function(event) {
    if ((event.modifiers & Qt.ControlModifier) && event.key === Qt.Key_F) {
      event.accepted = true
      root.activateSearch()
    }
  }

  function releaseFocus() {
    if (newTodoField) newTodoField.focus = false
    if (typeof searchField !== "undefined" && searchField) searchField.focus = false
    if (root.descArea) {
      if (typeof root.descArea.releaseFocus === "function") {
        root.descArea.releaseFocus()
      } else if (root.descArea.textArea) {
        root.descArea.textArea.focus = false
      }
      root.descArea.focus = false
    }
    root.returnFocusRequested()
    if (parent && typeof parent.forceActiveFocus === "function") {
      parent.forceActiveFocus()
    } else {
      root.forceActiveFocus()
    }
  }

  function savePendingNotes() {
    if (root.descArea && typeof root.descArea.save === "function") {
      root.descArea.save()
    }
  }

  function addTodo(title, description, profile, reminder) {
    savePendingNotes()
    if (barWidget) {
      barWidget.addTodo(title, description, profile, reminder)
      if (barWidget.store && root.store !== barWidget.store) root.store = barWidget.store
    } else {
      root.store = TodoStore.addTodo(root.store, title, description, profile, reminder)
    }
  }

  function applyToggleTodo(id) {
    savePendingNotes()
    if (root.expandedTaskId === id) {
      root.expandedTaskId = -1
    }
    if (barWidget) {
      barWidget.toggleTodo(id)
      if (barWidget.store && root.store !== barWidget.store) root.store = barWidget.store
    } else {
      root.store = TodoStore.toggleTodo(root.store, id)
    }
  }

  function flushPendingCompletions() {
    if (slideStartTimer.running) slideStartTimer.stop()
    if (completionGraceTimer.running) completionGraceTimer.stop()
    if (!root.pendingCompletionIds || root.pendingCompletionIds.length === 0) {
      root.slidingOutTaskIds = []
      return
    }
    var ids = root.pendingCompletionIds.slice()
    root.pendingCompletionIds = []
    root.slidingOutTaskIds = []
    root.justCompletedTaskIds = ids.slice()
    justCompletedClearTimer.restart()
    for (var i = 0; i < ids.length; i++) {
      root.applyToggleTodo(ids[i])
    }
  }

  function toggleTodo(id) {
    savePendingNotes()
    var isPending = root.pendingCompletionIds.indexOf(id) !== -1
    if (isPending) {
      var arr = root.pendingCompletionIds.slice()
      var idx = arr.indexOf(id)
      if (idx !== -1) arr.splice(idx, 1)
      root.pendingCompletionIds = arr
      var sArr = root.slidingOutTaskIds.slice()
      var sIdx = sArr.indexOf(id)
      if (sIdx !== -1) sArr.splice(sIdx, 1)
      root.slidingOutTaskIds = sArr
      if (root.pendingCompletionIds.length === 0) {
        slideStartTimer.stop()
        completionGraceTimer.stop()
      }
      return
    }

    var task = null
    for (var i = 0; i < root.filteredTodos.length; i++) {
      if (root.filteredTodos[i].id === id) {
        task = root.filteredTodos[i]
        break
      }
    }

    if (task && task.done) {
      root.applyToggleTodo(id)
    } else {
      var newArr = root.pendingCompletionIds.slice()
      newArr.push(id)
      root.pendingCompletionIds = newArr
      slideStartTimer.restart()
      completionGraceTimer.restart()
    }
  }

  function removeTodo(id) {
    savePendingNotes()
    if (barWidget) {
      barWidget.removeTodo(id)
      if (barWidget.store && root.store !== barWidget.store) root.store = barWidget.store
    } else {
      root.store = TodoStore.removeTodo(root.store, id)
    }
  }

  function updateTodo(id, fields) {
    if (barWidget) {
      barWidget.updateTodo(id, fields)
      if (barWidget.store && root.store !== barWidget.store) root.store = barWidget.store
    } else {
      root.store = TodoStore.updateTodo(root.store, id, fields)
    }
  }

  function saveStore(newStore, actionName) {
    if (barWidget && typeof barWidget.saveStore === "function") {
      barWidget.saveStore(newStore, actionName)
      if (barWidget.store && root.store !== barWidget.store) root.store = barWidget.store
    } else {
      root.store = newStore
    }
  }

  function addReminder(taskId, reminderTime, label) {
    var newStore = TodoStore.addReminder(root.store, taskId, reminderTime, label)
    root.saveStore(newStore, "Add reminder")
  }

  function removeReminder(taskId, reminderIdOrIdx) {
    var newStore = TodoStore.removeReminder(root.store, taskId, reminderIdOrIdx)
    root.saveStore(newStore, "Remove reminder")
  }

  function clearReminders(taskId) {
    var newStore = TodoStore.clearReminders(root.store, taskId)
    root.saveStore(newStore, "Clear reminders")
  }

  function startEditingTask(id) {
    savePendingNotes()
    root.editingTaskId = id
    root.focusSection = "tasks"
    root.cursorActive = true
  }

  function cancelEditingTask() {
    root.editingTaskId = -1
    root.focusSection = "tasks"
    root.cursorActive = true
    root.releaseFocus()
  }

  function commitEditingTask(id, newTitle) {
    if (root.editingTaskId === id) {
      root.editingTaskId = -1
    }
    var trimmed = (newTitle || "").trim()
    if (trimmed.length > 0) {
      root.updateTodo(id, { title: trimmed })
    }
    root.focusSection = "tasks"
    root.cursorActive = true
    root.releaseFocus()
  }

  function clearCompleted(profile) {
    flushPendingCompletions()
    savePendingNotes()
    var clearedCount = root.completedCount
    if (barWidget) {
      barWidget.clearCompleted(profile)
      if (barWidget.store && root.store !== barWidget.store) root.store = barWidget.store
    } else {
      var res = TodoStore.archiveCompleted(root.store, profile, "")
      root.store = res.updatedStore
    }
    root.pendingCompletionIds = []
    root.slidingOutTaskIds = []
    root.justCompletedTaskIds = []
    if (root.filteredTodos && root.cursorIndex >= root.filteredTodos.length) {
      root.cursorIndex = Math.max(0, root.filteredTodos.length - 1)
    }
    if (clearedCount > 0) {
      root.showFeedback("Cleared " + clearedCount + " done", "󰃢")
    }
  }

  function addProfile(name) {
    savePendingNotes()
    if (barWidget) {
      barWidget.addProfile(name)
      if (barWidget.store && root.store !== barWidget.store) root.store = barWidget.store
    } else {
      root.store = TodoStore.addProfile(root.store, name)
    }
  }

  // ---- Task context menu (K) -------------------------------------------------
  // Selection/navigation live in PanelLogic; this owns state + action dispatch.
  function currentTask() {
    if (root.filteredTodos && root.cursorIndex >= 0 && root.cursorIndex < root.filteredTodos.length) {
      return root.filteredTodos[root.cursorIndex]
    }
    return null
  }

  function openTaskMenuAt(index, x, y) {
    var task = (root.filteredTodos && index >= 0 && index < root.filteredTodos.length) ? root.filteredTodos[index] : null
    if (!task) return
    root.cursorIndex = index
    root.focusSection = "tasks"
    root.cursorActive = true
    root.savePendingNotes()
    root.releaseFocus()
    root.taskMenuItems = Logic.getTaskMenuItems(task)
    root.taskMenuIndex = 0
    root.taskMenuTitle = TodoStore.capitalizeTitle(String(task.title || ""))
    var meta = []
    if (task.profile) meta.push("#" + task.profile)
    if (task.repo) meta.push(root.cleanRepoName(task.repo))
    root.taskMenuMeta = meta.join("  ")
    if (x !== undefined && y !== undefined && !isNaN(x) && !isNaN(y)) {
      root.taskMenuAnchorX = x
      root.taskMenuAnchorY = y
    } else {
      var item = (typeof todoListRepeater !== "undefined" && todoListRepeater && index < todoListRepeater.count)
        ? todoListRepeater.itemAt(index)
        : null
      if (item) {
        var p = item.mapToItem(root, item.width, item.height / 2)
        root.taskMenuAnchorX = p.x
        root.taskMenuAnchorY = p.y
      } else {
        root.taskMenuAnchorX = root.width
        root.taskMenuAnchorY = root.height / 2
      }
    }
    root.showTaskMenu = true
  }

  function openTaskMenu() {
    root.openTaskMenuAt(root.cursorIndex)
  }

  function closeTaskMenu() {
    root.showTaskMenu = false
    root.taskMenuIndex = 0
  }

  property string feedbackMessage: ""
  property string feedbackIcon: "󰅍"
  property var copiedTaskId: null

  Timer {
    id: feedbackTimer
    interval: 2200
    repeat: false
    onTriggered: {
      root.feedbackMessage = ""
    }
  }

  Timer {
    id: copiedFlashTimer
    interval: 320
    repeat: false
    onTriggered: {
      root.copiedTaskId = null
    }
  }

  function showFeedback(message, customIcon) {
    if (!message) return
    root.feedbackMessage = String(message)
    root.feedbackIcon = customIcon || "󰅍"
    feedbackTimer.restart()
  }

  function flashCopiedTask(taskId) {
    if (taskId === undefined || taskId === null) return
    root.copiedTaskId = taskId
    copiedFlashTimer.restart()
  }

  property string pendingClipboardText: ""
  property bool clipboardRestartPending: false

  Process {
    id: clipboardProc
    command: ["wl-copy"]
    stdinEnabled: true
    onStarted: {
      clipboardProc.write(root.pendingClipboardText)
      clipboardProc.stdinEnabled = false
    }
    onExited: function(code) {
      if (root.clipboardRestartPending) {
        root.clipboardRestartPending = false
        clipboardProc.stdinEnabled = true
        clipboardProc.running = true
      }
    }
  }

  function copyToClipboard(text, label, taskId) {
    if (!text) return
    Quickshell.clipboardText = String(text)
    root.pendingClipboardText = String(text)
    root.showFeedback(label || "Copied", "󰅍")
    if (taskId !== undefined && taskId !== null) {
      root.flashCopiedTask(taskId)
    }
    if (clipboardProc.running) {
      root.clipboardRestartPending = true
      clipboardProc.running = false
    } else {
      root.clipboardRestartPending = false
      clipboardProc.stdinEnabled = true
      clipboardProc.running = true
    }
  }

  function copySelectedTask() {
    var task = root.currentTask()
    if (!task) return
    root.copyToClipboard(TodoStore.formatTaskForLLM(task), "Copied for LLM", task.id)
  }

  function activateTaskMenuItem(actionId) {
    var task = root.currentTask()
    var id = actionId || (root.taskMenuItems && root.taskMenuItems[root.taskMenuIndex] ? root.taskMenuItems[root.taskMenuIndex].id : "")
    root.closeTaskMenu()
    if (!task || !id) return
    if (id === "copy_llm") {
      root.copyToClipboard(TodoStore.formatTaskForLLM(task), "Copied for LLM", task.id)
    } else if (id === "copy_title") {
      root.copyToClipboard(TodoStore.capitalizeTitle(String(task.title || "")), "Title copied", task.id)
    } else if (id === "copy_notes") {
      root.copyToClipboard(String(task.description || ""), "Notes copied", task.id)
    } else if (id === "open_codebase") {
      root.openCodebase(task)
    } else if (id === "edit_task") {
      root.openEditor(task.id)
    } else if (id === "edit_title") {
      root.focusSection = "tasks"
      root.cursorActive = true
      root.startEditingTask(task.id)
    } else if (id === "delete_task") {
      root.removeTodo(task.id)
    }
  }

  // ---- Archive browser (d) ---------------------------------------------------
  function openArchiveModal() {
    if (typeof archiveBtnHover !== "undefined" && archiveBtnHover && archiveBtnHover.hovered) {
      root.keyboardNavActive = false
    }
    root.savePendingNotes()
    root.releaseFocus()
    root.showArchiveModal = true
  }

  function closeArchiveModal() {
    root.showArchiveModal = false
  }

  // ---- Custom date picker (due date) ----------------------------------------
  function openCustomDatePicker(task) {
    savePendingNotes()
    root.releaseFocus()
    var t = task || root.currentTask()
    if (!t) return
    root.datePickerTask = t
    root.showDatePickerModal = true
    if (datePickerModal && datePickerModal.open) {
      datePickerModal.open(t.dueDate || "")
    }
  }

  function closeDatePickerModal() {
    root.showDatePickerModal = false
    root.datePickerTask = null
  }

  // ---- Custom reminder picker -----------------------------------------------
  function openCustomReminderPicker(task, initialIso) {
    savePendingNotes()
    root.releaseFocus()
    var t = task || root.currentTask()
    if (!t) return
    root.reminderPickerTask = t
    root.showReminderPickerModal = true
    if (reminderPickerModal && reminderPickerModal.open) {
      reminderPickerModal.open(initialIso || "")
    }
  }

  function closeReminderPickerModal() {
    root.showReminderPickerModal = false
    root.reminderPickerTask = null
  }

  function openArchiveInEditor() {
    savePendingNotes()
    var p = barWidget ? barWidget.archiveFilePath : (Quickshell.env("HOME") + "/.config/omarchy/tablerase.ardoise/todos-archive.json")
    if (bar) bar.run("omarchy-launch-editor " + p)
    root.closeRequested()
  }

  function openArchive() {
    root.openArchiveModal()
  }

  function openEditor(taskId) {
    savePendingNotes()
    if (taskId) {
      if (bar && bar.shell) {
        bar.shell.summon(root.moduleName, JSON.stringify({ mode: "edit", taskId: taskId }))
      }
      root.closeRequested()
      return
    }
    var p = barWidget ? barWidget.todoFilePath : (Quickshell.env("HOME") + "/.config/omarchy/tablerase.ardoise/todos.json")
    if (bar) {
      bar.run(Logic.buildEditorCommand(p, taskId))
    }
    root.closeRequested()
  }

  function openQuickAdd() {
    savePendingNotes()
    root.closeRequested()
    if (bar && bar.shell) {
      bar.shell.summon(root.moduleName, "{}")
    }
  }

  function ensureProfileVisible(profileName) {
    if (typeof profileFlickable === "undefined" || !profileFlickable) return
    if (profileName === "all") {
      profileFlickable.contentX = 0
      return
    }
    var idx = root.visibleProfiles.indexOf(profileName)
    if (idx !== -1 && typeof profileRepeater !== "undefined" && profileRepeater && profileRepeater.count > idx) {
      var item = profileRepeater.itemAt(idx)
      if (item) {
        var itemLeft = item.x
        var itemRight = item.x + item.width
        if (itemLeft < profileFlickable.contentX) {
          profileFlickable.contentX = Math.max(0, itemLeft - Style.space(8))
        } else if (itemRight > profileFlickable.contentX + profileFlickable.width) {
          var maxContentX = Math.max(0, profileFlickable.contentWidth - profileFlickable.width)
          profileFlickable.contentX = Math.min(maxContentX, itemRight - profileFlickable.width + Style.space(8))
        }
      }
    }
  }

  onCurrentFilterChanged: {
    root._inFilterSwitch = true
    savePendingNotes()
    flushPendingCompletions()
    root._inFilterSwitch = false
    syncVisibleProfiles()
    syncFilteredTodos(true)
    Qt.callLater(function() { root.ensureProfileVisible(root.currentFilter) })
  }

  implicitWidth: Math.max(topSection.implicitWidth, bottomSection.implicitWidth)
  implicitHeight: topSection.implicitHeight + bottomSection.implicitHeight + Style.space(16) + (root.filteredTodos.length > 0 ? Math.min(Style.space(492), todoListCol.implicitHeight) : emptyStateText.implicitHeight)

  Item {
    id: content
    anchors.fill: parent
    opacity: (root.showKeyHelp || root.showGitModal || root.showArchiveModal) ? 0 : 1

    Column {
      id: topSection
      anchors.top: parent.top
      anchors.left: parent.left
      anchors.right: parent.right
      spacing: Style.space(8)

    // Header
    Item {
      width: parent.width
      implicitHeight: Math.max(headerLeft.implicitHeight, shortcutBtn.implicitHeight)

      Row {
        id: headerLeft
        anchors.left: parent.left
        anchors.verticalCenter: parent.verticalCenter
        spacing: Style.space(8)

        Item {
          anchors.verticalCenter: parent.verticalCenter
          implicitWidth: brandRow.implicitWidth
          implicitHeight: brandRow.implicitHeight

          Row {
            id: brandRow
            anchors.verticalCenter: parent.verticalCenter
            spacing: Style.space(6)

            Ui.ArdoiseIcon {
              id: brandIcon
              anchors.verticalCenter: parent.verticalCenter
              store: root.store
              bar: root.bar
              iconSize: Style.font.subtitle
              colorOverride: brandMouse.containsMouse ? Color.accent : undefined
            }

            Text {
              anchors.verticalCenter: parent.verticalCenter
              text: "Ardoise"
              color: brandMouse.containsMouse ? Color.accent : (root.barForeground || Color.foreground)
              font.family: root.bar ? root.bar.fontFamily : Style.font.family
              font.pixelSize: Style.font.subtitle
              font.bold: true
              Behavior on color { ColorAnimation { duration: 120 } }
            }
          }

          MouseArea {
            id: brandMouse
            anchors.fill: parent
            hoverEnabled: true
            cursorShape: Qt.PointingHandCursor
            onClicked: Qt.openUrlExternally("https://github.com/Tablerase/omarchy-ardoise")
          }

          PanelToolTip {
            visible: brandMouse.containsMouse
            text: "GitHub: Tablerase/omarchy-ardoise"
            fontFamily: root.bar ? root.bar.fontFamily : Style.font.family
          }
        }

        Text {
          anchors.verticalCenter: parent.verticalCenter
          text: root.filteredPendingCount + " pending"
          color: Color.muted
          font.family: root.bar ? root.bar.fontFamily : Style.font.family
          font.pixelSize: Style.font.caption
        }
      }

      Row {
        id: headerRightActions
        anchors.right: parent.right
        anchors.verticalCenter: parent.verticalCenter
        spacing: Style.space(4)

        PanelActionButton {
          id: searchBtn
          size: Style.space(26)
          iconText: "󰍉"
          fontSize: Style.font.subtitle
          fontFamily: root.bar ? root.bar.fontFamily : Style.font.family
          foreground: root.searchActive ? Color.accent : Color.muted
          hoverColor: Color.accent
          tooltipText: ""
          onClicked: {
            if (root.searchActive) {
              root.closeSearch()
            } else {
              root.activateSearch()
            }
          }

          HoverHandler { id: searchBtnHover }
          Ui.ShortcutToolTip {
            visible: searchBtnHover.hovered
            description: "Search tasks, notes & profiles"
            shortcut: "/ or Ctrl+F"
            fontFamily: root.bar ? root.bar.fontFamily : Style.font.family
          }
        }

        PanelActionButton {
          id: archiveBtn
          size: Style.space(26)
          iconText: "󰋚"
          fontSize: Style.font.subtitle
          fontFamily: root.bar ? root.bar.fontFamily : Style.font.family
          foreground: root.showArchiveModal ? Color.accent : Color.muted
          hoverColor: Color.accent
          tooltipText: ""
          onClicked: root.openArchiveModal()

          HoverHandler { id: archiveBtnHover }
          Ui.ShortcutToolTip {
            visible: archiveBtnHover.hovered
            description: "Open Archive & Trash (restore completed or deleted tasks)"
            shortcut: "d"
            fontFamily: root.bar ? root.bar.fontFamily : Style.font.family
          }
        }

        PanelActionButton {
          id: gitBtn
          size: Style.space(26)
          iconText: "󰊢"
          fontSize: Style.font.subtitle
          fontFamily: root.bar ? root.bar.fontFamily : Style.font.family
          foreground: root.showGitModal ? Color.accent : Color.muted
          hoverColor: Color.accent
          tooltipText: ""
          onClicked: {
            root.keyboardNavActive = false
            root.showGitModal = !root.showGitModal
            if (!root.showGitModal) {
              root.releaseFocus()
            }
          }

          HoverHandler { id: gitBtnHover }
          Ui.ShortcutToolTip {
            visible: gitBtnHover.hovered
            description: "Git Snapshots & Undo"
            shortcut: "u"
            fontFamily: root.bar ? root.bar.fontFamily : Style.font.family
          }
        }

        PanelActionButton {
          id: helpBtn
          size: Style.space(26)
          iconText: "󰞋"
          fontSize: Style.font.subtitle
          fontFamily: root.bar ? root.bar.fontFamily : Style.font.family
          foreground: root.showKeyHelp ? Color.accent : Color.muted
          hoverColor: Color.accent
          tooltipText: ""
          onClicked: {
            root.showKeyHelp = !root.showKeyHelp
            if (!root.showKeyHelp) {
              root.releaseFocus()
            }
          }

          HoverHandler { id: helpBtnHover }
          Ui.ShortcutToolTip {
            visible: helpBtnHover.hovered
            description: "Shortcuts & Vim motions"
            shortcut: "?"
            fontFamily: root.bar ? root.bar.fontFamily : Style.font.family
          }

          Rectangle {
            id: helpReleaseDot
            anchors.top: parent.top
            anchors.right: parent.right
            anchors.topMargin: Style.space(2)
            anchors.rightMargin: Style.space(2)
            width: Style.space(6)
            height: Style.space(6)
            radius: width / 2
            color: Color.accent
            visible: root.hasNewRelease && !root.dismissedReleaseBanner && !root.showKeyHelp
          }
        }

        // Compact shortcut info/copy button with bottom-right status indicator
        PanelActionButton {
          id: shortcutBtn
          size: Style.space(26)
          iconText: "󰌌"
          fontSize: Style.font.subtitle
          fontFamily: root.bar ? root.bar.fontFamily : Style.font.family
          foreground: root.shortcutRegistered ? root.barForeground : Color.muted
          tooltipText: ""
          onClicked: root.shortcutClicked()

          HoverHandler { id: shortcutBtnHover }
          Ui.ShortcutToolTip {
            visible: shortcutBtnHover.hovered
            description: (root.panelShortcutRegistered && root.quickAddShortcutRegistered)
              ? "Shortcuts active: Toggle Panel / Quick Add"
              : (root.shortcutRegistered
                ? (root.panelShortcutRegistered ? "Shortcuts: Panel active (Quick Add missing)" : "Shortcuts: Quick Add active (Panel missing)")
                : "Set shortcuts (click to copy & edit config)")
            shortcut: root.detectedPanelShortcut + " / " + root.detectedQuickAddShortcut
            fontFamily: root.bar ? root.bar.fontFamily : Style.font.family
          }

          Rectangle {
            id: indicatorBadge
            width: Style.space(10)
            height: Style.space(10)
            radius: width / 2
            anchors.bottom: parent.bottom
            anchors.right: parent.right
            anchors.bottomMargin: Style.space(1)
            anchors.rightMargin: Style.space(1)
            color: (root.panelShortcutRegistered && root.quickAddShortcutRegistered) ? Color.accent
              : ((root.panelShortcutRegistered || root.quickAddShortcutRegistered) ? "#e67e22"
              : (root.shortcutState === "commented" ? "#e67e22" : Color.urgent))
            border.color: Color.menu.background
            border.width: 1

            Text {
              anchors.centerIn: parent
              text: (root.panelShortcutRegistered && root.quickAddShortcutRegistered) ? "✓"
                : ((root.panelShortcutRegistered || root.quickAddShortcutRegistered) ? "!" : "✕")
              color: "white"
              font.pixelSize: Style.space(6.5)
              font.bold: true
            }

            MouseArea {
              anchors.fill: parent
              cursorShape: Qt.PointingHandCursor
              onClicked: shortcutBtn.clicked()
            }
          }
        }
      }
    }

    // Release highlight banner (subtle, dismissible)
    Rectangle {
      id: releaseBanner
      visible: root.hasNewRelease && !root.dismissedReleaseBanner
      width: parent.width
      implicitHeight: visible ? (releaseBannerContent.implicitHeight + Style.space(8)) : 0
      radius: Style.cornerRadius
      color: Util.alpha(Color.accent, 0.1)
      border.color: Util.alpha(Color.accent, 0.35)
      border.width: 1

      Item {
        id: releaseBannerContent
        anchors.fill: parent
        anchors.leftMargin: Style.space(8)
        anchors.rightMargin: Style.space(6)
        implicitHeight: Math.max(releaseBannerLeft.implicitHeight, releaseBannerActions.implicitHeight)

        Row {
          id: releaseBannerLeft
          anchors.left: parent.left
          anchors.right: releaseBannerActions.left
          anchors.rightMargin: Style.space(6)
          anchors.verticalCenter: parent.verticalCenter
          spacing: Style.space(6)

          Text {
            anchors.verticalCenter: parent.verticalCenter
            text: "󰞋"
            color: Color.accent
            font.family: root.bar ? root.bar.fontFamily : Style.font.family
            font.pixelSize: Style.font.caption
          }

          Text {
            anchors.verticalCenter: parent.verticalCenter
            text: "v" + (TodoStore.CURRENT_RELEASE_VERSION || "1.0.0") + " highlights available"
            color: root.barForeground
            font.family: root.bar ? root.bar.fontFamily : Style.font.family
            font.pixelSize: Style.font.caption
            elide: Text.ElideRight
          }
        }

        Row {
          id: releaseBannerActions
          anchors.right: parent.right
          anchors.verticalCenter: parent.verticalCenter
          spacing: Style.space(4)

          Rectangle {
            id: viewReleaseBtn
            implicitWidth: viewReleaseText.implicitWidth + Style.space(12)
            implicitHeight: Style.space(18)
            radius: Style.cornerRadius
            color: viewReleaseHover.hovered ? Util.alpha(Color.accent, 0.25) : Util.alpha(Color.accent, 0.15)
            border.color: Color.accent
            border.width: 1

            Text {
              id: viewReleaseText
              anchors.centerIn: parent
              text: "View"
              color: Color.accent
              font.family: root.bar ? root.bar.fontFamily : Style.font.family
              font.pixelSize: Style.space(9)
              font.bold: true
            }

            HoverHandler { id: viewReleaseHover }
            MouseArea {
              anchors.fill: parent
              cursorShape: Qt.PointingHandCursor
              onClicked: {
                if (typeof helpModal !== "undefined" && helpModal) {
                  helpModal.releaseNotesCollapsed = false
                  helpModal.releaseNotesHidden = false
                }
                root.showKeyHelp = true
                root.acknowledgeRelease()
              }
            }
          }

          Rectangle {
            id: dismissReleaseBtn
            implicitWidth: Style.space(18)
            implicitHeight: Style.space(18)
            radius: Style.cornerRadius
            color: dismissReleaseHover.hovered ? Color.menu.selectedBackground : "transparent"

            Text {
              anchors.centerIn: parent
              text: "✕"
              color: dismissReleaseHover.hovered ? root.barForeground : Color.muted
              font.family: root.bar ? root.bar.fontFamily : Style.font.family
              font.pixelSize: Style.space(9)
            }

            HoverHandler { id: dismissReleaseHover }
            MouseArea {
              anchors.fill: parent
              cursorShape: Qt.PointingHandCursor
              onClicked: {
                root.dismissedReleaseBanner = true
                root.acknowledgeRelease()
              }
            }
          }
        }
      }
    }

    // Profile Filter Section with thin horizontal scrollbar & wheel scrolling
    Item {
      id: profileFilterSection
      width: parent.width
      implicitHeight: Style.space(30)

      WheelHandler {
        target: null
        acceptedDevices: PointerDevice.Mouse | PointerDevice.TouchPad
        onWheel: function(event) {
          profileFlickable.scrollHorizontal(event.angleDelta.y, event.angleDelta.x)
        }
      }

      Flickable {
        id: profileFlickable
        anchors.left: parent.left
        anchors.right: addProfileBtn.left
        anchors.rightMargin: Style.space(6)
        anchors.top: parent.top
        anchors.bottom: parent.bottom
        contentWidth: profileFilterRow.implicitWidth
        flickableDirection: Flickable.HorizontalFlick
        clip: true
        boundsBehavior: Flickable.StopAtBounds

        function scrollHorizontal(deltaY, deltaX) {
          var delta = deltaY !== 0 ? deltaY : deltaX
          if (delta === 0) return
          var step = (delta > 0 ? Style.space(60) : -Style.space(60))
          var maxContentX = Math.max(0, contentWidth - width)
          contentX = Math.max(0, Math.min(maxContentX, contentX - step))
        }

        ScrollBar.horizontal: ScrollBar {
          id: profileScrollBar
          policy: profileFlickable.contentWidth > profileFlickable.width ? ScrollBar.AlwaysOn : ScrollBar.AlwaysOff
          interactive: true
          padding: 0
          implicitHeight: Style.space(2)

          contentItem: Rectangle {
            implicitHeight: Style.space(2)
            radius: Style.space(1)
            color: profileScrollBar.pressed ? Color.accent : (profileScrollBar.hovered ? Color.accent : root.secondaryText)
            opacity: profileScrollBar.active ? 0.9 : 0.4
          }

          background: Rectangle {
            implicitHeight: Style.space(2)
            radius: Style.space(1)
            color: Color.menu.selectedBackground
            opacity: 0.25
          }
        }

        Row {
          id: profileFilterRow
          spacing: Style.space(4)

          // "All" filter pill
          Rectangle {
            id: allPill
            implicitWidth: allPillRow.implicitWidth + Style.space(10)
            implicitHeight: Style.space(24)
            radius: implicitHeight / 2
            color: root.currentFilter === "all" ? Color.accent : Color.menu.selectedBackground
            border.color: (root.cursorActive && root.focusSection === "profiles" && root.currentFilter === "all")
              ? Color.foreground
              : (root.currentFilter === "all" ? Color.accent : Color.menu.border)
            border.width: (root.cursorActive && root.focusSection === "profiles" && root.currentFilter === "all") ? 2 : 1

            Row {
              id: allPillRow
              anchors.centerIn: parent
              spacing: Style.space(4)

              Text {
                anchors.verticalCenter: parent.verticalCenter
                text: "All"
                color: root.currentFilter === "all" ? "white" : root.barForeground
                font.family: root.bar ? root.bar.fontFamily : Style.font.family
                font.pixelSize: Style.font.caption
                font.bold: root.currentFilter === "all"
              }

              Text {
                anchors.verticalCenter: parent.verticalCenter
                text: String(root.pendingCount)
                color: root.currentFilter === "all" ? "white" : root.secondaryText
                font.family: root.bar ? root.bar.fontFamily : Style.font.family
                font.pixelSize: Style.space(9)
              }
            }

            MouseArea {
              anchors.fill: parent
              cursorShape: Qt.PointingHandCursor
              onClicked: root.currentFilter = "all"
              onWheel: function(wheel) {
                profileFlickable.scrollHorizontal(wheel.angleDelta.y, wheel.angleDelta.x)
              }
            }
          }

          // Individual active profile pills
          Repeater {
            id: profileRepeater
            model: root.visibleProfiles

            Rectangle {
              id: profPill
              required property string modelData
              readonly property int count: (root.profilePendingCounts && root.profilePendingCounts[modelData]) ? root.profilePendingCounts[modelData] : 0
              implicitWidth: profPillRow.implicitWidth + Style.space(10)
              implicitHeight: Style.space(24)
              radius: implicitHeight / 2
              color: root.currentFilter === modelData ? Color.accent : Color.menu.selectedBackground
              border.color: (root.cursorActive && root.focusSection === "profiles" && root.currentFilter === modelData)
                ? Color.foreground
                : (root.currentFilter === modelData ? Color.accent : Color.menu.border)
              border.width: (root.cursorActive && root.focusSection === "profiles" && root.currentFilter === modelData) ? 2 : 1

              Row {
                id: profPillRow
                anchors.centerIn: parent
                spacing: Style.space(4)

                Text {
                  anchors.verticalCenter: parent.verticalCenter
                  text: TodoStore.getProfileGlyph(profPill.modelData, root.store)
                  color: root.currentFilter === profPill.modelData ? "white" : root.secondaryText
                  font.family: root.bar ? root.bar.fontFamily : Style.font.family
                  font.pixelSize: Style.font.caption
                }

                Text {
                  id: profPillText
                  anchors.verticalCenter: parent.verticalCenter
                  text: profPill.modelData
                  color: root.currentFilter === profPill.modelData ? "white" : root.barForeground
                  font.family: root.bar ? root.bar.fontFamily : Style.font.family
                  font.pixelSize: Style.font.caption
                  font.bold: root.currentFilter === profPill.modelData
                  width: Math.min(implicitWidth, Style.space(80))
                  elide: Text.ElideRight
                }

                Text {
                  visible: profPill.count > 0
                  anchors.verticalCenter: parent.verticalCenter
                  text: String(profPill.count)
                  color: root.currentFilter === profPill.modelData ? "white" : root.secondaryText
                  font.family: root.bar ? root.bar.fontFamily : Style.font.family
                  font.pixelSize: Style.space(9)
                }
              }

              MouseArea {
                anchors.fill: parent
                cursorShape: Qt.PointingHandCursor
                onClicked: root.currentFilter = profPill.modelData
                onWheel: function(wheel) {
                  profileFlickable.scrollHorizontal(wheel.angleDelta.y, wheel.angleDelta.x)
                }
              }

              HoverHandler {
                id: profPillHover
              }

              PanelToolTip {
                visible: profPillHover.hovered && profPillText.truncated
                text: profPill.modelData
                fontFamily: root.bar ? root.bar.fontFamily : Style.font.family
              }
            }
          }
        }
      }

      // Soft blur/fade edge on the left
      Rectangle {
        id: leftFadeEdge
        anchors.left: parent.left
        anchors.top: parent.top
        anchors.bottom: parent.bottom
        width: Style.space(24)
        visible: opacity > 0
        opacity: (profileFlickable.contentWidth > profileFlickable.width && profileFlickable.contentX > 4) ? 1.0 : 0.0

        Behavior on opacity {
          NumberAnimation { duration: 150 }
        }

        gradient: Gradient {
          orientation: Gradient.Horizontal
          GradientStop { position: 0.0; color: root.cardBackground }
          GradientStop { position: 1.0; color: Qt.rgba(root.cardBackground.r, root.cardBackground.g, root.cardBackground.b, 0) }
        }
      }

      // Soft blur/fade edge on the right
      Rectangle {
        id: rightFadeEdge
        anchors.right: addProfileBtn.left
        anchors.rightMargin: Style.space(6)
        anchors.top: parent.top
        anchors.bottom: parent.bottom
        width: Style.space(32)
        visible: opacity > 0
        opacity: (profileFlickable.contentWidth > profileFlickable.width && profileFlickable.contentX < (profileFlickable.contentWidth - profileFlickable.width - 2)) ? 1.0 : 0.0

        Behavior on opacity {
          NumberAnimation { duration: 150 }
        }

        gradient: Gradient {
          orientation: Gradient.Horizontal
          GradientStop { position: 0.0; color: Qt.rgba(root.cardBackground.r, root.cardBackground.g, root.cardBackground.b, 0) }
          GradientStop { position: 1.0; color: root.cardBackground }
        }
      }

      // Pinned New Profile button
      PanelActionButton {
        id: addProfileBtn
        anchors.right: parent.right
        anchors.verticalCenter: parent.verticalCenter
        size: Style.space(24)
        iconText: root.addingProfile ? "󰅖" : "󰐕"
        fontSize: Style.font.caption
        fontFamily: root.bar ? root.bar.fontFamily : Style.font.family
        foreground: Color.muted
        hoverColor: Color.accent
        tooltipText: root.addingProfile ? "Cancel" : "Add profile / tag"
        onClicked: {
          root.addingProfile = !root.addingProfile
          if (root.addingProfile) {
            Qt.callLater(function() { newProfileInput.forceActiveFocus() })
          }
        }
      }
    }

    // Inline Add Profile Input
    Row {
      width: parent.width
      visible: root.addingProfile
      spacing: Style.space(6)

      TextField {
        id: newProfileInput
        width: parent.width - confirmProfileBtn.implicitWidth - Style.space(6)
        placeholderText: "Profile name (e.g. project1)..."
        font.pixelSize: Style.font.caption
        background: BorderSurface {
          color: newProfileInput.activeFocus
            ? Util.alpha(Color.accent, 0.08)
            : Style.controlFill(false, newProfileInput.hovered, root.barForeground, Color.accent)
          borderSpec: newProfileInput.activeFocus
            ? Border.flat(Color.accent, 2)
            : (newProfileInput.hovered ? Border.controlSpec("hover-cursor", root.barForeground, Color.accent) : Border.controlSpec("normal", root.barForeground, Color.accent))
          radius: Style.cornerRadius
        }
        onAccepted: {
          if (text.trim() !== "") {
            var p = TodoStore.cleanProfileName(text)
            root.addProfile(p)
            root.currentFilter = p
            text = ""
            root.addingProfile = false
            root.focusSection = "profiles"
            root.cursorActive = true
            root.releaseFocus()
          }
        }
        Keys.onEscapePressed: function(event) {
          event.accepted = true
          text = ""
          root.addingProfile = false
          root.focusSection = "profiles"
          root.cursorActive = true
          root.releaseFocus()
        }
      }

      PanelActionButton {
        id: confirmProfileBtn
        size: Style.space(26)
        iconText: "󰄲"
        fontSize: Style.font.icon
        fontFamily: root.bar ? root.bar.fontFamily : Style.font.family
        foreground: Color.accent
        hoverColor: Color.accent
        tooltipText: "Create profile"
        onClicked: {
          if (newProfileInput.text.trim() !== "") {
            var p = TodoStore.cleanProfileName(newProfileInput.text)
            root.addProfile(p)
            root.currentFilter = p
            newProfileInput.text = ""
            root.addingProfile = false
            root.focusSection = "profiles"
            root.cursorActive = true
            root.releaseFocus()
          }
        }
      }
    }

    PanelSeparator { width: parent.width }

    // Input row
    Row {
      width: parent.width
      spacing: Style.space(6)

      TextField {
        id: newTodoField
        width: parent.width - addBtn.implicitWidth - Style.space(6)
        placeholderText: root.currentFilter === "all"
          ? "Add new task (e.g. #work Fix bug)..."
          : ("Add task to #" + (root.currentFilter.length > 15 ? (root.currentFilter.slice(0, 13) + "…") : root.currentFilter) + "...")
        font.pixelSize: Style.font.caption
        background: BorderSurface {
          readonly property bool isNavFocused: root.cursorActive && (root.focusSection === "input") && !newTodoField.activeFocus
          color: newTodoField.activeFocus
            ? Util.alpha(Color.accent, 0.08)
            : Style.controlFill(false, newTodoField.hovered, root.barForeground, Color.accent)
          borderSpec: newTodoField.activeFocus
            ? Border.flat(Color.accent, 2)
            : (isNavFocused
                ? Border.flat(Color.accent, 1)
                : (newTodoField.hovered ? Border.controlSpec("hover-cursor", root.barForeground, Color.accent)
                                        : Border.controlSpec("normal", root.barForeground, Color.accent)))
          radius: Style.cornerRadius
        }
        onActiveFocusChanged: {
          if (activeFocus) {
            root.focusSection = "input"
            root.cursorActive = true
          }
        }
        onAccepted: {
          var parsed = TodoStore.parseTaskInput(text)
          if (parsed.title && parsed.title.trim().length > 0) {
            var prof = (root.currentFilter !== "all") ? root.currentFilter : null
            root.addTodo(text, "", prof, null)
            text = ""
          }
        }

        Keys.onEscapePressed: function(event) {
          event.accepted = true
          root.focusSection = "input"
          root.cursorActive = true
          root.releaseFocus()
        }

        Keys.onPressed: function(event) {
          if ((event.modifiers & Qt.ControlModifier) && event.key === Qt.Key_F) {
            event.accepted = true
            root.activateSearch()
          }
        }

        Keys.onDownPressed: function(event) {
          event.accepted = true
          if (root.filteredTodos.length > 0) {
            root.focusSection = "tasks"
            root.cursorIndex = 0
            root.ensureTaskVisible(0, false)
          } else {
            root.focusSection = "footer"
            root.footerButtonIndex = 0
          }
          root.cursorActive = true
          root.releaseFocus()
        }

        Keys.onUpPressed: function(event) {
          event.accepted = true
          root.focusSection = "profiles"
          root.cursorActive = true
          root.releaseFocus()
        }

        Keys.onTabPressed: function(event) {
          event.accepted = true
          if (root.filteredTodos.length > 0) {
            root.focusSection = "tasks"
            root.cursorIndex = 0
            root.ensureTaskVisible(0, false)
          } else {
            root.focusSection = "footer"
            root.footerButtonIndex = 0
          }
          root.cursorActive = true
          root.releaseFocus()
        }

        Keys.onBacktabPressed: function(event) {
          event.accepted = true
          root.focusSection = "profiles"
          root.cursorActive = true
          root.releaseFocus()
        }
      }

      PanelActionButton {
        id: addBtn
        size: Style.space(26)
        iconText: "󰐕"
        fontSize: Style.font.icon
        fontFamily: root.bar ? root.bar.fontFamily : Style.font.family
        foreground: Color.accent
        hoverColor: Color.accent
        tooltipText: ""
        onClicked: {
          var parsed = TodoStore.parseTaskInput(newTodoField.text)
          if (parsed.title && parsed.title.trim().length > 0) {
            var prof = (root.currentFilter !== "all") ? root.currentFilter : null
            root.addTodo(newTodoField.text, "", prof, null)
            newTodoField.text = ""
          }
        }

        HoverHandler { id: addBtnHover }
        Ui.ShortcutToolTip {
          visible: addBtnHover.hovered
          description: "Add task"
          shortcut: "Enter"
          fontFamily: root.bar ? root.bar.fontFamily : Style.font.family
        }
      }
    }

    // Search row (expandable via / or Ctrl+F or searchBtn)
    Row {
      id: searchRow
      visible: root.searchActive
      width: parent.width
      spacing: Style.space(6)

      TextField {
        id: searchField
        width: parent.width - closeSearchBtn.implicitWidth - Style.space(6)
        placeholderText: "Search tasks, notes, tags, #profiles..."
        font.pixelSize: Style.font.caption
        text: root.searchQuery
        onTextChanged: {
          root.searchQuery = text
        }
        background: BorderSurface {
          color: searchField.activeFocus
            ? Util.alpha(Color.accent, 0.08)
            : Style.controlFill(false, searchField.hovered, root.barForeground, Color.accent)
          borderSpec: searchField.activeFocus
            ? Border.flat(Color.accent, 2)
            : (searchField.hovered
                ? Border.controlSpec("hover-cursor", root.barForeground, Color.accent)
                : Border.controlSpec("normal", root.barForeground, Color.accent))
          radius: Style.cornerRadius
        }

        Keys.onPressed: function(event) {
          if ((event.modifiers & Qt.ControlModifier) && event.key === Qt.Key_F) {
            event.accepted = true
            searchField.selectAll()
          }
        }

        Keys.onEscapePressed: function(event) {
          event.accepted = true
          if (searchField.text.length > 0) {
            searchField.text = ""
            root.searchQuery = ""
          } else {
            root.closeSearch()
          }
        }

        Keys.onReturnPressed: function(event) {
          event.accepted = true
          var q = searchField.text.trim()
          if (q.startsWith("#")) {
            var matchedProfs = TodoStore.searchProfiles(root.store, q)
            if (matchedProfs && matchedProfs.length > 0) {
              root.currentFilter = matchedProfs[0]
              root.closeSearch()
              return
            }
          }
          if (root.filteredTodos.length > 0) {
            root.focusSection = "tasks"
            root.cursorIndex = 0
            root.ensureTaskVisible(0, false)
          } else {
            root.focusSection = "footer"
            root.footerButtonIndex = 0
          }
          root.cursorActive = true
          root.keyboardNavActive = true
          root.releaseFocus()
        }

        Keys.onDownPressed: function(event) {
          event.accepted = true
          if (root.filteredTodos.length > 0) {
            root.focusSection = "tasks"
            root.cursorIndex = 0
            root.ensureTaskVisible(0, false)
          } else {
            root.focusSection = "footer"
            root.footerButtonIndex = 0
          }
          root.cursorActive = true
          root.keyboardNavActive = true
          root.releaseFocus()
        }

        Keys.onTabPressed: function(event) {
          event.accepted = true
          if (root.filteredTodos.length > 0) {
            root.focusSection = "tasks"
            root.cursorIndex = 0
            root.ensureTaskVisible(0, false)
          } else {
            root.focusSection = "footer"
            root.footerButtonIndex = 0
          }
          root.cursorActive = true
          root.keyboardNavActive = true
          root.releaseFocus()
        }

        Keys.onBacktabPressed: function(event) {
          event.accepted = true
          root.focusSection = "input"
          root.cursorActive = true
          root.releaseFocus()
        }
      }

      PanelActionButton {
        id: closeSearchBtn
        size: Style.space(26)
        iconText: searchField.text.length > 0 ? "✕" : "󰅖"
        fontSize: Style.font.caption
        fontFamily: root.bar ? root.bar.fontFamily : Style.font.family
        foreground: Color.muted
        hoverColor: Color.accent
        tooltipText: ""
        onClicked: {
          if (searchField.text.length > 0) {
            searchField.text = ""
            root.searchQuery = ""
          } else {
            root.closeSearch()
          }
        }

        HoverHandler { id: closeSearchBtnHover }
        Ui.ShortcutToolTip {
          visible: closeSearchBtnHover.hovered
          description: searchField.text.length > 0 ? "Clear search query" : "Close search bar"
          shortcut: "Esc"
          fontFamily: root.bar ? root.bar.fontFamily : Style.font.family
        }
      }
    }
    }

    // Flexible task viewport filling space between top controls and pinned bottom footer
    Item {
      id: taskViewport
      anchors.top: topSection.bottom
      anchors.topMargin: Style.space(8)
      anchors.bottom: bottomSection.top
      anchors.bottomMargin: Style.space(8)
      anchors.left: parent.left
      anchors.right: parent.right
      clip: true

      // Empty state
      Text {
        id: emptyStateText
        visible: root.filteredTodos.length === 0
        anchors.centerIn: parent
        width: parent.width
        text: (root.searchActive && root.searchQuery.trim().length > 0)
          ? ('󰍉 No tasks matching "' + (root.searchQuery.length > 25 ? (root.searchQuery.slice(0, 22) + "…") : root.searchQuery) + '"\nPress Esc to clear search')
          : (root.currentFilter === "all"
              ? "No tasks yet. Type a task above and press Enter!"
              : ("No tasks in #" + (root.currentFilter.length > 20 ? (root.currentFilter.slice(0, 18) + "…") : root.currentFilter) + ". Add one above!"))
        textFormat: Text.PlainText
        color: root.secondaryText
        font.family: root.bar ? root.bar.fontFamily : Style.font.family
        font.pixelSize: Style.font.caption
        font.italic: true
        horizontalAlignment: Text.AlignHCenter
        wrapMode: Text.Wrap
        topPadding: Style.space(8)
        bottomPadding: Style.space(8)
      }

      // Lazy-loaded empty-tab companion perched on the trailing edge of
      // emptyStateText so the sentence acts as a dock ledge. Unloads completely
      // when tasks exist, search has no matches, a modal is open, or the panel
      // is closed (0% idle overhead).
      Loader {
        id: emptyBuddyLoader
        active: root.showEmptyBuddy
        visible: active
        enabled: false
        readonly property real _trailingX: LayoutMirroring.enabled
          ? (emptyStateText.x + (emptyStateText.width - emptyStateText.paintedWidth) / 2)
          : (emptyStateText.x + (emptyStateText.width + emptyStateText.paintedWidth) / 2)
        readonly property real _dockAnchorX: item ? item.dockAnchorX : Style.spaceReal(33.5)
        readonly property real _dockY: item ? item.dockY : Style.spaceReal(63)
        readonly property real _buddyWidth: item ? item.width : Style.spaceReal(88)
        x: Math.max(0, Math.min(
             Math.max(0, taskViewport.width - _buddyWidth),
             Math.round(LayoutMirroring.enabled
               ? (_trailingX - (_buddyWidth - _dockAnchorX))
               : (_trailingX - _dockAnchorX))))
        y: Math.max(0, Math.round(emptyStateText.y + emptyStateText.topPadding - _dockY))
        sourceComponent: Component {
          Ui.EmptyStateBuddy {
            bodyColor: Color.accent
            laptopColor: root.barForeground
            screenColor: Color.accent
            bulbColor: root.warningColor
            mutedColor: root.secondaryText
            fontFamily: root.bar ? root.bar.fontFamily : Style.font.family
            userTyping: newTodoField.text.trim().length > 0
          }
        }
      }

      // Task items list
      Flickable {
        id: todoListFlickable
        visible: root.filteredTodos.length > 0
        anchors.fill: parent
        contentHeight: todoListCol.implicitHeight
        clip: true
        boundsBehavior: Flickable.StopAtBounds

      Behavior on contentY {
        enabled: !root._suppressRowTransitions
        NumberAnimation { duration: 160; easing.type: Easing.OutCubic }
      }

      HoverHandler {
        id: listHoverHandler
        onHoveredChanged: {
          if (!hovered) {
            root.mouseMovementDetected = false
          }
        }
      }

      Column {
        id: todoListCol
        width: parent.width
        spacing: Style.space(2)

        Repeater {
          id: todoListRepeater
          model: root.taskSlotCount

          Item {
            id: delegateRoot
            required property int index
            property var _inPlaceData: null
            property int _inPlaceEpoch: -1
            readonly property var modelData: (_inPlaceEpoch === root._filteredEpoch && _inPlaceData)
              ? _inPlaceData
              : ((index >= 0 && index < root.filteredTodos.length) ? root.filteredTodos[index] : root._emptyTask)
            readonly property bool hasTask: Boolean(delegateRoot.modelData && delegateRoot.modelData.id !== "__ardoise_empty__")

            readonly property bool isPendingCompletion: delegateRoot.hasTask && (root.pendingCompletionIds.indexOf(delegateRoot.modelData.id) !== -1)
            readonly property bool isSlidingOut: delegateRoot.hasTask && (root.slidingOutTaskIds.indexOf(delegateRoot.modelData.id) !== -1)
            readonly property bool isJustCompleted: delegateRoot.hasTask && (root.justCompletedTaskIds.indexOf(delegateRoot.modelData.id) !== -1)
            readonly property bool isDone: delegateRoot.hasTask && Boolean(delegateRoot.modelData.done || isPendingCompletion)
            readonly property bool isFirstCompleted: delegateRoot.hasTask && delegateRoot.modelData.done && !isPendingCompletion && (delegateRoot.index === 0 || (delegateRoot.index - 1 < root.filteredTodos.length && root.filteredTodos[delegateRoot.index - 1] && !root.filteredTodos[delegateRoot.index - 1].done))
            readonly property bool isHiddenByFold: delegateRoot.hasTask && delegateRoot.modelData.done && !isPendingCompletion && !root.completedFoldOpen
            readonly property bool isTargetedByClear: delegateRoot.hasTask && delegateRoot.isDone && (!root.currentFilter || root.currentFilter === "all" || delegateRoot.modelData.profile === root.currentFilter)

            readonly property var descAreaInstance: itemRow.descAreaInstance
            function updateModelData(data) {
              delegateRoot._inPlaceData = data || root._emptyTask
              delegateRoot._inPlaceEpoch = root._filteredEpoch
            }
            function ensureDueDateVisible(idx) {
              if (itemRow && itemRow.ensureDueDateVisible) {
                itemRow.ensureDueDateVisible(idx)
              }
            }
            function ensureReminderVisible(idx) {
              if (itemRow && itemRow.ensureReminderVisible) {
                itemRow.ensureReminderVisible(idx)
              }
            }
            function ensureReassignProfileVisible(idx) {
              if (itemRow && itemRow.ensureReassignProfileVisible) {
                itemRow.ensureReassignProfileVisible(idx)
              }
            }
            function startDeleteCharge() {
              if (itemRow && itemRow.startDeleteCharge) {
                itemRow.startDeleteCharge()
              }
            }
            function stopDeleteCharge() {
              if (itemRow && itemRow.stopDeleteCharge) {
                itemRow.stopDeleteCharge()
              }
            }

            readonly property bool showRowSep: delegateRoot.hasTask &&
              !delegateRoot.isHiddenByFold &&
              !delegateRoot.isSlidingOut &&
              (delegateRoot.index < root.filteredTodos.length - 1) &&
              !(!delegateRoot.modelData.done &&
                root.filteredTodos[delegateRoot.index + 1] &&
                root.filteredTodos[delegateRoot.index + 1].done &&
                root.pendingCompletionIds.indexOf(root.filteredTodos[delegateRoot.index + 1].id) === -1)

            width: parent.width
            visible: delegateRoot.hasTask && (!isHiddenByFold || isFirstCompleted)
            clip: isSlidingOut
            implicitHeight: {
              if (!delegateRoot.hasTask || isSlidingOut) return 0
              var h = 0
              if (isFirstCompleted) h += Style.space(26) + (isHiddenByFold ? 0 : Style.space(4))
              if (!isHiddenByFold) h += itemRow.implicitHeight + (delegateRoot.showRowSep ? (rowSep.implicitHeight + Style.space(4)) : 0)
              return h
            }
            height: implicitHeight

            Behavior on implicitHeight {
              enabled: !root._suppressRowTransitions && (delegateRoot.isSlidingOut || delegateRoot.isHiddenByFold)
              NumberAnimation { duration: 250; easing.type: Easing.InOutQuad }
            }

            // Completed fold section header (rendered directly above the first completed task)
            Item {
              id: completedHeader
              visible: delegateRoot.isFirstCompleted
              anchors.top: parent.top
              anchors.left: parent.left
              anchors.right: parent.right
              implicitHeight: delegateRoot.isFirstCompleted ? Style.space(26) : 0
              height: implicitHeight

              // Left divider line
              Rectangle {
                anchors.left: parent.left
                anchors.leftMargin: Style.space(10)
                anchors.right: foldPill.left
                anchors.rightMargin: Style.space(8)
                anchors.verticalCenter: parent.verticalCenter
                height: 1
                color: Color.menu.border
                opacity: 0.6
              }

              // Centered fold toggle button / pill
              Rectangle {
                id: foldPill
                anchors.centerIn: parent
                implicitWidth: foldRow.implicitWidth + Style.space(12)
                implicitHeight: Style.space(18)
                radius: height / 2
                color: foldHover.hovered ? Color.menu.selectedBackground : "transparent"
                border.color: foldHover.hovered ? Color.menu.border : "transparent"
                border.width: 1

                Row {
                  id: foldRow
                  anchors.centerIn: parent
                  spacing: Style.space(4)

                  Text {
                    anchors.verticalCenter: parent.verticalCenter
                    text: root.completedFoldOpen ? "󰅃" : "󰅀"
                    color: foldHover.hovered ? Color.accent : root.secondaryText
                    font.family: root.bar ? root.bar.fontFamily : Style.font.family
                    font.pixelSize: Style.font.caption
                  }

                  Text {
                    anchors.verticalCenter: parent.verticalCenter
                    text: "Completed (" + root.completedCount + ")"
                    color: foldHover.hovered ? (root.barForeground || Color.foreground) : root.secondaryText
                    font.family: root.bar ? root.bar.fontFamily : Style.font.family
                    font.pixelSize: Style.space(9)
                    font.bold: true
                  }
                }

                HoverHandler {
                  id: foldHover
                }

                MouseArea {
                  anchors.fill: parent
                  cursorShape: Qt.PointingHandCursor
                  onClicked: {
                    root.completedFoldOpen = !root.completedFoldOpen
                  }
                }
              }

              // Right divider line
              Rectangle {
                anchors.left: foldPill.right
                anchors.leftMargin: Style.space(8)
                anchors.right: parent.right
                anchors.rightMargin: Style.space(10)
                anchors.verticalCenter: parent.verticalCenter
                height: 1
                color: Color.menu.border
                opacity: 0.6
              }
            }

            Rectangle {
              id: itemRow
              readonly property var modelData: delegateRoot.modelData
              readonly property int index: delegateRoot.index
              anchors.top: delegateRoot.isFirstCompleted ? completedHeader.bottom : parent.top
              anchors.topMargin: delegateRoot.isFirstCompleted ? Style.space(4) : 0
              anchors.left: parent.left
              anchors.right: parent.right
              visible: delegateRoot.hasTask && !delegateRoot.isHiddenByFold

              readonly property var descAreaInstance: expandedDetailsLoader.item ? expandedDetailsLoader.item.descAreaInstance : null
              readonly property bool hasNotes: delegateRoot.hasTask && Boolean(itemRow.modelData.description && itemRow.modelData.description.trim().length > 0)
              readonly property var dueDateState: delegateRoot.hasTask ? TodoStore.getDueDateState(itemRow.modelData.dueDate, itemRow.isDone) : ({ valid: false, isOverdue: false, isDueToday: false, isUpcoming: false })
              readonly property string formattedDueDate: (delegateRoot.hasTask && itemRow.modelData.dueDate) ? TodoStore.formatDueDate(itemRow.modelData.dueDate) : ""
              readonly property var reminderState: delegateRoot.hasTask ? TodoStore.getReminderChipState(itemRow.modelData) : ({ hasReminders: false, isOverdue: false, isDueToday: false, isFired: false })
              readonly property string formattedReminderText: (delegateRoot.hasTask && itemRow.reminderState.hasReminders) ? TodoStore.formatReminderBadge(
                (itemRow.modelData.reminders && itemRow.modelData.reminders.length > 0)
                  ? itemRow.modelData.reminders
                  : itemRow.modelData.reminder
              ) : ""
              readonly property var taskTags: (delegateRoot.hasTask && TodoStore.isList(itemRow.modelData.tags)) ? itemRow.modelData.tags : []
              property int tagSlotCount: 0
              onTaskTagsChanged: {
                if (taskTags.length > tagSlotCount) {
                  tagSlotCount = taskTags.length
                }
              }
              readonly property bool hasChips: delegateRoot.hasTask && Boolean(
                (itemRow.dueDateState.valid && itemRow.formattedDueDate.length > 0) ||
                (itemRow.reminderState.hasReminders && itemRow.formattedReminderText.length > 0) ||
                itemRow.modelData.repo ||
                (itemRow.taskTags.length > 0)
              )
              readonly property bool hasBadges: hasChips
              readonly property bool isEditing: delegateRoot.hasTask && (root.editingTaskId === itemRow.modelData.id)
              readonly property bool isCursorSelected: delegateRoot.hasTask && root.cursorActive && (root.focusSection === "tasks") && (delegateRoot.index === root.cursorIndex)
              readonly property bool isHeaderFocused: isEditing || (isCursorSelected && (!isExpanded || root.expandedSubSection === "header"))
              readonly property bool isExpanded: delegateRoot.hasTask && (root.expandedTaskId === itemRow.modelData.id)
              readonly property bool isDone: delegateRoot.isDone
              readonly property bool isOverdueTask: delegateRoot.hasTask && !isDone && TodoStore.isOverdue(itemRow.modelData)
              readonly property bool isDueTodayTask: delegateRoot.hasTask && !isDone && !isOverdueTask && TodoStore.isTaskDueToday(itemRow.modelData)

              function ensureDueDateVisible(idx) {
                if (expandedDetailsLoader.item && typeof expandedDetailsLoader.item.ensureDueDateVisible === "function") {
                  expandedDetailsLoader.item.ensureDueDateVisible(idx)
                }
              }

              function ensureReminderVisible(idx) {
                if (expandedDetailsLoader.item && typeof expandedDetailsLoader.item.ensureReminderVisible === "function") {
                  expandedDetailsLoader.item.ensureReminderVisible(idx)
                }
              }

              function ensureReassignProfileVisible(idx) {
                if (expandedDetailsLoader.item && typeof expandedDetailsLoader.item.ensureReassignProfileVisible === "function") {
                  expandedDetailsLoader.item.ensureReassignProfileVisible(idx)
                }
              }

              function startDeleteCharge() {
                if (rowDeleteBtn) rowDeleteBtn.startCharging()
              }

              function stopDeleteCharge() {
                if (rowDeleteBtn) rowDeleteBtn.stopCharging()
              }

              width: parent.width
              clip: (itemRowHeightAnim && itemRowHeightAnim.running) || delegateRoot.isSlidingOut
              implicitHeight: (!delegateRoot.hasTask || delegateRoot.isHiddenByFold) ? 0 : (isExpanded
                ? (expandedContent.implicitHeight + Style.space(16))
                : (Style.space(34) + (hasNotes ? Style.space(18) : 0) + (hasBadges ? Style.space(22) : 0)))
              height: implicitHeight
              radius: Style.cornerRadius
              color: isHeaderFocused
                ? Util.alpha(Color.accent, 0.12)
                : (delegateRoot.isPendingCompletion
                  ? Util.alpha(Color.accent, 0.08)
                  : (isExpanded
                    ? Color.menu.selectedBackground
                    : (rowHoverHandler.hovered ? Color.menu.selectedBackground : "transparent")))
              border.color: isHeaderFocused
                ? Color.accent
                : (isExpanded ? Color.menu.border : "transparent")
              border.width: isHeaderFocused ? 1.5 : (isExpanded ? 1 : 0)

              opacity: delegateRoot.isSlidingOut ? 0.0 : 1.0

              Behavior on opacity {
                enabled: !root._suppressRowTransitions
                NumberAnimation { duration: 220 }
              }

              transform: [
                Translate {
                  id: rowSlideTranslate
                  y: delegateRoot.isSlidingOut ? Style.space(24) : 0

                  Behavior on y {
                    enabled: !root._suppressRowTransitions
                    NumberAnimation { duration: 250; easing.type: Easing.InCubic }
                  }
                },
                Translate {
                  id: rowShakeTranslate
                  x: {
                    if (rowDeleteBtn.progress > 0.6) {
                      return Math.sin(rowDeleteBtn.progress * 50) * 1.5
                    }
                    if (root.clearProgress > 0.6 && delegateRoot.isTargetedByClear) {
                      return Math.sin(root.clearProgress * 50) * 1.5
                    }
                    return 0
                  }
                }
              ]

              Rectangle {
                id: copyFlashOverlay
                anchors.fill: parent
                radius: itemRow.radius
                color: Color.accent
                opacity: (delegateRoot.hasTask && root.copiedTaskId === itemRow.modelData.id) ? 0.18 : 0.0
                visible: opacity > 0
                z: 0

                Behavior on opacity {
                  enabled: !root._suppressRowTransitions
                  NumberAnimation { duration: 180; easing.type: Easing.OutQuad }
                }
              }

              Rectangle {
                id: deleteTintOverlay
                anchors.fill: parent
                radius: itemRow.radius
                color: root.bar ? root.bar.urgent : Color.urgent
                opacity: rowDeleteBtn.progress * 0.16
                visible: rowDeleteBtn.progress > 0
                z: 0
              }

              Rectangle {
                id: deleteLaserBar
                anchors.left: parent.left
                anchors.bottom: parent.bottom
                height: Style.space(3)
                width: parent.width * rowDeleteBtn.progress
                color: root.bar ? root.bar.urgent : Color.urgent
                radius: Style.cornerRadius
                visible: rowDeleteBtn.progress > 0
                z: 10
              }

              Rectangle {
                id: clearTintOverlay
                anchors.fill: parent
                radius: itemRow.radius
                color: root.clearChargeColor
                opacity: root.clearProgress * 0.16
                visible: root.clearProgress > 0 && delegateRoot.isTargetedByClear
                z: 0
              }

              Rectangle {
                id: clearLaserBar
                anchors.left: parent.left
                anchors.bottom: parent.bottom
                height: Style.space(3)
                width: parent.width * root.clearProgress
                color: root.clearChargeColor
                radius: Style.cornerRadius
                visible: root.clearProgress > 0 && delegateRoot.isTargetedByClear
                z: 10
              }

              Component.onCompleted: {
                if (delegateRoot.isJustCompleted) {
                  justCompletedAnim.restart()
                }
              }

              Connections {
                target: delegateRoot
                function onIsJustCompletedChanged() {
                  if (delegateRoot.isJustCompleted) {
                    justCompletedAnim.restart()
                  }
                }
              }

              SequentialAnimation {
                id: justCompletedAnim
                PropertyAction { target: rowSlideTranslate; property: "y"; value: -Style.space(16) }
                NumberAnimation { target: rowSlideTranslate; property: "y"; to: 0; duration: 260; easing.type: Easing.OutBack }
              }

              Behavior on color { enabled: !root._suppressRowTransitions; ColorAnimation { duration: 150 } }

              Behavior on implicitHeight {
                enabled: !root._suppressRowTransitions
                NumberAnimation {
                  id: itemRowHeightAnim
                  duration: 200
                  easing.type: Easing.OutCubic
                  onRunningChanged: {
                    if (!running && itemRow.isExpanded) {
                      root.ensureTaskVisible(delegateRoot.index, true)
                    }
                  }
                }
              }

              HoverHandler {
                id: rowHoverHandler
              }

              onIsExpandedChanged: {
                if (itemRow.isExpanded) {
                  if (expandedDetailsLoader.item && expandedDetailsLoader.item.descAreaInstance) {
                    root.descArea = expandedDetailsLoader.item.descAreaInstance
                  }
                  var profs = root.allSortedProfiles
                  var curIdx = profs.indexOf(itemRow.modelData.profile)
                  if (curIdx >= 0) {
                    root.expandedProfileIndex = curIdx
                    Qt.callLater(function() {
                      if (typeof itemRow.ensureReassignProfileVisible === "function") {
                        itemRow.ensureReassignProfileVisible(curIdx)
                      }
                    })
                  }
                } else if (root.descArea && expandedDetailsLoader.item && root.descArea === expandedDetailsLoader.item.descAreaInstance) {
                  root.descArea = null
                }
              }

              function toggleExpand() {
                root.savePendingNotes()
                root.keyboardNavActive = false
                root.cursorIndex = delegateRoot.index
                root.focusSection = "tasks"
                root.cursorActive = true
                if (itemRow.isExpanded) {
                  root.expandedTaskId = -1
                  root.expandedViaKeyboard = false
                  root.expandedSubSection = "header"
                } else {
                  root.expandedTaskId = itemRow.modelData.id
                  root.expandedViaKeyboard = true
                  root.expandedSubSection = "header"
                  root.ensureTaskVisible(delegateRoot.index, true)
                }
              }

              MouseArea {
                id: rowMouseArea
                anchors.left: parent.left
                anchors.right: parent.right
                anchors.top: parent.top
                height: itemRow.isExpanded ? (itemHeaderCol.height + Style.space(16)) : parent.height
                hoverEnabled: true
                cursorShape: Qt.PointingHandCursor
                onPositionChanged: {
                  if (!root.mouseMovementDetected) {
                    root.mouseMovementDetected = true
                  }
                  if (root.keyboardNavActive) {
                    root.keyboardNavActive = false
                  }
                }
                onClicked: {
                  itemRow.toggleExpand()
                }
              }

              // Right-click anywhere on the row opens the task context menu.
              // Accepting only the right button lets every left-click action
              // (checkbox, chips, drawer fields) pass through untouched.
              MouseArea {
                anchors.fill: parent
                acceptedButtons: Qt.RightButton
                hoverEnabled: false
                z: 50
                onClicked: function(mouse) {
                  var p = mapToItem(root, mouse.x, mouse.y)
                  root.openTaskMenuAt(delegateRoot.index, p.x, p.y)
                }
              }

              Column {
                id: expandedContent
                anchors.left: parent.left
                anchors.leftMargin: Style.space(10)
                anchors.right: parent.right
                anchors.rightMargin: Style.space(10)
                anchors.top: itemRow.isExpanded ? parent.top : undefined
                anchors.topMargin: itemRow.isExpanded ? Style.space(8) : 0
                anchors.verticalCenter: !itemRow.isExpanded ? parent.verticalCenter : undefined
                height: implicitHeight
                spacing: Style.space(6)

                // Primary header block (Title + Actions + Chips if present)
                Column {
                  id: itemHeaderCol
                  width: parent.width
                  height: implicitHeight
                  spacing: Style.space(3)

                  // Row 1: Checkbox + Full-width Title + Action buttons
                  Item {
                    id: titleRowItem
                    width: parent.width

                    // The expanded drawer reveals the whole title by wrapping it
                    // across lines. When it does, the checkbox and the action
                    // buttons stay pinned to the FIRST line (firstLineCenterY)
                    // instead of floating to the wrapped block's vertical center.
                    // Anchors cannot target a raw y offset, so they anchor to
                    // parent and carry firstLineCenterOffset instead.
                    readonly property bool titleWraps: titleLabel.visible && titleLabel.lineCount > 1
                    readonly property real firstLineHeight: titleLabel.lineCount > 0 ? (titleLabel.height / titleLabel.lineCount) : Style.space(22)
                    readonly property real firstLineCenterY: titleLabel.y + firstLineHeight / 2
                    readonly property real firstLineCenterOffset: titleWraps ? (firstLineCenterY - height / 2) : 0

                    implicitHeight: Math.max(Style.space(22), Math.max(checkBtn.implicitHeight, Math.max(titleLabel.implicitHeight, Math.max(titleEditorLoader.implicitHeight, rowActions.implicitHeight))))
                    height: implicitHeight

                    // Checkbox on the left
                    Ui.TaskCheck {
                      id: checkBtn
                      anchors.left: parent.left
                      anchors.verticalCenter: parent.verticalCenter
                      anchors.verticalCenterOffset: titleRowItem.firstLineCenterOffset
                      checked: itemRow.isDone
                      isOverdue: itemRow.isOverdueTask
                      isDueToday: itemRow.isDueTodayTask
                      animateTransitions: !root._suppressRowTransitions
                      bar: root.bar
                      barForeground: root.barForeground
                      warningColor: root.warningColor
                      onClicked: {
                        root.keyboardNavActive = false
                        root.cursorIndex = delegateRoot.index
                        root.focusSection = "tasks"
                        root.toggleTodo(itemRow.modelData.id)
                      }
                    }

                    // Indicators and action buttons
                    Row {
                      id: rowActions
                      anchors.right: parent.right
                      anchors.verticalCenter: parent.verticalCenter
                      anchors.verticalCenterOffset: titleRowItem.firstLineCenterOffset
                      spacing: Style.space(4)

                      // Expand / Collapse details button
                      PanelActionButton {
                        id: rowExpandBtn
                        anchors.verticalCenter: parent.verticalCenter
                        size: Style.space(22)
                        iconText: itemRow.isExpanded ? "󰅃" : "󰅀"
                        fontSize: Style.font.caption
                        fontFamily: root.bar ? root.bar.fontFamily : Style.font.family
                        foreground: root.secondaryText
                        hoverColor: Color.accent
                        tooltipText: ""
                        onClicked: {
                          itemRow.toggleExpand()
                        }

                        HoverHandler { id: rowExpandHover }
                        Ui.ShortcutToolTip {
                          visible: rowExpandHover.hovered
                          description: itemRow.isExpanded ? "Hide details" : "Show notes & reminders"
                          shortcut: "Enter"
                          fontFamily: root.bar ? root.bar.fontFamily : Style.font.family
                        }
                      }

                      // Edit title button
                      PanelActionButton {
                        id: rowEditBtn
                        anchors.verticalCenter: parent.verticalCenter
                        size: Style.space(22)
                        iconText: "󰏫"
                        fontSize: Style.font.caption
                        fontFamily: root.bar ? root.bar.fontFamily : Style.font.family
                        foreground: root.secondaryText
                        hoverColor: Color.accent
                        tooltipText: ""
                        onClicked: {
                          root.cursorIndex = delegateRoot.index
                          root.focusSection = "tasks"
                          root.cursorActive = true
                          root.startEditingTask(itemRow.modelData.id)
                        }

                        HoverHandler { id: rowEditHover }
                        Ui.ShortcutToolTip {
                          visible: rowEditHover.hovered
                          description: "Edit title"
                          shortcut: "r / F2"
                          fontFamily: root.bar ? root.bar.fontFamily : Style.font.family
                        }
                      }

                      // Remove button (hold-to-confirm)
                      Ui.HoldActionButton {
                        id: rowDeleteBtn
                        anchors.verticalCenter: parent.verticalCenter
                        compactSize: Style.space(22)
                        iconText: "󰅙"
                        iconSize: Style.font.caption
                        fontFamily: root.bar ? root.bar.fontFamily : Style.font.family
                        foreground: rowDeleteBtn.progress > 0 ? (root.bar ? root.bar.urgent : Color.urgent) : root.secondaryText
                        accent: root.bar ? root.bar.urgent : Color.urgent
                        tooltipText: ""
                        visualsEnabled: false
                        holdDuration: root.holdDuration
                        chargeColor: root.bar ? root.bar.urgent : Color.urgent
                        onConfirmed: root.removeTodo(itemRow.modelData.id)

                        HoverHandler { id: rowDeleteHover }
                        Ui.ShortcutToolTip {
                          visible: rowDeleteHover.hovered
                          description: "Hold to delete task"
                          shortcut: "Hold x"
                          fontFamily: root.bar ? root.bar.fontFamily : Style.font.family
                        }
                      }
                    }

                    // Inline profile indicator (shown when viewing "all" and task has no chips)
                    Text {
                      id: profInlineLabel
                      visible: root.currentFilter === "all" && Boolean(itemRow.modelData.profile) && !itemRow.hasChips
                      anchors.right: rowActions.left
                      anchors.rightMargin: Style.space(6)
                      anchors.verticalCenter: parent.verticalCenter
                      anchors.verticalCenterOffset: titleRowItem.firstLineCenterOffset
                      verticalAlignment: Text.AlignVCenter
                      width: Math.min(implicitWidth, parent.width * 0.28)
                      text: "#" + (itemRow.modelData.profile || "")
                      color: root.secondaryText
                      opacity: itemRow.isDone ? 0.7 : 1.0
                      font.family: root.bar ? root.bar.fontFamily : Style.font.family
                      font.pixelSize: Style.space(8.5)
                      elide: Text.ElideRight
                      horizontalAlignment: Text.AlignRight

                      HoverHandler { id: profInlineHover }
                      PanelToolTip {
                        visible: profInlineHover.hovered && profInlineLabel.truncated
                        text: "#" + (itemRow.modelData.profile || "")
                        fontFamily: root.bar ? root.bar.fontFamily : Style.font.family
                      }
                    }

                    // Title text (stretches cleanly between checkBtn and profInlineLabel/rowActions)
                    // Collapsed: one line, elided, full text via tooltip on mouse hover
                    // and gentle left-panning marquee on sustained keyboard focus.
                    // Expanded: wraps across the full drawer width so the whole title is
                    // readable instead of truncated.
                    Ui.MarqueeText {
                      id: titleLabel
                      visible: root.editingTaskId !== itemRow.modelData.id
                      anchors.left: checkBtn.right
                      anchors.leftMargin: Style.space(8)
                      anchors.right: profInlineLabel.visible ? profInlineLabel.left : rowActions.left
                      anchors.rightMargin: Style.space(6)
                      anchors.verticalCenter: parent.verticalCenter
                      verticalAlignment: itemRow.isExpanded ? Text.AlignTop : Text.AlignVCenter
                      text: TodoStore.capitalizeTitle(itemRow.modelData.title || "")
                      color: itemRow.isDone ? root.secondaryText : root.barForeground
                      opacity: itemRow.isDone ? 0.85 : 1.0
                      font.family: root.bar ? root.bar.fontFamily : Style.font.family
                      font.pixelSize: Style.font.caption
                      font.bold: itemRow.isHeaderFocused
                      wrapMode: itemRow.isExpanded ? Text.Wrap : Text.NoWrap
                      elide: itemRow.isExpanded ? Text.ElideNone : Text.ElideRight
                      marqueeActive: itemRow.isHeaderFocused
                        && root.keyboardNavActive
                        && !itemRow.isExpanded
                        && !itemRow.isEditing
                        && !root.activeFocusBlocked
                        && !root.showTaskMenu
                        && rowDeleteBtn.progress === 0
                        && !(titleHover.hovered || titleClickArea.containsMouse)
                      fadeColor: root.focusedRowColor
                      suppressTransitions: root._suppressRowTransitions

                      Behavior on opacity {
                        enabled: !root._suppressRowTransitions
                        NumberAnimation { duration: 180 }
                      }

                      Behavior on color {
                        enabled: !root._suppressRowTransitions
                        ColorAnimation { duration: 180 }
                      }

                      MouseArea {
                        id: titleClickArea
                        anchors.fill: parent
                        hoverEnabled: true
                        cursorShape: Qt.PointingHandCursor
                        onPositionChanged: {
                          if (!root.mouseMovementDetected) {
                            root.mouseMovementDetected = true
                          }
                          if (root.keyboardNavActive) {
                            root.keyboardNavActive = false
                          }
                        }
                        onDoubleClicked: {
                          root.keyboardNavActive = false
                          root.cursorIndex = delegateRoot.index
                          root.focusSection = "tasks"
                          root.cursorActive = true
                          root.startEditingTask(itemRow.modelData.id)
                        }
                        onClicked: {
                          itemRow.toggleExpand()
                        }
                      }

                      HoverHandler {
                        id: titleHover
                      }

                      PanelToolTip {
                        visible: !itemRow.isExpanded && (titleHover.hovered || titleClickArea.containsMouse) && titleLabel.truncated
                        text: TodoStore.capitalizeTitle(itemRow.modelData.title || "")
                        fontFamily: root.bar ? root.bar.fontFamily : Style.font.family
                      }
                    }

                    // Inline Title Editor (lazy-loaded only when editingTaskId matches)
                    Loader {
                      id: titleEditorLoader
                      active: itemRow.isEditing
                      visible: itemRow.isEditing
                      anchors.left: checkBtn.right
                      anchors.leftMargin: Style.space(8)
                      anchors.right: profInlineLabel.visible ? profInlineLabel.left : rowActions.left
                      anchors.rightMargin: Style.space(6)
                      anchors.verticalCenter: parent.verticalCenter
                      anchors.verticalCenterOffset: titleRowItem.firstLineCenterOffset
                      height: active ? implicitHeight : 0
                      sourceComponent: Component {
                        TextField {
                          id: titleEditor
                          width: parent ? parent.width : 0
                          font.family: root.bar ? root.bar.fontFamily : Style.font.family
                          font.pixelSize: Style.font.caption
                          color: root.barForeground
                          topPadding: Style.space(2)
                          bottomPadding: Style.space(2)
                          leftPadding: Style.space(6)
                          rightPadding: Style.space(6)
                          verticalAlignment: Text.AlignVCenter
                          background: BorderSurface {
                            color: Util.alpha(Color.accent, 0.08)
                            borderSpec: Border.flat(Color.accent, 1.5)
                            radius: Style.cornerRadius
                          }
                          Component.onCompleted: {
                            text = itemRow.modelData.title || ""
                            forceActiveFocus()
                            selectAll()
                          }
                          onAccepted: {
                            root.commitEditingTask(itemRow.modelData.id, text)
                          }
                          Keys.onEscapePressed: function(event) {
                            event.accepted = true
                            root.cancelEditingTask()
                          }
                          onActiveFocusChanged: {
                            if (!activeFocus && root.editingTaskId === itemRow.modelData.id) {
                              root.commitEditingTask(itemRow.modelData.id, text)
                            }
                          }
                        }
                      }
                    }

                    // Strikethrough line that sweeps from left to right on completion.
                    // Suppressed while the title wraps across several lines in the
                    // drawer: one rule cannot strike a paragraph, so a completed
                    // multi-line title relies on the dimmed text, the filled
                    // TaskCheck, and the row completion tint instead.
                    Rectangle {
                      id: strikeLine
                      anchors.left: titleLabel.left
                      anchors.verticalCenter: titleLabel.verticalCenter
                      height: Style.space(1.5)
                      radius: height / 2
                      color: itemRow.isDone ? root.secondaryText : "transparent"
                      visible: opacity > 0.01 && root.editingTaskId !== itemRow.modelData.id && !titleRowItem.titleWraps
                      opacity: itemRow.isDone ? 0.8 : 0.0
                      width: itemRow.isDone ? Math.min(titleLabel.contentWidth, titleLabel.width) : 0

                      Behavior on width {
                        enabled: !root._suppressRowTransitions
                        NumberAnimation { duration: 260; easing.type: Easing.OutCubic }
                      }
                      Behavior on opacity {
                        enabled: !root._suppressRowTransitions
                        NumberAnimation { duration: 160 }
                      }
                    }
                  }

                  // Row 2: Note preview line (visible when collapsed and notes exist)
                  Item {
                    id: notePreviewLine
                    width: parent.width
                    implicitHeight: (visible && !itemRow.isExpanded) ? Style.space(16) : 0
                    height: implicitHeight
                    visible: !itemRow.isExpanded && itemRow.hasNotes

                    Text {
                      anchors.left: parent.left
                      anchors.leftMargin: checkBtn.width + Style.space(8)
                      anchors.right: parent.right
                      anchors.rightMargin: Style.space(6)
                      anchors.verticalCenter: parent.verticalCenter
                      verticalAlignment: Text.AlignVCenter
                      text: (itemRow.modelData.description || "").replace(/[\r\n]+/g, " ").trim()
                      color: root.secondaryText
                      font.family: root.bar ? root.bar.fontFamily : Style.font.family
                      font.pixelSize: Style.space(8.5)
                      font.italic: true
                      elide: Text.ElideRight
                      maximumLineCount: 1

                      HoverHandler { id: notePreviewHover }
                      PanelToolTip {
                        visible: notePreviewHover.hovered
                        text: itemRow.modelData.description || ""
                        fontFamily: root.bar ? root.bar.fontFamily : Style.font.family
                      }
                    }
                  }

                  // Row 3 (Sub-line): Profile tag, Repo chip, and Tag chips (aligned under title)
                  Item {
                    id: metadataLine
                    width: parent.width
                    implicitHeight: (visible && !itemRow.isExpanded) ? Style.space(20) : 0
                    height: implicitHeight
                    visible: !itemRow.isExpanded && itemRow.hasBadges

                    // Profile indicator docked on the right
                    Text {
                      id: profLabel
                      visible: root.currentFilter === "all" && Boolean(itemRow.modelData.profile)
                      anchors.right: parent.right
                      anchors.verticalCenter: parent.verticalCenter
                      verticalAlignment: Text.AlignVCenter
                      width: Math.min(implicitWidth, parent.width * 0.3)
                      text: "#" + (itemRow.modelData.profile || "")
                      color: root.secondaryText
                      font.family: root.bar ? root.bar.fontFamily : Style.font.family
                      font.pixelSize: Style.space(8.5)
                      elide: Text.ElideRight
                      horizontalAlignment: Text.AlignRight

                      HoverHandler { id: profHover }
                      PanelToolTip {
                        visible: profHover.hovered && profLabel.truncated
                        text: "#" + (itemRow.modelData.profile || "")
                        fontFamily: root.bar ? root.bar.fontFamily : Style.font.family
                      }
                    }

                    // Chips row (Reminder, Repo, Tags) aligned under the title, with comfortable height
                    Item {
                      id: chipsContainer
                      anchors.left: parent.left
                      anchors.leftMargin: checkBtn.width + Style.space(8)
                      anchors.right: profLabel.visible ? profLabel.left : parent.right
                      anchors.rightMargin: profLabel.visible ? Style.space(6) : 0
                      anchors.verticalCenter: parent.verticalCenter
                      height: Style.space(20)
                      clip: true

                      Row {
                        id: chipsRow
                        anchors.left: parent.left
                        anchors.verticalCenter: parent.verticalCenter
                        spacing: Style.space(4)

                        // Due date chip (deadline indicator - squircle ticket, primary weight)
                        Ui.Chip {
                          id: dueBadge
                          visible: itemRow.dueDateState.valid && itemRow.formattedDueDate.length > 0
                          anchors.verticalCenter: parent.verticalCenter
                          variant: "time"
                          iconText: itemRow.dueDateState.isOverdue ? "󱫌" : "󰃭"
                          text: itemRow.formattedDueDate
                          isOverdue: itemRow.dueDateState.isOverdue
                          isDueToday: itemRow.dueDateState.isDueToday
                          isDone: itemRow.isDone
                          warningColor: root.warningColor
                          tooltipText: {
                            if (!itemRow.modelData.dueDate) return ""
                            var d = new Date(itemRow.modelData.dueDate)
                            var prefix = itemRow.dueDateState.isOverdue ? "Overdue deadline: " : (itemRow.dueDateState.isDueToday ? "Due today: " : "Deadline: ")
                            return prefix + (isNaN(d.getTime()) ? itemRow.modelData.dueDate : d.toLocaleString()) + "\nClick to configure due date"
                          }
                          maximumWidth: Style.space(120)
                          fontFamily: root.bar ? root.bar.fontFamily : Style.font.family
                          onClicked: {
                            root.savePendingNotes()
                            root.cursorIndex = delegateRoot.index
                            root.expandedTaskId = itemRow.modelData.id
                            root.expandedViaKeyboard = true
                            root.expandedSubSection = "dueDate"
                            root.expandedDueDateIndex = 0
                            root.ensureTaskVisible(delegateRoot.index, true)
                          }
                        }

                        // Reminder chip (scheduled alerts indicator - softer pill, secondary weight)
                        Ui.Chip {
                          id: remBadge
                          visible: itemRow.reminderState.hasReminders && itemRow.formattedReminderText.length > 0
                          anchors.verticalCenter: parent.verticalCenter
                          variant: "time"
                          cornerRadius: implicitHeight / 2
                          isSecondaryWeight: true
                          iconText: itemRow.reminderState.isFired ? "󰂛" : "󰥔"
                          text: itemRow.formattedReminderText
                          isOverdue: itemRow.reminderState.isOverdue
                          isDueToday: itemRow.reminderState.isDueToday
                          isMuted: itemRow.reminderState.isFired
                          isDone: itemRow.isDone
                          warningColor: root.warningColor
                          tooltipText: TodoStore.formatReminderTooltip(itemRow.modelData)
                          maximumWidth: Style.space(122)
                          fontFamily: root.bar ? root.bar.fontFamily : Style.font.family
                          onClicked: {
                            root.savePendingNotes()
                            root.cursorIndex = delegateRoot.index
                            root.expandedTaskId = itemRow.modelData.id
                            root.expandedViaKeyboard = true
                            root.expandedSubSection = "reminders"
                            root.expandedReminderIndex = 0
                            root.ensureTaskVisible(delegateRoot.index, true)
                          }
                        }

                        // Repo badge (displays clean name without owner, does not touch location)
                        Ui.Chip {
                          id: repoBadge
                          visible: Boolean(itemRow.modelData.repo)
                          anchors.verticalCenter: parent.verticalCenter
                          variant: "location"
                          iconText: "󰊤"
                          text: root.cleanRepoName(itemRow.modelData.repo)
                          tooltipText: {
                            var r = itemRow.modelData.repo || ""
                            var loc = itemRow.modelData.location
                            if (loc && loc.localPath) {
                              return "Repository: " + r + "\nPath: " + loc.localPath + "\nClick to open codebase in editor"
                            }
                            return "Repository: " + r
                          }
                          maximumWidth: Style.space(95)
                          fontFamily: root.bar ? root.bar.fontFamily : Style.font.family
                          onClicked: {
                            if (itemRow.modelData.location && itemRow.modelData.location.localPath) {
                              root.openCodebase(itemRow.modelData)
                            }
                          }
                        }

                        // Tag chips (pooled slots so tab switches update in-place without recreating delegates)
                        Repeater {
                          model: itemRow.tagSlotCount

                          Ui.Chip {
                            required property int index
                            readonly property string tagValue: (index >= 0 && index < itemRow.taskTags.length) ? String(itemRow.taskTags[index] || "") : ""
                            visible: tagValue.length > 0
                            anchors.verticalCenter: parent.verticalCenter
                            text: tagValue.length > 0 ? ("#" + tagValue) : ""
                            chipColor: root.secondaryText
                            maximumWidth: Style.space(65)
                            fontFamily: root.bar ? root.bar.fontFamily : Style.font.family
                          }
                        }
                      }
                    }
                  }
                }

                // Expanded Details Section (lazy-loaded only while expanded or fading out)
                Loader {
                  id: expandedDetailsLoader
                  active: itemRow.isExpanded || opacity > 0.01
                  visible: itemRow.isExpanded || opacity > 0.01
                  opacity: itemRow.isExpanded ? 1.0 : 0.0
                  width: parent.width
                  height: itemRow.isExpanded ? implicitHeight : 0

                  Behavior on opacity {
                    enabled: !root._suppressRowTransitions
                    NumberAnimation {
                      duration: 180
                      easing.type: Easing.OutCubic
                    }
                  }

                  sourceComponent: Component {
                    Column {
                      id: expandedDetailsCol
                      width: parent ? parent.width : 0
                      spacing: Style.space(6)
                      readonly property alias descAreaInstance: descArea

                      function ensureDueDateVisible(idx) {
                        if (dueDatePillsFlickable) {
                          dueDatePillsFlickable.ensureVisible(idx)
                        }
                      }

                      function ensureReminderVisible(idx) {
                        if (reminderPillsFlickable) {
                          reminderPillsFlickable.ensureVisible(idx)
                        }
                      }

                      function ensureReassignProfileVisible(idx) {
                        if (profReassignFlickable) {
                          if (idx < 0) profReassignFlickable.resetScroll()
                          else profReassignFlickable.ensureVisible(idx)
                        }
                      }

                      PanelSeparator { width: parent.width }

                // Description / Notes input (reusable multi-line TaskNotesArea component)
                TaskNotesArea {
                  id: descArea
                  width: parent.width
                  text: itemRow.modelData.description || ""
                  placeholderText: "Notes / description (Shift+Enter for newline)..."
                  bar: root.bar
                  foreground: root.barForeground
                  accentColor: Color.accent
                  isNavFocused: (root.expandedSubSection === "notes" && !editorActiveFocus)

                  Component.onCompleted: {
                    if (itemRow.isExpanded) {
                      root.descArea = descArea
                    }
                  }
                  onEditorActiveFocusChanged: {
                    if (editorActiveFocus) {
                      root.descArea = descArea
                      root.expandedSubSection = "notes"
                    }
                  }
                  onEscapePressed: {
                    root.savePendingNotes()
                    root.focusSection = "tasks"
                    root.cursorActive = true
                    root.expandedViaKeyboard = true
                    root.expandedSubSection = "notes"
                    if (root.descArea) {
                      if (typeof root.descArea.releaseFocus === "function") {
                        root.descArea.releaseFocus()
                      } else if (root.descArea.textArea) {
                        root.descArea.textArea.focus = false
                      }
                      root.descArea.focus = false
                    }
                    root.releaseFocus()
                  }
                  onSubmitted: {
                    root.focusSection = "tasks"
                    root.cursorActive = true
                    root.expandedViaKeyboard = true
                    root.expandedSubSection = "notes"
                    if (root.descArea) {
                      if (typeof root.descArea.releaseFocus === "function") {
                        root.descArea.releaseFocus()
                      } else if (root.descArea.textArea) {
                        root.descArea.textArea.focus = false
                      }
                      root.descArea.focus = false
                    }
                    root.releaseFocus()
                    root.savePendingNotes()
                  }
                  onTabPressed: function(direction) {
                    root.focusSection = "tasks"
                    root.cursorActive = true
                    root.expandedViaKeyboard = true
                    if (root.descArea) {
                      if (typeof root.descArea.releaseFocus === "function") {
                        root.descArea.releaseFocus()
                      } else if (root.descArea.textArea) {
                        root.descArea.textArea.focus = false
                      }
                      root.descArea.focus = false
                    }
                    root.releaseFocus()
                    root.savePendingNotes()
                    root.handleTab(direction)
                  }
                  Component.onDestruction: {
                    if (root.descArea === descArea) {
                      root.descArea = null
                    }
                  }
                  onSaved: function(newText) {
                    if (itemRow.modelData && newText !== (itemRow.modelData.description || "")) {
                      root.updateTodo(itemRow.modelData.id, {
                        description: newText,
                        updatedAt: itemRow.modelData.updatedAt
                      })
                    }
                  }
                }

                // Due Date Presets Row (Compact single-line horizontal scrollable row with auto-scroll)
                Item {
                  id: dueDateContainer
                  width: parent.width
                  implicitHeight: Style.space(26)

                  Row {
                    id: dueDateLabelRow
                    width: Style.space(66)
                    anchors.left: parent.left
                    anchors.top: parent.top
                    anchors.topMargin: (Style.space(22) - implicitHeight) / 2
                    spacing: Style.space(4)

                    Text {
                      anchors.verticalCenter: parent.verticalCenter
                      text: "󰃭 Due:"
                      color: (root.expandedSubSection === "dueDate") ? Color.accent : Color.muted
                      font.family: root.bar ? root.bar.fontFamily : Style.font.family
                      font.pixelSize: Style.space(9.5)
                      font.bold: root.expandedSubSection === "dueDate"
                    }
                  }

                  Ui.ReminderPills {
                    id: dueDatePillsFlickable
                    anchors.left: dueDateLabelRow.right
                    anchors.leftMargin: Style.space(4)
                    anchors.right: parent.right
                    anchors.top: parent.top
                    anchors.bottom: parent.bottom
                    iconText: "󰃭"
                    fadeColor: root.expandedCardColor
                    presets: root.dueDatePresets
                    formatSelected: TodoStore.formatDueDate
                    selectedValue: itemRow.modelData.dueDate || ""
                    hasReminder: Boolean(itemRow.modelData.dueDate)
                    focusedIndex: root.expandedDueDateIndex
                    isNavFocused: root.expandedSubSection === "dueDate"
                    bar: root.bar
                    barForeground: root.barForeground
                    onReminderSelected: function(val, idx, pIdx) {
                      root.expandedDueDateIndex = idx
                      itemRow.ensureDueDateVisible(idx)
                      root.updateTodo(itemRow.modelData.id, { dueDate: val })
                    }
                    onCustomSelected: function(idx) {
                      root.expandedDueDateIndex = idx
                      itemRow.ensureDueDateVisible(idx)
                      root.openCustomDatePicker(itemRow.modelData)
                    }
                    onClearSelected: function(idx) {
                      root.expandedDueDateIndex = idx
                      itemRow.ensureDueDateVisible(idx)
                      root.updateTodo(itemRow.modelData.id, { dueDate: null })
                    }
                  }
                }

                // Reminder Presets Row (Compact single-line horizontal scrollable row with auto-scroll)
                Item {
                  id: reminderContainer
                  width: parent.width
                  implicitHeight: Style.space(26)

                  Row {
                    id: reminderLabelRow
                    width: Style.space(66)
                    anchors.left: parent.left
                    anchors.top: parent.top
                    anchors.topMargin: (Style.space(22) - implicitHeight) / 2
                    spacing: Style.space(4)

                    Text {
                      anchors.verticalCenter: parent.verticalCenter
                      text: (itemRow.modelData.reminders && itemRow.modelData.reminders.length > 1) ? "󰥔 Reminders:" : "󰥔 Reminder:"
                      color: (root.expandedSubSection === "reminders") ? Color.accent : Color.muted
                      font.family: root.bar ? root.bar.fontFamily : Style.font.family
                      font.pixelSize: Style.space(9.5)
                      font.bold: root.expandedSubSection === "reminders"
                    }
                  }

                  Ui.ReminderPills {
                    id: reminderPillsFlickable
                    anchors.left: reminderLabelRow.right
                    anchors.leftMargin: Style.space(4)
                    anchors.right: parent.right
                    anchors.top: parent.top
                    anchors.bottom: parent.bottom
                    iconText: "󰥔"
                    fadeColor: root.expandedCardColor
                    presets: root.reminderPresets
                    reminders: (itemRow.modelData.reminders && itemRow.modelData.reminders.length > 0)
                      ? itemRow.modelData.reminders
                      : (itemRow.modelData.reminder ? [{ id: "rem_" + itemRow.modelData.id + "_0", time: itemRow.modelData.reminder }] : [])
                    selectedValue: (itemRow.modelData.reminder && itemRow.modelData.reminder.preset) ? itemRow.modelData.reminder.preset : (itemRow.modelData.reminder || "")
                    hasReminder: Boolean(itemRow.modelData.reminder || (itemRow.modelData.reminders && itemRow.modelData.reminders.length > 0))
                    focusedIndex: root.expandedReminderIndex
                    isNavFocused: root.expandedSubSection === "reminders"
                    bar: root.bar
                    barForeground: root.barForeground
                    onReminderSelected: function(val, idx, pIdx) {
                      root.expandedReminderIndex = idx
                      itemRow.ensureReminderVisible(idx)
                      var freshRem = (typeof TodoStore !== "undefined" && typeof TodoStore.computePresetReminder === "function" && typeof pIdx === "number")
                        ? TodoStore.computePresetReminder(pIdx)
                        : val
                      root.addReminder(itemRow.modelData.id, freshRem)
                    }
                    onCustomSelected: function(idx) {
                      root.expandedReminderIndex = idx
                      itemRow.ensureReminderVisible(idx)
                      root.openCustomReminderPicker(itemRow.modelData, "")
                    }
                    onReminderClicked: function(item, idx) {
                      root.expandedReminderIndex = idx
                      itemRow.ensureReminderVisible(idx)
                      root.openCustomReminderPicker(itemRow.modelData, (item && item.time) ? item.time : item)
                    }
                    onRemoveReminderRequested: function(remId, idx) {
                      root.removeReminder(itemRow.modelData.id, remId)
                    }
                    onClearSelected: function(idx) {
                      root.expandedReminderIndex = 0
                      itemRow.ensureReminderVisible(0)
                      root.clearReminders(itemRow.modelData.id)
                    }
                  }
                }

                // Profile selector row (Compact single-line horizontal scrollable row with auto-scroll)
                Item {
                  id: profReassignContainer
                  width: parent.width
                  implicitHeight: Style.space(26)

                  Row {
                    id: profLabelRow
                    width: Style.space(66)
                    anchors.left: parent.left
                    anchors.top: parent.top
                    anchors.topMargin: (Style.space(22) - implicitHeight) / 2
                    spacing: Style.space(4)

                    Text {
                      anchors.verticalCenter: parent.verticalCenter
                      text: "Profile:"
                      color: (root.expandedSubSection === "profiles") ? Color.accent : Color.muted
                      font.family: root.bar ? root.bar.fontFamily : Style.font.family
                      font.pixelSize: Style.space(9.5)
                      font.bold: root.expandedSubSection === "profiles"
                    }
                  }

                  // Profile Search Chip (Loop 󰍉) as first chip, separated from the list of profiles
                  Rectangle {
                    id: profSearchChip
                    anchors.left: profLabelRow.right
                    anchors.leftMargin: Style.space(4)
                    anchors.top: parent.top
                    anchors.topMargin: (Style.space(22) - height) / 2
                    width: Style.space(22)
                    height: Style.space(20)
                    implicitWidth: Style.space(22)
                    implicitHeight: Style.space(20)
                    radius: height / 2
                    readonly property bool isSearchNavFocused: (root.expandedSubSection === "profiles") && (root.expandedProfileIndex === -1)
                    readonly property bool isSearchActive: (root.activeSearchTaskId === itemRow.modelData.id) && (root.activeSearchMode === "profile")
                    color: isSearchActive
                      ? Color.accent
                      : (isSearchNavFocused ? Util.alpha(Color.accent, 0.25) : (profSearchHover.hovered ? Util.alpha(Color.accent, 0.12) : Color.menu.background))
                    border.color: (isSearchNavFocused || isSearchActive) ? Color.accent : Color.menu.border
                    border.width: (isSearchNavFocused || isSearchActive) ? 1.5 : 1
                    scale: isSearchNavFocused ? 1.05 : 1.0
                    Behavior on scale { NumberAnimation { duration: 80 } }

                    Text {
                      anchors.centerIn: parent
                      text: "󰍉"
                      color: profSearchChip.isSearchActive ? "white" : (profSearchChip.isSearchNavFocused ? Color.accent : root.secondaryText)
                      font.family: root.bar ? root.bar.fontFamily : Style.font.family
                      font.pixelSize: Style.font.caption
                    }

                    HoverHandler {
                      id: profSearchHover
                    }

                    PanelToolTip {
                      visible: profSearchHover.hovered
                      text: "Search or add profile (/)"
                      fontFamily: root.bar ? root.bar.fontFamily : Style.font.family
                    }

                    MouseArea {
                      anchors.fill: parent
                      hoverEnabled: true
                      cursorShape: Qt.PointingHandCursor
                      onClicked: {
                        if (profSearchChip.isSearchActive) {
                          root.closeTaskSearch()
                        } else {
                          root.expandedProfileIndex = -1
                          root.openTaskSearch(itemRow.modelData.id, "profile")
                        }
                      }
                    }
                  }

                  // Subtle divider separating search chip from profile list
                  Rectangle {
                    id: profDivider
                    anchors.left: profSearchChip.right
                    anchors.leftMargin: Style.space(4)
                    anchors.verticalCenter: profSearchChip.verticalCenter
                    width: 1
                    height: Style.space(12)
                    color: Util.alpha(root.barForeground || Color.foreground, 0.15)
                  }

                  Ui.ProfileSelector {
                    id: profReassignFlickable
                    anchors.left: profDivider.right
                    anchors.leftMargin: Style.space(4)
                    anchors.right: parent.right
                    anchors.top: parent.top
                    anchors.bottom: parent.bottom
                    fadeColor: root.expandedCardColor
                    store: root.store
                    profiles: root.allSortedProfiles
                    selectedProfile: itemRow.modelData.profile || ""
                    focusedIndex: root.expandedProfileIndex
                    isNavFocused: (root.expandedSubSection === "profiles") && (root.expandedProfileIndex >= 0)
                    bar: root.bar
                    barForeground: root.barForeground
                    onProfileSelected: function(prof, idx) {
                      root.expandedProfileIndex = idx
                      itemRow.ensureReassignProfileVisible(idx)
                      root.updateTodo(itemRow.modelData.id, { profile: prof })
                    }
                  }
                }

                // Autocomplete Search Box for Profiles (lazy-loaded only while active)
                Loader {
                  id: profSearchBoxLoader
                  active: (root.activeSearchTaskId === itemRow.modelData.id) && (root.activeSearchMode === "profile")
                  visible: active
                  width: parent.width
                  height: active ? implicitHeight : 0
                  sourceComponent: Component {
                    Ui.TagProfileSearchBox {
                      id: profSearchBox
                      width: parent ? parent.width : 0
                      mode: "profile"
                      store: root.store
                      bar: root.bar
                      currentProfile: itemRow.modelData.profile || ""
                      onProfileSelected: function(prof) {
                        root.closeTaskSearch()
                        root.updateTodo(itemRow.modelData.id, { profile: prof })
                      }
                      onClosed: {
                        root.closeTaskSearch()
                        if (root.expandedSubSection === "profiles") {
                          root.expandedProfileIndex = -1
                        }
                      }
                    }
                  }
                }

                // Location & Codebase Context Row (if task has location or repo)
                Item {
                  width: parent.width
                  implicitHeight: Math.max(locRow.implicitHeight, openLocBtn.implicitHeight)
                  visible: Boolean(itemRow.modelData.location || itemRow.modelData.repo)

                  Row {
                    id: locRow
                    anchors.left: parent.left
                    anchors.right: openLocBtn.visible ? openLocBtn.left : parent.right
                    anchors.rightMargin: openLocBtn.visible ? Style.space(6) : 0
                    anchors.verticalCenter: parent.verticalCenter
                    spacing: Style.space(6)

                    Text {
                      anchors.verticalCenter: parent.verticalCenter
                      text: "󰉋 Target:"
                      color: root.secondaryText
                      font.family: root.bar ? root.bar.fontFamily : Style.font.family
                      font.pixelSize: Style.space(9.5)
                    }

                    Ui.Chip {
                      anchors.verticalCenter: parent.verticalCenter
                      variant: "location"
                      iconText: (itemRow.modelData.location && itemRow.modelData.location.repo) ? "󰊤" : "󰉋"
                      text: {
                        var loc = itemRow.modelData.location
                        if (loc) {
                          if (loc.repo) {
                            var str = loc.repo
                            if (loc.subpath) str += "/" + loc.subpath
                            return str
                          }
                          return loc.localPath || ""
                        }
                        return itemRow.modelData.repo || ""
                      }
                      tooltipText: {
                        var loc = itemRow.modelData.location
                        if (loc && loc.localPath) {
                          return "Target path: " + loc.localPath + "\nClick to open codebase in editor"
                        }
                        return ""
                      }
                      maximumWidth: openLocBtn.visible ? Math.max(Style.space(80), parent.width - openLocBtn.width - Style.space(70)) : Style.space(260)
                      fontFamily: root.bar ? root.bar.fontFamily : Style.font.family
                      onClicked: {
                        if (itemRow.modelData.location && itemRow.modelData.location.localPath) {
                          root.openCodebase(itemRow.modelData)
                        }
                      }
                    }
                  }

                  // Open Codebase Button
                  Button {
                    id: openLocBtn
                    visible: Boolean(itemRow.modelData.location && itemRow.modelData.location.localPath)
                    anchors.right: parent.right
                    anchors.verticalCenter: parent.verticalCenter
                    iconText: "󰅩"
                    text: "Codebase"
                    fontSize: Style.space(9)
                    fontFamily: root.bar ? root.bar.fontFamily : Style.font.family
                    bordered: true
                    hasCursor: (root.expandedSubSection === "codebase")
                    tooltipText: "Open codebase directory in editor"
                    onClicked: {
                      root.openCodebase(itemRow.modelData)
                    }
                  }
                }

                // Tags Context Row (Always visible in expanded drawer to allow adding and managing tags)
                Item {
                  id: tagsContainer
                  width: parent.width
                  implicitHeight: Math.max(Style.space(22), tagsFlow.implicitHeight)

                  Flow {
                    id: tagsFlow
                    width: parent.width
                    spacing: Style.space(5)

                    Item {
                      width: tagLabel.implicitWidth
                      height: Style.space(20)

                      Text {
                        id: tagLabel
                        anchors.verticalCenter: parent.verticalCenter
                        text: "󰓹 Tags:"
                        color: (root.expandedSubSection === "tags") ? Color.accent : Color.muted
                        font.family: root.bar ? root.bar.fontFamily : Style.font.family
                        font.pixelSize: Style.space(9.5)
                        font.bold: root.expandedSubSection === "tags"
                      }
                    }

                    // Tag Search Chip (Loop 󰍉) as first chip, separated from the list of tags
                    Rectangle {
                      id: tagSearchChip
                      width: Style.space(22)
                      height: Style.space(20)
                      implicitWidth: Style.space(22)
                      implicitHeight: Style.space(20)
                      radius: height / 2
                      readonly property bool isSearchNavFocused: (root.expandedSubSection === "tags") && (root.expandedTagIndex === -1)
                      readonly property bool isSearchActive: (root.activeSearchTaskId === itemRow.modelData.id) && (root.activeSearchMode === "tag")
                      color: isSearchActive
                        ? Color.accent
                        : (isSearchNavFocused ? Util.alpha(Color.accent, 0.25) : (tagSearchHover.hovered ? Util.alpha(Color.accent, 0.12) : Color.menu.background))
                      border.color: (isSearchNavFocused || isSearchActive) ? Color.accent : Color.menu.border
                      border.width: (isSearchNavFocused || isSearchActive) ? 1.5 : 1
                      scale: isSearchNavFocused ? 1.05 : 1.0
                      Behavior on scale { NumberAnimation { duration: 80 } }

                      Text {
                        anchors.centerIn: parent
                        text: "󰍉"
                        color: tagSearchChip.isSearchActive ? "white" : (tagSearchChip.isSearchNavFocused ? Color.accent : root.secondaryText)
                        font.family: root.bar ? root.bar.fontFamily : Style.font.family
                        font.pixelSize: Style.font.caption
                      }

                      HoverHandler {
                        id: tagSearchHover
                      }

                      PanelToolTip {
                        visible: tagSearchHover.hovered
                        text: "Search or add tag (/)"
                        fontFamily: root.bar ? root.bar.fontFamily : Style.font.family
                      }

                      MouseArea {
                        anchors.fill: parent
                        hoverEnabled: true
                        cursorShape: Qt.PointingHandCursor
                        onClicked: {
                          if (tagSearchChip.isSearchActive) {
                            root.closeTaskSearch()
                          } else {
                            root.expandedTagIndex = -1
                            root.openTaskSearch(itemRow.modelData.id, "tag")
                          }
                        }
                      }
                    }

                    // Subtle divider separating search chip from tag list
                    Item {
                      id: tagDividerWrapper
                      width: Style.space(5)
                      height: Style.space(20)

                      Rectangle {
                        id: tagDivider
                        width: 1
                        height: Style.space(12)
                        anchors.centerIn: parent
                        color: Util.alpha(root.barForeground || Color.foreground, 0.15)
                      }
                    }

                    Repeater {
                      model: itemRow.modelData.tags || []

                      Ui.Chip {
                        required property string modelData
                        required property int index
                        readonly property bool isChipNavFocused: (root.expandedSubSection === "tags") && (root.expandedTagIndex === index)
                        text: "#" + modelData
                        variant: "tag"
                        removable: true
                        chipColor: isChipNavFocused ? Color.accent : root.secondaryText
                        textColor: isChipNavFocused ? Color.accent : root.secondaryText
                        maximumWidth: Style.space(100)
                        fontFamily: root.bar ? root.bar.fontFamily : Style.font.family
                        onRemoved: {
                          root.removeTagFromTask(itemRow.modelData.id, modelData)
                        }
                      }
                    }
                  }
                }

                // Autocomplete Search Box for Tags (lazy-loaded only while active)
                Loader {
                  id: tagSearchBoxLoader
                  active: (root.activeSearchTaskId === itemRow.modelData.id) && (root.activeSearchMode === "tag")
                  visible: active
                  width: parent.width
                  height: active ? implicitHeight : 0
                  sourceComponent: Component {
                    Ui.TagProfileSearchBox {
                      id: tagSearchBox
                      width: parent ? parent.width : 0
                      mode: "tag"
                      store: root.store
                      bar: root.bar
                      currentTags: itemRow.modelData.tags || []
                      onTagSelected: function(tag) {
                        root.closeTaskSearch()
                        root.addTagToTask(itemRow.modelData.id, tag)
                      }
                      onClosed: {
                        root.closeTaskSearch()
                        if (root.expandedSubSection === "tags") {
                          root.expandedTagIndex = -1
                        }
                      }
                    }
                  }
                }
              }
            }
          }
          }
          }

            PanelSeparator {
              id: rowSep
              anchors.top: itemRow.bottom
              anchors.topMargin: Style.space(2)
              anchors.left: parent.left
              anchors.right: parent.right
              anchors.leftMargin: Style.space(10)
              anchors.rightMargin: Style.space(10)
              strength: 0.08
              foreground: root.barForeground || Color.foreground
              visible: delegateRoot.showRowSep
            }
          }
        }
      }
      }
    }

    Column {
      id: bottomSection
      anchors.bottom: parent.bottom
      anchors.left: parent.left
      anchors.right: parent.right
      spacing: Style.space(8)

      PanelSeparator { width: parent.width }

      // Footer quick actions (consistent across all profile tabs)
      Item {
        id: footerContainer
      width: parent.width
      implicitHeight: Math.max(clearBtn.implicitHeight, quickAddBtn.implicitHeight)

      Ui.HoldActionButton {
        id: clearBtn
        anchors.left: parent.left
        anchors.verticalCenter: parent.verticalCenter
        iconText: "󰃢"
        text: "Clear"
        enabled: root.completedCount > 0
        opacity: root.completedCount > 0 ? 1.0 : 0.45
        fontSize: Style.font.caption
        fontFamily: root.bar ? root.bar.fontFamily : Style.font.family
        hasCursor: root.cursorActive && (root.focusSection === "footer") && (root.footerButtonIndex === 0)
        tooltipText: ""
        holdDuration: root.holdDuration
        chargeColor: Color.accent
        onConfirmed: root.clearCompleted(root.currentFilter)

        Behavior on opacity { NumberAnimation { duration: 120 } }

        HoverHandler { id: clearBtnHover }
        Ui.ShortcutToolTip {
          visible: clearBtnHover.hovered
          description: root.completedCount === 0
            ? "No completed tasks to clear"
            : (root.currentFilter === "all"
                ? "Hold to archive and clear completed tasks"
                : ("Hold to archive and clear completed tasks in #" + root.currentFilter))
          shortcut: "Hold c"
          fontFamily: root.bar ? root.bar.fontFamily : Style.font.family
        }
      }

      // Middle slot: instant in-panel feedback pill (0ms) or subtle key hint
      Item {
        id: footerCenterSlot
        anchors.left: clearBtn.right
        anchors.right: quickAddBtn.left
        anchors.leftMargin: Style.space(8)
        anchors.rightMargin: Style.space(8)
        anchors.verticalCenter: parent.verticalCenter
        implicitHeight: Math.max(footerFeedbackPill.implicitHeight, footerHintText.implicitHeight)

        Rectangle {
          id: footerFeedbackPill
          visible: root.feedbackMessage.length > 0
          anchors.centerIn: parent
          width: Math.min(parent.width, footerFeedbackContent.implicitWidth + Style.space(14))
          implicitHeight: footerFeedbackContent.implicitHeight + Style.space(6)
          radius: Style.cornerRadius * 0.4
          color: Util.alpha(Color.accent, 0.16)
          border.width: 1
          border.color: Util.alpha(Color.accent, 0.45)

          Row {
            id: footerFeedbackContent
            anchors.centerIn: parent
            spacing: Style.space(5)

            Text {
              id: footerFeedbackIcon
              anchors.verticalCenter: parent.verticalCenter
              text: root.feedbackIcon
              color: Color.accent
              font.family: root.bar ? root.bar.fontFamily : Style.font.family
              font.pixelSize: Style.font.caption * 0.95
            }

            Text {
              id: footerFeedbackText
              anchors.verticalCenter: parent.verticalCenter
              width: Math.min(implicitWidth, Math.max(Style.space(20), footerCenterSlot.width - footerFeedbackIcon.implicitWidth - Style.space(22)))
              text: root.feedbackMessage
              color: Color.accent
              font.family: root.bar ? root.bar.fontFamily : Style.font.family
              font.pixelSize: Style.font.caption * 0.85
              font.bold: true
              elide: Text.ElideRight
            }
          }
        }

        Text {
          id: footerHintText
          visible: root.feedbackMessage.length === 0
          anchors.verticalCenter: parent.verticalCenter
          width: parent.width
          horizontalAlignment: Text.AlignHCenter
          text: "K options  •  y copy  •  ? help"
          color: root.secondaryText
          font.family: root.bar ? root.bar.fontFamily : Style.font.family
          font.pixelSize: Style.font.caption * 0.85
          elide: Text.ElideRight

          HoverHandler { id: footerHintHover }
          PanelToolTip {
            visible: footerHintHover.hovered && footerHintText.truncated
            text: footerHintText.text
            fontFamily: root.bar ? root.bar.fontFamily : Style.font.family
          }
        }
      }

      Button {
        id: quickAddBtn
        anchors.right: parent.right
        anchors.verticalCenter: parent.verticalCenter
        iconText: "󰐕"
        text: "Quick Add"
        fontSize: Style.font.caption
        fontFamily: root.bar ? root.bar.fontFamily : Style.font.family
        hasCursor: root.cursorActive && (root.focusSection === "footer") && (root.footerButtonIndex === 1)
        tooltipText: ""
        onClicked: root.openQuickAdd()

        HoverHandler { id: quickAddBtnHover }
        Ui.ShortcutToolTip {
          visible: quickAddBtnHover.hovered
          description: "Open Quick Add modal"
          shortcut: "A / " + root.detectedQuickAddShortcut
          fontFamily: root.bar ? root.bar.fontFamily : Style.font.family
        }
      }
    }
    }
  }

  // Keybindings & Vim motions search / cheat-sheet overlay
  Ui.HelpModal {
    id: helpModal
    isOpen: root.showKeyHelp
    contentMargin: 0
    hasNewRelease: root.hasNewRelease
    bar: root.bar
    barForeground: root.barForeground
    detectedShortcut: root.detectedPanelShortcut
    detectedPanelShortcut: root.detectedPanelShortcut
    detectedQuickAddShortcut: root.detectedQuickAddShortcut
    activeBindings: root.activeBindings
    onCloseRequested: {
      root.showKeyHelp = false
      root.releaseFocus()
    }
  }

  // Git Snapshots & Undo overlay modal
  Ui.GitModal {
    id: gitModal
    isOpen: root.showGitModal
    contentMargin: 0
    bar: root.bar
    barWidget: root.barWidget
    barForeground: root.barForeground
    onCloseRequested: {
      root.showGitModal = false
      root.returnFocusRequested()
    }
  }

  // Archive browser overlay modal (restore completed tasks)
  Ui.ArchiveModal {
    id: archiveModal
    isOpen: root.showArchiveModal
    contentMargin: 0
    bar: root.bar
    barWidget: root.barWidget
    barForeground: root.barForeground
    onCloseRequested: {
      root.showArchiveModal = false
      root.returnFocusRequested()
    }
  }

  // Custom date picker overlay modal (due date)
  Ui.DatePicker {
    id: datePickerModal
    isOpen: root.showDatePickerModal
    bar: root.bar
    accentColor: Color.accent
    barForeground: root.barForeground
    warningColor: root.warningColor
    onDateConfirmed: function(iso) {
      if (root.datePickerTask) {
        root.updateTodo(root.datePickerTask.id, { dueDate: iso })
      }
      root.closeDatePickerModal()
      root.returnFocusRequested()
    }
    onDateCleared: function() {
      if (root.datePickerTask) {
        root.updateTodo(root.datePickerTask.id, { dueDate: null })
      }
      root.closeDatePickerModal()
      root.returnFocusRequested()
    }
    onCloseRequested: {
      root.closeDatePickerModal()
      root.returnFocusRequested()
    }
  }

  // Custom reminder picker overlay modal
  Ui.ReminderPicker {
    id: reminderPickerModal
    isOpen: root.showReminderPickerModal
    bar: root.bar
    accentColor: Color.accent
    barForeground: root.barForeground
    warningColor: root.warningColor
    onReminderConfirmed: function(iso) {
      if (root.reminderPickerTask) {
        root.addReminder(root.reminderPickerTask.id, iso)
      }
      root.closeReminderPickerModal()
      root.returnFocusRequested()
    }
    onReminderCleared: function() {
      if (root.reminderPickerTask) {
        root.clearReminders(root.reminderPickerTask.id)
      }
      root.closeReminderPickerModal()
      root.returnFocusRequested()
    }
    onCloseRequested: {
      root.closeReminderPickerModal()
      root.returnFocusRequested()
    }
  }

  // Task context menu overlay (K). Non-modal: keys stay in PanelLogic.
  Ui.ContextActionMenu {
    id: taskMenu
    isOpen: root.showTaskMenu
    items: root.taskMenuItems
    selectedIndex: root.taskMenuIndex
    anchorX: root.taskMenuAnchorX
    anchorY: root.taskMenuAnchorY
    title: root.taskMenuTitle
    meta: root.taskMenuMeta
    bar: root.bar
    onSelectionRequested: function(idx) { root.taskMenuIndex = idx }
    onItemActivated: function(actionId) { root.activateTaskMenuItem(actionId) }
    onCloseRequested: root.closeTaskMenu()
  }
}
