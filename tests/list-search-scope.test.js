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
