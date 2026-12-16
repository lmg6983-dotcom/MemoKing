// 검색 결과 카드에서 찾은 글자를 노랗게 (PC 목록 list.js · 휴대폰 list-view.js 같이)
//   CSS Custom Highlight 로 칠해 카드 DOM 을 바꾸지 않는다 — 카드를 그대로 다시 쓰는 cardCache 와 부딪히지 않게.
//   낱말마다 대소문자 무시 · 자음만 쓰면 초성 (core/text-match.js 와 같은 규칙). 기호를 뺀 관리번호 맞춤은 칠하지 않는다
import { isChoseongQuery, choseongRange } from './core/text-match.js';

const NAME = 'search-hit';

function rangesIn(node, terms) {
  const text = node.data;
  const lower = text.toLowerCase();
  const out = [];
  for (const term of terms) {
    if (isChoseongQuery(term)) {
      const r = choseongRange(text, term);
      if (r) out.push(r);
      continue;
    }
    for (let i = lower.indexOf(term); i >= 0; i = lower.indexOf(term, i + term.length)) out.push([i, i + term.length]);
  }
  return out.map(([a, b]) => {
    const r = new Range();
    r.setStart(node, a);
    r.setEnd(node, Math.min(b, text.length));
    return r;
  });
}

/** items(카드를 담은 요소들)의 제목 · 미리 보기에서 query 낱말을 칠한다 — 빈 검색어면 지운다 */
export function markSearchHits(items, query) {
  if (!globalThis.CSS?.highlights) return; // 오래된 WebView: 칠하지 않을 뿐
  const terms = String(query ?? '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return CSS.highlights.delete(NAME);
  const hits = new Highlight();
  for (const item of items) {
    for (const box of item?.querySelectorAll('.card-title, .card-preview') ?? []) {
      const walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n; n = walk.nextNode()) for (const r of rangesIn(n, terms)) hits.add(r);
    }
  }
  CSS.highlights.set(NAME, hits);
}
