package com.memoking.app.drive

import com.memoking.app.Storage
import org.json.JSONObject
import java.io.InputStream
import java.io.OutputStream
import java.security.MessageDigest
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.UUID
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicReference

/** Google Drive 쪽 (테스트에서는 가짜로 바꿔 끼운다) */
interface Remote {
    data class Item(val id: String, val name: String, val folder: Boolean, val md5: String?, val modified: Long, val size: Long)

    fun listChildren(folderId: String): List<Item>
    fun download(id: String, out: OutputStream)

    /** existingId 가 있으면 그 파일 내용을 바꾸고, 없으면 parentId 안에 새로 만든다 */
    fun upload(parentId: String, name: String, existingId: String?, size: Long, open: () -> InputStream): Item
    fun createFolder(parentId: String, name: String): Item
    fun trash(id: String)

    /** 바뀐 파일 · 폴더 하나 (removed: 지웠거나 휴지통) */
    data class Change(val id: String, val removed: Boolean, val parents: List<String>, val item: Item?)

    /** items: 바뀐 것 (null 이면 모름 — 동기화가 Drive 폴더를 다 훑는다) */
    data class Changes(val changed: Boolean, val token: String, val items: List<Change>? = null)

    /** 지난 토큰 이후 이 메모 폴더 안에서 바뀐 것 (knownIds 에 든 파일 · 폴더와 그 안의 것만). 새 토큰도 돌려준다 */
    fun changesSince(token: String?, knownIds: Set<String>): Changes
}

/**
 * 메모 폴더(휴대폰) ↔ Google Drive 폴더 양방향 동기화.
 *
 * 지난번 동기화 때의 모습(기준)을 기억해 두고, 파일마다 양쪽이 기준에서 바뀌었는지 보고 정한다:
 *   한쪽만 바뀜 → 그쪽 것을 다른 쪽에 반영 (올리기·내려받기·지우기)
 *   양쪽 다 바뀜 → 내용이 같으면 그대로, 다르면 Drive(PC) 것을 남기고 휴대폰 것은 "(휴대폰 충돌 …)" 사본으로
 * Drive 에서 지울 때는 휴지통으로 보낸다 (Drive 웹에서 되살릴 수 있음).
 * 한쪽에서 파일이 한꺼번에 많이 사라지면(연결 오류·잘못 고른 폴더) 아무것도 지우지 않고 멈춘다.
 */
class SyncEngine(
    private val local: Storage,
    private val remote: Remote,
    private val rootId: String,
    private val state: JSONObject, // { pageToken, files: { 경로: { id, md5, lmtime, lsize } } }
    /** 앱이 메모 파일을 쓸 때 잡는 잠금 (DriveSync.withFiles) — 확인하고 바꿔치기 · 옮기는 사이에 앱의 저장이 끼어들지 않게 (PC Options.locked 와 같음) */
    private val fileLock: Any = Any(),
    /** 어디까지 했는지 (scan: Drive 폴더 total 개 중 done 개, compare: 양쪽에 다 있는 파일 비교, transfer: 맞출 파일 total 개 중 done 개) — 여러 줄에서 부른다 */
    private val onProgress: (phase: String, done: Int, total: Int) -> Unit = { _, _, _ -> },
    /** Drive 에서 받거나 지운 메모 하나하나 (MemoNews 알림) — 여러 줄에서 부른다. 처음 맞출 때(메모를 다 받는 중)는 부르지 않는다 */
    private val onMemo: (MemoChange) -> Unit = {},
    private val now: () -> Long = System::currentTimeMillis,
) {
    data class Result(
        val uploaded: Int = 0,
        val downloaded: Int = 0,
        val deletedLocal: Int = 0,
        val deletedRemote: Int = 0,
        val conflicts: List<String> = emptyList(),
        val skipped: Boolean = false,
        val dirsChanged: Boolean = false, // 휴대폰 쪽 폴더를 만들거나 지웠다
    ) {
        /** 휴대폰 메모 폴더가 바뀌었는가 (화면이 다시 읽어야 하는가) */
        val localChanged get() = downloaded > 0 || deletedLocal > 0 || conflicts.isNotEmpty() || dirsChanged
    }

    class SafetyStop(message: String) : Exception(message)

    companion object {
        const val FOLDER = "application/vnd.google-apps.folder"

        // Drive 의 "바뀐 것" 목록은 다른 앱(제미나이 등)이 폴더에 넣은 파일을 빠뜨릴 때가 있다 —
        //   그 목록만 믿으면 그런 파일은 영영 내려오지 않으므로 이만큼마다 폴더를 처음부터 훑는다 (PC sync-engine.js 와 같음)
        const val FULL_SCAN_MS = 15 * 60_000L

        // 기기마다 따로 만드는 파일 — 서로 덮어쓰며 충돌하지 않게 동기화하지 않는다
        private val LOCAL_ONLY = setOf("_memoking/index.json")
        private const val MERGE_JSON = "_memoking/link-previews.json"
        private const val MASS_DELETE_MIN = 20
        private const val MASS_CONFLICT_MAX = 20 // 양쪽에서 엇갈린 파일이 이보다 많으면 사본을 만들기 전에 멈춘다 (PC sync-engine.js 와 같음)
        // 한꺼번에 주고받는 파일 수 — 하나씩이면 메모가 많을 때 너무 느리다 (PC drive_sync.rs CONCURRENCY 와 같음)
        private const val CONCURRENCY = 4

        // / \ : 가 든 이름도 — Drive 에서는 쓸 수 있어, 그대로 경로로 이으면 메모 폴더 밖을 가리킨다. Windows 에서 못 쓰는 이름
        //   (? " * < > | · 끝의 점 · 빈칸 · con 같은 장치 이름)도 — PC 가 받지 못해 동기화가 멈춘다 (PC drive_sync.rs skip_name 과 같음)
        private val DEVICE = Regex("^(con|prn|aux|nul|com\\d|lpt\\d)$")
        fun skipName(name: String): Boolean {
            val lower = name.lowercase()
            val stem = lower.substringBefore('.').trimEnd()
            return name.startsWith(".") || name.startsWith("~$") || name.endsWith(".tmp") || lower == "desktop.ini" || lower == "thumbs.db" ||
                DEVICE.matches(stem) || name.endsWith(".") || name.endsWith(" ") ||
                name.any { it in "/\\:?\"*<>|" || it.isISOControl() }
        }
        fun skipPath(rel: String) = rel in LOCAL_ONLY || rel.split('/').any(::skipName)

        // 메모 폴더 맨 위의 사용자 폴더 (메모킹의 폴더 목록) — 앱이 쓰는 폴더는 빼고. 빈 폴더도 만들기 · 지우기를 서로 맞춘다 (PC 와 같음)
        private val APP_DIRS = setOf("_memoking", "attachments")
        private val JUNK = setOf("desktop.ini", "thumbs.db", ".ds_store")
        fun userDir(name: String) = !skipName(name) && name.lowercase() !in APP_DIRS

        fun md5(input: InputStream): String {
            val digest = MessageDigest.getInstance("MD5")
            val buf = ByteArray(64 * 1024)
            while (true) {
                val n = input.read(buf)
                if (n < 0) break
                digest.update(buf, 0, n)
            }
            return digest.digest().joinToString("") { "%02x".format(it) }
        }
    }

    private val files: JSONObject = state.optJSONObject("files") ?: JSONObject().also { state.put("files", it) }
    private val folderIds = HashMap<String, String>() // 상대 경로 → Drive 폴더 id ("" = 메모 폴더)

    private val firstRun = !state.has("lastFullScan") // 한 번도 끝까지 맞춘 적이 없다

    /** 알림에 쓸 메모 글 (메모가 아니거나 알리지 않을 때는 null) — 맨 위 · 사용자 폴더 안의 .md */
    private fun memoText(rel: String): String? {
        val dir = rel.substringBeforeLast('/', "")
        if (firstRun || !rel.endsWith(".md", ignoreCase = true) || '/' in dir || (dir.isNotEmpty() && !userDir(dir))) return null
        return try { local.openRead(rel).use { it.readBytes().toString(Charsets.UTF_8) } } catch (e: java.io.IOException) { null }
    }

    /** CONCURRENCY 개의 줄이 0 until count 를 나눠 한다. 한 줄이 실패하면 다른 줄은 지금 하는 것만 끝내고 멈춘다 (끝낸 파일의 기준은 남게, PC lanes 와 같음) */
    private fun lanes(count: Int, f: (Int) -> Unit) {
        val next = AtomicInteger(0)
        val failed = AtomicReference<Throwable?>(null)
        val threads = (0 until minOf(CONCURRENCY, count)).map {
            Thread {
                while (failed.get() == null) {
                    val i = next.getAndIncrement()
                    if (i >= count) break
                    try {
                        f(i)
                    } catch (e: Throwable) {
                        failed.compareAndSet(null, e)
                    }
                }
            }.apply { start() }
        }
        threads.forEach { it.join() }
        failed.get()?.let { throw it }
    }

    private data class Local(val mtime: Long, val size: Long)
    private data class Base(val id: String, val md5: String, val lmtime: Long, val lsize: Long)

    // 기준 기록은 여러 줄이 함께 읽고 쓴다
    private fun base(rel: String): Base? = synchronized(files) { files.optJSONObject(rel) }?.let {
        Base(it.optString("id"), it.optString("md5"), it.optLong("lmtime"), it.optLong("lsize"))
    }

    private fun record(rel: String, id: String, md5: String, l: Storage.Entry) {
        synchronized(files) { files.put(rel, JSONObject().put("id", id).put("md5", md5).put("lmtime", l.mtime).put("lsize", l.size)) }
    }

    private fun forget(rel: String) {
        synchronized(files) { files.remove(rel) }
    }

    // ---------- 양쪽 둘러보기 ----------

    private fun walkLocal(): Map<String, Local> {
        val out = HashMap<String, Local>()
        fun walk(dir: String) {
            for (e in local.list(dir)) {
                if (skipName(e.name)) continue
                val rel = if (dir.isEmpty()) e.name else "$dir/${e.name}"
                if (e.dir) walk(rel) else if (!skipPath(rel)) out[rel] = Local(e.mtime, e.size)
            }
        }
        walk("")
        return out
    }

    /**
     * 다른 기기에서 지운 파일을 휴대폰에서도 — 메모(.md)는 바로 지우지 않고 메모킹 휴지통으로 (_memoking/trash/제목 (지운 시각).md, vault.js trashPath 와 같은 이름).
     * 다른 앱(Google Drive 데스크탑 앱 등)이 파일을 새로 만들어 바꿔 Drive 에서 "지운 것" 으로 보였을 때도 되살리게 (PC drive_sync.rs remove_local 과 같음)
     */
    private fun removeLocal(rel: String, moved: Boolean): Boolean {
        val name = rel.substringAfterLast('/')
        if (moved || !name.endsWith(".md") || rel.startsWith("_memoking/")) return local.delete(rel)
        val stamp = SimpleDateFormat("yyyyMMdd-HHmmss", Locale.ROOT).format(Date(now()))
        val base = name.removeSuffix(".md")
        local.mkdirs("_memoking/trash")
        val to = generateSequence(1) { it + 1 }
            .map { n -> "_memoking/trash/$base${if (n > 1) " ($n)" else ""} ($stamp).md" }
            .first { local.stat(it) == null }
        return local.move(rel, to)
    }

    /** 메모 폴더 맨 위의 사용자 폴더 이름들 (휴대폰) */
    private fun localDirs(): List<String> = local.list("").filter { it.dir && userDir(it.name) }.map { it.name }

    private fun localDirEmpty(dir: String): Boolean {
        fun empty(rel: String): Boolean = local.list(rel).all { e ->
            if (e.dir) empty("$rel/${e.name}") else e.name.lowercase() in JUNK
        }
        return empty(dir)
    }

    private fun baseDirs(): Set<String>? = state.optJSONArray("dirs")?.let { a -> (0 until a.length()).map { a.optString(it) }.toSet() }

    /**
     * 맨 위 폴더 맞추기 (파일을 다 맞춘 뒤, PC sync-engine.js syncDirs 와 같음) — 지난번 양쪽에 다 있던 폴더(dirs)를 기준으로:
     *   한쪽에만 있고 기준에 없음 → 새로 만든 것: 다른 쪽에도 만든다
     *   한쪽에만 있고 기준에 있음 → 다른 쪽에서 지운 것: 이쪽도 비었으면 지운다
     *   기준이 없으면(처음) 지우지 않고 합치기만 한다
     * @return 휴대폰 쪽 폴더가 바뀌었는가
     */
    private fun syncDirs(): Boolean {
        val had = baseDirs()
        val here = localDirs().toMutableSet()
        val there = folderIds.keys.filter { it.isNotEmpty() && '/' !in it && userDir(it) }.toMutableSet()
        var changed = false
        for (d in here + there) {
            if (d in here && d in there) continue
            if (d in here) {
                if (had?.contains(d) != true) {
                    ensureRemoteFolder(d)
                    there += d
                } else if (localDirEmpty(d)) {
                    if (local.delete(d)) { here -= d; changed = true }
                }
            } else if (had?.contains(d) != true) {
                local.mkdirs(d)
                here += d
                changed = true
            } else {
                val id = folderIds[d] ?: continue
                if (remote.listChildren(id).isNotEmpty()) continue // Drive 쪽에 무엇이 남았다 — 지우지 않는다
                remote.trash(id)
                folderIds.remove(d)
                there -= d
            }
        }
        state.put("dirs", org.json.JSONArray(here.filter { it in there }.sorted()))
        return changed
    }

    private fun walkRemote(): Map<String, Remote.Item> {
        val out = HashMap<String, Remote.Item>()
        folderIds[""] = rootId
        // 한 층씩, 그 층의 폴더들은 한꺼번에 훑는다 (PC drive_sync.rs walk_remote 와 같음)
        var level = listOf(rootId to "")
        val read = AtomicInteger(0)
        var found = 1
        while (level.isNotEmpty()) {
            val lists = arrayOfNulls<List<Remote.Item>>(level.size)
            val known = found
            lanes(level.size) { i ->
                lists[i] = remote.listChildren(level[i].first)
                onProgress("scan", read.incrementAndGet(), known)
            }
            val next = ArrayList<Pair<String, String>>()
            for ((i, at) in level.withIndex()) {
                val dir = at.second
                // Drive 는 한 폴더에 같은 이름을 여러 개 둘 수 있다 — 가장 최근 것만 쓴다
                val byName = lists[i]!!.groupBy { it.name }.mapValues { (_, v) -> v.maxBy { it.modified } }
                for (item in byName.values) {
                    if (skipName(item.name)) continue
                    val rel = if (dir.isEmpty()) item.name else "$dir/${item.name}"
                    if (item.folder) {
                        folderIds[rel] = item.id
                        next += item.id to rel
                    } else if (item.md5 != null && !skipPath(rel)) {
                        out[rel] = item // md5 가 없는 것은 구글 문서 같은 Drive 전용 파일
                    }
                }
            }
            found += next.size
            level = next
        }
        return out
    }

    /**
     * Drive 폴더를 다 훑지 않고: 지난번 동기화 때의 모습(기준) + 그 뒤 바뀐 것으로 지금 Drive 모습을 만든다 (PC sync-engine.js 와 같음).
     *   이름 바꾸기 · 옮기기 · 폴더 지우기처럼 기준만으로 어디인지 모르는 것이 섞이면 null (다 훑는다)
     */
    private fun remoteFromChanges(items: List<Remote.Change>): Map<String, Remote.Item>? {
        val folders = HashMap<String, String>()
        state.optJSONObject("folders")?.let { f -> for (k in f.keys()) folders[k] = f.optString(k) }
        folders[""] = rootId
        val relOfFolder = HashMap<String, String>().apply { for ((rel, id) in folders) put(id, rel) }
        val out = HashMap<String, Remote.Item>()
        val relOfFile = HashMap<String, String>()
        for (rel in files.keys()) {
            val b = base(rel) ?: continue
            out[rel] = Remote.Item(b.id, rel.substringAfterLast('/'), false, b.md5, 0, 0)
            relOfFile[b.id] = rel
        }
        fun placed(c: Remote.Change): String? {
            val dir = c.parents.firstNotNullOfOrNull { relOfFolder[it] } ?: return null
            return if (dir.isEmpty()) c.item!!.name else "$dir/${c.item!!.name}"
        }
        // 폴더 먼저 — 새 폴더 안에 새 폴더가 들 수 있어, 놓을 수 있는 것이 없어질 때까지 되풀이
        var pending = items.filter { it.item?.folder == true || it.id in relOfFolder }
        while (pending.isNotEmpty()) {
            val left = ArrayList<Remote.Change>()
            for (c in pending) {
                val was = relOfFolder[c.id]
                if (c.removed) {
                    if (was != null) return null // 알던 폴더를 지움 — 그 안의 파일을 다 따지려면 훑는다
                    continue
                }
                val rel = placed(c)
                when {
                    rel == null -> left.add(c)
                    was != null && was != rel -> return null // 폴더 이름 바꾸기 · 옮기기
                    else -> { folders[rel] = c.id; relOfFolder[c.id] = rel }
                }
            }
            if (left.size == pending.size) return null // 어디에 놓을지 모르는 폴더
            pending = left
        }
        for (c in items) {
            if (c.item?.folder == true || c.id in relOfFolder) continue
            val was = relOfFile[c.id]
            if (c.removed) {
                if (was != null && out[was]?.id == c.id) out.remove(was)
                continue
            }
            val rel = placed(c) ?: return null // 기준에 없는 곳
            if (was != null && was != rel) return null // 이름 바꾸기 · 옮기기
            val item = c.item ?: continue
            if (skipPath(rel) || item.md5 == null) continue // md5 가 없는 것은 구글 문서 같은 Drive 전용 파일
            out[rel] = item
            relOfFile[c.id] = rel
        }
        folderIds.clear()
        folderIds.putAll(folders)
        return out
    }

    // 한 번에 하나만 만든다 (여러 줄이 같은 이름 폴더를 둘 만들지 않게)
    private fun ensureRemoteFolder(dir: String): String = synchronized(folderIds) {
        folderIds[dir]?.let { return@synchronized it }
        val parent = ensureRemoteFolder(dir.substringBeforeLast('/', ""))
        val created = remote.createFolder(parent, dir.substringAfterLast('/'))
        folderIds[dir] = created.id
        created.id
    }

    // ---------- 동기화 ----------

    /** full: "바뀐 것" 목록과 상관없이 Drive 폴더를 처음부터 훑는다 ("지금 동기화") */
    fun run(full: Boolean = false): Result {
        val localFiles = walkLocal()
        val known = files.keys().asSequence().toList()
        val localDirty = localFiles.size != known.size || localFiles.any { (rel, l) ->
            val b = base(rel)
            b == null || b.lmtime != l.mtime || b.lsize != l.size
        }
        val knownIds = known.mapNotNull { files.optJSONObject(it)?.optString("id") }.toSet() +
            (state.optJSONObject("folders")?.let { f -> f.keys().asSequence().map { f.optString(it) }.toSet() } ?: emptySet()) + rootId
        val (remoteDirty, token, items) = remote.changesSince(state.optString("pageToken").ifEmpty { null }, knownIds)
        val scanDue = full || now() - state.optLong("lastFullScan", 0L) >= FULL_SCAN_MS
        // 빈 폴더를 만들거나 지운 것도 바뀐 것 (파일만 보면 놓친다)
        val dirsDirty = localDirs().sorted() != (baseDirs()?.sorted() ?: emptyList<String>())
        if (!localDirty && !dirsDirty && !remoteDirty && !scanDue) {
            state.put("pageToken", token)
            return Result(skipped = true)
        }

        // Drive 폴더를 다 훑는 것은 15분에 한 번 · "지금 동기화" 때만 — 평소에는 기준 + 바뀐 것 (메모마다 이전 버전 폴더가 있어 다 훑으면 요청이 수백 번)
        val quick = when {
            scanDue -> null
            !remoteDirty -> remoteFromChanges(emptyList())
            else -> items?.let(::remoteFromChanges)
        }
        val remoteFiles = quick ?: walkRemote()
        val paths = (localFiles.keys + remoteFiles.keys + known).toSortedSet()

        // 한쪽에서 한꺼번에 많이 사라졌으면 멈춘다
        val goneRemote = paths.count { base(it) != null && it !in remoteFiles && it in localFiles }
        val goneLocal = paths.count { base(it) != null && it !in localFiles && it in remoteFiles }
        val keepMissing = state.optBoolean("keepMissing") // 권한이 줄어 안 보이게 된 파일: 지우지 않고 다시 올린다 (DriveSync.kt)
        if (!keepMissing && goneRemote >= MASS_DELETE_MIN && goneRemote * 2 > known.size) {
            throw SafetyStop("Google Drive 폴더에서 파일 ${goneRemote}개가 한꺼번에 사라져서 동기화를 멈췄어요. 고른 폴더가 맞는지 확인해 주세요.")
        }
        // 메모 폴더가 통째로 비었으면 지운 게 아니라 못 읽은 것 (SD 카드가 빠짐 · 고른 폴더 권한이 풀림) — 적은 수라도 Drive 에서 지우지 않는다
        if (goneLocal > 0 && localFiles.isEmpty()) {
            throw SafetyStop("휴대폰 메모 폴더가 비어 있거나 읽을 수 없어 동기화를 멈췄어요. 설정에서 메모 폴더를 다시 골라 주세요.")
        }
        if (goneLocal >= MASS_DELETE_MIN && goneLocal * 2 > known.size) {
            throw SafetyStop("휴대폰 메모 폴더에서 파일 ${goneLocal}개가 한꺼번에 사라져서 동기화를 멈췄어요.")
        }
        // 양쪽 다 새로 생겼거나 바뀐 파일은 내용을 한 번만 비교한다: 같으면 바로 기준에 적어(멈추더라도 다음 차례에 다시 비교하지 않게) 할 일에서 뺀다 (PC drive_sync.rs 와 같음)
        val clashes = paths.filter { p ->
            val l = localFiles[p]
            val r = remoteFiles[p]
            val b = base(p)
            p != MERGE_JSON && l != null && r != null &&
                (b == null || b.lmtime != l.mtime || b.lsize != l.size) && (b == null || b.md5 != r.md5)
        }
        // 시각을 먼저 재고 내용을 본다 — 비교한 뒤 고쳤으면 그 시각이 달라 다음 차례에 올라간다 (PC 는 둘러볼 때의 시각)
        val befores = arrayOfNulls<Storage.Entry>(clashes.size)
        val sums = arrayOfNulls<String>(clashes.size)
        val checked = AtomicInteger()
        lanes(clashes.size) { i ->
            befores[i] = local.stat(clashes[i])
            sums[i] = try { local.openRead(clashes[i]).use(::md5) } catch (e: Exception) { null } // 둘러보는 사이 없어진 파일
            onProgress("compare", checked.incrementAndGet(), clashes.size)
        }
        val differ = ArrayList<String>()
        for ((i, p) in clashes.withIndex()) {
            val r = remoteFiles.getValue(p)
            val before = befores[i]
            if (sums[i] != null && sums[i] == r.md5 && before != null) record(p, r.id, sums[i]!!, before) else differ += p.substringAfterLast('/')
        }
        // 다르게 엇갈린 파일이 너무 많으면 아무것도 건드리기 전에 멈춘다 (도중에 멈추면 다음 차례마다 사본이 또 생긴다).
        //   "지금 동기화"(full) 로 직접 맞추면 사본으로 남기고 맞춘다 — 기준을 잃고 양쪽에서 고친 것이면 그 밖에 빠져나갈 길이 없다
        if (differ.size > MASS_CONFLICT_MAX && !full) {
            throw SafetyStop("양쪽에서 엇갈린 메모가 ${differ.size}개라 동기화를 멈췄어요 (${differ.take(3).joinToString(", ")} 등). 사본이 계속 늘어나지 않게 ${MASS_CONFLICT_MAX}개가 넘으면 맞추지 않아요. 메모 폴더를 다른 동기화 앱도 맞추고 있는지 확인해 주세요. 그렇지 않다면 \"지금 동기화\"를 누르면 엇갈린 메모는 사본으로 남기고 맞춰요.")
        }

        // 여러 줄이 함께 센다
        val uploaded = AtomicInteger()
        val downloaded = AtomicInteger()
        val deletedLocal = AtomicInteger()
        val deletedRemote = AtomicInteger()
        val conflicts = java.util.Collections.synchronizedList(ArrayList<String>())

        fun localMd5(rel: String) = local.openRead(rel).use(::md5)

        fun upload(rel: String, existingId: String?) {
            val before = local.stat(rel) ?: return
            val parent = ensureRemoteFolder(rel.substringBeforeLast('/', ""))
            val item = remote.upload(parent, rel.substringAfterLast('/'), existingId, before.size) { local.openRead(rel) }
            record(rel, item.id, item.md5 ?: "", before)
            uploaded.incrementAndGet()
        }

        // before: 휴대폰에 파일이 없어도 새 메모가 아닐 때 (충돌로 비켜 둔 글 · 지웠다가 되살아남)
        fun download(rel: String, item: Remote.Item, expect: Local?, before: String? = null) {
            // 둘러본 뒤 휴대폰에서 또 고쳤으면 이번에는 건드리지 않는다 (다음 차례에)
            fun untouched(): Boolean {
                val nowLocal = local.stat(rel)
                return if (expect != null) nowLocal != null && nowLocal.mtime == expect.mtime && nowLocal.size == expect.size else nowLocal == null
            }
            if (!untouched()) return
            // 먼저 임시 파일에 다 받고 나서 옮겨 쓴다 — 고른 폴더(SAF)는 바꿔치기 쓰기가 안 돼, 받다 끊기면 반쪽 파일이 남아
            // 다음 동기화 때 "휴대폰에서 고친 것" 으로 Drive 의 온전한 파일을 덮어쓰므로 (임시 파일은 "." 으로 시작해 동기화하지 않음)
            val tmp = "_memoking/.download-${UUID.randomUUID()}.tmp" // 여러 줄이 함께 받아도 겹치지 않게
            try {
                local.write(tmp) { remote.download(item.id, it) }
                // 확인과 바꿔치기는 앱의 저장과 한 줄로 — 받는 사이 휴대폰에서 고쳤으면 덮어쓰지 않고 다음 차례에
                // shortcut: 받은 파일을 잠금 안에서 복사한다 — 큰 첨부면 그동안 앱 저장이 기다린다, 느리면 Storage 에 바꿔치기(rename)를 더한다
                var old = before
                val entry = synchronized(fileLock) {
                    if (!untouched()) return
                    if (expect != null) old = memoText(rel) ?: ""
                    local.openRead(tmp).use { input -> local.write(rel) { input.copyTo(it) } }
                }
                record(rel, item.id, item.md5 ?: "", entry)
                downloaded.incrementAndGet()
                memoText(rel)?.let { onMemo(MemoChange(old, it)) }
            } finally {
                local.delete(tmp)
            }
        }

        fun conflictName(rel: String): String {
            val stamp = SimpleDateFormat("yyyy-MM-dd HHmm", Locale.ROOT).format(Date(now()))
            val dir = rel.substringBeforeLast('/', "")
            val name = rel.substringAfterLast('/')
            val dot = name.lastIndexOf('.').takeIf { it > 0 } ?: name.length
            var n = 1
            while (true) {
                val tag = if (n == 1) "휴대폰 충돌 $stamp" else "휴대폰 충돌 $stamp $n"
                val candidate = "${name.substring(0, dot)} ($tag)${name.substring(dot)}"
                val path = if (dir.isEmpty()) candidate else "$dir/$candidate"
                if (local.stat(path) == null) return path
                n++
            }
        }

        // 양쪽에서 다르게 바뀐 파일: 링크 미리보기 모음은 합치고, 나머지는 Drive 것을 남기고 휴대폰 것은 사본으로
        fun conflict(rel: String, item: Remote.Item, l: Local) {
            if (rel == MERGE_JSON) {
                val mine = try {
                    JSONObject(local.openRead(rel).use { it.readBytes().toString(Charsets.UTF_8) })
                } catch (e: Exception) {
                    JSONObject()
                }
                val theirs = try {
                    val out = java.io.ByteArrayOutputStream()
                    remote.download(item.id, out)
                    JSONObject(out.toString("UTF-8"))
                } catch (e: Exception) {
                    JSONObject()
                }
                for (k in mine.keys()) if (!theirs.has(k)) theirs.put(k, mine.get(k))
                local.write(rel) { it.write(theirs.toString(1).toByteArray(Charsets.UTF_8)) }
                upload(rel, item.id)
                return
            }
            val copy = synchronized(fileLock) { conflictName(rel).takeIf { local.move(rel, it) } } ?: return
            conflicts += copy
            download(rel, item, null, memoText(copy) ?: "")
            upload(copy, null)
        }

        val remoteIds = remoteFiles.values.map { it.id }.toHashSet()
        fun one(rel: String) {
            val l = localFiles[rel]
            val r = remoteFiles[rel]
            val b = base(rel)
            val localChanged = l != null && (b == null || b.lmtime != l.mtime || b.lsize != l.size)
            val remoteChanged = r != null && (b == null || b.md5 != r.md5)
            try {
                when {
                    l != null && r != null -> when {
                        !localChanged && !remoteChanged -> Unit
                        localChanged && !remoteChanged -> upload(rel, r.id)
                        !localChanged && remoteChanged -> download(rel, r, l)
                        else -> {
                            // 양쪽 다 새로 생겼거나 바뀜: 내용이 같으면 기억만 (시각은 비교하기 전에 잰 것)
                            val before = local.stat(rel)
                            if (before != null && localMd5(rel) == r.md5) record(rel, r.id, r.md5, before)
                            else conflict(rel, r, l)
                        }
                    }
                    l != null && r == null -> when {
                        b == null || localChanged || keepMissing -> upload(rel, null) // 새 파일, 또는 Drive 에서 지웠지만 휴대폰에서 고침 → 되살림
                        else -> {
                            // Drive(PC)에서 지움 → 휴대폰에서도. 메모는 휴지통으로 (이름만 바꾼 · 옮긴 것은 그냥 지운다).
                            //   둘러본 뒤 휴대폰에서 고쳤으면 지우지 않는다 (다음 차례에 되살림, PC 와 같음)
                            val old = memoText(rel)
                            val removed = synchronized(fileLock) {
                                val now = local.stat(rel)
                                if (now != null && (now.mtime != l.mtime || now.size != l.size)) null else removeLocal(rel, moved = remoteIds.contains(b.id))
                            } ?: return
                            if (removed) {
                                deletedLocal.incrementAndGet()
                                if (old != null) onMemo(MemoChange(old, null))
                            }
                            forget(rel)
                        }
                    }
                    l == null && r != null -> when {
                        b == null || remoteChanged -> download(rel, r, null, if (b == null) null else "") // 새 파일, 또는 휴대폰에서 지웠지만 PC 에서 고침 → 되살림
                        else -> {
                            remote.trash(r.id)
                            deletedRemote.incrementAndGet()
                            forget(rel)
                        }
                    }
                    else -> forget(rel) // 양쪽 다 지움
                }
            } catch (e: java.io.FileNotFoundException) {
                // 둘러보는 사이 없어진 파일 — 다음 차례에
            }
        }
        // 할 일이 있는 파일만 골라 (그대로인 것은 바로) 몇 개씩 한꺼번에 (PC drive_sync.rs 와 같음)
        val work = paths.filter { rel ->
            val l = localFiles[rel]
            val r = remoteFiles[rel]
            val b = base(rel)
            !(l != null && r != null && b != null && b.lmtime == l.mtime && b.lsize == l.size && b.md5 == r.md5)
        }
        val done = AtomicInteger()
        onProgress("transfer", 0, work.size)
        lanes(work.size) { i ->
            one(work[i])
            onProgress("transfer", done.incrementAndGet(), work.size)
        }

        val dirsChanged = syncDirs()

        state.put("pageToken", token)
        state.remove("keepMissing") // 다 올렸으면 다음부터는 보통대로
        if (quick == null) state.put("lastFullScan", now())
        state.put("folders", JSONObject(folderIds.toMap()))
        return Result(uploaded.get(), downloaded.get(), deletedLocal.get(), deletedRemote.get(), conflicts.toList(), dirsChanged = dirsChanged)
    }
}
