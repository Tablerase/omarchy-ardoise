// @ts-check
// =============================================================================
// GitSync.js
//
// Core utilities for parsing git snapshots, formatting device-tagged commits,
// and handling multi-device sync metadata for tablerase.ardoise.
// =============================================================================

/**
 * @typedef {Object} GitSnapshot
 * @property {string} hash - Full commit hash
 * @property {string} shortHash - 7-char short hash
 * @property {string} author - Commit author name
 * @property {string} email - Commit author email
 * @property {number} timestamp - Epoch timestamp in milliseconds
 * @property {string} message - Full commit message
 * @property {string} cleanMessage - Commit message without device prefix
 * @property {string} deviceName - Identified device name
 * @property {number} [pendingCount] - Number of pending tasks if recorded in commit message
 */

/**
 * Extracts a device name from a commit message prefix "[DeviceName] ..." or author name.
 * @param {string} message
 * @param {string} [fallbackAuthor]
 * @returns {string}
 */
function extractDeviceName(message, fallbackAuthor) {
  if (!message) return fallbackAuthor || "unknown"
  var match = String(message).trim().match(/^\[([^\]]+)\]/)
  if (match && match[1]) {
    return match[1].trim()
  }
  return fallbackAuthor ? String(fallbackAuthor).trim() : "unknown"
}

/**
 * Extracts clean message without "[DeviceName]" prefix and trailing "(N pending)" count.
 * @param {string} message
 * @returns {string}
 */
function extractCleanMessage(message) {
  if (!message) return ""
  return String(message)
    .replace(/^\[[^\]]+\]\s*/, "")
    .replace(/\s*\(\d+\s+pending\)\s*$/, "")
    .trim()
}

/**
 * Extracts pending count from commit message if present (e.g. "(14 pending)").
 * @param {string} message
 * @returns {number|undefined}
 */
function extractPendingCount(message) {
  if (!message) return undefined
  var match = String(message).match(/\((\d+)\s+pending\)/)
  if (match && match[1]) {
    var num = parseInt(match[1], 10)
    return isNaN(num) ? undefined : num
  }
  return undefined
}

/**
 * Parses raw git log output into structured snapshot objects.
 * Format expected: %H|%an|%ae|%at|%s
 * @param {string} rawLog
 * @returns {GitSnapshot[]}
 */
function parseGitLog(rawLog) {
  if (!rawLog || typeof rawLog !== "string") return []
  var lines = rawLog.split("\n")
  var snapshots = []

  for (var i = 0; i < lines.length; i++) {
    var line = lines[i].trim()
    if (!line) continue
    var parts = line.split("|")
    if (parts.length < 5) continue

    var hash = parts[0].trim()
    var author = parts[1].trim()
    var email = parts[2].trim()
    var epochSec = parseInt(parts[3].trim(), 10)
    var timestamp = !isNaN(epochSec) ? epochSec * 1000 : Date.now()
    var message = parts.slice(4).join("|").trim()

    var deviceName = extractDeviceName(message, author)
    var cleanMessage = extractCleanMessage(message)
    var pendingCount = extractPendingCount(message)

    snapshots.push({
      hash: hash,
      shortHash: hash.substring(0, 7),
      author: author,
      email: email,
      timestamp: timestamp,
      message: message,
      cleanMessage: cleanMessage,
      deviceName: deviceName,
      pendingCount: pendingCount
    })
  }

  return snapshots
}

/**
 * Builds a standardized device-tagged commit message.
 * @param {string} deviceName
 * @param {string} action
 * @param {number} [pendingCount]
 * @returns {string}
 */
function buildCommitMessage(deviceName, action, pendingCount) {
  var dev = (deviceName && String(deviceName).trim()) ? String(deviceName).trim() : "unknown"
  var act = (action && String(action).trim()) ? String(action).trim() : "Update tasks"
  if (pendingCount !== undefined && pendingCount !== null && !isNaN(pendingCount)) {
    return "[" + dev + "] " + act + " (" + pendingCount + " pending)"
  }
  return "[" + dev + "] " + act
}

/**
 * Formats a relative timestamp (e.g. "just now", "5m ago", "2h ago", "yesterday", "Sep 28").
 * @param {number} timestampMs
 * @param {number} [nowMs]
 * @returns {string}
 */
function formatRelativeTime(timestampMs, nowMs) {
  var now = nowMs !== undefined ? nowMs : Date.now()
  var diffSec = Math.floor((now - timestampMs) / 1000)

  if (diffSec < 60) return "just now"
  var diffMin = Math.floor(diffSec / 60)
  if (diffMin < 60) return diffMin + "m ago"
  var diffHours = Math.floor(diffMin / 60)
  if (diffHours < 24) return diffHours + "h ago"
  var diffDays = Math.floor(diffHours / 24)
  if (diffDays === 1) return "yesterday"
  if (diffDays < 7) return diffDays + "d ago"

  var d = new Date(timestampMs)
  var months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
  return months[d.getMonth()] + " " + d.getDate()
}

/**
 * Validates a git remote URL (SSH or HTTPS).
 * @param {string} url
 * @returns {boolean}
 */
function isValidRemoteUrl(url) {
  if (!url || typeof url !== "string") return false
  var s = url.trim()
  if (!s) return false
  // git@github.com:user/repo.git or https://github.com/user/repo.git or ssh://...
  var sshRegex = /^(git@[a-zA-Z0-9_\-\.]+:|ssh:\/\/[a-zA-Z0-9_\-\.@:]+\/)[a-zA-Z0-9_\-\.\/]+(?:\.git)?$/
  var httpsRegex = /^https?:\/\/[a-zA-Z0-9_\-\.]+(?::[0-9]+)?\/[a-zA-Z0-9_\-\.\/]+(?:\.git)?$/
  return sshRegex.test(s) || httpsRegex.test(s)
}

/**
 * Filters an array of GitSnapshot objects by a free-text query.
 *
 * Splits the query into whitespace-separated tokens. A snapshot matches when
 * **every** token is found in at least one of its metadata fields
 * (case-insensitive):
 *  - `cleanMessage` / `message`
 *  - `deviceName` (strips a leading `#` or surrounding `[…]` from the token
 *    before comparing so `#laptop` and `[laptop]` both find device "laptop")
 *  - `shortHash` / `hash` (substring match)
 *  - `author`
 *
 * When optional `deletedTasks` (from Git history scan) is supplied, a snapshot
 * also matches if any deleted task recorded in that commit (`deletedInHash`)
 * satisfies all query tokens across its title, description, profile, repo,
 * tags, or id — enabling content search for deleted tasks directly inside
 * GitModal without spawning processes per keystroke.
 *
 * Returns the original array unchanged when the query is empty or whitespace.
 * Returns `[]` safely when the input is not a valid array.
 *
 * @param {GitSnapshot[]} snapshots
 * @param {string} query
 * @param {any[]} [deletedTasks]
 * @returns {GitSnapshot[]}
 */
function filterSnapshots(snapshots, query, deletedTasks) {
  if (!Array.isArray(snapshots)) return []
  if (!query || typeof query !== "string" || !query.trim()) return snapshots

  var tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (tokens.length === 0) return snapshots

  // Build set of commit hashes whose deleted task content satisfies all tokens
  /** @type {Record<string, boolean>|null} */
  var contentMatchHashes = null
  if (Array.isArray(deletedTasks) && deletedTasks.length > 0) {
    contentMatchHashes = Object.create(null)
    for (var di = 0; di < deletedTasks.length; di++) {
      var dt = deletedTasks[di]
      if (!dt || typeof dt !== "object" || !dt.deletedInHash) continue
      var hay = (
        String(dt.title || "") + "\n" +
        String(dt.description || "") + "\n" +
        String(dt.profile || "") + "\n" +
        String(dt.repo || "") + "\n" +
        (Array.isArray(dt.tags) ? dt.tags.join(" ") : "") + "\n" +
        String(dt.id || "")
      ).toLowerCase()
      var allMatch = true
      for (var ti = 0; ti < tokens.length; ti++) {
        if (hay.indexOf(tokens[ti]) === -1) {
          allMatch = false
          break
        }
      }
      if (allMatch) {
        contentMatchHashes[String(dt.deletedInHash)] = true
      }
    }
  }

  return snapshots.filter(function(snap) {
    if (contentMatchHashes && snap.hash && contentMatchHashes[String(snap.hash)]) {
      return true
    }
    return tokens.every(function(token) {
      // Normalize device-tag syntax: strip leading # or surrounding [...]
      var deviceToken = token.replace(/^\[(.+)\]$/, "$1").replace(/^#/, "")

      var msg = ((snap.cleanMessage || "") + " " + (snap.message || "")).toLowerCase()
      var device = (snap.deviceName || "").toLowerCase()
      var shortH = (snap.shortHash || "").toLowerCase()
      var fullH = (snap.hash || "").toLowerCase()
      var auth = (snap.author || "").toLowerCase()

      return (
        msg.indexOf(token) !== -1 ||
        device.indexOf(deviceToken) !== -1 ||
        shortH.indexOf(token) !== -1 ||
        fullH.indexOf(token) !== -1 ||
        auth.indexOf(token) !== -1
      )
    })
  })
}

/**
 * Diagnoses git sync failure output and returns a helpful, human-readable message.
 * @param {string} rawOutput
 * @param {number} [exitCode]
 * @returns {string}
 */
function diagnoseGitSyncError(rawOutput, exitCode) {
  var text = (rawOutput || "").trim()
  if (!text) {
    return exitCode ? "Sync failed (exit code " + exitCode + ")" : "Sync failed (check connection/auth)"
  }
  if (/destination_not_private|repository is not private|repository is public|hook declined/i.test(text)) {
    return "Push blocked: Remote repository is public. Personal tasks must only be stored in private repositories."
  }
  if (/passphrase/i.test(text)) {
    return "SSH key locked. Run 'ssh-add' in terminal to load key."
  }
  if (/permission denied \(publickey\)/i.test(text)) {
    return "SSH auth failed (Permission denied). Run 'ssh-add' or check remote keys."
  }
  if (/could not resolve host/i.test(text) || /failed to connect/i.test(text) || /network is unreachable/i.test(text)) {
    return "Network offline: Could not connect to remote host."
  }
  if (/couldn't find remote ref/i.test(text)) {
    return "Remote branch not found (empty remote repository)."
  }
  if (/repository not found/i.test(text)) {
    return "Remote repository not found on remote."
  }
  if (/authentication failed/i.test(text) || /invalid username or password/i.test(text)) {
    return "HTTP authentication failed. Check credentials."
  }
  if (/host key verification failed/i.test(text)) {
    return "Host key verification failed. Connect via SSH once in terminal."
  }
  var fatalMatch = text.match(/fatal:\s*([^\n\r]+)/i)
  if (fatalMatch && fatalMatch[1]) {
    var msg = fatalMatch[1].trim()
    return "Sync failed: " + msg.charAt(0).toUpperCase() + msg.slice(1)
  }
  var errMatch = text.match(/error:\s*([^\n\r]+)/i)
  if (errMatch && errMatch[1]) {
    return "Sync error: " + errMatch[1].trim()
  }
  return "Sync failed: " + text.split("\n")[0].substring(0, 80)
}

/**
 * Diagnoses automated local snapshot commit errors and returns an actionable message.
 * Specifically detects commit signing failures without disrupting working configurations.
 * @param {string} rawOutput - stderr or combined output from git commit
 * @param {number} [exitCode] - Process exit code
 * @returns {string}
 */
function diagnoseSnapshotError(rawOutput, exitCode) {
  var text = (rawOutput || "").trim()
  if (!text) {
    return exitCode ? "Automatic snapshot failed (exit code " + exitCode + ")" : ""
  }
  if (/gpgsign|signing|passphrase|ssh_askpass/i.test(text)) {
    return "Snapshots paused: Commit signing failed because the private key is locked. Load key with 'ssh-add' or disable signing for Ardoise."
  }
  if (/index\.lock|another git process/i.test(text)) {
    return "Git index locked by another process. Snapshot will retry automatically."
  }
  var fatalMatch = text.match(/fatal:\s*([^\n\r]+)/i)
  if (fatalMatch && fatalMatch[1]) {
    var msg = fatalMatch[1].trim()
    return "Snapshot error: " + msg.charAt(0).toUpperCase() + msg.slice(1)
  }
  var errMatch = text.match(/error:\s*([^\n\r]+)/i)
  if (errMatch && errMatch[1]) {
    return "Snapshot error: " + errMatch[1].trim()
  }
  return "Snapshot failed: " + text.split("\n")[0].substring(0, 80)
}

/**
 * Computes a structured diff between snapshot tasks and parent tasks (and active store).
 * When optional `archivedTasks` is provided, tasks present in the completed archive
 * are flagged `isArchived: true` and `isMissing: false` so intentionally archived
 * completed tasks are not falsely badged as `+ Recoverable`.
 *
 * @param {any[]} snapshotTasks - Tasks recorded in snapshot (hash:todos.json)
 * @param {any[]} parentTasks - Tasks recorded in parent commit (hash^:todos.json)
 * @param {any[]} [liveTasks] - Active tasks in current store (store.todos)
 * @param {any[]} [archivedTasks] - Completed archived tasks (archive.archived)
 * @returns {{
 *   tasks: any[],
 *   summary: { added: number, removed: number, completed: number, reopened: number, modified: number, unchanged: number },
 *   hasChanges: boolean
 * }}
 */
function computeSnapshotDiff(snapshotTasks, parentTasks, liveTasks, archivedTasks) {
  var sTasks = Array.isArray(snapshotTasks) ? snapshotTasks : []
  var pTasks = Array.isArray(parentTasks) ? parentTasks : []
  var lTasks = Array.isArray(liveTasks) ? liveTasks : []
  var aTasks = Array.isArray(archivedTasks) ? archivedTasks : []

  var pMap = new Map()
  for (var i = 0; i < pTasks.length; i++) {
    if (pTasks[i] && pTasks[i].id !== undefined) {
      pMap.set(String(pTasks[i].id), pTasks[i])
    }
  }

  var sMap = new Map()
  for (var j = 0; j < sTasks.length; j++) {
    if (sTasks[j] && sTasks[j].id !== undefined) {
      sMap.set(String(sTasks[j].id), sTasks[j])
    }
  }

  var lMap = new Map()
  for (var k = 0; k < lTasks.length; k++) {
    if (lTasks[k] && lTasks[k].id !== undefined) {
      lMap.set(String(lTasks[k].id), lTasks[k])
    }
  }

  var aMap = new Map()
  for (var a = 0; a < aTasks.length; a++) {
    if (aTasks[a] && aTasks[a].id !== undefined) {
      aMap.set(String(aTasks[a].id), aTasks[a])
    }
  }

  var summary = {
    added: 0,
    removed: 0,
    completed: 0,
    reopened: 0,
    modified: 0,
    unchanged: 0
  }

  var resultTasks = []
  var isInitial = pTasks.length === 0

  // 1. Process tasks present in snapshot
  for (var m = 0; m < sTasks.length; m++) {
    var task = sTasks[m]
    var idStr = String(task.id)
    var isArchived = !lMap.has(idStr) && aMap.has(idStr)
    var isMissing = !lMap.has(idStr) && !isArchived
    var diffStatus = "unchanged"
    var diffDetail = ""

    if (isInitial) {
      diffStatus = "added"
      summary.added++
    } else if (!pMap.has(idStr)) {
      diffStatus = "added"
      summary.added++
    } else {
      var pTask = pMap.get(idStr)
      var pDue = pTask.dueDate || null
      var tDue = task.dueDate || null
      var pRems = JSON.stringify(pTask.reminders || [])
      var tRems = JSON.stringify(task.reminders || [])
      var pTags = JSON.stringify(pTask.tags || [])
      var tTags = JSON.stringify(task.tags || [])
      if (!pTask.done && task.done) {
        diffStatus = "completed"
        summary.completed++
      } else if (pTask.done && !task.done) {
        diffStatus = "reopened"
        summary.reopened++
      } else if (
        pTask.title !== task.title ||
        pTask.description !== task.description ||
        pTask.profile !== task.profile ||
        pTags !== tTags ||
        pDue !== tDue ||
        pTask.reminder !== task.reminder ||
        pRems !== tRems
      ) {
        diffStatus = "modified"
        summary.modified++
        if (pTask.title !== task.title) diffDetail = "title"
        else if (pTask.description !== task.description) diffDetail = "notes"
        else if (pTask.profile !== task.profile) diffDetail = "profile"
        else if (pDue !== tDue) diffDetail = "due"
        else if (pTask.reminder !== task.reminder || pRems !== tRems) diffDetail = "reminder"
        else diffDetail = "tags"
      } else {
        diffStatus = "unchanged"
        summary.unchanged++
      }
    }

    resultTasks.push(Object.assign({}, task, {
      diffStatus: diffStatus,
      diffDetail: diffDetail,
      isMissing: isMissing,
      isArchived: isArchived
    }))
  }

  // 2. Process tasks deleted in this snapshot (present in parent, absent in snapshot)
  if (!isInitial) {
    for (var n = 0; n < pTasks.length; n++) {
      var pt = pTasks[n]
      var ptIdStr = String(pt.id)
      if (!sMap.has(ptIdStr)) {
        summary.removed++
        var ptArchived = !lMap.has(ptIdStr) && aMap.has(ptIdStr)
        resultTasks.push(Object.assign({}, pt, {
          diffStatus: "removed",
          diffDetail: ptArchived ? "archived" : "deleted",
          isMissing: !lMap.has(ptIdStr) && !ptArchived,
          isArchived: ptArchived
        }))
      }
    }
  }

  // 3. Sort order: changed tasks first
  /** @type {Record<string, number>} */
  var priority = {
    added: 0,
    removed: 1,
    completed: 2,
    reopened: 3,
    modified: 4,
    unchanged: 5
  }

  resultTasks.sort(function(a, b) {
    var pa = (a.diffStatus && priority[a.diffStatus] !== undefined) ? priority[a.diffStatus] : 5
    var pb = (b.diffStatus && priority[b.diffStatus] !== undefined) ? priority[b.diffStatus] : 5
    if (pa !== pb) return pa - pb
    return (a.title || "").localeCompare(b.title || "")
  })

  var hasChanges = (summary.added + summary.removed + summary.completed + summary.reopened + summary.modified) > 0

  return {
    tasks: resultTasks,
    summary: summary,
    hasChanges: hasChanges
  }
}

/**
 * Slices exactly `byteLen` UTF-8 bytes from a JavaScript (UTF-16) string starting
 * at `startIdx`. Works identically in Node.js, Bun, and Qt6 QV4 without Buffer,
 * handling multi-byte UTF-8 characters (accents, emojis, Nerd Font PUA glyphs).
 * @param {string} str
 * @param {number} startIdx
 * @param {number} byteLen
 * @returns {{ text: string, nextIdx: number }}
 */
function sliceUtf8Bytes(str, startIdx, byteLen) {
  var bytes = 0
  var i = startIdx
  var len = str.length
  while (i < len && bytes < byteLen) {
    var c = str.charCodeAt(i)
    if (c <= 0x7f) {
      bytes += 1
      i += 1
    } else if (c <= 0x7ff) {
      bytes += 2
      i += 1
    } else if (c >= 0xd800 && c <= 0xdbff && i + 1 < len) {
      var next = str.charCodeAt(i + 1)
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4
        i += 2
      } else {
        bytes += 3
        i += 1
      }
    } else {
      bytes += 3
      i += 1
    }
  }
  return { text: str.slice(startIdx, i), nextIdx: i }
}

/**
 * Parses raw `git cat-file --batch` stdout into an array of blob strings (or
 * `null` for missing / non-blob entries), preserving exact commit ordering.
 * Immune to delimiter collisions and safe with multi-byte Unicode content.
 * @param {string} batchText
 * @returns {(string|null)[]}
 */
function parseGitCatFileBatch(batchText) {
  if (!batchText || typeof batchText !== "string") return []
  /** @type {(string|null)[]} */
  var blobs = []
  var pos = 0
  var len = batchText.length

  while (pos < len) {
    var nl = batchText.indexOf("\n", pos)
    if (nl === -1) break
    var header = batchText.slice(pos, nl).trim()
    pos = nl + 1
    if (!header) continue

    var parts = header.split(" ")
    if (parts.length >= 2 && parts[parts.length - 1] === "missing") {
      blobs.push(null)
      continue
    }
    if (parts.length >= 3) {
      var objType = parts[1]
      var size = parseInt(parts[2], 10)
      if (isNaN(size) || size < 0) {
        blobs.push(null)
        continue
      }
      var sliced = sliceUtf8Bytes(batchText, pos, size)
      pos = sliced.nextIdx
      if (pos < len && batchText.charCodeAt(pos) === 10) {
        pos += 1
      }
      blobs.push(objType === "blob" ? sliced.text : null)
    } else {
      blobs.push(null)
    }
  }
  return blobs
}

/**
 * Extracts tasks that were deleted in historical Git commits from combined
 * `git rev-list` + `===ARDOISE_BLOBS===` + `git cat-file --batch` output.
 *
 * Compares consecutive snapshots (`C[i]` vs older `C[i+1]`), deduplicates by
 * task id (keeping the most recent deletion), and excludes any task currently
 * active (`liveTasks`), completed in archive (`archivedTasks`), or already
 * present in Trash (`trashTasks`).
 *
 * @param {string} rawOutput
 * @param {any[]} [liveTasks]
 * @param {any[]} [archivedTasks]
 * @param {any[]} [trashTasks]
 * @returns {any[]}
 */
function extractDeletedTasksFromBatch(rawOutput, liveTasks, archivedTasks, trashTasks) {
  if (!rawOutput || typeof rawOutput !== "string") return []
  var marker = "\n===ARDOISE_BLOBS===\n"
  var splitIdx = rawOutput.indexOf(marker)
  var metaSection = ""
  var blobSection = ""
  if (splitIdx !== -1) {
    metaSection = rawOutput.slice(0, splitIdx)
    blobSection = rawOutput.slice(splitIdx + marker.length)
  } else if (rawOutput.indexOf("===ARDOISE_BLOBS===\n") === 0) {
    return []
  } else {
    return []
  }

  /** @type {Array<{hash: string, shortHash: string, timestamp: number, message: string}>} */
  var commits = []
  var metaLines = metaSection.split("\n")
  for (var i = 0; i < metaLines.length; i++) {
    var line = metaLines[i].trim()
    if (!line) continue
    var parts = line.split("|")
    if (parts.length < 3) continue
    var h = parts[0].trim()
    if (!/^[0-9a-fA-F]{7,40}$/.test(h)) continue
    var sec = parseInt(parts[1].trim(), 10)
    commits.push({
      hash: h,
      shortHash: h.substring(0, 7),
      timestamp: !isNaN(sec) ? sec * 1000 : Date.now(),
      message: parts.slice(2).join("|").trim()
    })
  }

  if (commits.length < 2) return []

  var blobs = parseGitCatFileBatch(blobSection)
  var count = Math.min(commits.length, blobs.length)
  if (count < 2) return []

  // Parse each commit's todos array once
  /** @type {Array<any[]|null>} */
  var commitTodos = []
  for (var ci = 0; ci < count; ci++) {
    var rawBlob = blobs[ci]
    if (!rawBlob) {
      commitTodos.push(null)
      continue
    }
    try {
      var parsed = JSON.parse(rawBlob)
      if (parsed && Array.isArray(parsed.todos)) {
        commitTodos.push(parsed.todos)
      } else if (Array.isArray(parsed)) {
        commitTodos.push(parsed)
      } else {
        commitTodos.push([])
      }
    } catch (_e) {
      commitTodos.push(null)
    }
  }

  // Exclude IDs already accounted for in active store, completed archive, or Trash
  var excludedIds = Object.create(null)
  var live = Array.isArray(liveTasks) ? liveTasks : []
  for (var li = 0; li < live.length; li++) {
    if (live[li] && live[li].id !== undefined) excludedIds[String(live[li].id)] = true
  }
  var arch = Array.isArray(archivedTasks) ? archivedTasks : []
  for (var ai = 0; ai < arch.length; ai++) {
    if (arch[ai] && arch[ai].id !== undefined) excludedIds[String(arch[ai].id)] = true
  }
  var trash = Array.isArray(trashTasks) ? trashTasks : []
  for (var ti = 0; ti < trash.length; ti++) {
    if (trash[ti] && trash[ti].id !== undefined) excludedIds[String(trash[ti].id)] = true
  }

  var seenDeleted = Object.create(null)
  /** @type {any[]} */
  var deletedList = []

  // Walk newest -> oldest so first seen deletion per ID is always the most recent
  for (var idx = 0; idx < count - 1; idx++) {
    var newerTodos = commitTodos[idx]
    var olderTodos = commitTodos[idx + 1]
    if (!newerTodos || !olderTodos) continue

    var newerIds = Object.create(null)
    for (var ni = 0; ni < newerTodos.length; ni++) {
      if (newerTodos[ni] && newerTodos[ni].id !== undefined) {
        newerIds[String(newerTodos[ni].id)] = true
      }
    }

    var deletionCommit = commits[idx]
    for (var oi = 0; oi < olderTodos.length; oi++) {
      var oldTask = olderTodos[oi]
      if (!oldTask || oldTask.id === undefined || !oldTask.title) continue
      var idKey = String(oldTask.id)
      if (newerIds[idKey] || excludedIds[idKey] || seenDeleted[idKey]) continue

      seenDeleted[idKey] = true
      var copy = Object.assign({}, oldTask, {
        deletedAt: deletionCommit.timestamp,
        deletedSource: "git",
        deletedInHash: deletionCommit.hash,
        deletedInShortHash: deletionCommit.shortHash
      })
      delete copy.diffStatus
      delete copy.diffDetail
      delete copy.isMissing
      delete copy.isArchived
      deletedList.push(copy)
    }
  }

  deletedList.sort(function(a, b) {
    return (Number(b.deletedAt) || 0) - (Number(a.deletedAt) || 0)
  })
  return deletedList
}

/**
 * Normalizes a task's reminders list without transient `notified` flags so
 * substantive reminder edits can be distinguished from notification delivery.
 * @param {any} task
 * @returns {string}
 */
function _reminderScheduleSignature(task) {
  if (!task || typeof task !== "object") return "[]"
  if (Array.isArray(task.reminders) && task.reminders.length > 0) {
    var out = []
    for (var i = 0; i < task.reminders.length; i++) {
      var r = task.reminders[i]
      if (!r) continue
      out.push({
        id: r.id !== undefined ? String(r.id) : "",
        time: r.time !== undefined ? String(r.time) : "",
        label: r.label !== undefined ? String(r.label) : ""
      })
    }
    return JSON.stringify(out)
  }
  return task.reminder ? JSON.stringify([{ time: String(task.reminder) }]) : "[]"
}

/**
 * Extracts notification-delivery signature for a task so `Service.qml`
 * marking reminders notified can be recognized cleanly.
 * @param {any} task
 * @returns {string}
 */
function _reminderNotifiedSignature(task) {
  if (!task || typeof task !== "object") return ""
  var flags = [Boolean(task.notified)]
  if (Array.isArray(task.reminders)) {
    for (var i = 0; i < task.reminders.length; i++) {
      flags.push(Boolean(task.reminders[i] && task.reminders[i].notified))
    }
  }
  return JSON.stringify(flags)
}

/**
 * Builds a sanitized profile tag fragment for privacy-safe commit messages.
 * @param {any} profile
 * @returns {string}
 */
function _formatProfileFragment(profile) {
  var p = (profile && String(profile).trim())
    ? String(profile).trim().replace(/[^a-zA-Z0-9_-]/g, "")
    : ""
  return p ? ("#" + p + " ") : ""
}

/**
 * Infers a privacy-safe semantic commit action message by diffing a previous
 * normalized store against a newly loaded store (for external writes such as
 * QuickAdd, Service reminder notifications, or external editor edits).
 *
 * Returns `null` when both stores are equivalent (no semantic change).
 * Never includes task titles or notes in the returned message.
 *
 * @param {any} prevStore
 * @param {any} nextStore
 * @returns {string|null}
 */
function describeStoreChange(prevStore, nextStore) {
  var prevTodos = (prevStore && Array.isArray(prevStore.todos)) ? prevStore.todos : []
  var nextTodos = (nextStore && Array.isArray(nextStore.todos)) ? nextStore.todos : []

  /** @type {Record<string, any>} */
  var prevMap = Object.create(null)
  for (var i = 0; i < prevTodos.length; i++) {
    var pt = prevTodos[i]
    if (pt && pt.id !== undefined) prevMap[String(pt.id)] = pt
  }

  /** @type {Record<string, any>} */
  var nextMap = Object.create(null)
  for (var j = 0; j < nextTodos.length; j++) {
    var nt = nextTodos[j]
    if (nt && nt.id !== undefined) nextMap[String(nt.id)] = nt
  }

  /** @type {any[]} */
  var added = []
  /** @type {any[]} */
  var removed = []
  /** @type {any[]} */
  var completed = []
  /** @type {any[]} */
  var reopened = []
  /** @type {any[]} */
  var modified = []
  var notifiedOnlyCount = 0

  for (var ni = 0; ni < nextTodos.length; ni++) {
    var cur = nextTodos[ni]
    if (!cur || cur.id === undefined) continue
    var key = String(cur.id)
    var old = prevMap[key]
    if (!old) {
      added.push(cur)
      continue
    }
    var oldDone = Boolean(old.done)
    var curDone = Boolean(cur.done)
    if (!oldDone && curDone) {
      completed.push(cur)
      continue
    }
    if (oldDone && !curDone) {
      reopened.push(cur)
      continue
    }
    var substantiveChanged =
      String(old.title || "") !== String(cur.title || "") ||
      String(old.description || "") !== String(cur.description || "") ||
      String(old.profile || "") !== String(cur.profile || "") ||
      String(old.dueDate || "") !== String(cur.dueDate || "") ||
      String(old.repo || "") !== String(cur.repo || "") ||
      JSON.stringify(old.tags || []) !== JSON.stringify(cur.tags || []) ||
      JSON.stringify(old.location || null) !== JSON.stringify(cur.location || null) ||
      JSON.stringify(old.subtasks || []) !== JSON.stringify(cur.subtasks || []) ||
      _reminderScheduleSignature(old) !== _reminderScheduleSignature(cur)

    if (substantiveChanged) {
      modified.push(cur)
    } else if (_reminderNotifiedSignature(old) !== _reminderNotifiedSignature(cur)) {
      notifiedOnlyCount++
    }
  }

  for (var pi = 0; pi < prevTodos.length; pi++) {
    var prev = prevTodos[pi]
    if (!prev || prev.id === undefined) continue
    if (!nextMap[String(prev.id)]) {
      removed.push(prev)
    }
  }

  var totalTaskChanges = added.length + removed.length + completed.length + reopened.length + modified.length
  if (totalTaskChanges > 0) {
    if (added.length === totalTaskChanges) {
      return added.length === 1
        ? ("Add " + _formatProfileFragment(added[0].profile) + "task")
        : ("Add " + added.length + " tasks")
    }
    if (removed.length === totalTaskChanges) {
      return removed.length === 1
        ? ("Delete " + _formatProfileFragment(removed[0].profile) + "task")
        : ("Delete " + removed.length + " tasks")
    }
    if (completed.length === totalTaskChanges) {
      return completed.length === 1
        ? ("Complete " + _formatProfileFragment(completed[0].profile) + "task")
        : ("Complete " + completed.length + " tasks")
    }
    if (reopened.length === totalTaskChanges) {
      return reopened.length === 1
        ? ("Reopen " + _formatProfileFragment(reopened[0].profile) + "task")
        : ("Reopen " + reopened.length + " tasks")
    }
    if (modified.length === totalTaskChanges) {
      return modified.length === 1
        ? ("Update " + _formatProfileFragment(modified[0].profile) + "task")
        : ("Update " + modified.length + " tasks")
    }
    return "Update tasks"
  }

  if (notifiedOnlyCount > 0) {
    return "Mark reminder notified"
  }

  // Profile icon changes
  var prevIcons = (prevStore && prevStore.profileIcons && typeof prevStore.profileIcons === "object") ? prevStore.profileIcons : {}
  var nextIcons = (nextStore && nextStore.profileIcons && typeof nextStore.profileIcons === "object") ? nextStore.profileIcons : {}
  /** @type {Record<string, boolean>} */
  var iconKeysMap = Object.create(null)
  var pIconKeys = Object.keys(prevIcons)
  var nIconKeys = Object.keys(nextIcons)
  for (var ik1 = 0; ik1 < pIconKeys.length; ik1++) iconKeysMap[pIconKeys[ik1]] = true
  for (var ik2 = 0; ik2 < nIconKeys.length; ik2++) iconKeysMap[nIconKeys[ik2]] = true
  var allIconKeys = Object.keys(iconKeysMap)
  /** @type {string[]} */
  var changedIconKeys = []
  for (var cik = 0; cik < allIconKeys.length; cik++) {
    var k = allIconKeys[cik]
    if (String(prevIcons[k] || "") !== String(nextIcons[k] || "")) {
      changedIconKeys.push(k)
    }
  }
  if (changedIconKeys.length === 1) {
    var iconProf = String(changedIconKeys[0]).trim().replace(/[^a-zA-Z0-9_-]/g, "")
    var hasGlyph = Boolean(nextIcons[changedIconKeys[0]] && String(nextIcons[changedIconKeys[0]]).trim())
    if (iconProf) {
      return hasGlyph ? ("Set icon for #" + iconProf) : ("Reset icon for #" + iconProf)
    }
    return "Update profile icons"
  }
  if (changedIconKeys.length > 1) {
    return "Update profile icons"
  }

  // Profile list changes
  var prevProfs = (prevStore && Array.isArray(prevStore.profiles)) ? prevStore.profiles : []
  var nextProfs = (nextStore && Array.isArray(nextStore.profiles)) ? nextStore.profiles : []
  /** @type {string[]} */
  var addedProfs = []
  /** @type {string[]} */
  var removedProfs = []
  for (var np = 0; np < nextProfs.length; np++) {
    if (prevProfs.indexOf(nextProfs[np]) === -1) addedProfs.push(String(nextProfs[np]))
  }
  for (var pp = 0; pp < prevProfs.length; pp++) {
    if (nextProfs.indexOf(prevProfs[pp]) === -1) removedProfs.push(String(prevProfs[pp]))
  }
  if (addedProfs.length === 1 && removedProfs.length === 0) {
    var ap = addedProfs[0].trim().replace(/[^a-zA-Z0-9_-]/g, "")
    return ap ? ("Add profile: " + ap) : "Update profiles"
  }
  if (removedProfs.length === 1 && addedProfs.length === 0) {
    var rp = removedProfs[0].trim().replace(/[^a-zA-Z0-9_-]/g, "")
    return rp ? ("Remove profile: " + rp) : "Update profiles"
  }
  if (addedProfs.length > 0 || removedProfs.length > 0) {
    return "Update profiles"
  }

  // Active profile switch
  var prevActive = prevStore && prevStore.activeProfile ? String(prevStore.activeProfile) : ""
  var nextActive = nextStore && nextStore.activeProfile ? String(nextStore.activeProfile) : ""
  if (prevActive !== nextActive && nextActive) {
    var actClean = nextActive.trim().replace(/[^a-zA-Z0-9_-]/g, "")
    return actClean ? ("Switch profile: " + actClean) : "Update tasks"
  }

  // Release highlights acknowledgment
  var prevRel = prevStore && prevStore.lastSeenRelease ? String(prevStore.lastSeenRelease) : ""
  var nextRel = nextStore && nextStore.lastSeenRelease ? String(nextStore.lastSeenRelease) : ""
  if (prevRel !== nextRel) {
    return "Acknowledge release highlights"
  }

  return null
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    extractDeviceName,
    extractCleanMessage,
    extractPendingCount,
    parseGitLog,
    buildCommitMessage,
    describeStoreChange,
    formatRelativeTime,
    isValidRemoteUrl,
    filterSnapshots,
    diagnoseGitSyncError,
    diagnoseSnapshotError,
    computeSnapshotDiff,
    sliceUtf8Bytes,
    parseGitCatFileBatch,
    extractDeletedTasksFromBatch
  }
}

