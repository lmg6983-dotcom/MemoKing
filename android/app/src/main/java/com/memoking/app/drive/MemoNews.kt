package com.memoking.app.drive

import android.content.Context
import com.memoking.app.Notifier
import com.memoking.app.Widgets

/** 다른 기기 · AI 때문에 이 휴대폰에서 바뀐 메모 파일 하나 (글 전체): before 가 null 이면 새로 온 것, after 가 null 이면 지워진 것 */
data class MemoChange(val before: String?, val after: String?)

/** 동기화로 들어온 새 메모 · 고친 메모를 알림으로 (DriveSync 가 한 차례 맞출 때마다 부른다) */
object MemoNews {
    data class News(val id: String, val title: String, val text: String, val fresh: Boolean)

    /** news: 알릴 메모, gone: 지워져 떠 있던 알림을 거둘 메모 id */
    data class Digest(val news: List<News>, val gone: Set<String>)

    private fun body(file: String) = SheetInbox.splitFrontmatter(file).second.trimEnd()
    private fun id(file: String) = SheetInbox.frontmatterId(SheetInbox.splitFrontmatter(file).first).orEmpty()

    /**
     * 본문이 바뀐 메모만 고른다 — 색 · 고정 · 알림 같은 머리말만 바뀐 것은 알리지 않는다.
     *   제목을 고치거나 폴더를 옮기면 새 파일 + 지운 파일로 들어오므로 id 로 이어 본다
     *   shortcut: 새 파일과 지운 파일이 다른 차례에 들어오면 "새 메모" 로 알린다, 잦으면 메모 id 를 동기화 기록에 남긴다
     */
    fun digest(changes: List<MemoChange>): Digest {
        val deleted = changes.filter { it.after == null && it.before != null }.associate { id(it.before!!) to it.before } - ""
        val arrived = changes.mapNotNull { c -> c.after?.let { id(it) } }.toSet()
        val news = changes.mapNotNull { c ->
            val after = c.after ?: return@mapNotNull null
            val before = c.before ?: deleted[id(after)]
            val text = body(after)
            if (before != null && body(before) == text) return@mapNotNull null
            val preview = if (Widgets.looksLocked(text)) "🔒 잠긴 메모예요" else MemoText.preview(text, 160)
            News(id(after), MemoText.title(text), preview, fresh = before == null)
        }
        return Digest(news, deleted.keys - arrived)
    }

    /** 여럿이면 알림 하나로 묶을 때의 제목 */
    fun summary(news: List<News>): String {
        val fresh = news.count { it.fresh }
        return listOfNotNull(
            "새 메모 ${fresh}개".takeIf { fresh > 0 },
            "고친 메모 ${news.size - fresh}개".takeIf { fresh < news.size },
        ).joinToString(", ")
    }

    private fun key(id: String) = "sync:$id"

    fun notify(ctx: Context, changes: List<MemoChange>) {
        val (news, gone) = digest(changes)
        for (id in gone) Notifier.cancel(ctx, key(id))
        if (news.size == 1) {
            val n = news[0]
            Notifier.showSynced(ctx, key(n.id), n.title, n.text, n.id, if (n.fresh) "새 메모" else "고친 메모")
        } else if (news.size > 1) {
            for (n in news) Notifier.cancel(ctx, key(n.id)) // 묶음에 든 메모의 예전 알림(옛 글)은 거둔다
            Notifier.showSynced(ctx, key("many"), summary(news), news.joinToString("\n") { "· ${it.title}" }, "", "메모 동기화")
        }
    }
}

/** 메모 본문 → 읽는 글자 (제목 · 미리보기) — app/js/core/memo-file.js 의 plainLines · extractTitle · extractPreview 와 같은 규칙 */
object MemoText {
    private val FENCE = Regex("""^\s*(```|~~~)""")
    private val RULE = Regex("""^\s*([-*_])(\s*\1){2,}\s*$""")
    private val COMMENT = Regex("""^\s*<!--.*-->\s*$""")
    private val TABLE = Regex("""^\s*\|.*\|\s*$""")
    private val TABLE_RULE = Regex("""^\s*\|(\s*:?-+:?\s*\|)+\s*$""")
    private val TABLE_SPLIT = Regex("""(?<!\\)\|""")
    private val BLOCK = listOf(
        Regex("""^\s{0,3}#{1,6}\s+"""),
        Regex("""^\s*>\s?"""),
        Regex("""^\s*(?:[-*+]|\d+[.)])(?:\s+|$)(?:\\?\[[ xX]\](?:\s+|$))?"""),
    )
    private val INLINE = listOf(
        Regex("""(^|[^\\])((?:\\\\)*)\\\s*$""") to "$1$2",
        Regex("""!\[[^\]]*\]\([^)]*\)""") to " ",
        Regex("""\[([^\]]*)\]\([^)]*\)""") to "$1",
        Regex("""(?i)<br\s*/?>""") to " ",
        Regex("""(?i)<((?:https?|ftp|mailto):[^\s<>]+|[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+)>""") to "$1",
        Regex("""(?i)</?[a-z][^>]*>""") to "",
        Regex("""(\*\*|~~)(.+?)\1""") to "$2",
        Regex("""(^|[^\\*])\*(?=\S)(.+?)(?<=\S)\*""") to "$1$2",
        Regex("""(^|[^\p{L}\p{N}\\_])(__?)(?=\S)(.+?)(?<=\S)\2(?![\p{L}\p{N}_])""") to "$1$3",
        Regex("""`([^`]*)`""") to "$1",
        Regex("""\\([\\`*_\{\}\[\]()#+\-.!~|>])""") to "$1",
    )
    private val ENTITY = Regex("""(?i)&(#x[0-9a-f]+|#\d+|[a-z]+);""")
    private val ENTITIES = mapOf("amp" to "&", "lt" to "<", "gt" to ">", "quot" to "\"", "apos" to "'", "nbsp" to " ")
    private val SOURCE = Regex("""^출처\s*[:：]""")
    private val MATH = Regex("""[$]{1,2}([^$]+?)[$]{1,2}""")
    private val SPACES = Regex("""\s+""")

    private fun entity(m: MatchResult): String {
        val name = m.groupValues[1].lowercase()
        val code = if (name.startsWith("#x")) name.drop(2).toIntOrNull(16) else if (name.startsWith("#")) name.drop(1).toIntOrNull() else null
        return if (code != null && Character.isValidCodePoint(code)) String(Character.toChars(code)) else ENTITIES[name] ?: m.value
    }

    private fun inline(line: String): String =
        INLINE.fold(line) { s, (re, to) -> re.replace(s, to) }.let { ENTITY.replace(it, ::entity) }.let { SPACES.replace(it, " ") }.trim()

    fun plainLines(body: String): List<String> {
        var fence = false
        return body.replace("\r\n", "\n").split('\n').mapNotNull { raw ->
            when {
                FENCE.containsMatchIn(raw) -> { fence = !fence; "" }
                fence -> raw.trim()
                RULE.matches(raw) || COMMENT.matches(raw) || TABLE_RULE.matches(raw) -> ""
                TABLE.matches(raw) -> inline(raw.trim().drop(1).dropLast(1).split(TABLE_SPLIT).map { it.replace("\\|", "|").trim() }.filter { it.isNotEmpty() }.joinToString(", "))
                else -> inline(BLOCK.fold(raw) { s, re -> re.replace(s, "") })
            }.ifEmpty { null }
        }
    }

    // 그림 글자(😀)를 반만 남기지 않게
    private fun cut(s: String, n: Int) = s.take(n).let { if (it.isNotEmpty() && it.last().isHighSurrogate()) it.dropLast(1) else it }

    fun title(body: String): String = plainLines(body).firstOrNull()?.let { cut(it, 80) } ?: "제목 없음"

    fun preview(body: String, max: Int): String =
        cut(MATH.replace(plainLines(body).drop(1).filterNot { SOURCE.containsMatchIn(it) }.joinToString(" "), "$1"), max)
}
