// 메모 파일(.md) 형식 — 머리말(YAML frontmatter) + 마크다운 본문.
// Node(데스크탑 메인)와 브라우저(화면, 추후 안드로이드) 양쪽에서 쓰는 순수 함수만 둔다.
import { parse as parseYaml, stringify as stringifyYaml } from '../../vendor/yaml.js';
import { tableLineText } from './tables.js';
import { toLocalIso, hhmm, koMonthDay } from './time.js';
import { normalizeReminder, serializeReminder } from './reminders.js';
import { normalizeTables } from './table-sizes.js';
import { decodeEntities } from './entities.js';

export const COLORS = ['yellow', 'green', 'pink', 'purple', 'blue', 'gray', 'charcoal'];
export const COLOR_NAMES = { yellow: '노랑', green: '초록', pink: '분홍', purple: '보라', blue: '파랑', gray: '회색', charcoal: '검정' };
export const DEFAULT_COLOR = 'yellow';
// 메모 바탕색 (화면 CSS 와 같은 값) — 창이 뜨는 순간의 배경 · 한 장으로 그림의 메모지
export const NOTE_BG = {
  light: { yellow: '#ffefae', green: '#c9fed3', pink: '#ffe7ef', purple: '#f1ebff', blue: '#e1f1ff', gray: '#f2eee7', charcoal: '#191919' },
  dark: { yellow: '#3c3207', green: '#193b22', pink: '#4a2534', purple: '#382b4d', blue: '#15364f', gray: '#35322e', charcoal: '#191919' },
};
export const UNTITLED = '제목 없음';

const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;
const KNOWN_KEYS = ['id', 'created', 'updated', 'color', 'pinned', 'links', 'reminders', 'tables', 'ink', 'device', 'day', 'mode'];
// 마지막으로 내용을 고친 곳 (이어 쓰기 안내: "휴대폰에서 방금 고친 메모")
export const DEVICES = ['pc', 'phone', 'ai'];
const AUDIO_EXT = /\.(weba|ogg|oga|opus|mp3|m4a|aac|wav|flac)$/i;
const VIDEO_EXT = /\.(mp4|m4v|mov|ogv|mkv)$/i;
const IMAGE_EXT = /\.(png|jpe?g|gif|webp|bmp|svg|avif)$/i;

// ---------- 읽기 / 쓰기 ----------

// 머리말이 깨져 있으면 파일 전체를 본문으로 취급한다 (사용자 내용을 잃지 않도록).
export function parseMemoFile(text) {
  const source = text.replace(/^﻿/, '');
  const match = FRONTMATTER.exec(source);
  let data = {};
  let body = source;
  if (match) {
    try {
      const parsed = parseYaml(match[1]);
      // 머리말(키: 값)일 때만 떼어 낸다 — "---" 구분선으로 시작하는 글의 첫 문단·목록이 사라지지 않게
      if (parsed == null || (typeof parsed === 'object' && !Array.isArray(parsed))) {
        data = parsed ?? {}; // 빈 머리말도 머리말
        body = source.slice(match[0].length);
      }
    } catch {
      data = {};
    }
  }
  return { meta: normalizeMeta(data), body };
}

export function normalizeMeta(data) {
  const extra = {};
  for (const [key, value] of Object.entries(data)) {
    if (!KNOWN_KEYS.includes(key)) extra[key] = value;
  }
  return {
    id: typeof data.id === 'string' && data.id.trim() ? data.id.trim() : null,
    created: asIsoString(data.created),
    updated: asIsoString(data.updated),
    color: COLORS.includes(data.color) ? data.color : DEFAULT_COLOR,
    pinned: data.pinned === true,
    links: Array.isArray(data.links) ? [...new Set(data.links.filter((v) => typeof v === 'string' && v))] : [],
    reminders: Array.isArray(data.reminders) ? data.reminders.map((r) => normalizeReminder(r)).filter(Boolean) : [],
    tables: normalizeTables(data.tables), // 표 열 너비·행 높이·머리글 강조 (표 순서대로)
    ink: normalizeInkPath(data.ink), // 주석(메모 위에 그린 손 메모)이 든 파일
    device: DEVICES.includes(data.device) ? data.device : null,
    day: normalizeDay(data.day), // 회상 달력: "이 날의 기록으로" 정한 날 (YYYY-MM-DD, 없으면 만든 날)
    mode: normalizeMode(data.mode), // 메모킹 Work / Life (core/modes.js) — 적지 않았으면 Life
    extra,
  };
}

/** Work / Life — 'work' 가 아니면 모두 Life (예전 메모 · 다른 앱이 만든 메모) */
export function normalizeMode(value) {
  return String(value ?? '').trim().toLowerCase() === 'work' ? 'work' : 'life';
}

/** 회상 달력의 날 (YYYY-MM-DD) — 머리말에 날짜(Date)로 읽혀도 그 날로, 아니면 "" */
export function normalizeDay(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString().slice(0, 10);
  const v = typeof value === 'string' ? value.trim() : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return '';
  const [y, m, d] = v.split('-').map(Number);
  const t = new Date(y, m - 1, d);
  return t.getFullYear() === y && t.getMonth() === m - 1 && t.getDate() === d ? v : '';
}

// 주석 파일은 메모 폴더의 attachments/ 안의 것만 (../ 로 밖을 가리키지 않게)
export function normalizeInkPath(value) {
  const v = typeof value === 'string' ? value.trim() : '';
  return /^attachments\/[^/\\]+$/.test(v) && !v.includes('..') ? v : '';
}

function asIsoString(value) {
  if (typeof value === 'string' && value) return value;
  if (value instanceof Date && !Number.isNaN(value.getTime())) return toLocalIso(value);
  return null;
}

// 앱이 모르는 머리말 항목(extra)도 그대로 다시 쓴다.
export function serializeMemoFile(meta, body) {
  const data = { id: meta.id, created: meta.created, updated: meta.updated, color: meta.color };
  if (meta.pinned) data.pinned = true;
  if (meta.links?.length) data.links = meta.links;
  if (meta.reminders?.length) data.reminders = meta.reminders.map(serializeReminder);
  const tables = normalizeTables(meta.tables);
  if (tables.length) data.tables = tables;
  if (normalizeInkPath(meta.ink)) data.ink = normalizeInkPath(meta.ink);
  if (DEVICES.includes(meta.device)) data.device = meta.device;
  if (normalizeDay(meta.day)) data.day = normalizeDay(meta.day);
  if (normalizeMode(meta.mode) === 'work') data.mode = 'work'; // Life 는 적지 않는다 (예전 파일과 같게)
  Object.assign(data, meta.extra);
  const yaml = stringifyYaml(data, { lineWidth: 0 }).trimEnd();
  const text = body.replace(/\r\n/g, '\n').replace(/\s+$/, '');
  return `---\n${yaml}\n---\n${text}\n`;
}

// 편집기는 목록·그림으로 끝나는 메모 뒤에 빈 줄을 하나 붙여 두는데(이어 쓰기용),
// 빈 줄은 마크다운에서 "<br />" 로 저장되므로 문서 끝에 붙은 것만 떼어 낸다. 중간의 빈 줄은 사용자가 넣은 것이라 둔다.
export function trimTrailingBreaks(markdown) {
  return markdown.replace(/(?:\s*<br\s*\/?>)+\s*$/i, '\n');
}

// 2026-09-29T17:30:12+09:00 (사람이 읽기 쉬운 현지 시각 + 시간대)
export { toLocalIso };

// ---------- 본문 분석 ----------

/** 마크다운 자동 링크 <https://…> · <mailto:…> · <이름@주소> */
export const AUTOLINK = /<((?:https?|ftp|mailto):[^\s<>]+|[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+)>/gi;

// 한 줄의 마크다운 기호를 걷어내 사람이 읽는 글자만 남긴다.
function stripInline(line) {
  return line
    // 줄 끝 \ 는 마크다운 줄바꿈(Shift+Enter) 기호 — 글자가 아니다 (\\ 로 쓴 진짜 역슬래시는 남김)
    .replace(/(^|[^\\])((?:\\\\)*)\\\s*$/, '$1$2')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(AUTOLINK, '$1') // 맨주소·이메일은 <https://…> 로 저장된다 — 태그로 보고 지우지 않게 주소를 남긴다
    .replace(/<\/?[a-z][^>]*>/gi, '') // <u>, <mark>, <span style=…> 같은 서식 태그는 글자만 남긴다
    .replace(/(\*\*|~~)(.+?)\1/g, '$2')
    .replace(/(^|[^\\*])\*(?=\S)(.+?)(?<=\S)\*/g, '$1$2')
    // _ 강조는 낱말 사이에서는 아니다 (CommonMark) — github_pat_… · snake_case 의 밑줄이 지워져 제목이 바뀌던 것
    .replace(/(^|[^\p{L}\p{N}\\_])(__?)(?=\S)(.+?)(?<=\S)\2(?![\p{L}\p{N}_])/gu, '$1$3')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\\([\\`*_{}[\]()#+\-.!~|>])/g, '$1')
    // 글자 참조: 줄 앞 띄어쓰기를 지키려고 쓴 &#x20; · &nbsp; 같은 것 (목록 미리보기에 "&#x20;" 이 그대로 보였다)
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m) => decodeEntities(m))
    .replace(/\s+/g, ' ')
    .trim();
}

function stripBlock(line) {
  return line
    .replace(/^\s{0,3}#{1,6}\s+/, '')
    .replace(/^\s*>\s?/, '')
    .replace(/^\s*(?:[-*+]|\d+[.)])(?:\s+|$)(?:\\?\[[ xX]\](?:\s+|$))?/, ''); // 빈 항목("- [ ]" · 글을 삭제한 "2." · "-")도
}

// 코드 블록 울타리(```)는 빼고, 각 줄을 읽는 글자로 바꿔 넘긴다 — visit(글, 원래 줄, 코드 블록 안인가) 가 false 면 그만
function walkPlain(body, visit) {
  let fence = false;
  for (const raw of body.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(raw)) {
      fence = !fence;
      continue;
    }
    if (!fence && /^\s*([-*_])(\s*\1){2,}\s*$/.test(raw)) continue; // 구분선
    if (!fence && /^\s*<!--.*-->\s*$/.test(raw)) continue; // 한 줄 HTML 주석 (화면에 안 보임 — 잠금 메모의 암호문 등)
    // 표 줄은 "품목 · 가격" 처럼, 구분선(|---|) 은 뺀다
    const cells = fence ? null : tableLineText(raw);
    const text = fence ? raw.trim() : cells !== null ? stripInline(cells) : stripInline(stripBlock(raw));
    if (text && visit(text, raw, fence) === false) break;
  }
}

// 각 줄을 읽는 글자로. max: 앞의 몇 줄만 (제목은 첫 줄만 있으면 된다)
export function plainLines(body, max = Infinity) {
  const lines = [];
  walkPlain(body, (text) => lines.push(text) < max);
  return lines;
}

export function plainText(body) {
  return plainLines(body).join('\n');
}

// 읽지 못한(깨진) 머리말이 본문 맨 앞에 남아 있으면 제목 · 미리보기에서는 건너뛴다 — 파일 내용은 그대로 둔다
//   (parseMemoFile 은 내용을 잃지 않으려고 깨진 머리말을 본문으로 남긴다. 그때 목록에 "id: [깨짐" 이 제목으로 보였다)
//   머리말처럼 보일 때만: 모든 줄이 "영문키: 값" · 들여 쓴 줄 · "- " 목록 (한글로 쓴 "주의: …" 같은 글은 그대로)
function withoutBrokenHeader(body) {
  const m = FRONTMATTER.exec(body);
  if (!m) return body;
  const lines = m[1].split(/\r?\n/).filter((l) => l.trim());
  return lines.length && lines.every((l) => /^([A-Za-z_][\w-]*\s*:|\s+\S|-\s)/.test(l)) ? body.slice(m[0].length) : body;
}

/** 앞 n 자 (UTF-16) — 그림 글자(😀)를 반만 남기지 않게 (Rust js::slice16 과 같게) */
const cut16 = (s, n) => s.slice(0, n).replace(/[\uD800-\uDBFF]$/, '');

export function extractTitle(body) {
  const first = plainLines(withoutBrokenHeader(body), 1)[0];
  return first ? cut16(first, 80) : UNTITLED;
}

// 제목(첫 줄)을 뺀 나머지로 만든 미리보기
//   카드에서 읽기 좋게: 공유하기로 붙은 "출처: …" 줄은 빼고, 수식 표시($)는 걷어낸다
export function extractPreview(body, maxLength = 160) {
  const text = plainLines(withoutBrokenHeader(body))
    .slice(1)
    .filter((l) => !/^출처\s*[:：]/.test(l))
    .join(' ')
    .replace(/\${1,2}([^$]+?)\${1,2}/g, '$1');
  return cut16(text, maxLength);
}

/**
 * 카드 미리보기 줄: 제목 다음 줄을 max 줄까지, 줄마다 [글, 할 일이면 체크했나(true · false) 아니면 null] + 남은 줄 수
 *   preview(한 줄 글)는 그대로 — 체크리스트가 "디자인 시안 확인 안드로이드 테스트 …" 한 덩어리로 뭉개져, 할 일이 든 카드는 줄로 보인다
 *   Rust: body.rs preview_lines
 */
export function extractPreviewLines(body, max = 3) {
  const lines = [];
  let first = true;
  let more = 0;
  walkPlain(withoutBrokenHeader(body), (text, raw, fence) => {
    if (first) return void (first = false); // 제목
    if (/^출처\s*[:：]/.test(text)) return;
    if (lines.length >= max) return void more++;
    const task = fence ? null : /^\s*(?:[-*+]|\d+[.)])\s+\\?\[([ xX])\]/.exec(raw);
    lines.push([cut16(text.replace(/\${1,2}([^$]+?)\${1,2}/g, '$1'), 100), task ? task[1] !== ' ' : null]);
  });
  return { lines, more };
}

export function extractHeadings(body) {
  const headings = [];
  let fence = false;
  for (const line of body.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    const m = !fence && /^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/.exec(line);
    if (m) headings.push(stripInline(m[1]));
  }
  return headings;
}

const isLocalPath = (src) => !/^[a-z][a-z0-9+.-]*:/i.test(src) && !src.startsWith('/') && !src.startsWith('#');

/**
 * 본문에 들어간 폴더 안 파일들 (인터넷 주소·data: 는 제외)
 *   ![설명](attachments/a.png)   → 이미지·소리·동영상 (embed)
 *   [파일명](attachments/b.pdf)  → 그 밖의 파일 (파일 칩)
 * @returns {{ src: string, alt: string, kind: 'image'|'audio'|'video'|'file' }[]}
 */
// 묶음 사진: 한 줄에 모은 그림마다 title — 다른 앱에서는 그냥 사진들 (editor.js · album-viewer.js)
//   문서를 장마다 그림으로 넣은 것은 따로 표시해, 회상 달력의 "그날의 사진" 에는 넣지 않는다
//   그 장 위에 그렸으면 끝에 " ink" (보기 화면에서 그린 장 표시)
export const ALBUM_TITLE = 'album';
export const ALBUM_PAGE_TITLE = 'album page';
export const isAlbumTitle = (t) => /^album( page)?( ink)?$/.test(t ?? '');
// PDF 썸네일: 그림의 설명(title)에 "pdf <PDF 경로>" — 누르면 그 PDF 를 앱 안에서 미리 본다 (문서를 PDF 로 넣을 때)
export const pdfThumbTitle = (src) => `pdf ${src}`;
export const pdfOfTitle = (t) => /^pdf (\S+)$/.exec(t ?? '')?.[1] ?? null;

// 사진 · 동영상 크기: 그 줄 폭의 % 를 설명(alt) 끝에 "|50%" 로 (Obsidian 의 ![설명|300] 처럼 — 휴대폰 · PC 화면 폭이 달라 px 대신 %)
const SIZE_RE = /\|(\d{1,3})%$/;
export const MIN_MEDIA_PCT = 15;
/** 설명에 적힌 크기 (%) — 없으면 null (줄 폭에 맞춤) */
export function mediaWidthOf(alt) {
  const m = SIZE_RE.exec(String(alt ?? ''));
  if (!m) return null;
  const v = Number(m[1]);
  return v >= MIN_MEDIA_PCT && v < 100 ? v : null;
}
/** 크기 표시를 뺀 설명 (화면 · 파일 이름에 보일 것) */
export const plainAlt = (alt) => String(alt ?? '').replace(SIZE_RE, '');
/** 설명에 크기를 적는다 (100% 이상 · 없음이면 크기 표시를 지운다) */
export function withMediaWidth(alt, pct) {
  const base = plainAlt(alt);
  const v = Math.round(Number(pct));
  return Number.isFinite(v) && v >= MIN_MEDIA_PCT && v < 100 ? `${base}|${v}%` : base;
}
export const isAlbumPageTitle = (t) => /^album page( ink)?$/.test(t ?? '');
export const isInkedAlbumTitle = (t) => /^album( page)? ink$/.test(t ?? '');
export const inkedAlbumTitle = (t) => (isInkedAlbumTitle(t) ? t : `${t} ink`);

export function extractMedia(body) {
  const found = [];
  const seen = new Set();
  const re = /(!?)\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+"([^"]*)")?\s*\)/g;
  for (const m of body.matchAll(re)) {
    const embed = m[1] === '!';
    const src = safeDecode(m[3]);
    if (!isLocalPath(src) || seen.has(src)) continue;
    if (!embed && !/^(attachments|secret-file)\//.test(src)) continue; // 다른 메모로 가는 링크 등은 첨부가 아님 (secret-file/ = 비밀 폴더의 잠근 첨부)
    seen.add(src);
    found.push({ src, alt: m[2], kind: embed ? mediaKindOf(src, m[2]) ?? 'file' : 'file', title: m[4] ?? '' });
    // PDF 썸네일이 가리키는 PDF 도 이 메모의 첨부 (지우기 · 되살리기 · 동기화가 함께 다루게)
    const pdf = embed ? safeDecode(pdfOfTitle(m[4]) ?? '') : '';
    if (pdf && isLocalPath(pdf) && !seen.has(pdf)) {
      seen.add(pdf);
      found.push({ src: pdf, alt: m[2], kind: 'file', title: '' });
    }
  }
  return found;
}

export function extractAttachments(body) {
  return extractMedia(body).map((m) => m.src);
}

function safeDecode(value) {
  try {
    return decodeURI(value);
  } catch {
    return value;
  }
}

const pathOnly = (src) => src.split(/[?#]/)[0];
export const isImage = (src) => IMAGE_EXT.test(pathOnly(src));

// 이미지·소리·동영상 구분. .webm은 소리·영상 둘 다 될 수 있어 설명 글로 가른다
// ("동영상"/"video" 가 들어 있으면 영상, 아니면 소리 — 예전 녹음 메모는 소리로 재생).
export function mediaKindOf(src, alt = '') {
  const path = pathOnly(src);
  if (IMAGE_EXT.test(path)) return 'image';
  if (/\.webm$/i.test(path)) return /동영상|영상|video/i.test(alt) ? 'video' : 'audio';
  if (VIDEO_EXT.test(path)) return 'video';
  if (AUDIO_EXT.test(path)) return 'audio';
  return null;
}
export const isAudio = (src, alt) => mediaKindOf(src, alt) === 'audio';

export function isBlankBody(body) {
  return plainLines(body).length === 0 && extractAttachments(body).length === 0;
}

// ---------- 같은 메모를 두 기기에서 동시에 고쳤을 때 ----------
// 열어 둔 메모에 아직 저장하지 않은 글이 있는데 다른 기기(동기화)에서 바뀐 내용이 들어오면, 지금 쓰는 글은 그대로 두고
// 들어온 내용은 사본 메모로 남긴다 — 아무것도 잃지 않게 (Drive 동기화의 "(PC 충돌 …)" 사본과 같은 생각)
//   사본 제목: "회의 메모 (다른 기기 10월 5일 08:34)"

/** 같은 본문인가 — 파일에 쓸 때 줄바꿈(\r\n)·끝 공백을 맞추므로 그만큼은 같은 것으로 본다 */
export function sameBody(a, b) {
  const norm = (v) => String(v ?? '').replace(/\r\n/g, '\n').replace(/\s+$/, '');
  return norm(a) === norm(b);
}

export function conflictLabel(date = new Date()) {
  return `다른 기기 ${koMonthDay(date)} ${hhmm(date)}`;
}

/** 사본 본문: 첫 줄(제목)에 "(다른 기기 …)" 를 붙인다. 제목 줄이 없으면 제목 줄을 만든다 */
export function conflictCopyBody(body, label = conflictLabel()) {
  const text = String(body ?? '').replace(/\r\n/g, '\n');
  const lines = text.split('\n');
  const i = lines.findIndex((l) => l.trim());
  if (i >= 0 && /^\s{0,3}#{1,6}\s+\S/.test(lines[i])) lines[i] = `${lines[i].trimEnd()} (${label})`;
  else lines.splice(Math.max(0, i), 0, `# ${extractTitle(text)} (${label})`, '');
  return lines.join('\n');
}

// ---------- 파일명 ----------

const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/i;

// 윈도우·안드로이드·Google Drive 모두에서 안전한 파일명 (확장자 제외)
export function titleToFileName(title) {
  let name = title
    .replace(/[<>:"/\\|?*#^[\]\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[.\s]+|[.\s]+$/g, '')
    .replace(/^(~\$\s*)+/, '') // ~$ 로 시작하는 파일은 오피스 임시 파일로 보고 목록에서 빼므로
    .slice(0, 60)
    .replace(/[\uD800-\uDBFF]$/, '') // 그림 글자(😀)를 반만 자르지 않게 — Rust slice16 과 같게
    .trim();
  if (!name) name = UNTITLED;
  // 윈도우는 점 뒤가 있어도(con.txt) 장치 이름으로 본다 → 만들 수 없는 파일
  if (RESERVED.test(name.split('.')[0].trim())) name = name.replace(/^([^.]*?)(\s*)(?=\.|$)/, '$1_$2');
  return name;
}
