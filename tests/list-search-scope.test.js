import { test } from 'node:test';
import assert from 'node:assert/strict';
import { searchPlaceholder, otherFolderLink, otherFolderEmpty } from '../app/js/core/list-context.js';
import { UNFILED, UNFILED_LABEL } from '../app/js/core/folders.js';

test('폴더를 고르면 검색 범위를 검색창 · 결과 줄 · 빈 화면에 적는다', () => {
  assert.equal(searchPlaceholder('', '메모 검색 (Ctrl+F)'), '메모 검색 (Ctrl+F)');
  assert.equal(searchPlaceholder('업무', '메모 검색'), "'업무' 폴더에서 검색");
  assert.equal(searchPlaceholder(UNFILED, '메모 검색'), `${UNFILED_LABEL}에서 검색`);
  assert.equal(otherFolderLink(3), '다른 폴더에서 3개 더');
  assert.deepEqual(otherFolderEmpty('업무', '회의', 2), { text: "'업무' 폴더에는 '회의' 메모가 없어요.\n다른 폴더에서 2개를 찾았어요.", button: '모든 메모에서 보기' });
});

test('할 일이 든 카드 미리보기는 줄로 (☐ · ☑ · 외 N개), 아니면 null', async () => {
  const { cardPreviewLines } = await import('../app/js/core/list-context.js');
  const { extractPreviewLines } = await import('../app/js/core/memo-file.js');
  const { lines, more } = extractPreviewLines('# 회의\n\n출시 일정 #업무\n\n- [x] 디자인\n- [ ] 안드로이드\n- [ ] 릴리스\n\n**중요**: 배포');
  assert.equal(cardPreviewLines({ previewLines: lines, previewMore: more }, (s) => s.replace(' #업무', '')), '출시 일정\n☑ 디자인\n☐ 안드로이드 외 2개');
  assert.equal(cardPreviewLines({ previewLines: [['그냥 글', null]], previewMore: 0 }), null);
  assert.equal(cardPreviewLines({}), null);
});
