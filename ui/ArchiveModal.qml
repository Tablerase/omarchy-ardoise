import QtQuick
import QtQuick.Controls
import Quickshell
import Quickshell.Io
import qs.Commons
import qs.Ui
import "../TodoStore.js" as TodoStore
import "../GitSync.js" as GitSync
import "../PanelLogic.js" as Logic

// Archive & Trash browser: restores completed/archived tasks and soft-deleted
// (or historical Git-deleted) tasks back into the active store. Opened with `d`
// or the header Archive button.
//
// Large archives (>2,000 items) are handled by parsing ONCE on open and
// rendering through virtualized ListViews (never a Repeater), so only visible
// delegates are instantiated. Filtering runs over the in-memory arrays on each
// query change (never per frame). Parsing/normalizing 5,000 items stays under
// the store's existing 100ms budget.
Rectangle {
  id: root

  property bool isOpen: false
  property real contentMargin: Style.space(12)
  property bool _initializedForOpen: false
  property var bar: null
  property var barWidget: null
  property color barForeground: root.bar ? root.bar.foreground : Color.foreground
  readonly property color secondaryText: TodoStore.getReadableSecondary(root.color, Color.muted, root.barForeground)
  readonly property color selectedRowColor: Qt.rgba(
    root.color.r * 0.86 + Color.accent.r * 0.14,
    root.color.g * 0.86 + Color.accent.g * 0.14,
    root.color.b * 0.86 + Color.accent.b * 0.14,
    1.0
  )
  property bool keyboardNavActive: false

  // 0: Completed (todos-archive.json -> archived[]), 1: Deleted (Trash + Git history)
  property int activeTab: 0

  // Parsed once on open / spliced after a restore or purge.
  property var archivedTasks: []
  property var deletedTasks: []
  property int selectedIndex: 0
  property bool searchActive: false
  property string searchQuery: ""

  // Contextual menu state (K / right-click).
  property alias contextMenu: contextMenu
  property bool showMenu: false
  property int menuIndex: 0
  property var menuItems: []
  property real menuAnchorX: 0
  property real menuAnchorY: 0
  property string menuTitle: ""
  property string menuMeta: ""

  // Combine local Trash (todos-archive.json -> deleted[]) with deduplicated
  // pre-trash Git-history deletions so older deletions remain searchable too.
  readonly property var allDeletedTasks: {
    var trash = Array.isArray(root.deletedTasks) ? root.deletedTasks : []
    var gitOnly = (root.barWidget && Array.isArray(root.barWidget.gitDeletedTasks)) ? root.barWidget.gitDeletedTasks : []
    if (gitOnly.length === 0) return trash
    var seen = Object.create(null)
    var out = []
    for (var i = 0; i < trash.length; i++) {
      if (trash[i] && trash[i].id !== undefined) {
        seen[String(trash[i].id)] = true
        out.push(trash[i])
      }
    }
    for (var j = 0; j < gitOnly.length; j++) {
      var gt = gitOnly[j]
      if (gt && gt.id !== undefined && !seen[String(gt.id)]) {
        seen[String(gt.id)] = true
        out.push(gt)
      }
    }
    return out
  }

  readonly property var filteredArchived: TodoStore.filterArchivedTasks(root.archivedTasks, root.searchQuery)
  readonly property var filteredDeleted: TodoStore.filterDeletedTasks(root.allDeletedTasks, root.searchQuery)
  readonly property var activeItems: root.activeTab === 0 ? root.filteredArchived : root.filteredDeleted
  readonly property var selectedTask: (root.activeItems && root.activeItems.length > root.selectedIndex)
    ? root.activeItems[root.selectedIndex]
    : null
  readonly property bool selectedIsGitOnly: Boolean(root.activeTab === 1 && root.selectedTask && root.selectedTask.deletedSource === "git")

  signal closeRequested()

  function refresh() {
    var raw = root.barWidget ? root.barWidget.getArchiveText() : "{\"version\":1,\"archived\":[],\"deleted\":[]}"
    root.archivedTasks = TodoStore.getArchivedTasks(raw)
    root.deletedTasks = TodoStore.getDeletedTasks(raw)
    if (root.barWidget && typeof root.barWidget.scanGitDeletedHistory === "function") {
      root.barWidget.scanGitDeletedHistory()
    }
    if (root.selectedIndex >= root.activeItems.length) {
      root.selectedIndex = Math.max(0, root.activeItems.length - 1)
    }
  }

  onActiveTabChanged: {
    showMenu = false
    menuIndex = 0
    selectedIndex = 0
    ensureVisible()
  }

  function _initForOpen() {
    if (root._initializedForOpen) return
    root._initializedForOpen = true
    activeTab = 0
    showMenu = false
    menuIndex = 0
    selectedIndex = 0
    searchActive = false
    searchQuery = ""
    refresh()
    Qt.callLater(function() { root.forceActiveFocus() })
  }

  function open() {
    if (!isOpen) {
      isOpen = true
    } else {
      root._initForOpen()
    }
  }

  onIsOpenChanged: {
    if (isOpen) {
      root._initForOpen()
    } else {
      root._initializedForOpen = false
      root.keyboardNavActive = false
      showMenu = false
      menuIndex = 0
      searchActive = false
      searchQuery = ""
      if (typeof searchField !== "undefined" && searchField) searchField.text = ""
    }
  }

  function close() {
    if (!isOpen) return
    if (searchActive) {
      closeSearch()
      return
    }
    root.closeRequested()
    if (isOpen) {
      isOpen = false
    }
  }

  function activateSearch() {
    searchActive = true
    Qt.callLater(function() {
      if (typeof searchField !== "undefined" && searchField) {
        searchField.forceActiveFocus()
        searchField.selectAll()
      }
    })
  }

  function closeSearch() {
    searchActive = false
    searchQuery = ""
    if (typeof searchField !== "undefined" && searchField) searchField.text = ""
    selectedIndex = 0
    root.forceActiveFocus()
  }

  function ensureVisible() {
    var list = (root.activeTab === 0) ? archiveList : deletedList
    if (list && root.selectedIndex >= 0 && root.selectedIndex < list.count) {
      list.positionViewAtIndex(root.selectedIndex, ListView.Contain)
    }
  }

  property string feedbackMessage: ""
  property string feedbackIcon: "󰅍"
  property var copiedTaskId: null

  Timer {
    id: archiveFeedbackTimer
    interval: 2200
    repeat: false
    onTriggered: root.feedbackMessage = ""
  }

  Timer {
    id: archiveCopiedFlashTimer
    interval: 320
    repeat: false
    onTriggered: root.copiedTaskId = null
  }

  function showFeedback(message, customIcon) {
    if (!message) return
    root.feedbackMessage = String(message)
    root.feedbackIcon = customIcon || "󰅍"
    archiveFeedbackTimer.restart()
  }

  function flashCopiedTask(taskId) {
    if (taskId === undefined || taskId === null) return
    root.copiedTaskId = taskId
    archiveCopiedFlashTimer.restart()
  }

  property string pendingClipboardText: ""
  property bool clipboardRestartPending: false

  Process {
    id: archiveClipboardProc
    command: ["wl-copy"]
    stdinEnabled: true
    onStarted: {
      archiveClipboardProc.write(root.pendingClipboardText)
      archiveClipboardProc.stdinEnabled = false
    }
    onExited: function(code) {
      if (root.clipboardRestartPending) {
        root.clipboardRestartPending = false
        archiveClipboardProc.stdinEnabled = true
        archiveClipboardProc.running = true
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
    if (archiveClipboardProc.running) {
      root.clipboardRestartPending = true
      archiveClipboardProc.running = false
    } else {
      root.clipboardRestartPending = false
      archiveClipboardProc.stdinEnabled = true
      archiveClipboardProc.running = true
    }
  }

  function copySelected() {
    var task = root.selectedTask
    if (!task) return
    root.copyToClipboard(TodoStore.formatTaskForLLM(task), "Copied for LLM", task.id)
  }

  function restoreSelected() {
    var task = root.selectedTask
    if (!task) return
    if (root.activeTab === 0) {
      if (root.barWidget && typeof root.barWidget.unarchiveTask === "function" && root.barWidget.unarchiveTask(task.id)) {
        // Splice instead of re-parsing the whole archive.
        var next = []
        for (var i = 0; i < root.archivedTasks.length; i++) {
          if (String(root.archivedTasks[i].id) !== String(task.id)) next.push(root.archivedTasks[i])
        }
        root.archivedTasks = next
        if (root.selectedIndex >= root.filteredArchived.length) {
          root.selectedIndex = Math.max(0, root.filteredArchived.length - 1)
        }
        root.showFeedback("Restored to active list", "󰄲")
        root.forceActiveFocus()
      }
      return
    }

    // Deleted tab: Git-history item vs local Trash item
    if (task.deletedSource === "git") {
      if (root.barWidget && typeof root.barWidget.recoverSingleTask === "function" && root.barWidget.recoverSingleTask(task)) {
        if (root.selectedIndex >= root.filteredDeleted.length) {
          root.selectedIndex = Math.max(0, root.filteredDeleted.length - 1)
        }
        root.showFeedback("Recovered from git history", "󰄲")
        root.forceActiveFocus()
      }
      return
    }

    if (root.barWidget && typeof root.barWidget.restoreDeletedTask === "function" && root.barWidget.restoreDeletedTask(task.id)) {
      // Splice instead of re-parsing the whole archive.
      var nextDel = []
      for (var j = 0; j < root.deletedTasks.length; j++) {
        if (String(root.deletedTasks[j].id) !== String(task.id)) nextDel.push(root.deletedTasks[j])
      }
      root.deletedTasks = nextDel
      if (root.selectedIndex >= root.filteredDeleted.length) {
        root.selectedIndex = Math.max(0, root.filteredDeleted.length - 1)
      }
      root.showFeedback("Restored deleted task", "󰄲")
      root.forceActiveFocus()
    }
  }

  function openRawFile() {
    if (!root.barWidget) return
    var path = root.barWidget.archiveFilePath
    if (root.bar && root.bar.run) root.bar.run("omarchy-launch-editor " + path)
    else Quickshell.execDetached(["omarchy-launch-editor", path])
    root.close()
  }

  function openMenuAt(index, x, y) {
    var items = root.activeItems
    var task = (items && index >= 0 && index < items.length) ? items[index] : null
    if (!task) return
    root.selectedIndex = index
    root.menuItems = (root.activeTab === 0) ? Logic.getArchiveMenuItems(task) : Logic.getDeletedMenuItems(task)
    root.menuIndex = 0
    root.menuTitle = TodoStore.capitalizeTitle(String(task.title || ""))
    var meta = []
    if (task.profile) meta.push("#" + task.profile)
    if (task.repo) meta.push(String(task.repo))
    if (task.deletedSource === "git" && task.deletedInShortHash) meta.push("git " + task.deletedInShortHash)
    root.menuMeta = meta.join("  ")
    if (x !== undefined && y !== undefined && !isNaN(x) && !isNaN(y)) {
      root.menuAnchorX = x
      root.menuAnchorY = y
    } else {
      var listView = (root.activeTab === 0) ? archiveList : deletedList
      var item = (listView && listView.itemAtIndex) ? listView.itemAtIndex(index) : null
      if (item) {
        var p = item.mapToItem(root, item.width, item.height / 2)
        root.menuAnchorX = p.x
        root.menuAnchorY = p.y
      } else {
        root.menuAnchorX = root.width / 2
        root.menuAnchorY = root.height / 2
      }
    }
    root.showMenu = true
    if (typeof searchField !== "undefined" && searchField && searchField.activeFocus) {
      searchField.focus = false
    }
    root.forceActiveFocus()
  }

  function openMenu() {
    root.openMenuAt(root.selectedIndex)
  }

  function closeMenu() {
    root.showMenu = false
    root.menuIndex = 0
  }

  function activateMenuAction(id) {
    var task = root.selectedTask
    root.closeMenu()
    if (!task) return
    if (id === "restore") root.restoreSelected()
    else if (id === "copy_llm") root.copyToClipboard(TodoStore.formatTaskForLLM(task), "Copied for LLM", task.id)
    else if (id === "copy_title") root.copyToClipboard(TodoStore.capitalizeTitle(String(task.title || "")), "Title copied", task.id)
    else if (id === "copy_notes") root.copyToClipboard(String(task.description || ""), "Notes copied", task.id)
    else if (id === "open_file") root.openRawFile()
    else if (id === "delete_permanent") root.purgeSelected()
  }

  // Permanent delete (hold-to-confirm). Removes the task from Completed archive
  // or Deleted Trash and splices it out of the in-memory list; the disk write
  // is verified by BarWidget.purgeArchivedTask / BarWidget.purgeDeletedTask.
  function purgeSelected() {
    var task = root.selectedTask
    root.closeMenu()
    if (!task) return
    if (root.activeTab === 0) {
      if (root.barWidget && typeof root.barWidget.purgeArchivedTask === "function" && root.barWidget.purgeArchivedTask(task.id)) {
        var next = []
        for (var i = 0; i < root.archivedTasks.length; i++) {
          if (String(root.archivedTasks[i].id) !== String(task.id)) next.push(root.archivedTasks[i])
        }
        root.archivedTasks = next
        if (root.selectedIndex >= root.filteredArchived.length) {
          root.selectedIndex = Math.max(0, root.filteredArchived.length - 1)
        }
        root.showFeedback("Deleted permanently", "󰅙")
        root.forceActiveFocus()
      }
      return
    }

    if (task.deletedSource === "git") {
      root.showFeedback("Git history items cannot be purged", "󰊢")
      root.forceActiveFocus()
      return
    }

    if (root.barWidget && typeof root.barWidget.purgeDeletedTask === "function" && root.barWidget.purgeDeletedTask(task.id)) {
      var nextDel = []
      for (var j = 0; j < root.deletedTasks.length; j++) {
        if (String(root.deletedTasks[j].id) !== String(task.id)) nextDel.push(root.deletedTasks[j])
      }
      root.deletedTasks = nextDel
      if (root.selectedIndex >= root.filteredDeleted.length) {
        root.selectedIndex = Math.max(0, root.filteredDeleted.length - 1)
      }
      root.showFeedback("Deleted permanently", "󰅙")
      root.forceActiveFocus()
    }
  }

  function handleSearchAccepted() {
    if (typeof searchField !== "undefined" && searchField) {
      searchField.focus = false
    }
    // Auto-switch to the other tab if the current tab has 0 matches and the other has hits
    if (root.activeItems.length === 0) {
      if (root.activeTab === 0 && root.filteredDeleted.length > 0) {
        root.activeTab = 1
      } else if (root.activeTab === 1 && root.filteredArchived.length > 0) {
        root.activeTab = 0
      }
    }
    root.selectedIndex = 0
    root.keyboardNavActive = true
    root.forceActiveFocus()
    root.ensureVisible()
  }

  function handleKey(event) {
    root.keyboardNavActive = true
    // The contextual menu owns the keyboard while open.
    if (root.showMenu) {
      contextMenu.handleKey(event)
      return
    }

    if (event.key === Qt.Key_Escape) {
      event.accepted = true
      root.close()
      return
    }
    var searchFocused = (typeof searchField !== "undefined" && searchField && searchField.activeFocus)
    if (searchFocused && (event.key === Qt.Key_Return || event.key === Qt.Key_Enter)) {
      event.accepted = true
      root.handleSearchAccepted()
      return
    }
    if (searchFocused) return

    // Tab switching: 1 / 2, h / l / Left / Right, Tab / Shift+Tab
    if (event.key === Qt.Key_1 || event.text === "1") {
      event.accepted = true
      root.activeTab = 0
      return
    }
    if (event.key === Qt.Key_2 || event.text === "2") {
      event.accepted = true
      root.activeTab = 1
      return
    }
    if (event.key === Qt.Key_Left || event.text === "h") {
      event.accepted = true
      root.activeTab = 0
      return
    }
    if (event.key === Qt.Key_Right || event.text === "l") {
      event.accepted = true
      root.activeTab = 1
      return
    }
    if (event.key === Qt.Key_Tab || event.key === Qt.Key_Backtab) {
      event.accepted = true
      root.activeTab = (root.activeTab === 0) ? 1 : 0
      return
    }

    // K opens the contextual menu (uppercase only: lowercase k is navigation).
    if (event.text === "K" || (event.key === Qt.Key_K && (event.modifiers & Qt.ShiftModifier))) {
      event.accepted = true
      root.openMenu()
      return
    }
    // x/Delete starts the permanent-delete hold.
    if (event.key === Qt.Key_X || event.key === Qt.Key_Delete || event.text === "x" || event.text === "X") {
      event.accepted = true
      if (event.isAutoRepeat) return
      if (root.selectedIsGitOnly) {
        root.showFeedback("Git history items cannot be purged", "󰊢")
        return
      }
      if (typeof purgeHold !== "undefined" && purgeHold && typeof purgeHold.startCharging === "function") {
        purgeHold.startCharging()
      }
      return
    }

    if (event.key === Qt.Key_Down || event.text === "j") {
      event.accepted = true
      if (root.selectedIndex < root.activeItems.length - 1) {
        root.selectedIndex++
        root.ensureVisible()
      }
      return
    }
    if (event.key === Qt.Key_Up || event.text === "k") {
      event.accepted = true
      if (root.selectedIndex > 0) {
        root.selectedIndex--
        root.ensureVisible()
      }
      return
    }
    if (event.text === "g") {
      event.accepted = true
      root.selectedIndex = 0
      root.ensureVisible()
      return
    }
    if (event.text === "G") {
      event.accepted = true
      root.selectedIndex = Math.max(0, root.activeItems.length - 1)
      root.ensureVisible()
      return
    }
    if (event.key === Qt.Key_Return || event.key === Qt.Key_Enter || event.text === "r") {
      event.accepted = true
      root.restoreSelected()
      return
    }
    if (event.key === Qt.Key_Y || event.text === "y" || event.text === "Y") {
      event.accepted = true
      root.copySelected()
      return
    }
    if (event.text === "e") {
      event.accepted = true
      root.openRawFile()
      return
    }
    if (event.text === "/" || (event.key === Qt.Key_F && (event.modifiers & Qt.ControlModifier))) {
      event.accepted = true
      root.activateSearch()
      return
    }
    if (event.text === "q") {
      event.accepted = true
      root.close()
      return
    }
  }

  anchors.fill: parent
  visible: isOpen
  z: 999
  color: {
    var base = (Color.popups && Color.popups.background) ? Color.popups.background : Color.background
    return Qt.rgba(base.r, base.g, base.b, 1.0)
  }
  radius: Style.cornerRadius
  focus: true

  Keys.onPressed: function(event) { root.handleKey(event) }
  Keys.onReleased: function(event) {
    if (event.isAutoRepeat) return
    // Releasing the hold key cancels an in-progress permanent delete, whether
    // it is the context-menu hold or the direct x-hold on the selected row.
    if (root.showMenu && contextMenu && contextMenu.handleKeyRelease(event)) {
      return
    }
    if (typeof purgeHold !== "undefined" && purgeHold && purgeHold.progress > 0 && typeof purgeHold.stopCharging === "function") {
      purgeHold.stopCharging()
    }
  }

  // Unconditional mouse blocker so clicks/hover never bleed to the panel below.
  MouseArea {
    anchors.fill: parent
    acceptedButtons: Qt.AllButtons
    hoverEnabled: true
    onClicked: root.forceActiveFocus()
    onWheel: function(wheel) { wheel.accepted = true }
    z: -1
  }

  Item {
    anchors.fill: parent
    anchors.margins: root.contentMargin

    Column {
      id: archiveTopSection
      anchors.top: parent.top
      anchors.left: parent.left
      anchors.right: parent.right
      spacing: Style.space(8)

    // Header
    Item {
      width: parent.width
      implicitHeight: Math.max(headerLeft.implicitHeight, closeBtn.implicitHeight)

      Row {
        id: headerLeft
        anchors.left: parent.left
        anchors.verticalCenter: parent.verticalCenter
        spacing: Style.space(8)

        Text {
          anchors.verticalCenter: parent.verticalCenter
          text: "󰋚"
          color: Color.accent
          font.family: root.bar ? root.bar.fontFamily : Style.font.family
          font.pixelSize: Style.font.subtitle
        }

        Text {
          anchors.verticalCenter: parent.verticalCenter
          text: "Archive \u0026 Trash"
          color: root.barForeground
          font.family: root.bar ? root.bar.fontFamily : Style.font.family
          font.pixelSize: Style.font.subtitle
          font.bold: true
        }

        Text {
          anchors.verticalCenter: parent.verticalCenter
          text: root.activeTab === 0
            ? (root.filteredArchived.length + (root.searchQuery.length > 0 ? " / " + root.archivedTasks.length : "") + " archived")
            : (root.filteredDeleted.length + (root.searchQuery.length > 0 ? " / " + root.allDeletedTasks.length : "") + " deleted")
          color: root.secondaryText
          font.family: root.bar ? root.bar.fontFamily : Style.font.family
          font.pixelSize: Style.font.caption
        }
      }

      // Mouse-accessible search trigger, mirroring the panel header.
      PanelActionButton {
        id: archiveSearchBtn
        anchors.right: closeBtn.left
        anchors.rightMargin: Style.space(4)
        anchors.verticalCenter: parent.verticalCenter
        size: Style.space(26)
        iconText: "󰍉"
        fontSize: Style.font.subtitle
        fontFamily: root.bar ? root.bar.fontFamily : Style.font.family
        foreground: root.searchActive ? Color.accent : root.secondaryText
        hoverColor: Color.accent
        tooltipText: ""
        onClicked: root.searchActive ? root.closeSearch() : root.activateSearch()

        HoverHandler { id: archiveSearchHover }
        ShortcutToolTip {
          visible: archiveSearchHover.hovered
          description: "Filter archived & deleted tasks"
          shortcut: "/ or Ctrl+F"
          fontFamily: root.bar ? root.bar.fontFamily : Style.font.family
        }
      }

      PanelActionButton {
        id: closeBtn
        anchors.right: parent.right
        anchors.verticalCenter: parent.verticalCenter
        size: Style.space(26)
        iconText: "󰅖"
        fontSize: Style.font.subtitle
        fontFamily: root.bar ? root.bar.fontFamily : Style.font.family
        foreground: root.secondaryText
        hoverColor: root.bar ? root.bar.urgent : Color.urgent
        tooltipText: ""
        onClicked: root.close()

        HoverHandler { id: archiveCloseHover }
        ShortcutToolTip {
          visible: archiveCloseHover.hovered
          description: "Close archive"
          shortcut: "Esc"
          fontFamily: root.bar ? root.bar.fontFamily : Style.font.family
        }
      }
    }

    // Tabs Header (explicit items without Repeater so ArchiveModal stays 100% virtualized)
    Row {
      id: archiveTabsRow
      width: parent.width
      spacing: Style.space(6)

      // Tab 0: Completed (Archive)
      Item {
        id: completedTab
        readonly property bool isActive: root.activeTab === 0
        readonly property bool hasSearchCrossHit: !isActive && root.searchQuery.length > 0 && root.filteredArchived.length > 0
        implicitWidth: completedTabRow.implicitWidth + Style.space(16)
        implicitHeight: completedTabRow.implicitHeight + Style.space(10)

        Row {
          id: completedTabRow
          anchors.centerIn: parent
          spacing: Style.space(6)

          Text {
            anchors.verticalCenter: parent.verticalCenter
            text: "Completed"
            color: completedTab.isActive ? root.barForeground : root.secondaryText
            font.family: root.bar ? root.bar.fontFamily : Style.font.family
            font.pixelSize: Style.font.caption
            font.bold: completedTab.isActive
          }

          Rectangle {
            anchors.verticalCenter: parent.verticalCenter
            implicitWidth: completedCountLabel.implicitWidth + Style.space(8)
            implicitHeight: completedCountLabel.implicitHeight + Style.space(2)
            radius: implicitHeight / 2
            color: completedTab.hasSearchCrossHit
              ? Util.alpha(Color.accent, 0.22)
              : Util.alpha(completedTab.isActive ? Color.accent : root.secondaryText, 0.16)

            Text {
              id: completedCountLabel
              anchors.centerIn: parent
              text: String(root.filteredArchived.length)
              color: (completedTab.isActive || completedTab.hasSearchCrossHit) ? Color.accent : root.secondaryText
              font.family: root.bar ? root.bar.fontFamily : Style.font.family
              font.pixelSize: Style.font.caption * 0.78
              font.bold: completedTab.isActive || completedTab.hasSearchCrossHit
            }
          }

          KeyBadge {
            anchors.verticalCenter: parent.verticalCenter
            keyText: "1"
          }
        }

        Rectangle {
          anchors.bottom: parent.bottom
          anchors.left: parent.left
          anchors.right: parent.right
          height: 1.5
          color: completedTab.isActive ? Color.accent : Util.alpha(Color.muted, 0.2)
        }

        MouseArea {
          anchors.fill: parent
          cursorShape: Qt.PointingHandCursor
          onClicked: {
            root.activeTab = 0
            root.forceActiveFocus()
          }
        }
      }

      // Tab 1: Deleted (Trash + Git History)
      Item {
        id: deletedTab
        readonly property bool isActive: root.activeTab === 1
        readonly property bool hasSearchCrossHit: !isActive && root.searchQuery.length > 0 && root.filteredDeleted.length > 0
        implicitWidth: deletedTabRow.implicitWidth + Style.space(16)
        implicitHeight: deletedTabRow.implicitHeight + Style.space(10)

        Row {
          id: deletedTabRow
          anchors.centerIn: parent
          spacing: Style.space(6)

          Text {
            anchors.verticalCenter: parent.verticalCenter
            text: "Deleted"
            color: deletedTab.isActive ? root.barForeground : root.secondaryText
            font.family: root.bar ? root.bar.fontFamily : Style.font.family
            font.pixelSize: Style.font.caption
            font.bold: deletedTab.isActive
          }

          Rectangle {
            anchors.verticalCenter: parent.verticalCenter
            implicitWidth: deletedCountLabel.implicitWidth + Style.space(8)
            implicitHeight: deletedCountLabel.implicitHeight + Style.space(2)
            radius: implicitHeight / 2
            color: deletedTab.hasSearchCrossHit
              ? Util.alpha(Color.accent, 0.22)
              : Util.alpha(deletedTab.isActive ? Color.accent : root.secondaryText, 0.16)

            Text {
              id: deletedCountLabel
              anchors.centerIn: parent
              text: String(root.filteredDeleted.length)
              color: (deletedTab.isActive || deletedTab.hasSearchCrossHit) ? Color.accent : root.secondaryText
              font.family: root.bar ? root.bar.fontFamily : Style.font.family
              font.pixelSize: Style.font.caption * 0.78
              font.bold: deletedTab.isActive || deletedTab.hasSearchCrossHit
            }
          }

          KeyBadge {
            anchors.verticalCenter: parent.verticalCenter
            keyText: "2"
          }
        }

        Rectangle {
          anchors.bottom: parent.bottom
          anchors.left: parent.left
          anchors.right: parent.right
          height: 1.5
          color: deletedTab.isActive ? Color.accent : Util.alpha(Color.muted, 0.2)
        }

        MouseArea {
          anchors.fill: parent
          cursorShape: Qt.PointingHandCursor
          onClicked: {
            root.activeTab = 1
            root.forceActiveFocus()
          }
        }
      }
    }

    // Search row
    Row {
      width: parent.width
      spacing: Style.space(6)
      visible: root.searchActive

      BorderSurface {
        width: parent.width - (clearSearchBtn.visible ? clearSearchBtn.implicitWidth + parent.spacing : 0)
        implicitHeight: Style.space(30)
        color: Util.alpha(Color.accent, 0.08)
        borderSpec: Border.flat(Color.accent, 1.5)
        radius: Style.cornerRadius

        TextField {
          id: searchField
          anchors.fill: parent
          leftPadding: Style.space(8)
          rightPadding: Style.space(8)
          placeholderText: "Filter archived & deleted tasks…"
          font.family: root.bar ? root.bar.fontFamily : Style.font.family
          font.pixelSize: Style.font.caption
          color: root.barForeground
          background: null
          onTextChanged: {
            root.searchQuery = text
            root.selectedIndex = 0
          }
          onAccepted: root.handleSearchAccepted()
          Keys.onEscapePressed: function(event) {
            event.accepted = true
            if (searchField.text.length > 0) {
              searchField.text = ""
              root.searchQuery = ""
              root.selectedIndex = 0
            } else {
              root.closeSearch()
            }
          }
          Keys.onDownPressed: function(event) {
            event.accepted = true
            root.handleSearchAccepted()
          }
          Keys.onTabPressed: function(event) {
            event.accepted = true
            root.handleSearchAccepted()
          }
        }
      }

      Button {
        id: clearSearchBtn
        visible: root.searchActive
        iconText: "󰅖"
        text: ""
        fontSize: Style.font.caption
        fontFamily: root.bar ? root.bar.fontFamily : Style.font.family
        tooltipText: searchField.text.length > 0 ? "Clear filter" : "Close filter"
        onClicked: {
          if (searchField && searchField.text.length > 0) {
            root.searchQuery = ""
            searchField.text = ""
            root.selectedIndex = 0
            searchField.forceActiveFocus()
          } else {
            root.closeSearch()
          }
        }
      }
    }

    PanelSeparator { width: parent.width }
    }

    // Virtualized lists: only visible delegates are instantiated (anchored so footer never clips).
    Item {
      id: archiveListContainer
      anchors.top: archiveTopSection.bottom
      anchors.topMargin: Style.space(8)
      anchors.bottom: archiveBottomSection.top
      anchors.bottomMargin: Style.space(8)
      anchors.left: parent.left
      anchors.right: parent.right

      ListView {
        id: archiveList
        visible: root.activeTab === 0
        anchors.fill: parent
        clip: true
        boundsBehavior: Flickable.StopAtBounds
        spacing: Style.space(4)
        model: root.filteredArchived
        currentIndex: root.selectedIndex
        cacheBuffer: Style.space(200)

        ScrollBar.vertical: ScrollBar {
          policy: archiveList.contentHeight > archiveList.height ? ScrollBar.AlwaysOn : ScrollBar.AlwaysOff
        }

        delegate: Rectangle {
          id: archiveItem
          required property var modelData
          required property int index

          readonly property bool isSelected: (root.activeTab === 0) && (root.selectedIndex === index)
          width: archiveList.width - (archiveList.contentHeight > archiveList.height ? Style.space(10) : 0)
          implicitHeight: itemLayout.implicitHeight + Style.space(10)
          radius: Style.cornerRadius
          color: isSelected
            ? Util.alpha(Color.accent, 0.14)
            : (itemHover.containsMouse ? Color.menu.selectedBackground : "transparent")
          border.color: isSelected ? Color.accent : Color.menu.border
          border.width: isSelected ? 1.5 : 1

          // Brief accent wash when this archived task is copied.
          Rectangle {
            anchors.fill: parent
            radius: archiveItem.radius
            color: Color.accent
            opacity: (root.copiedTaskId === archiveItem.modelData.id) ? 0.18 : 0.0
            visible: opacity > 0
            z: 0

            Behavior on opacity {
              NumberAnimation { duration: 180; easing.type: Easing.OutQuad }
            }
          }

          // Hold-to-confirm permanent-delete charge, shown on the selected row.
          Rectangle {
            anchors.fill: parent
            radius: archiveItem.radius
            color: Color.urgent
            opacity: ((archiveItem.isSelected && typeof purgeHold !== "undefined" && purgeHold) ? purgeHold.progress : 0) * 0.16
            visible: opacity > 0
            z: 0
          }

          Rectangle {
            anchors.left: parent.left
            anchors.bottom: parent.bottom
            height: Style.space(3)
            width: parent.width * ((archiveItem.isSelected && typeof purgeHold !== "undefined" && purgeHold) ? purgeHold.progress : 0)
            color: Color.urgent
            radius: archiveItem.radius
            visible: width > 0
            z: 10
          }

          MouseArea {
            id: itemHover
            anchors.fill: parent
            hoverEnabled: true
            acceptedButtons: Qt.LeftButton | Qt.RightButton
            cursorShape: Qt.PointingHandCursor
            onEntered: root.selectedIndex = archiveItem.index
            onPositionChanged: {
              if (root.keyboardNavActive) root.keyboardNavActive = false
            }
            onClicked: function(mouse) {
              root.keyboardNavActive = false
              root.selectedIndex = archiveItem.index
              if (mouse.button === Qt.RightButton) {
                var p = itemHover.mapToItem(root, mouse.x, mouse.y)
                root.openMenuAt(archiveItem.index, p.x, p.y)
              } else {
                root.restoreSelected()
              }
            }
          }

          // Hover options button (contextual menu trigger).
          PanelActionButton {
            id: archiveMoreBtn
            anchors.right: parent.right
            anchors.rightMargin: Style.space(4)
            anchors.verticalCenter: parent.verticalCenter
            visible: itemHover.containsMouse || archiveItem.isSelected
            size: Style.space(22)
            iconText: "󰇙"
            fontSize: Style.font.caption
            fontFamily: root.bar ? root.bar.fontFamily : Style.font.family
            foreground: root.secondaryText
            hoverColor: Color.accent
            tooltipText: "Task options"
            onClicked: {
              root.selectedIndex = archiveItem.index
              var pos = archiveMoreBtn.mapToItem(root, archiveMoreBtn.width / 2, archiveMoreBtn.height)
              root.openMenuAt(archiveItem.index, pos.x - Style.space(240), pos.y)
            }
          }

          Row {
            id: itemLayout
            anchors.fill: parent
            anchors.margins: Style.space(6)
            spacing: Style.space(8)

            Text {
              anchors.verticalCenter: parent.verticalCenter
              text: "󰄲"
              color: root.secondaryText
              font.family: root.bar ? root.bar.fontFamily : Style.font.family
              font.pixelSize: Style.font.caption
            }

            Column {
              width: parent.width - Style.space(22) - parent.spacing - Style.space(28)
              anchors.verticalCenter: parent.verticalCenter
              spacing: Style.space(1)

              MarqueeText {
                width: parent.width
                text: TodoStore.capitalizeTitle(String(archiveItem.modelData.title || ""))
                color: root.barForeground
                font.family: root.bar ? root.bar.fontFamily : Style.font.family
                font.pixelSize: Style.font.caption
                elide: Text.ElideRight
                marqueeActive: archiveItem.isSelected
                  && root.isOpen
                  && root.keyboardNavActive
                  && !root.showMenu
                  && !(typeof searchField !== "undefined" && searchField && searchField.activeFocus)
                  && !itemHover.containsMouse
                  && (!(typeof purgeHold !== "undefined" && purgeHold && purgeHold.progress > 0))
                fadeColor: root.selectedRowColor
                tooltipEnabled: true
                tooltipFontFamily: root.bar ? root.bar.fontFamily : Style.font.family
              }

              Text {
                width: parent.width
                text: {
                  var meta = []
                  if (archiveItem.modelData.profile) meta.push("#" + archiveItem.modelData.profile)
                  if (archiveItem.modelData.repo) meta.push(String(archiveItem.modelData.repo))
                  if (archiveItem.modelData.completedAt) {
                    meta.push("done " + new Date(archiveItem.modelData.completedAt).toLocaleDateString())
                  }
                  return meta.join("  ")
                }
                color: root.secondaryText
                font.family: root.bar ? root.bar.fontFamily : Style.font.family
                font.pixelSize: Style.font.caption * 0.8
                elide: Text.ElideRight
              }
            }
          }
        }
      }

      // Virtualized Deleted (Trash + Git History) list
      ListView {
        id: deletedList
        visible: root.activeTab === 1
        anchors.fill: parent
        clip: true
        boundsBehavior: Flickable.StopAtBounds
        spacing: Style.space(4)
        model: root.filteredDeleted
        currentIndex: root.selectedIndex
        cacheBuffer: Style.space(200)

        ScrollBar.vertical: ScrollBar {
          policy: deletedList.contentHeight > deletedList.height ? ScrollBar.AlwaysOn : ScrollBar.AlwaysOff
        }

        delegate: Rectangle {
          id: deletedItem
          required property var modelData
          required property int index

          readonly property bool isSelected: (root.activeTab === 1) && (root.selectedIndex === index)
          readonly property bool isGitSource: Boolean(modelData && modelData.deletedSource === "git")
          width: deletedList.width - (deletedList.contentHeight > deletedList.height ? Style.space(10) : 0)
          implicitHeight: deletedItemLayout.implicitHeight + Style.space(10)
          radius: Style.cornerRadius
          color: isSelected
            ? Util.alpha(Color.accent, 0.14)
            : (deletedItemHover.containsMouse ? Color.menu.selectedBackground : "transparent")
          border.color: isSelected ? Color.accent : Color.menu.border
          border.width: isSelected ? 1.5 : 1

          // Brief accent wash when this deleted task is copied.
          Rectangle {
            anchors.fill: parent
            radius: deletedItem.radius
            color: Color.accent
            opacity: (root.copiedTaskId === deletedItem.modelData.id) ? 0.18 : 0.0
            visible: opacity > 0
            z: 0

            Behavior on opacity {
              NumberAnimation { duration: 180; easing.type: Easing.OutQuad }
            }
          }

          // Hold-to-confirm permanent-delete charge, shown on selected Trash rows.
          Rectangle {
            anchors.fill: parent
            radius: deletedItem.radius
            color: Color.urgent
            opacity: ((!deletedItem.isGitSource && deletedItem.isSelected && typeof purgeHold !== "undefined" && purgeHold) ? purgeHold.progress : 0) * 0.16
            visible: opacity > 0
            z: 0
          }

          Rectangle {
            anchors.left: parent.left
            anchors.bottom: parent.bottom
            height: Style.space(3)
            width: parent.width * ((!deletedItem.isGitSource && deletedItem.isSelected && typeof purgeHold !== "undefined" && purgeHold) ? purgeHold.progress : 0)
            color: Color.urgent
            radius: deletedItem.radius
            visible: width > 0
            z: 10
          }

          MouseArea {
            id: deletedItemHover
            anchors.fill: parent
            hoverEnabled: true
            acceptedButtons: Qt.LeftButton | Qt.RightButton
            cursorShape: Qt.PointingHandCursor
            onEntered: root.selectedIndex = deletedItem.index
            onPositionChanged: {
              if (root.keyboardNavActive) root.keyboardNavActive = false
            }
            onClicked: function(mouse) {
              root.keyboardNavActive = false
              root.selectedIndex = deletedItem.index
              if (mouse.button === Qt.RightButton) {
                var p = deletedItemHover.mapToItem(root, mouse.x, mouse.y)
                root.openMenuAt(deletedItem.index, p.x, p.y)
              } else {
                root.restoreSelected()
              }
            }
          }

          // Git history badge (distinguishes pre-trash git snapshot tasks from local Trash)
          Rectangle {
            id: gitSourceBadge
            visible: deletedItem.isGitSource
            anchors.right: deletedMoreBtn.visible ? deletedMoreBtn.left : parent.right
            anchors.rightMargin: Style.space(6)
            anchors.verticalCenter: parent.verticalCenter
            implicitWidth: gitBadgeText.implicitWidth + Style.space(8)
            implicitHeight: gitBadgeText.implicitHeight + Style.space(3)
            radius: Style.cornerRadius * 0.4
            color: Util.alpha(Color.accent, 0.16)
            border.width: 1
            border.color: Util.alpha(Color.accent, 0.35)

            Text {
              id: gitBadgeText
              anchors.centerIn: parent
              text: "󰊢 " + (deletedItem.modelData.deletedInShortHash || "git")
              color: Color.accent
              font.family: "monospace"
              font.pixelSize: Style.font.caption * 0.72
            }
          }

          // Hover options button (contextual menu trigger).
          PanelActionButton {
            id: deletedMoreBtn
            anchors.right: parent.right
            anchors.rightMargin: Style.space(4)
            anchors.verticalCenter: parent.verticalCenter
            visible: deletedItemHover.containsMouse || deletedItem.isSelected
            size: Style.space(22)
            iconText: "󰇙"
            fontSize: Style.font.caption
            fontFamily: root.bar ? root.bar.fontFamily : Style.font.family
            foreground: root.secondaryText
            hoverColor: Color.accent
            tooltipText: "Task options"
            onClicked: {
              root.selectedIndex = deletedItem.index
              var pos = deletedMoreBtn.mapToItem(root, deletedMoreBtn.width / 2, deletedMoreBtn.height)
              root.openMenuAt(deletedItem.index, pos.x - Style.space(240), pos.y)
            }
          }

          Row {
            id: deletedItemLayout
            anchors.fill: parent
            anchors.margins: Style.space(6)
            spacing: Style.space(8)

            Text {
              anchors.verticalCenter: parent.verticalCenter
              text: deletedItem.isGitSource ? "󰊢" : "󰆴"
              color: deletedItem.isGitSource ? Color.accent : Util.alpha(Color.urgent, 0.85)
              font.family: root.bar ? root.bar.fontFamily : Style.font.family
              font.pixelSize: Style.font.caption
            }

            Column {
              width: Math.max(Style.space(40), parent.width - Style.space(22) - parent.spacing - Style.space(28) - (gitSourceBadge.visible ? gitSourceBadge.implicitWidth + Style.space(8) : 0))
              anchors.verticalCenter: parent.verticalCenter
              spacing: Style.space(1)

              MarqueeText {
                width: parent.width
                text: TodoStore.capitalizeTitle(String(deletedItem.modelData.title || ""))
                color: root.barForeground
                font.family: root.bar ? root.bar.fontFamily : Style.font.family
                font.pixelSize: Style.font.caption
                elide: Text.ElideRight
                marqueeActive: deletedItem.isSelected
                  && root.isOpen
                  && root.keyboardNavActive
                  && !root.showMenu
                  && !(typeof searchField !== "undefined" && searchField && searchField.activeFocus)
                  && !deletedItemHover.containsMouse
                  && (!(typeof purgeHold !== "undefined" && purgeHold && purgeHold.progress > 0))
                fadeColor: root.selectedRowColor
                tooltipEnabled: true
                tooltipFontFamily: root.bar ? root.bar.fontFamily : Style.font.family
              }

              Text {
                width: parent.width
                text: {
                  var meta = []
                  if (deletedItem.modelData.profile) meta.push("#" + deletedItem.modelData.profile)
                  if (deletedItem.modelData.repo) meta.push(String(deletedItem.modelData.repo))
                  if (TodoStore.isList(deletedItem.modelData.tags) && deletedItem.modelData.tags.length > 0) {
                    meta.push("#" + deletedItem.modelData.tags.join(" #"))
                  }
                  if (deletedItem.modelData.deletedAt) {
                    meta.push("deleted " + GitSync.formatRelativeTime(deletedItem.modelData.deletedAt))
                  }
                  if (deletedItem.modelData.dueDate) meta.push("󰃭")
                  if (deletedItem.modelData.reminder || (TodoStore.isList(deletedItem.modelData.reminders) && deletedItem.modelData.reminders.length > 0)) {
                    meta.push("󰥔")
                  }
                  return meta.join("  ")
                }
                color: root.secondaryText
                font.family: root.bar ? root.bar.fontFamily : Style.font.family
                font.pixelSize: Style.font.caption * 0.8
                elide: Text.ElideRight
              }
            }
          }
        }
      }

      // Empty state
      Text {
        anchors.centerIn: parent
        visible: root.activeItems.length === 0
        text: {
          if (root.searchQuery.length > 0) {
            var otherCount = (root.activeTab === 0) ? root.filteredDeleted.length : root.filteredArchived.length
            var otherLabel = (root.activeTab === 0) ? "Deleted (2)" : "Completed (1)"
            var base = root.activeTab === 0
              ? ("No archived tasks match \"" + root.searchQuery + "\"")
              : ("No deleted tasks match \"" + root.searchQuery + "\"")
            return otherCount > 0 ? (base + "  •  " + otherCount + " in " + otherLabel) : base
          }
          return root.activeTab === 0 ? "Archive is empty" : "Trash is empty"
        }
        color: root.secondaryText
        font.family: root.bar ? root.bar.fontFamily : Style.font.family
        font.pixelSize: Style.font.caption
        font.italic: true
      }
    }

    Column {
      id: archiveBottomSection
      anchors.bottom: parent.bottom
      anchors.left: parent.left
      anchors.right: parent.right
      spacing: Style.space(8)

      PanelSeparator {
        id: archiveFooterSep
        width: parent.width
      }

      // Footer: instant feedback pill (0ms) or keyboard action hints
      Item {
        id: actionRow
        width: parent.width
        implicitHeight: Math.max(archiveHintText.implicitHeight, archiveFeedbackPill.implicitHeight)

        Rectangle {
          id: archiveFeedbackPill
          visible: root.feedbackMessage.length > 0
          anchors.left: parent.left
          anchors.verticalCenter: parent.verticalCenter
          width: Math.min(parent.width, archiveFeedbackContent.implicitWidth + Style.space(14))
          implicitHeight: archiveFeedbackContent.implicitHeight + Style.space(6)
          radius: Style.cornerRadius * 0.4
          color: Util.alpha(Color.accent, 0.16)
          border.width: 1
          border.color: Util.alpha(Color.accent, 0.45)

          Row {
            id: archiveFeedbackContent
            anchors.centerIn: parent
            spacing: Style.space(5)

            Text {
              id: archiveFeedbackIcon
              anchors.verticalCenter: parent.verticalCenter
              text: root.feedbackIcon
              color: Color.accent
              font.family: root.bar ? root.bar.fontFamily : Style.font.family
              font.pixelSize: Style.font.caption * 0.95
            }

            Text {
              anchors.verticalCenter: parent.verticalCenter
              width: Math.min(implicitWidth, Math.max(Style.space(20), actionRow.width - archiveFeedbackIcon.implicitWidth - Style.space(22)))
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
          id: archiveHintText
          visible: root.feedbackMessage.length === 0
          anchors.verticalCenter: parent.verticalCenter
          width: parent.width
          text: "K options  •  Enter restore  •  x hold delete  •  / filter"
          color: root.secondaryText
          font.family: root.bar ? root.bar.fontFamily : Style.font.family
          font.pixelSize: Style.font.caption * 0.85
          elide: Text.ElideRight

          HoverHandler { id: archiveHintHover }
          PanelToolTip {
            visible: archiveHintHover.hovered && archiveHintText.truncated
            text: archiveHintText.text
            fontFamily: root.bar ? root.bar.fontFamily : Style.font.family
          }
        }
      }
    }
  }

  // Invisible hold-to-confirm state machine for the keyboard/row permanent
  // delete. The visible charge is painted on the selected row.
  HoldActionButton {
    id: purgeHold
    visible: false
    width: 0
    height: 0
    visualsEnabled: false
    holdDuration: 800
    onConfirmed: root.purgeSelected()
  }

  // Contextual menu (K / right-click / hover options button).
  ContextActionMenu {
    id: contextMenu
    isOpen: root.showMenu
    items: root.menuItems
    selectedIndex: root.menuIndex
    anchorX: root.menuAnchorX
    anchorY: root.menuAnchorY
    title: root.menuTitle
    meta: root.menuMeta
    bar: root.bar
    onSelectionRequested: function(idx) { root.menuIndex = idx }
    onItemActivated: function(actionId) { root.activateMenuAction(actionId) }
    onCloseRequested: root.closeMenu()
  }
}
