import QtQuick
import qs.Commons
import qs.Ui

// Contextual menu for a Git snapshot in GitModal.
// Delegates rendering, viewport clamping, and keyboard navigation
// (j/k/arrows, Tab/Shift+Tab, g/G, Enter/Space, Esc/q, shortcuts) to the
// shared ContextActionMenu component so every contextual menu in Ardoise
// behaves identically.
Item {
  id: root

  property bool isOpen: false
  property var snapshot: null
  property var bar: null
  property int selectedMenuIndex: 0
  property real targetX: 0
  property real targetY: 0
  property alias card: menu.card

  signal rollbackRequested(string hash)
  signal recoverRequested(string hash)
  signal copyHashRequested(string hash)
  signal closeRequested()

  readonly property var menuItems: [
    {
      id: "rollback",
      icon: "󰜉",
      label: "Rollback to snapshot",
      shortcut: "r",
      desc: "Replaces current tasks with this commit"
    },
    {
      id: "recover",
      icon: "󰅍",
      label: "Recover deleted tasks",
      shortcut: "c",
      desc: "Restores missing tasks from this commit"
    },
    {
      id: "copyHash",
      icon: "󰆏",
      label: "Copy commit hash",
      shortcut: "y",
      desc: (snapshot && snapshot.shortHash) ? snapshot.shortHash : ""
    }
  ]

  function open(snapshotData, xPos, yPos) {
    snapshot = snapshotData
    selectedMenuIndex = 0
    var parentW = root.parent ? root.parent.width : 400
    var parentH = root.parent ? root.parent.height : 500
    targetX = (xPos !== undefined && !isNaN(xPos)) ? xPos : (parentW / 2)
    targetY = (yPos !== undefined && !isNaN(yPos)) ? yPos : (parentH / 2)
    isOpen = true
  }

  function close() {
    isOpen = false
    root.closeRequested()
  }

  function triggerAction(actionId) {
    if (!snapshot) {
      close()
      return
    }
    var hash = String(snapshot.hash || "")
    if (actionId === "rollback") {
      root.rollbackRequested(hash)
    } else if (actionId === "recover") {
      root.recoverRequested(hash)
    } else if (actionId === "copyHash") {
      root.copyHashRequested(hash)
    }
    close()
  }

  function handleKey(event) {
    if (!isOpen) return false
    return menu.handleKey(event)
  }

  function handleKeyRelease(event) {
    if (!isOpen) return false
    return menu.handleKeyRelease(event)
  }

  anchors.fill: parent
  visible: isOpen

  ContextActionMenu {
    id: menu
    isOpen: root.isOpen
    items: root.menuItems
    selectedIndex: root.selectedMenuIndex
    anchorX: root.targetX
    anchorY: root.targetY
    headerIcon: "󰊢"
    metaMonospace: true
    title: (root.snapshot && (root.snapshot.cleanMessage || root.snapshot.message))
      ? String(root.snapshot.cleanMessage || root.snapshot.message)
      : "Snapshot"
    meta: root.snapshot
      ? ("[" + (root.snapshot.deviceName || "") + "] " + (root.snapshot.shortHash || ""))
      : ""
    bar: root.bar
    onSelectionRequested: function(idx) { root.selectedMenuIndex = idx }
    onItemActivated: function(actionId) { root.triggerAction(actionId) }
    onCloseRequested: root.close()
  }
}
