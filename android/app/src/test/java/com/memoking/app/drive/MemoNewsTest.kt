package com.memoking.app.drive

import com.memoking.app.FileStorage
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.nio.file.Files

class MemoNewsTest {
    private fun memo(id: String, body: String, color: String = "yellow") = "---\nid: $id\ncolor: $color\n---\n$body\n"

    @Test
    fun picksOnlyMemosWhoseBodyChanged() {
        val d = MemoNews.digest(
            listOf(
                MemoChange(null, memo("a", "# 장보기\n- [ ] 우유")),
                MemoChange(memo("b", "# 회의\n월"), memo("b", "# 회의\n**화**요일")),
                MemoChange(memo("c", "# 그대로"), memo("c", "# 그대로", "blue")), // 색만
                MemoChange(memo("d", "# 옮김"), null), MemoChange(null, memo("d", "# 옮김")), // 폴더 이동
                MemoChange(null, memo("e", "# 새 제목\n글")), MemoChange(memo("e", "# 옛 제목\n글"), null), // 제목 고침
                MemoChange(memo("f", "# 지움"), null),
                MemoChange(memo("g", "# 비밀\n내용"), memo("g", "# 비밀\n\n<!-- memoking-lock v1 abc -->")),
            ),
        )
        assertEquals(
            listOf(
                MemoNews.News("a", "장보기", "우유", true),
                MemoNews.News("b", "회의", "화요일", false),
                MemoNews.News("e", "새 제목", "글", false),
                MemoNews.News("g", "비밀", "🔒 잠긴 메모예요", false),
            ),
            d.news,
        )
        assertEquals(setOf("f"), d.gone)
        assertEquals("새 메모 1개, 고친 메모 3개", MemoNews.summary(d.news))
    }

    @Test
    fun syncReportsReceivedMemosButNotTheFirstRunOrOwnEdits() {
        val dir = Files.createTempDirectory("memonews").toFile()
        try {
            val local = FileStorage(dir, "t")
            val drive = SyncEngineTest.FakeDrive()
            val state = JSONObject()
            fun sync(): MemoNews.Digest {
                val got = java.util.Collections.synchronizedList(ArrayList<MemoChange>())
                SyncEngine(local, drive, "ROOT", state, onMemo = got::add).run()
                return MemoNews.digest(got)
            }
            drive.put("회의.md", memo("a", "# 회의\n월"))
            assertTrue("처음 맞출 때는 조용히", sync().news.isEmpty())

            drive.put("회의.md", memo("a", "# 회의\n화"))
            drive.put("업무/새것.md", memo("b", "# 새것"))
            drive.put("_memoking/README.md", "안내")
            drive.put("attachments/a.png", "PNG")
            assertEquals(setOf("회의" to false, "새것" to true), sync().news.map { it.title to it.fresh }.toSet())

            Thread.sleep(5)
            local.write("회의.md") { it.write(memo("a", "# 회의\n휴대폰").toByteArray()) }
            assertTrue("휴대폰에서 고친 것은 조용히", sync().news.isEmpty())

            Thread.sleep(5)
            local.write("회의.md") { it.write(memo("a", "# 회의\n휴대폰 2").toByteArray()) }
            drive.put("회의.md", memo("a", "# 회의\nPC 2"))
            assertEquals("충돌은 새 메모가 아니다", listOf(MemoNews.News("a", "회의", "PC 2", false)), sync().news)

            drive.trash(drive.path("업무/새것.md")!!.id)
            drive.changed = true
            assertEquals(setOf("b"), sync().gone)
        } finally {
            dir.deleteRecursively()
        }
    }

    @Test
    fun aiInboxReportsItsMemos() {
        val dir = Files.createTempDirectory("memonews-ai").toFile()
        try {
            val s = FileStorage(dir, "t")
            val made = SheetInbox.applyJob(s, SheetInbox.Job.Create("", "blue", "# 요약\n하나"))
            val added = SheetInbox.applyJob(s, SheetInbox.Job.Append(made.id!!, "둘"))
            val d = MemoNews.digest(listOf(made.change!!, added.change!!))
            assertEquals(listOf("하나" to true, "하나 둘" to false), d.news.map { it.text to it.fresh })
            assertEquals(setOf(made.id), MemoNews.digest(listOf(SheetInbox.applyJob(s, SheetInbox.Job.Trash(made.id!!)).change!!)).gone)
        } finally {
            dir.deleteRecursively()
        }
    }

    /** 제목 · 미리보기 글이 PC · 화면(JS)과 같은가 (memo-file.js 로 만든 시험 자료) */
    @Test
    fun plainLinesMatchSharedFixtures() {
        var root: File? = File("").absoluteFile
        while (root != null && !File(root, "desktop-rs").isDirectory) root = root.parentFile
        val cases = JSONArray(File(root, "desktop-rs/core/tests/fixtures/memo_body.json").readText())
        for (i in 0 until cases.length()) {
            val c = cases.getJSONObject(i)
            val want = c.getJSONArray("plainLines").let { a -> (0 until a.length()).map { a.getString(it) } }
            assertEquals(want, MemoText.plainLines(c.getString("body")))
        }
    }
}
