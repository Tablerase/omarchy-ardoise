// =============================================================================
// EmptyStateBuddy.qml
//
// Lightweight, pure-QtQuick empty-tab companion ("Capsule Buddy") perched on
// the trailing edge of the empty-state text so the sentence acts as a dock
// ledge while the character swings its legs in the air, alternates between
// thinking dots (`· · ·`) and a Nerd Font lightbulb (`󰛨`), and types on its
// laptop. Reacts live when the user types in the Quick Add input (`userTyping`).
//
// Zero binary assets, zero Canvas/ShaderEffect/MultiEffect, zero idle overhead
// (unloaded via Loader when tasks exist, panel is closed, search is active, or
// a modal is open). Honors `Style.reduceMotion` (static resting pose + Nerd
// Font outline bulb `󰌶`, 0 timers) and `LayoutMirroring.enabled` (RTL).
// =============================================================================

import QtQuick
import qs.Commons
import qs.Commons as Commons

Item {
  id: root

  // Scale unit tracking Omarchy's shared spacing scale across HiDPI/font themes
  property real u: Style.spaceReal(1.0)

  // Live theme palette roles
  property color bodyColor: Commons.Color.accent
  property color laptopColor: Commons.Color.foreground
  property color screenColor: Commons.Color.accent
  property color bulbColor: "#df8e1d"
  property color mutedColor: Commons.Color.muted
  property string fontFamily: Style.font.family

  // Behavior controls
  property bool animate: true
  property bool reducedMotion: Style.reduceMotion
  property bool userTyping: false
  property int thinkingDurationMs: 4400
  property int ideaDurationMs: 3400
  // Optional phase pin for deterministic previews/tests ("" | "thinking" | "idea" | "reduced")
  property string forcedPhase: ""

  // Logical coordinate space: 88u x 81u, dock ledge at y = 63u, trailing edge at x = 33.5u
  readonly property real dockY: 63 * u
  readonly property real dockAnchorX: 33.5 * u

  // Observable state for host and automated tests
  property bool _ideaPhase: false
  property bool _entered: false
  readonly property string phase: root.forcedPhase.length > 0
    ? root.forcedPhase
    : (root.reducedMotion ? "reduced" : ((root.userTyping || root._ideaPhase) ? "idea" : "thinking"))
  readonly property bool isThinking: root.phase === "thinking"
  readonly property bool isIdea: root.phase === "idea"
  readonly property bool isReduced: root.phase === "reduced"
  readonly property bool isAnimating: root.visible && root.animate && !root.reducedMotion && !root.isReduced
  readonly property bool _loopsActive: root.isAnimating && Style.duration(100) > 0

  // Capsule Buddy proportions
  readonly property real limbW: 4.6 * u
  readonly property real shinW: 4.4 * u
  readonly property real upperArmW: 4.1 * u
  readonly property real armW: 4.1 * u
  readonly property real torsoW: 8.4 * u
  readonly property real torsoH: 22.0 * u
  readonly property real headD: 10.0 * u

  // Internal animation channels (0 active when paused or reduced)
  property real _frontShinAngle: -10
  property real _backShinAngle: 5
  property real _ideaFrontArm: 0
  property real _ideaBackArm: 0
  property real _torsoSway: 0
  property real _bulbHaloPulse: 0
  property real _dot0Lift: 0
  property real _dot1Lift: 0
  property real _dot2Lift: 0

  // Resolved articulated pose
  property real _baseTorsoLean: root.isIdea ? 11.0 : 8.5
  property real _baseBackUpperArm: root.isThinking ? -39 : -48
  property real _baseFrontForearm: root.isThinking ? 0 : -34
  property real _baseBackForearm: root.isThinking ? 0 : -18
  property real _typingWeight: root.isIdea ? 1.0 : 0.0
  readonly property real frontShinAngle: root._loopsActive
    ? root._frontShinAngle
    : (root.isThinking ? -20 : (root.isIdea ? 6 : -10))
  readonly property real backShinAngle: root._loopsActive
    ? root._backShinAngle
    : (root.isThinking ? 6 : (root.isIdea ? -18 : 5))
  readonly property real frontForearmAngle: root._baseFrontForearm
    + (root._loopsActive ? root._ideaFrontArm * root._typingWeight : (root.isIdea ? 5 : 0))
  readonly property real backForearmAngle: root._baseBackForearm
    + (root._loopsActive ? root._ideaBackArm * root._typingWeight : (root.isIdea ? -12 : 0))
  readonly property real torsoLean: root._baseTorsoLean
    + (root._loopsActive ? root._torsoSway : 0)

  implicitWidth: Math.round(88 * u)
  implicitHeight: Math.round(81 * u)
  width: implicitWidth
  height: implicitHeight
  enabled: false
  focus: false

  // Subtle entrance (never scales from 0; instant under reduced motion or static mode)
  opacity: (root.reducedMotion || !root.animate || root._entered) ? 1.0 : 0.0
  scale: (root.reducedMotion || !root.animate || root._entered) ? 1.0 : 0.96

  Behavior on opacity { NumberAnimation { duration: Style.duration(180); easing.type: Easing.OutCubic } }
  Behavior on scale {
    NumberAnimation { duration: Style.duration(180); easing.type: Easing.Bezier; easing.bezierCurve: Style.easeOut }
  }
  Behavior on _baseTorsoLean { NumberAnimation { duration: Style.duration(240); easing.type: Easing.OutCubic } }
  Behavior on _baseBackUpperArm { NumberAnimation { duration: Style.duration(220); easing.type: Easing.OutCubic } }
  Behavior on _baseFrontForearm { NumberAnimation { duration: Style.duration(220); easing.type: Easing.OutCubic } }
  Behavior on _baseBackForearm { NumberAnimation { duration: Style.duration(220); easing.type: Easing.OutCubic } }
  Behavior on _typingWeight { NumberAnimation { duration: Style.duration(180); easing.type: Easing.OutCubic } }

  // Horizontal mirror for RTL locales so legs dangle past the trailing left edge
  transform: Scale {
    origin.x: root.width / 2
    origin.y: 0
    xScale: root.LayoutMirroring.enabled ? -1 : 1
  }

  Component.onCompleted: {
    if (root.reducedMotion || !root.animate) root._entered = true
    else Qt.callLater(function() { root._entered = true })
  }

  onUserTypingChanged: {
    if (!root.userTyping) root._ideaPhase = false
  }

  // =========================================================================
  // Motion Timers & GPU-Only Transform Animations
  // =========================================================================

  Timer {
    id: phaseTimer
    running: root.isAnimating && !root.userTyping && root.forcedPhase.length === 0
    repeat: true
    interval: root._ideaPhase ? Math.max(800, root.ideaDurationMs) : Math.max(800, root.thinkingDurationMs)
    onTriggered: root._ideaPhase = !root._ideaPhase
  }

  // Out-of-phase dock leg swings (backward angle capped at +6 deg to clear text)
  SequentialAnimation on _frontShinAngle {
    running: root._loopsActive
    loops: Animation.Infinite
    NumberAnimation { from: -24; to: 6; duration: Style.duration(980); easing.type: Easing.InOutSine }
    NumberAnimation { from: 6; to: -24; duration: Style.duration(980); easing.type: Easing.InOutSine }
  }

  SequentialAnimation on _backShinAngle {
    running: root._loopsActive
    loops: Animation.Infinite
    NumberAnimation { from: 6; to: -22; duration: Style.duration(1130); easing.type: Easing.InOutSine }
    NumberAnimation { from: -22; to: 6; duration: Style.duration(1130); easing.type: Easing.InOutSine }
  }

  SequentialAnimation on _torsoSway {
    running: root._loopsActive
    loops: Animation.Infinite
    NumberAnimation { from: -1.1; to: 1.1; duration: Style.duration(1450); easing.type: Easing.InOutSine }
    NumberAnimation { from: 1.1; to: -1.1; duration: Style.duration(1450); easing.type: Easing.InOutSine }
  }

  SequentialAnimation on _bulbHaloPulse {
    running: root._loopsActive && root.isIdea
    loops: Animation.Infinite
    NumberAnimation { from: 0; to: 1; duration: Style.duration(720); easing.type: Easing.InOutSine }
    NumberAnimation { from: 1; to: 0; duration: Style.duration(720); easing.type: Easing.InOutSine }
  }

  // Alternating typing taps during idea / userTyping phase (positive = tap down on keys, negative = lift)
  SequentialAnimation {
    running: root._loopsActive && root.isIdea
    loops: Animation.Infinite
    ParallelAnimation {
      NumberAnimation { target: root; property: "_ideaFrontArm"; to: 7; duration: Style.duration(125); easing.type: Easing.InOutSine }
      NumberAnimation { target: root; property: "_ideaBackArm"; to: -14; duration: Style.duration(125); easing.type: Easing.InOutSine }
    }
    ParallelAnimation {
      NumberAnimation { target: root; property: "_ideaFrontArm"; to: -14; duration: Style.duration(125); easing.type: Easing.InOutSine }
      NumberAnimation { target: root; property: "_ideaBackArm"; to: 7; duration: Style.duration(125); easing.type: Easing.InOutSine }
    }
    ParallelAnimation {
      NumberAnimation { target: root; property: "_ideaFrontArm"; to: 8; duration: Style.duration(115); easing.type: Easing.InOutSine }
      NumberAnimation { target: root; property: "_ideaBackArm"; to: -15; duration: Style.duration(115); easing.type: Easing.InOutSine }
    }
    ParallelAnimation {
      NumberAnimation { target: root; property: "_ideaFrontArm"; to: -12; duration: Style.duration(130); easing.type: Easing.InOutSine }
      NumberAnimation { target: root; property: "_ideaBackArm"; to: 6; duration: Style.duration(130); easing.type: Easing.InOutSine }
    }
    PauseAnimation { duration: Style.duration(210) }
  }

  // Thinking dots wave (`· · ·`)
  SequentialAnimation {
    running: root._loopsActive && root.isThinking
    loops: Animation.Infinite
    NumberAnimation { target: root; property: "_dot0Lift"; from: 0; to: 1; duration: Style.duration(170); easing.type: Easing.OutCubic }
    ParallelAnimation {
      NumberAnimation { target: root; property: "_dot0Lift"; from: 1; to: 0; duration: Style.duration(190); easing.type: Easing.InOutSine }
      NumberAnimation { target: root; property: "_dot1Lift"; from: 0; to: 1; duration: Style.duration(170); easing.type: Easing.OutCubic }
    }
    ParallelAnimation {
      NumberAnimation { target: root; property: "_dot1Lift"; from: 1; to: 0; duration: Style.duration(190); easing.type: Easing.InOutSine }
      NumberAnimation { target: root; property: "_dot2Lift"; from: 0; to: 1; duration: Style.duration(170); easing.type: Easing.OutCubic }
    }
    NumberAnimation { target: root; property: "_dot2Lift"; from: 1; to: 0; duration: Style.duration(190); easing.type: Easing.InOutSine }
    PauseAnimation { duration: Style.duration(440) }
  }

  // =========================================================================
  // Thought / Lightbulb Zone (emerges up-right from front temple over laptop)
  // =========================================================================
  Item {
    x: 31.5 * root.u; y: 1.5 * root.u; width: 46 * root.u; height: 26 * root.u

    // Rising connector dots
    Rectangle {
      x: 5.5 * root.u; y: 22.0 * root.u; width: 2.6 * root.u; height: 2.6 * root.u
      radius: width / 2; antialiasing: true
      color: root.isIdea ? root.bulbColor : root.mutedColor
      opacity: root.isReduced ? 0.45 : (root.isIdea ? 0.62 : 0.65)
      Behavior on color { ColorAnimation { duration: Style.duration(200) } }
    }
    Rectangle {
      x: 9.8 * root.u; y: 17.6 * root.u; width: 3.6 * root.u; height: 3.6 * root.u
      radius: width / 2; antialiasing: true
      color: root.isIdea ? root.bulbColor : root.mutedColor
      opacity: root.isReduced ? 0.55 : (root.isIdea ? 0.75 : 0.78)
      Behavior on color { ColorAnimation { duration: Style.duration(200) } }
    }

    // Phase 1: Thinking pill (`· · ·`)
    Rectangle {
      x: 13.5 * root.u; y: 2.5 * root.u; width: 25 * root.u; height: 13.5 * root.u
      radius: height / 2; antialiasing: true
      color: Util.alpha(root.mutedColor, 0.18)
      border.width: Math.max(1, Math.round(1 * root.u))
      border.color: Util.alpha(root.mutedColor, 0.48)
      opacity: root.isThinking ? 1.0 : 0.0
      scale: root.isThinking ? 1.0 : 0.95
      visible: opacity > 0.01

      Behavior on opacity { NumberAnimation { duration: Style.duration(root.isThinking ? 200 : 140); easing.type: Easing.OutCubic } }
      Behavior on scale { NumberAnimation { duration: Style.duration(root.isThinking ? 200 : 140); easing.type: Easing.OutCubic } }

      Row {
        anchors.centerIn: parent
        spacing: 3.2 * root.u
        Repeater {
          model: 3
          Rectangle {
            required property int index
            readonly property real lift: root._loopsActive
              ? (index === 0 ? root._dot0Lift : (index === 1 ? root._dot1Lift : root._dot2Lift))
              : (index === 0 ? 0.15 : (index === 1 ? 0.85 : 0.35))
            width: 3.0 * root.u; height: 3.0 * root.u; radius: width / 2; antialiasing: true
            color: lift > 0.45 ? root.bodyColor : root.mutedColor
            opacity: 0.58 + 0.42 * lift; y: -1.7 * root.u * lift
          }
        }
      }
    }

    // Phase 2: Idea Nerd Font lightbulb (`󰛨` md-lightbulb_on) + pulsing concentric halo
    Item {
      id: ideaBulbGroup
      x: 13.0 * root.u; y: -0.5 * root.u; width: 23 * root.u; height: 23 * root.u
      opacity: root.isIdea ? 1.0 : 0.0
      scale: root.isIdea ? 1.0 : 0.95
      visible: opacity > 0.01

      Behavior on opacity { NumberAnimation { duration: Style.duration(root.isIdea ? 210 : 140); easing.type: Easing.OutCubic } }
      Behavior on scale { NumberAnimation { duration: Style.duration(root.isIdea ? 210 : 140); easing.type: Easing.OutCubic } }

      readonly property real haloPulse: root._loopsActive ? root._bulbHaloPulse : 0.5

      Rectangle {
        anchors.centerIn: parent; width: 23 * root.u; height: 23 * root.u; radius: width / 2; antialiasing: true
        scale: 0.94 + 0.12 * ideaBulbGroup.haloPulse
        color: Util.alpha(root.bulbColor, 0.10 + 0.08 * ideaBulbGroup.haloPulse)
      }
      Rectangle {
        anchors.centerIn: parent; width: 14.5 * root.u; height: 14.5 * root.u; radius: width / 2; antialiasing: true
        scale: 0.96 + 0.07 * ideaBulbGroup.haloPulse
        color: Util.alpha(root.bulbColor, 0.20 + 0.08 * ideaBulbGroup.haloPulse)
      }

      TextMetrics {
        id: ideaBulbMetrics
        font.family: root.fontFamily
        font.pixelSize: Math.max(8, Math.round(15 * root.u))
        text: "\u{F06E8}"
      }
      Text {
        anchors.centerIn: parent
        anchors.horizontalCenterOffset: ideaBulbMetrics.tightBoundingRect.width > 0
          ? (implicitWidth / 2 - (ideaBulbMetrics.tightBoundingRect.x + ideaBulbMetrics.tightBoundingRect.width / 2))
          : 0
        text: "\u{F06E8}" // md-lightbulb_on (󰛨)
        textFormat: Text.PlainText
        color: root.bulbColor
        font.family: root.fontFamily
        font.pixelSize: Math.max(8, Math.round(15 * root.u))
        renderType: Text.NativeRendering
      }
    }

    // Phase 3: Reduced-motion static cue (Nerd Font outline bulb `󰌶` md-lightbulb_outline)
    Item {
      visible: root.isReduced
      x: 14.0 * root.u; y: 0.5 * root.u; width: 21 * root.u; height: 21 * root.u

      Rectangle {
        anchors.centerIn: parent; width: 16 * root.u; height: 16 * root.u; radius: width / 2; antialiasing: true
        color: Util.alpha(root.bulbColor, 0.10)
      }
      TextMetrics {
        id: reducedBulbMetrics
        font.family: root.fontFamily
        font.pixelSize: Math.max(8, Math.round(14 * root.u))
        text: "\u{F0336}"
      }
      Text {
        anchors.centerIn: parent
        anchors.horizontalCenterOffset: reducedBulbMetrics.tightBoundingRect.width > 0
          ? (implicitWidth / 2 - (reducedBulbMetrics.tightBoundingRect.x + reducedBulbMetrics.tightBoundingRect.width / 2))
          : 0
        text: "\u{F0336}" // md-lightbulb_outline (󰌶)
        textFormat: Text.PlainText
        color: Util.alpha(root.bulbColor, 0.88)
        font.family: root.fontFamily
        font.pixelSize: Math.max(8, Math.round(14 * root.u))
        renderType: Text.NativeRendering
      }
    }
  }

  // =========================================================================
  // Capsule Buddy Rig (dock ledge at y = dockY)
  // =========================================================================
  Item {
    anchors.fill: parent

    // Back leg (dimmer for 2.5D depth)
    Rectangle {
      x: 26.5 * root.u; y: root.dockY - root.limbW - 0.8 * root.u
      width: 15.0 * root.u; height: root.limbW; radius: height / 2; antialiasing: true
      color: root.bodyColor; opacity: 0.45

      Rectangle {
        id: backShin
        x: parent.width - root.shinW; y: (parent.height - root.shinW) / 2
        width: root.shinW; height: 14.8 * root.u; radius: width / 2; antialiasing: true
        color: root.bodyColor
        transform: Rotation { origin.x: backShin.width / 2; origin.y: backShin.width / 2; angle: root.backShinAngle }
      }
    }

    // Upper body (pivots gently at hip)
    Item {
      x: 25.5 * root.u; y: root.dockY - root.limbW / 2; width: 1; height: 1
      transform: Rotation { origin.x: 0; origin.y: 0; angle: root.torsoLean }

      Rectangle {
        id: backUpperArm
        x: 1.5 * root.u; y: -root.torsoH + 3.1 * root.u
        width: root.upperArmW; height: 11.2 * root.u; radius: width / 2; antialiasing: true
        color: root.bodyColor; opacity: 0.45
        transform: Rotation { origin.x: backUpperArm.width / 2; origin.y: backUpperArm.width / 2; angle: root._baseBackUpperArm }

        Rectangle {
          id: backForearm
          x: (parent.width - root.armW) / 2; y: parent.height - (parent.width + root.armW) / 2
          width: root.armW; height: 8.6 * root.u; radius: width / 2; antialiasing: true
          color: root.bodyColor
          transform: Rotation { origin.x: backForearm.width / 2; origin.y: backForearm.width / 2; angle: root.backForearmAngle }
        }
      }

      Rectangle {
        x: -width / 2; y: -height + 2.5 * root.u
        width: root.torsoW; height: root.torsoH; radius: width / 2; antialiasing: true
        color: root.bodyColor
      }

      Rectangle {
        x: -width / 2 + 0.5 * root.u; y: -root.torsoH - height - 0.5 * root.u
        width: root.headD; height: root.headD; radius: width / 2; antialiasing: true
        color: root.bodyColor
      }
    }

    // Front leg (rests flush on top of dock ledge y = dockY)
    Rectangle {
      x: 24 * root.u; y: root.dockY - root.limbW
      width: 15.8 * root.u; height: root.limbW; radius: height / 2; antialiasing: true
      color: root.bodyColor

      Rectangle {
        id: frontShin
        x: parent.width - root.shinW; y: (parent.height - root.shinW) / 2
        width: root.shinW; height: 15.2 * root.u; radius: width / 2; antialiasing: true
        color: root.bodyColor
        transform: Rotation { origin.x: frontShin.width / 2; origin.y: frontShin.width / 2; angle: root.frontShinAngle }
      }
    }

    // Laptop (rests snugly on thighs beneath typing hands)
    Item {
      x: 34.0 * root.u; y: root.dockY - root.limbW - 1.2 * root.u
      width: 18 * root.u; height: 14 * root.u
      transform: Rotation { origin.x: 0; origin.y: 0; angle: -4 }

      // Directional linear-gradient screen light cast toward buddy
      Rectangle {
        x: 3.5 * root.u; y: -11.0 * root.u; width: 10.5 * root.u; height: 11.0 * root.u
        radius: 2 * root.u; antialiasing: true
        opacity: root.isIdea ? 1.0 : (root.isReduced ? 0.35 : 0.6)
        Behavior on opacity { NumberAnimation { duration: Style.duration(220); easing.type: Easing.OutCubic } }
        transform: Rotation { origin.x: 10.5 * root.u; origin.y: 11.0 * root.u; angle: 14 }
        gradient: Gradient {
          orientation: Gradient.Horizontal
          GradientStop { position: 0.0; color: Util.alpha(root.screenColor, 0.0) }
          GradientStop { position: 0.65; color: Util.alpha(root.screenColor, 0.14) }
          GradientStop { position: 1.0; color: Util.alpha(root.screenColor, 0.30) }
        }
      }

      // Keyboard deck + subtle reactive keycap ticks
      Rectangle {
        x: 0; y: 0; width: 14.2 * root.u; height: 2.3 * root.u
        radius: height / 2; antialiasing: true
        color: root.laptopColor; opacity: 0.88

        Row {
          x: 2.3 * root.u; y: -0.9 * root.u; spacing: 1.4 * root.u
          Repeater {
            model: 4
            Rectangle {
              required property int index
              readonly property bool pressedTick: root.isIdea && (
                ((index === 0 || index === 2) && root._ideaFrontArm > 2)
                || ((index === 1 || index === 3) && root._ideaBackArm > 1)
              )
              width: 1.4 * root.u; height: 1.1 * root.u; radius: 0.4 * root.u
              color: root.screenColor
              opacity: pressedTick ? 1.0 : (root.isIdea ? 0.72 : (root.isReduced ? 0.45 : 0.58))
            }
          }
        }
      }

      // Angled display lid + inner screen glow strip
      Rectangle {
        id: lid
        x: 12.5 * root.u; y: -11.5 * root.u; width: 2.3 * root.u; height: 13.2 * root.u
        radius: width / 2; antialiasing: true
        color: root.laptopColor; opacity: 0.92
        transform: Rotation { origin.x: lid.width / 2; origin.y: lid.height - 1.1 * root.u; angle: 20 }

        Rectangle {
          x: 0.1 * root.u; y: 1.4 * root.u; width: 1.0 * root.u; height: parent.height - 3.0 * root.u
          radius: width / 2; color: root.screenColor
          opacity: root.isIdea ? 1.0 : (root.isReduced ? 0.65 : 0.82)
          Behavior on opacity { NumberAnimation { duration: Style.duration(220); easing.type: Easing.OutCubic } }
        }
      }
    }

    // Front arm (reaches clearly forward from shoulder with daylight from chest onto keyboard)
    Item {
      x: 25.5 * root.u; y: root.dockY - root.limbW / 2; width: 1; height: 1
      transform: Rotation { origin.x: 0; origin.y: 0; angle: root.torsoLean }

      Rectangle {
        id: frontUpperArm
        x: 0.9 * root.u; y: -root.torsoH + 3.6 * root.u
        width: root.upperArmW; height: 11.6 * root.u; radius: width / 2; antialiasing: true
        color: root.bodyColor
        transform: Rotation { origin.x: frontUpperArm.width / 2; origin.y: frontUpperArm.width / 2; angle: -41 }

        Rectangle {
          id: frontForearm
          x: (parent.width - root.armW) / 2; y: parent.height - (parent.width + root.armW) / 2
          width: root.armW; height: 8.8 * root.u; radius: width / 2; antialiasing: true
          color: root.bodyColor
          transform: Rotation { origin.x: frontForearm.width / 2; origin.y: frontForearm.width / 2; angle: root.frontForearmAngle }
        }
      }
    }
  }
}
