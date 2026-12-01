// 목록 머리의 한 줄: "메모 N개" 대신 지금 무엇을 보고 있는지 (PC 검색 줄 아래)
//   보통: 고른 폴더 (전체면 "모든 메모") — Work / Life 를 나눠 쓰면 앞에 그 모드
//   검색 중: '검색어' 찾은 메모 N개 (폴더를 골랐으면 앞에 그 폴더) · 필터만: 필터 N개로 M개
import { UNFILED, UNFILED_LABEL } from './folders.js';
import { MODE_LABEL } from './modes.js';

/**
 * @param {{ folder?: string, mode?: string, workLife?: boolean, query?: string, filters?: number, shown: number }} o
 * @returns {string}
 */
export function listContext({ folder = '', mode = '', workLife = false, query = '', filters = 0, shown }) {
  const where = !folder ? '모든 메모' : folder === UNFILED ? UNFILED_LABEL : `${folder} 폴더`;
  const scope = workLife && MODE_LABEL[mode] ? `${MODE_LABEL[mode]} · ${where}` : where;
  const q = String(query ?? '').trim();
  if (q) {
    const prefix = folder ? `${scope} · ` : '';
    return `${prefix}'${q.length > 20 ? `${q.slice(0, 20)}…` : q}' 찾은 메모 ${shown}개${filters ? ` · 필터 ${filters}개` : ''}`;
  }
  if (filters) return `${scope} · 필터 ${filters}개로 ${shown}개`;
  return scope;
}

// 폴더를 고른 채 검색하면 그 폴더 안에서만 찾는다 — 눈치채기 어려워 검색창 · 결과 줄 · 빈 화면에 범위를 적는다 (PC · 휴대폰 같은 글)
const folderWhere = (folder) => (folder === UNFILED ? UNFILED_LABEL : `'${folder}' 폴더`);

/** 검색창 안내: 폴더를 골랐으면 "'업무' 폴더에서 검색", 아니면 fallback */
export const searchPlaceholder = (folder, fallback) => (folder ? `${folderWhere(folder)}에서 검색` : fallback);

/** 고른 폴더 밖에서도 찾았을 때 결과 줄의 링크 (누르면 모든 메모에서) */
export const otherFolderLink = (n) => `다른 폴더에서 ${n}개 더`;

/** 고른 폴더에서는 하나도 못 찾고 다른 폴더에서 찾았을 때의 빈 화면 글 · 단추 */
export const otherFolderEmpty = (folder, query, n) => ({
  text: `${folderWhere(folder)}에는 '${query}' 메모가 없어요.\n다른 폴더에서 ${n}개를 찾았어요.`,
  button: '모든 메모에서 보기',
});
