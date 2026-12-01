// AI 받은함 (_memoking/AI 받은함 Google 시트) — AI(Gemini 등)가 메모를 만들고 고치는 단 하나의 창구.
//   desktop-rs/core/src/sheet_inbox.rs 와 같은 규칙 (tests/parity.rs sheet_inbox). 시트는 CSV 로 내려받고 CSV 로 덮어쓴다 (drive.file 권한만)
//   8열: req_id · action(create · append · replace · trash) · memo_id · folder · color · body · find · status
//   AI 가 status 를 pending 으로 적으면, 켜져 있는 기기 한 대(devices.js inboxLeader)가 처리하고 done (<memo_id>) · error: <까닭> 으로 바꾼다
import { cleanFolderName } from './folders.js';
import { COLORS, DEFAULT_COLOR } from './memo-file.js';

export const SHEET_NAME = 'AI 받은함';
export const COLUMNS = ['req_id', 'action', 'memo_id', 'folder', 'color', 'body', 'find', 'status'];
export const BATCH = 20; // 한 차례에 처리하는 요청 수
export const KEEP_DONE = 20; // 처리를 마친 줄은 최근 이만큼만 (본문 · find 는 비운다 — 시트가 끝없이 무거워지지 않게, 본문은 이미 메모에)

/** RFC 4180 CSV → 줄마다 칸들. 따옴표 안의 쉼표 · 줄바꿈 · "" 를 읽고, 맨 앞 BOM · 끝의 빈 줄은 뗀다 */
export function parseCsv(text) {
  const s = String(text ?? '').replace(/^﻿/, '');
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  let any = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    any = true;
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
      continue;
    }
    if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(cell);
      cell = '';
    } else if (c === '\r' && s[i + 1] === '\n') {
      // \r\n 의 \r
    } else if (c === '\n' || c === '\r') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      any = false;
    } else cell += c;
  }
  if (any) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

/** 칸들 → CSV (쉼표 · 따옴표 · 줄바꿈 · 앞뒤 빈칸이 든 칸만 따옴표로, 줄 끝은 \r\n) */
export function toCsv(rows) {
  const cell = (s) => (/[,"\n\r]/.test(s) || s.startsWith(' ') || s.endsWith(' ') ? `"${s.replaceAll('"', '""')}"` : s);
  return rows.map((r) => `${r.map(cell).join(',')}\r\n`).join('');
}

/** 예전 7열 헤더(color 열 누락)인지 확인 */
export function needsHeaderUpgrade(text) {
  const header = (parseCsv(text)[0] ?? []).map((c) => c.trim().toLowerCase());
  return header.includes('req_id') && !header.includes('color');
}

/** 시트 CSV → 줄들 { req_id … status }. 첫 줄에 req_id 가 있으면 머리 줄로 보고 열 이름으로(열 차례가 바뀌어도), 아니면 8열 차례대로 (모르는 열은 버린다)
 *  예전 7열 헤더(color 없음) 시트에 8열 형식 행(H열에 status, 기존 status 열은 빈 칸)이 들어온 경우 8열 위치로 자동 보정한다 */
export function rowsFromCsv(text) {
  const cells = parseCsv(text);
  const header = (cells[0] ?? []).map((c) => c.trim().toLowerCase());
  const named = header.includes('req_id');
  const at = COLUMNS.map((name, i) => (named ? header.indexOf(name) : i));
  const legacyNoColor = named && at[4] < 0 && at[7] >= 0;
  return cells
    .slice(named ? 1 : 0)
    .filter((c) => c.some((v) => v.trim()))
    .map((c) => {
      const shifted8 = legacyNoColor && c.length >= 8 && !(c[at[7]] ?? '').trim() && Boolean((c[7] ?? '').trim());
      return Object.fromEntries(COLUMNS.map((name, i) => {
        const idx = shifted8 ? i : at[i];
        return [name, idx >= 0 ? c[idx] ?? '' : ''];
      }));
    });
}

/** 줄들 → 시트에 올릴 CSV (머리 줄 포함) */
export const rowsToCsv = (rows) => toCsv([COLUMNS, ...rows.map((r) => COLUMNS.map((name) => r[name] ?? ''))]);

const isPending = (r) => r.status.trim().toLowerCase() === 'pending';
const isDone = (r) => /^done\b/i.test(r.status.trim());

/**
 * 처리할 줄 (최대 BATCH 개): [{ index, job } | { index, error }]
 *   status 가 pending 인 줄만. 이미 처리한(또는 이번에 앞에서 본) req_id 는 거절해 같은 요청을 두 번 하지 않는다
 *   job: { action: 'create', folder, color, body } | { action: 'append', memoId, body } | { action: 'replace', memoId, find, body } | { action: 'trash', memoId }
 */
export function plan(rows) {
  const seen = new Set(rows.filter((r) => !isPending(r)).map((r) => r.req_id.trim()));
  const out = [];
  for (const [index, r] of rows.entries()) {
    if (out.length >= BATCH) break;
    if (!isPending(r)) continue;
    const id = r.req_id.trim();
    if (!id) out.push({ index, error: 'req_id 가 비었어요' });
    else if (seen.has(id)) out.push({ index, error: '이미 처리한 req_id 예요' });
    else {
      seen.add(id);
      out.push({ index, ...jobOf(r) });
    }
  }
  return out;
}

function jobOf(r) {
  const memoId = r.memo_id.trim();
  const needMemo = () => (!memoId ? 'memo_id 가 비었어요' : /[/\\]|\.\./.test(memoId) ? '쓸 수 없는 memo_id 예요' : null);
  const body = r.body.trim();
  const action = r.action.trim().toLowerCase();
  if (action === 'create') {
    if (!body) return { error: 'body 가 비었어요' };
    const raw = r.folder.trim();
    const folder = cleanFolderName(raw);
    if (/[/\\]|\.\./.test(raw) || raw.toLowerCase().includes('_memoking') || (raw && !folder)) return { error: '쓸 수 없는 folder 예요 (/ \\ .. _memoking 은 안 돼요)' };
    const rawColor = String(r.color ?? '').trim().toLowerCase();
    if (rawColor && !COLORS.includes(rawColor)) return { error: `쓸 수 없는 color 예요 (${COLORS.join(' · ')} 중 하나)` };
    const color = rawColor || DEFAULT_COLOR;
    return { job: { action, folder, color, body } };
  }
  if (action === 'append') {
    const bad = needMemo();
    if (bad) return { error: bad };
    if (!body) return { error: 'body 가 비었어요' };
    return { job: { action, memoId, body } };
  }
  if (action === 'replace') {
    const bad = needMemo();
    if (bad) return { error: bad };
    if (!r.find) return { error: 'find 가 비었어요' };
    return { job: { action, memoId, find: r.find, body: r.body } };
  }
  if (action === 'trash') {
    const bad = needMemo();
    return bad ? { error: bad } : { job: { action, memoId } };
  }
  if (!action) return { error: 'action 이 비었어요' };
  return { error: `모르는 action 이에요 (${action}). create · append · replace · trash 중 하나` };
}

/**
 * 처리 결과를 status 에 적고 정리한다 (tidy)
 * @param {object[]} rows  @param {{ index: number, id?: string, error?: string }[]} results
 */
export function finish(rows, results) {
  const next = rows.map((r) => ({ ...r }));
  for (const { index, id, error } of results) {
    if (next[index]) next[index].status = error ? `error: ${error}` : `done (${id})`;
  }
  return tidy(next);
}

/** 정리: 처리를 마친(done) 줄은 본문 · find 를 비우고, pending 이 아닌 줄은 최근 KEEP_DONE 개만 (아직 pending 인 줄은 모두 남김).
 *   error 줄은 본문을 남긴다 (고쳐서 다시 보낼 수 있게) */
export function tidy(rows) {
  const next = rows.map((r) => (isDone(r) && (r.body || r.find) ? { ...r, body: '', find: '' } : r));
  let drop = Math.max(0, next.filter((r) => !isPending(r)).length - KEEP_DONE);
  return next.filter((r) => {
    if (drop > 0 && !isPending(r)) {
      drop--;
      return false;
    }
    return true;
  });
}

/** find 가 본문에 정확히 한 번 있을 때만 바꾼다 → { text } | { error } */
export function replaceOnce(text, find, replacement) {
  const n = text.split(find).length - 1;
  if (n === 0) return { error: 'find 가 본문에 없어요' };
  if (n > 1) return { error: `find 가 본문에 ${n}번 있어요 (한 번만 있는 글로 적어 주세요)` };
  return { text: text.replace(find, () => replacement) };
}

/** 메모 끝에 줄을 바꿔 덧붙인다 */
export const appendText = (body, add) => `${body.trim()}\n${add.trim()}`;

/**
 * 시트 CSV 한 번 처리: 처리할 줄마다 apply(job, reqId) → { id } | { error } 를 부르고 결과를 적은 새 CSV
 *   처리할 것이 없어도 정리(tidy)할 것이 있으면 정리한 CSV (done: 0) — 새 요청이 없을 때도 시트가 쌓이지 않게. 둘 다 없으면 null
 *   reqId 를 넘기는 까닭: 결과를 시트에 적지 못한 차례(그사이 시트가 바뀜)의 요청을 다음 차례에 다시 적용하지 않게 부르는 쪽이 기억한다
 *   apply 가 던지면 그 줄만 error 로 (나머지는 그대로 처리) — PC 는 core/src/sheet_inbox.rs run
 */
export function runSheet(csv, apply) {
  const rows = rowsFromCsv(csv);
  const todo = plan(rows);
  if (!todo.length) {
    const tidied = tidy(rows);
    const same = tidied.length === rows.length && tidied.every((r, i) => r === rows[i]);
    return same ? null : { csv: rowsToCsv(tidied), done: 0 };
  }
  const results = todo.map(({ index, job, error }) => {
    if (error) return { index, error };
    try {
      const r = apply(job, rows[index].req_id.trim());
      return r?.error ? { index, error: r.error } : { index, id: r.id };
    } catch (err) {
      return { index, error: `처리하지 못했어요 (${err?.message ?? err})` };
    }
  });
  return { csv: rowsToCsv(finish(rows, results)), done: results.filter((r) => !r.error).length };
}
