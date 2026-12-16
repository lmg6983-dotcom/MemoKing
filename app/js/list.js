// 메모 목록 창 — 폴더 지정, 메모 카드 목록, 검색, 새 메모.
import { listContext, searchPlaceholder, otherFolderLink, otherFolderEmpty, cardPreviewLines } from './core/list-context.js';
import { hotkeyLabel } from './core/memo-hotkeys.js';
import { setupAiAsk } from './ai-ask.js';
import { DEFAULT_MODEL } from './core/model-catalog.js';
import { daysAgoText } from './core/time.js';
import { trashedText } from './core/format.js';
import { injectIcons, icon } from './icons.js';
import { handoffText } from './core/handoff.js';
import { friendlyTime, shortUrls } from './core/format.js';
import { vaultUrl, mediaKind, fileExtension, retryBrokenImage } from './media.js';
import { videoThumb } from './video-poster.js';
import { memoBodyFromFile } from './core/file-memo.js';
import { isDocumentFile } from './core/file-kinds.js';
import { isOwnDragOut } from './core/drag-out.js';
import { isTextDocument } from './core/markdown-import.js';
import { setupRemindersTab } from './list-reminders.js';
import { setupHistoryTab } from './list-history.js';
import { renderReleaseNotes } from './release-notes-view.js';
import { collectTags, filterMemos, parseQuery, KIND_FILTERS, sameTag, titleTagsOnly } from './core/tags.js';
import { textMatcher } from './core/text-match.js';
import { COLORS, COLOR_NAMES } from './core/memo-file.js';
import { setupCoach } from './coach.js';
import { hintOnce } from './hints.js';
import { openCardMenu } from './list-card-menu.js';
import { openContextMenu } from './ctx-menu.js';
import { openMemoryDay, dayText } from './memory-day.js';
import { renderCollage, collageName } from './memories-collage.js';
import { base64Bytes, collageMemoBody } from './collage-preview.js';
import { ANDROID_APK, WINDOWS_SETUP, installShareText } from './core/install-links.js';
import { chooseShare, showSharePop, SHARE_DONE } from './share-menu.js';
import { validMode, splitByMode, memoMode, otherMode, MODE_LABEL, fillModeTag } from './core/modes.js';
import { openModeHelper } from './mode-helper-dialog.js';
import { renderWorkSettings } from './work-settings.js';
import { SORTS, DEFAULT_SORT, sortMemos, validSort, sortLabel } from './core/memo-sort.js';
import { setupDrivePanel } from './drive-panel.js';
import { isAllClear } from './core/tasks.js';
import { stepZoom, clampZoom, zoomLabel } from './core/zoom.js';
import { attachSlider } from './seg-slider.js';
import { reduceMotion, tabKeys, syncTabStops, radioGroups, stackCards, withViewTransition, setModeSwitch, swipeDismiss, EASE_OUT, slideSide, busyWhile, busyUntilBlur, isCloseKey } from './dom.js';
import { UI } from './core/ui-text.js';
import { renderFolderList, askFolderName, pickFolder, createPickBar, pinItem } from './folder-ui.js';
import { askSecretPassword, askNewSecretPassword, pickSecretFolder } from './secret-ui.js';
import { folderList, movedText, UNFILED, UNFILED_LABEL, memosInFolder, withUnfiled } from './core/folders.js';
import { skillBundle } from './core/ai-skill.js';
import { markSearchHits } from './search-hits.js';

let listZoom = 1; // 메모 카드 확대 배율 (아래 "메모 카드 확대·축소")

const api = window.memoking;
const $ = (id) => document.getElementById(id);
const aiAsk = api.ai ? setupAiAsk({ btn: $('ai-ask-btn'), box: $('ai-ask'), input: $('search'), api }) : null; // 검색창 안 ✦ › 매직 에이전트 (글 모델을 넣은 PC 에서만)
const el = {
  setup: $('setup'),
  suggested: $('suggested-path'),
  useSuggested: $('use-suggested'),
  chooseFolder: $('choose-folder'),
  setupError: $('setup-error'),
  main: $('main'),
  fab: $('fab'),
  fabMenu: $('fab-menu'),
  fabScrim: $('fab-scrim'),
  sortGroup: $('sort-group'),
  layoutGroup: $('layout-group'),
  search: $('search'),
  settingsBtn: $('settings-btn'),
  cards: $('cards'),
  empty: $('empty'),
  count: $('count'),
  settings: $('settings-dialog'),
  vaultPath: $('vault-path'),
  confirm: $('confirm-dialog'),
  confirmMessage: $('confirm-message'),
  dragHint: $('drag-hint'),
  filterBtn: $('filter-btn'),
  filterCount: $('filter-count'),
  filterPanel: $('filter-panel'),
  colorFilter: $('color-filter'),
  kindFilter: $('kind-filter'),
  tagFilter: $('tag-filter'),
  folderSide: $('folder-side'),
  folderBtn: $('folder-btn'),
  filterSummary: $('filter-summary'),
  filterSummaryText: $('filter-summary-text'),
};

const state = {
  info: null, memos: [], results: null, query: '', queryTags: [], droppedId: null, droppedUntil: 0,
  mode: 'life', // 메모킹 Work / Life — 목록 · 검색 · 일정은 이 모드의 메모만 (core/modes.js)
  workLife: false, // 설정 › Work / Life 나누기 (꺼져 있으면 모든 메모가 한 목록 · 밝기는 시스템 설정)
  // 필터 (창을 닫으면 잊는다): 태그는 모두 가진 메모, 색은 그중 하나, 담긴 것은 모두 해당
  filter: { tags: [], colors: [], kinds: [] },
  folder: '', // 보고 있는 메모킹 폴더 ("" = 전체, core/folders.js) — 이 PC 에 기억
  folderDirs: null, // 메모 폴더 맨 위의 하위 폴더 (빈 폴더도) — 받기 전에는 null
  pinnedFolders: [], // 상단 고정한 폴더 (_memoking/pinned-folders.json)
  picking: false, // 여러 장 고르기 중 (카드를 누르면 열지 않고 고른다)
  picked: new Set(), // 고른 카드 (폴더로 옮기기)
  secret: { folders: [], memos: {} }, // 비밀 폴더(잠긴 것도 이름은)와 연 폴더의 메모 카드 (secret:changed)
};
try {
  state.folder = localStorage.getItem('memoking.folder') ?? '';
} catch {
  // 전체
}
let searchTimer = null;
let drivePanel = null; // Google Drive 직접 동기화 (설정 · 처음 화면)

// ---------- 화면 전환 ----------

function applyInfo(info) {
  if (state.onlyFiles && info.vaultPath !== state.info?.vaultPath) closeOnlyFiles(); // 다른 메모 폴더로 바뀌면 사본만 보기를 푼다
  state.info = info;
  const ready = Boolean(info.vaultPath);
  const lost = !ready && Boolean(info.missingPath);
  el.setup.hidden = ready || lost;
  $('lost').hidden = !lost;
  $('lost-path').textContent = info.missingPath ?? '';
  el.main.hidden = !ready;
  el.suggested.textContent = info.suggestedPath;
  el.setupError.hidden = !info.vaultError;
  el.setupError.textContent = info.vaultError ?? '';
  // 설정의 메모 폴더: 폴더 이름은 굵게, 전체 경로는 그 아래 작게 (긴 경로가 이름을 묻지 않게)
  const vp = info.vaultPath ?? '';
  const name = document.createElement('b');
  name.textContent = vp.split(/[\\/]/).filter(Boolean).at(-1) ?? '';
  const full = document.createElement('small');
  full.textContent = vp;
  el.vaultPath.replaceChildren(name, full);
}

// 목록을 이 파일들만으로 좁히기 (동기화 충돌 사본) — 위에 "N개만 보는 중 · 모두 보기"
function showOnlyFiles(files) {
  const bar = $('conflict-bar');
  const only = files?.length ? new Set(files.map((f) => String(f).replace(/\\/g, '/'))) : null;
  // 탭 바꾸기 · 검색 지우기를 먼저 (둘 다 검색을 다시 돌린다) — 사본만 보기를 정한 뒤에 하면 곧바로 풀린다
  if (only && activeTab !== 'memos') showTab('memos');
  else if (only && el.search.value) {
    el.search.value = '';
    runSearch();
  }
  state.onlyFiles = only;
  if (state.onlyFiles) {
    const all = Object.assign(document.createElement('button'), { type: 'button', className: 'link-btn', textContent: '모두 보기' });
    all.addEventListener('click', () => showOnlyFiles(null));
    bar.replaceChildren(Object.assign(document.createElement('span'), { id: 'conflict-bar-text' }), all);
  }
  bar.hidden = !state.onlyFiles;
  render();
}

function closeOnlyFiles() {
  state.onlyFiles = null;
  $('conflict-bar').hidden = true;
}

// ---------- 목록 ----------

let sort = 'updated'; // 목록 정렬 (아래 "정렬")
try {
  sort = validSort(localStorage.getItem('memoking.sort'));
} catch {
  // 기본
}
let renderPending = false;
let memosStale = false; // 메모 탭이 덮인 동안 메모가 바뀌었다 (돌아오면 다시 그린다)
let glide = false; // 카드 모양을 바꿀 때는 glideCards 가 움직임을 맡는다

function render() {
  // 끄는 중에 카드를 다시 그리면 잡고 있던 카드가 사라지므로, 끝난 뒤로 미룬다.
  if (press?.dragging) {
    renderPending = true;
    return;
  }
  renderPending = false;
  memosStale = false;
  keepFolderValid();
  applyFolderSide();
  // 동기화 충돌 사본만 보기 (위쪽 구름 단추 · 설정의 "충돌 사본 보기") — 검색 · 필터와 겹치지 않게 따로, 다 지우면 저절로 풀린다
  let only = null;
  if (state.onlyFiles) {
    only = state.memos.filter((m) => state.onlyFiles.has(String(m.file ?? '').replace(/\\/g, '/')));
    if (only.length) $('conflict-bar-text').textContent = `동기화 충돌 사본 ${only.length}개만 보는 중, 원래 메모와 견주어 보고 필요 없으면 삭제하세요`;
    else {
      closeOnlyFiles();
      only = null;
    }
  }
  const narrowed = !only && (Boolean(state.query) || filterCount() > 0);
  // 폴더: 고른 폴더의 메모만 (검색 중에도 고른 폴더 안에서 찾는다; 전체를 고르면 모든 폴더에서)
  const all = split(state.results ?? state.memos, state.mode).mine;
  const searchText = parseQuery(state.query).text;
  const secretPool = isSecretFolder(state.folder) ? (state.secret.memos[secretFid(state.folder)] ?? []) : null;
  const mine = secretPool
    ? (searchText ? secretPool.filter((m) => textMatcher(searchText)(m.title, m.preview)) : secretPool)
    : inFolder(all);
  const memos = only ?? sortMemos(filterMemos(mine, { ...state.filter, tags: [...state.filter.tags, ...state.queryTags] }), sort);
  // 검색어가 다른 모드의 메모에도 걸리면 알려 준다 (누르면 그 모드로)
  const elsewhere = !only && state.query && state.workLife && !secretPool ? filterMemos(inFolder(splitByMode(state.results ?? state.memos, otherMode(state.mode)).mine), { ...state.filter, tags: [...state.filter.tags, ...state.queryTags] }).length : 0;
  // 폴더를 고른 채 검색하면 그 폴더 안에서만 — 다른 폴더에도 걸리면 알려 준다 (누르면 모든 메모에서)
  const outside = !only && state.query && state.folder && !secretPool ? filterMemos(all, { ...state.filter, tags: [...state.filter.tags, ...state.queryTags] }).length - memos.length : 0;
  if ((document.body.dataset.tab ?? 'memos') === 'memos') el.search.placeholder = searchPlaceholder(folderLabel(state.folder), '메모 검색 (Ctrl+F)'); // 일정 · 보관함 탭의 안내는 그대로
  const cols = columnsFor(el.cards.clientWidth || window.innerWidth);
  const nextRenderKey = `${layout}|${cols}|${state.folder}|${state.query}|${state.picking ? 1 : 0}|${memos.map(cardKey).join('\n')}`;
  if (nextRenderKey !== lastRenderKey || !el.cards.querySelector('.col')) {
    const before = glide ? null : cardRects();
    layoutCards(memos);
    if (before) animateCards(before);
    lastRenderKey = nextRenderKey;
  }
  markSearchHits(memos.map((m) => cardCache.get(m.id)?.li), searchText); // 찾은 글자를 카드에서 노랗게 (휴대폰과 같음)
  el.empty.hidden = memos.length > 0;
  el.cards.classList.toggle('is-empty', !memos.length); // 빈 카드 칸이 자리를 반 나눠 가져 안내가 아래로 치우치지 않게
  if (!memos.length) renderEmpty(narrowed, elsewhere, outside);
  // 검색·필터로 좁혔을 때: 무엇으로 몇 개를 찾았는지 (휴대폰 큰 제목 아래와 같은 글 — core/list-context.js)
  el.count.replaceChildren(listContext({ folder: folderLabel(state.folder), mode: state.mode, workLife: state.workLife, query: state.query, filters: filterCount(), shown: memos.length }));
  if (outside > 0) el.count.append(', ', otherFolderButton(outside));
  if (elsewhere) el.count.append(', ', otherModeLink(elsewhere));
  el.count.hidden = !narrowed || !memos.length; // 하나도 없으면 빈 화면 안내가 "다른 모드에서 보기" · "모든 메모에서 보기" 를 맡는다
  renderFilters();
  renderFolders();
}

// ---------- 폴더 (folder-ui.js · core/folders.js) ----------

const inFolder = (memos) => memosInFolder(memos, state.folder);
// 비밀 폴더 ("secret:<폴더 id>") — 연 폴더만 목록에, 잠기면 이름까지 사라진다 (휴대폰 list-view.js 와 같음)
const SECRET = 'secret:';
const isSecretFolder = (name) => String(name ?? '').startsWith(SECRET);
const secretFid = (name) => String(name).slice(SECRET.length);
// 잠긴 것도 이름은 보인다 (자물쇠와 함께) — 누르면 비밀번호부터
const secretFolders = () => state.secret.folders.map((f) => ({ name: `${SECRET}${f.fid}`, label: f.name, count: f.count ?? 0, secret: true, locked: !f.open }));
const openedSecrets = () => state.secret.folders.filter((f) => f.open).map(({ fid, name }) => ({ fid, name }));
/** 화면에 쓸 폴더 이름 (비밀 폴더는 secret:<id> 대신 그 이름) */
const folderLabel = (name) => secretFolders().find((f) => f.name === name)?.label ?? name;
/** 카드의 메모 (비밀 메모도) */
const findMemo = (id) => state.memos.find((m) => m.id === id) ?? Object.values(state.secret.memos).flat().find((m) => m.id === id);

// 비밀 폴더로 옮기기 · 꺼내기 (사진 · 파일 첨부도 잠가 옮긴다 — Rust secret_store.rs)
async function moveSecret(memo) {
  try {
    if (memo.secret) {
      await api.secret.moveOut(memo.id, '');
      flashStatus('비밀 폴더에서 꺼냈어요. 이제 잠기지 않은 보통 메모예요');
      return;
    }
    const opened = openedSecrets();
    const fid = opened.length === 1 ? opened[0].fid : await pickSecretFolder(opened);
    if (!fid) return;
    await api.secret.moveIn(memo.id, fid);
    flashStatus(`${opened.find((f) => f.fid === fid)?.name ?? '비밀'} 폴더로 옮겼어요. 사진 · 파일까지 잠겼어요`);
  } catch (err) {
    flashStatus(err.message || UI.moveFail);
  }
}
// 새 메모는 보고 있는 폴더에
const newMemo = (opts = {}) => api.memo.create({ ...opts, ...(state.folder && state.folder !== UNFILED ? { folder: state.folder } : {}) });

async function loadFolders() {
  const [dirs, pins] = await Promise.all([api.memos.folders?.().catch(() => []) ?? [], api.memos.pinnedFolders?.().catch(() => []) ?? []]);
  if (state.folderDirs && dirs.join('\n') === state.folderDirs.join('\n') && pins.join('\n') === state.pinnedFolders.join('\n')) return; // 그대로면 다시 그리지 않는다
  state.folderDirs = dirs;
  state.pinnedFolders = pins;
  render(); // 카드도 (고른 폴더가 없어졌으면 전체로 — keepFolderValid)
}

// 고른 폴더가 없어졌으면(탐색기에서 지움 · 다른 기기) 전체로 — 카드를 거르기 전에 (폴더 목록을 받기 전에는 그대로)
function keepFolderValid() {
  if (isSecretFolder(state.folder)) {
    if (!secretFolders().some((f) => f.name === state.folder && !f.locked)) state.folder = ''; // 잠겼다 — 전체로
    return;
  }
  if (!state.folder || !state.folderDirs) return;
  if (state.folder === UNFILED) {
    if (!currentFolders().length) state.folder = ''; // 폴더가 하나도 없으면 미분류 항목도 없다
    return;
  }
  if (state.folderDirs.includes(state.folder) || modeMemos().some((m) => m.folder === state.folder)) return;
  state.folder = '';
}

function setFolder(name) {
  // 잠긴 비밀 폴더: 비밀번호부터 (맞으면 그 폴더를)
  if (isSecretFolder(name) && secretFolders().find((f) => f.name === name)?.locked) {
    unlockFolder(name).then((ok) => ok && setFolder(name));
    return;
  }
  state.folder = name;
  try {
    if (!isSecretFolder(name)) localStorage.setItem('memoking.folder', name); // 비밀 폴더는 기억하지 않는다 (다시 켜면 잠겨 있다)
  } catch {
    // 이번만
  }
  el.cards.scrollTop = 0; // 먼저 올려 두면 위쪽 카드만 그린다
  renderNow(); // 다른 폴더의 카드는 대부분 다른 카드 — 옛 자리 · 새 자리를 재지 않는다
  // 다른 폴더의 카드로 툭 바뀌지 않게: 살짝 떠오르며 나타난다
  if (!reduceMotion()) el.cards.animate?.([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 160, easing: EASE_OUT });
}

async function newFolder() {
  const name = await askFolderName({ existing: state.folderDirs ?? [] });
  if (name) createAndOpenFolder(name);
}

// 폴더 ⋯ 메뉴 (막대의 ⋯ · 오른쪽 클릭 · 폴더 시트): 이름 바꾸기 · 지우기
async function folderMenu(name, anchor) {
  if (isSecretFolder(name)) return secretFolderMenu(name, anchor);
  const r = anchor.getBoundingClientRect();
  const pick = await openContextMenu({
    x: Math.round(r.left), y: Math.round(r.bottom), label: `${name} 폴더`, clamp: true,
    items: [pinItem(state.pinnedFolders, name), { id: 'rename', label: '이름 바꾸기' }, { id: 'secret', label: '비밀 폴더로 만들기' }, { id: 'delete', label: '폴더 삭제', danger: true }],
  });
  if (pick === 'secret') {
    await makeSecret(name);
  } else if (pick === 'pin') {
    try {
      state.pinnedFolders = await api.memos.pinFolder(name, !state.pinnedFolders.includes(name));
      render();
    } catch (err) {
      flashStatus(err.message || '폴더를 상단 고정하지 못했어요');
    }
  } else if (pick === 'rename') {
    const to = await askFolderName({ existing: (state.folderDirs ?? []).filter((f) => f !== name), title: '폴더 이름 바꾸기', value: name, okLabel: '바꾸기' });
    if (!to || to === name) return;
    try {
      const done = await api.memos.renameFolder(name, to);
      if (state.folder === name) setFolder(done);
      await loadFolders();
      flashStatus(`폴더 이름을 "${done}"(으)로 바꿨어요`);
    } catch (err) {
      flashStatus(err.message || '폴더 이름을 바꾸지 못했어요');
    }
  } else if (pick === 'delete') {
    try {
      const { moved, removed, ids = [] } = await api.memos.deleteFolder(name);
      if (state.folder === name) setFolder('');
      await loadFolders();
      // 메모는 지우지 않고 폴더 밖으로 — 되돌리기: 폴더를 다시 만들고 꺼낸 메모를 그 폴더로
      showUndoBar(!removed ? `메모 ${moved}개를 폴더 밖으로 옮겼어요. 메모가 아닌 파일이 있어 폴더는 남겨 뒀어요`
        : moved ? `${name} 폴더를 삭제했어요. 메모 ${moved}개는 폴더 밖에 그대로 있어요` : `${name} 폴더를 삭제했어요`, async () => {
        await api.memos.createFolder(name);
        if (ids.length) await api.memos.moveToFolder(ids, name);
        await loadFolders();
        setFolder(name);
      });
    } catch (err) {
      flashStatus(err.message || '폴더를 삭제하지 못했어요');
    }
  }
}

// 비밀 폴더 메뉴: 잠긴 것은 열기만, 연 것은 잠그기 · 이름 바꾸기 · 보통 폴더로 되돌리기 · 지우기 (지우기는 그 안 메모까지 — 한 번 더 묻는다)
async function secretFolderMenu(name, anchor) {
  const fid = secretFid(name);
  const f = secretFolders().find((x) => x.name === name);
  const label = folderLabel(name);
  const r = anchor.getBoundingClientRect();
  const pick = await openContextMenu({
    x: Math.round(r.left), y: Math.round(r.bottom), label: `${label} 비밀 폴더`, clamp: true,
    items: f?.locked ? [{ id: 'open', label: '열기' }]
      : [{ id: 'lock', label: '잠그기' }, { id: 'rename', label: '이름 바꾸기' }, { id: 'plain', label: '보통 폴더로 되돌리기' }, { id: 'delete', label: '비밀 폴더 삭제', danger: true }],
  });
  try {
    if (pick === 'open') {
      setFolder(name);
    } else if (pick === 'lock') {
      await api.secret.lock(fid);
    } else if (pick === 'rename') {
      const to = await askFolderName({ existing: secretFolders().map((x) => x.label).filter((n) => n !== label), title: '비밀 폴더 이름 바꾸기', value: label, okLabel: '바꾸기' });
      if (!to || to === label) return;
      const done = await api.secret.rename(fid, to);
      flashStatus(`비밀 폴더 이름을 "${done}"(으)로 바꿨어요`);
    } else if (pick === 'plain') {
      if (!(await confirmDialog(`${label} 비밀 폴더를 보통 폴더로 되돌릴까요?\n안의 메모 · 사진 · 파일의 잠금이 풀려 누구나 볼 수 있어요.`, '되돌리기'))) return;
      const dir = await api.secret.unmake(fid);
      await loadFolders();
      setFolder(dir);
      flashStatus(`${dir} 폴더를 보통 폴더로 되돌렸어요`);
    } else if (pick === 'delete') {
      const n = state.secret.memos[fid]?.length ?? 0;
      if (!(await confirmDialog(`${label} 비밀 폴더를 삭제할까요?\n${n ? `안의 메모 ${n}개와 사진 · 파일도 함께 지워져요. ` : ''}휴지통에 두지 않아 되돌릴 수 없어요.`, '삭제'))) return;
      await api.secret.remove(fid);
      if (state.folder === name) setFolder('');
      flashStatus(`${label} 비밀 폴더를 삭제했어요`);
    }
  } catch (err) {
    flashStatus(err.message || '비밀 폴더를 바꾸지 못했어요');
  }
}

/** 잠긴 비밀 폴더를 비밀번호로 연다 → 열었나 (휴대폰 list-view.js unlockFolder 와 같음) */
async function unlockFolder(name) {
  const fid = secretFid(name);
  const ok = await askSecretPassword({
    name: folderLabel(name),
    onTry: async (password) => {
      try {
        await api.secret.unlock(fid, password);
        return null;
      } catch (err) {
        return err.message || '열지 못했어요';
      }
    },
  });
  if (ok) state.secret = normSecret(await api.secret.state()); // 카드를 바로 (secret:changed 를 기다리지 않고)
  return ok;
}

// 폴더 메뉴 › 비밀 폴더로 만들기: 비밀번호를 정하면 안의 메모 · 사진 · 파일을 모두 잠가 같은 이름의 비밀 폴더로
async function makeSecret(name) {
  let made = null;
  const ok = await askNewSecretPassword({
    name,
    count: modeMemos().filter((m) => m.folder === name).length,
    onMake: async (password) => {
      try {
        made = await api.secret.make(name, password);
        return null;
      } catch (err) {
        return err.message || '비밀 폴더로 만들지 못했어요';
      }
    },
  });
  if (!ok || !made) return;
  state.secret = normSecret(await api.secret.state());
  await loadFolders();
  setFolder(`${SECRET}${made.fid}`);
  flashStatus(made.left ? `${name} 폴더를 비밀 폴더로 만들었어요. 잠긴 메모 ${made.left}개는 열 수 없어 원래 폴더에 남겼어요` : `${name} 폴더를 비밀 폴더로 만들었어요. 사진 · 파일까지 잠겼어요`);
}

async function createAndOpenFolder(name) {
  try {
    await api.memos.createFolder(name);
  } catch (err) {
    return flashStatus(err.message || '폴더를 만들지 못했어요');
  }
  await loadFolders();
  setFolder(name);
}

const currentFolders = () => folderList(state.folderDirs ?? [], modeMemos(), state.pinnedFolders);

// PC 의 폴더는 왼쪽 목록 하나 (탐색기처럼) — 카드 위에 줄을 따로 두지 않는다. 메모를 끌어 폴더에 놓으면 그 폴더로 옮긴다
function renderFolders() {
  if (!el.folderSide) return;
  renderFolderList(el.folderSide, { folders: [...withUnfiled(currentFolders(), modeMemos()), ...secretFolders()], total: modeMemos().length, current: state.folder, onPick: setFolder, onNew: newFolder, onMenu: folderMenu });
}

// ---------- 폴더 목록 (왼쪽): 폴더가 없어도, 창이 좁아도 늘 — 위 폴더 단추로 접고 편다 (이 PC 에 기억) ----------
let sideWanted = true;
try {
  sideWanted = localStorage.getItem('memoking.folderSide') !== '0';
} catch {
  // 보임
}
let sideSliding = false; // 접고 펴는 움직임 중

// 목록을 보일지 정한다 (카드 줄 수를 재기 전에 — render 맨 앞에서)
function applyFolderSide() {
  if (!el.folderSide) return;
  if (!sideSliding) el.folderSide.hidden = !sideWanted;
  el.folderBtn.hidden = (document.body.dataset.tab ?? 'memos') !== 'memos'; // 폴더는 메모에만 (일정 · 보관함에는 쓸 데가 없다)
  el.folderBtn.setAttribute('aria-pressed', String(sideWanted));
  el.folderBtn.title = sideWanted ? '폴더 목록 접기' : '폴더 목록 펴기';
}

// 접고 펼 때 목록이 옆에서 미끄러져 나오고 들어간다 (카드 자리도 함께 밀린다 — 툭 바뀌지 않게)
el.folderBtn?.addEventListener('click', async () => {
  if (sideSliding) return;
  sideWanted = !sideWanted;
  try {
    localStorage.setItem('memoking.folderSide', sideWanted ? '1' : '0');
  } catch {
    // 이번만
  }
  const side = el.folderSide;
  if (reduceMotion() || typeof side.animate !== 'function') return render();
  sideSliding = true;
  await slideSide(side, sideWanted, renderNow, el.cards); // 카드 움직임은 slideSide 가 (renderNow: 스스로 움직이지 않게)
  sideSliding = false;
  applyFolderSide();
});

// ---------- 카드 쌓기 (휴대폰과 같음): 메모지처럼 엇갈려 — 카드마다 지금 가장 짧은 줄(같으면 왼쪽)에 붙인다 ----------
// 격자: 목록 폭에 맞춰 2~6줄 (카드 폭 180px 쯤 — 축소하면 줄이 늘고, 확대하면 준다) · 한 줄씩: 1줄

const LAYOUT_KEY = 'memoking.layout';
let layout = 'grid';
let lastCols = 0;
let lastRenderKey = '';
let previewCap = Infinity;
let previewCapFor = 0;

function columnsFor(width) {
  if (layout === 'rows') return 1;
  return Math.max(width < 330 ? 1 : 2, Math.min(6, Math.floor(width / 180))); // 폴더 목록 옆 좁은 자리(기본 창)는 한 줄
}

function layoutCards(memos) {
  // 다시 쌓는 동안 목록이 잠깐 비어 스크롤이 맨 위로 튀지 않게 — 지우거나 바뀌어도 보던 자리 그대로
  const top = el.cards.scrollTop;
  const cols = columnsFor(el.cards.clientWidth || window.innerWidth);
  lastCols = cols;
  const columns = Array.from({ length: cols }, () => {
    const c = document.createElement('div');
    c.className = 'col';
    return c;
  });
  const had = Boolean(el.cards.querySelector('.item'));
  // 상단 고정한 메모가 있으면 "상단 고정" 묶음 · 선 · "메모" 묶음으로 (묶음마다 제 열로 엇갈려 쌓는다)
  const pinned = memos.filter((m) => m.pinned);
  const rest = pinned.length ? memos.filter((m) => !m.pinned) : memos;
  const pinCols = pinned.length ? columns.map(() => Object.assign(document.createElement('div'), { className: 'col' })) : [];
  el.cards.classList.toggle('sectioned', pinned.length > 0);
  el.cards.replaceChildren(...(pinned.length ? [cardSep('상단 고정'), ...pinCols, ...(rest.length ? [cardSep('메모')] : [])] : []), ...(rest.length || !pinned.length ? columns : []));
  // 미리 보기는 보일 만큼만 그린다: 줄 수 x 카드 폭 / 3px (글자가 3px 보다 좁지 않다), 200자 단위로 (폭이 조금 바뀔 때마다 카드를 새로 만들지 않게).
  //   1,200자를 다 그리면 메모 2,000개를 처음 쌓는 데 1초 더 걸렸다. 줄 수가 그대로인 채 폭만 1.5배 넘게 늘면 relayoutIfNeeded 가 다시 쌓는다
  // 화면에 붙은 열로 잰다 (상단 고정만 보일 때는 "메모" 묶음 열이 붙지 않아 폭이 0). 보일 메모가 없으면 pinCols 도 비어 columns 로
  previewCap = Math.ceil(((layout === 'rows' ? 2 : 6) * ((pinned.length && !rest.length ? pinCols : columns)[0].clientWidth || 4000)) / 600) * 200;
  previewCapFor = el.cards.clientWidth;
  if (pinned.length) stackCards(pinCols, pinned.map(cardFor), { chunk: false }); // 고정 묶음은 한 번에 (뒤 묶음 쌓기가 이어 쌓기를 끊지 않게)
  stackCards(columns, rest.map(cardFor), { chunk: !had }); // 높이는 한 번에 재고 나눈다 (dom.js — 카드마다 재면 메모가 많을 때 느렸다). 나눠 쌓기는 처음에만 (보던 자리가 튀지 않게)
  if (cardCache.size > memos.length + 200) {
    const shown = new Set(memos.map((m) => m.id));
    for (const id of cardCache.keys()) if (!shown.has(id)) cardCache.delete(id);
  }
  if (top) el.cards.scrollTop = top;
}

const cardItems = () => el.cards.querySelectorAll('.item');

/** 카드 목록의 묶음 이름 줄 (폴더 목록의 "상단 고정 · 폴더" 줄과 같은 모양) */
function cardSep(text) {
  const sep = document.createElement('div');
  sep.className = 'card-sep';
  sep.setAttribute('role', 'separator');
  sep.textContent = text;
  return sep;
}

function renderNow() {
  glide = true;
  try {
    render();
  } finally {
    glide = false;
  }
}

// ---------- 움직임 (디자인 시스템: 짧고 조용하게, 움직임 줄이기 존중) ----------

let firstCards = true;

function cardRects() {
  const map = new Map();
  for (const li of cardItems()) {
    const id = li.querySelector('.card')?.dataset.id;
    if (id) map.set(id, li.getBoundingClientRect());
  }
  return map;
}

// 고정·필터·검색으로 순서가 바뀌면 카드가 새 자리로 미끄러진다. 새로 나타난 카드는 흐릿→선명·살짝 커짐.
function animateCards(before) {
  const first = firstCards;
  firstCards = false;
  if (reduceMotion() || document.hidden) return;
  // 먼저 모두 재고 나서 움직인다 (재기 · 움직이기를 번갈아 하면 카드마다 화면 배치를 다시 계산했다). 화면 근처 카드만
  const vh = window.innerHeight;
  const near = (r) => r.bottom > -vh && r.top < vh * 2;
  const items = [...cardItems()].map((li) => {
    const old = before.get(li.querySelector('.card')?.dataset.id);
    return { li, old, now: old && near(old) ? li.getBoundingClientRect() : null };
  });
  items.forEach(({ li, old, now }, i) => {
    if (old) {
      if (!now) return;
      const dx = old.left - now.left;
      const dy = old.top - now.top;
      if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
        li.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: 240, easing: EASE_OUT });
      }
    } else if (first || before.size) {
      // 처음 열 때는 위에서부터 차례로, 그 뒤엔 새로 생긴 카드만
      li.animate([{ opacity: 0, transform: 'translateY(6px) scale(0.98)' }, { opacity: 1, transform: 'none' }],
        { duration: 200, easing: EASE_OUT, delay: first ? Math.min(i, 10) * 18 : 0, fill: 'backwards' });
    }
  });
}

// ---------- 필터: 태그 줄 · 색 · 담긴 것 ----------

const filterCount = () => state.filter.tags.length + state.filter.colors.length + state.filter.kinds.length;

function toggleIn(list, value, same = (a, b) => a === b) {
  const i = list.findIndex((v) => same(v, value));
  if (i >= 0) list.splice(i, 1);
  else list.push(value);
}

function toggleTagFilter(name, { only = false } = {}) {
  if (only) {
    // 카드의 태그를 누르면: 이미 걸려 있으면 그대로, 아니면 그 태그를 더한다
    if (!state.filter.tags.some((t) => sameTag(t, name))) state.filter.tags.push(name);
  } else toggleIn(state.filter.tags, name, sameTag);
  render();
}

function chip(className, label, pressed, data) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = className;
  b.setAttribute('aria-pressed', String(pressed));
  Object.assign(b.dataset, data);
  if (typeof label === 'string') b.textContent = label;
  else b.append(...label);
  return b;
}

/** 지금 모드의 메모 */
const modeMemos = () => split(state.memos, state.mode).mine;
/** 지금 모드의 메모 (Work / Life 를 나눠 쓰지 않으면 모두) */
function split(memos, mode) {
  return state.workLife ? splitByMode(memos, mode) : { mine: memos ?? [], other: 0 };
}

function otherFolderButton(n) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'link-btn other-mode';
  b.textContent = otherFolderLink(n);
  b.title = '모든 메모에서 보기 (검색어는 그대로)';
  b.addEventListener('click', () => setFolder(''));
  return b;
}

function otherModeLink(n) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'link-btn other-mode';
  b.textContent = `${MODE_LABEL[otherMode(state.mode)]}에서 ${n}개 더`;
  b.title = `${MODE_LABEL[otherMode(state.mode)]}로 바꿔 보기`;
  b.addEventListener('click', () => setMode(otherMode(state.mode)));
  return b;
}

// ---------- Work / Life 바꾸기 (제목 줄 왼쪽) ----------
let tutModeStep = null; // 튜토리얼: Work 로 바꾼 단계 (그 단계에서 Life 로 돌아오면 다음으로)
// 해 · 달 스위치 (화면 전환 속에서 바꿀 때는 전환이 끝난 뒤에 — dom.js setModeSwitch)
const syncSwitch = () => setModeSwitch($('mode-switch'), state.mode);
/** @param {{ later?: boolean }} [o] later: 스위치는 부른 쪽이 나중에 (syncSwitch) */
function showMode({ later = false } = {}) {
  if (!later) syncSwitch();
  const root = document.documentElement;
  root.dataset.mode = state.mode;
  $('mode-switch').hidden = !state.workLife;
  for (const b of document.querySelectorAll('#mode-switch [data-mode]')) {
    b.setAttribute('aria-checked', String(b.dataset.mode === state.mode));
    b.tabIndex = b.dataset.mode === state.mode ? 0 : -1;
  }
}

// 정리 도우미: Life 메모 중 일 이야기 같은 것을 골라 Work 로
async function openHelper() {
  const n = await openModeHelper({
    memos: state.memos,
    move: async (ids) => {
      let moved = 0;
      for (const id of ids) if (await api.memo.set(id, { mode: 'work' })) moved += 1;
      return moved;
    },
  });
  if (n) flashStatus(`메모 ${n}개를 Work로 옮겼어요`);
}

async function setMode(mode) {
  mode = validMode(mode);
  if (mode === state.mode) return;
  state.mode = mode;
  // 튜토리얼 "Work 로 바꿔 보고 다시 Life 로": 이 단계에서 Work 에 다녀오면 해 낸 것
  if (mode === 'work') tutModeStep = coach.step?.id ?? null;
  else if (tutModeStep && tutModeStep === coach.step?.id) tutEvent('mode-switched');
  withViewTransition(() => {
    showMode({ later: true });
    state.filter.tags = []; // 다른 모드에는 없는 태그일 수 있다
    render();
    remindersTab.modeChanged();
  }).then(syncSwitch);
  if (mode === 'work' && state.workLife) hintOnce('mode-work', 'Work에서는 일할 때 쓰는 메모와 일정만 보여요. 새 메모도 Work로 들어가요. 카드 메뉴의 "Work로 옮기기"나 설정의 정리 도우미로 옮길 수 있어요', { anchor: $('mode-switch') });
  const saved = await api.mode?.set(mode);
  if (saved && saved !== state.mode) {
    state.mode = saved;
    showMode();
    render();
  }
}

const MAX_TAG_CHIPS = 30;

// 보기 판의 태그 칩: 지금 모드에서 쓰는 태그를 많이 쓴 순으로 (골라 둔 태그는 없어졌어도 앞에 남겨 풀 수 있게)
function renderTagChips() {
  const tags = collectTags(modeMemos());
  for (const t of state.filter.tags) if (!tags.some((x) => sameTag(x.name, t))) tags.unshift({ name: t, count: 0 });
  const picked = (name) => state.filter.tags.some((t) => sameTag(t, name));
  $('tag-filter-group').hidden = !tags.length;
  el.tagFilter.replaceChildren(...tags.slice(0, MAX_TAG_CHIPS).map((t) => {
    const count = document.createElement('small');
    count.textContent = String(t.count);
    return chip('tag-chip', [`#${t.name}`, count], picked(t.name), { tag: t.name });
  }));
}

function renderFilters() {
  renderTagChips();
  el.colorFilter.replaceChildren(...COLORS.map((c) => {
    const b = chip('color-dot', '', state.filter.colors.includes(c), { filterColor: c, color: c });
    b.title = COLOR_NAMES[c] ?? c;
    b.setAttribute('aria-label', `${COLOR_NAMES[c] ?? c} 메모`);
    return b;
  }));
  el.kindFilter.replaceChildren(...KIND_FILTERS.map((k) => chip('filter-chip', k.label, state.filter.kinds.includes(k.id), { kind: k.id })));
  const n = filterCount();
  el.filterCount.textContent = n ? String(n) : '';
  el.filterBtn.classList.toggle('active', n > 0 || sort !== DEFAULT_SORT); // 기본 보기가 아니면 단추에 표시
  el.filterSummary.hidden = n === 0;
  const parts = [
    ...state.filter.tags.map((t) => `#${t}`),
    ...state.filter.colors.map((c) => COLOR_NAMES[c] ?? c),
    ...state.filter.kinds.map((id) => KIND_FILTERS.find((k) => k.id === id)?.label ?? id),
  ];
  el.filterSummaryText.textContent = `필터 ${n}개: ${parts.join(', ')}`;
}

el.tagFilter.addEventListener('click', (e) => {
  const b = e.target.closest('[data-tag]');
  if (!b) return;
  toggleTagFilter(b.dataset.tag);
  tutEvent('tag-filtered');
});
el.colorFilter.addEventListener('click', (e) => {
  const b = e.target.closest('[data-filter-color]');
  if (!b) return;
  toggleIn(state.filter.colors, b.dataset.filterColor);
  render();
});
el.kindFilter.addEventListener('click', (e) => {
  const b = e.target.closest('[data-kind]');
  if (!b) return;
  toggleIn(state.filter.kinds, b.dataset.kind);
  render();
});
// 보기 판: 카드 위에 떠서 목록을 밀지 않는다 — 밖을 누르거나 Esc 로 닫힌다
async function setFilterPanel(open) {
  const p = el.filterPanel;
  if (open === !p.hidden) return false;
  el.filterBtn.setAttribute('aria-expanded', String(open));
  if (open) p.hidden = false;
  if (!reduceMotion()) {
    const frames = [{ opacity: 0, transform: 'translateY(-4px)' }, { opacity: 1, transform: 'none' }];
    await p.animate(open ? frames : frames.slice().reverse(), { duration: open ? 160 : 120, easing: EASE_OUT }).finished.catch(() => {});
  }
  if (!open) p.hidden = true;
  return true;
}
el.filterBtn.addEventListener('click', () => setFilterPanel(el.filterPanel.hidden));
document.addEventListener('pointerdown', (e) => {
  if (!el.filterPanel.hidden && !el.filterPanel.contains(e.target) && !el.filterBtn.contains(e.target) && !e.target.closest?.('.coach-bubble')) setFilterPanel(false);
}, true);
$('filter-clear').addEventListener('click', () => {
  state.filter = { tags: [], colors: [], kinds: [] };
  render();
});

// 빈 목록: 그림 + 다음에 할 일 단추 (휴대폰과 같음) — 검색·필터로 비었으면 풀기, 메모가 없으면 새 메모
function renderEmpty(narrowed, elsewhere = 0, outside = 0) {
  const art = document.createElement('span');
  art.className = 'empty-art';
  art.append(icon(narrowed ? 'search' : 'note')); // 이모지 대신 앱의 선 아이콘 (보관함 빈 화면과 같은 모양)
  const text = document.createElement('span');
  const other = MODE_LABEL[otherMode(state.mode)];
  const folderEmpty = narrowed && !elsewhere && outside > 0 ? otherFolderEmpty(folderLabel(state.folder), state.query, outside) : null;
  text.textContent = narrowed && elsewhere
    ? `${MODE_LABEL[state.mode]}에는 '${state.query}' 메모가 없어요.\n${other}에서 ${elsewhere}개를 찾았어요.`
    : folderEmpty ? folderEmpty.text
    : narrowed
    ? state.query ? `'${state.query}' 검색 결과가 없어요.` : UI.noMatch
    : state.folder === UNFILED ? `${UNFILED_LABEL} 메모가 없어요.\n모든 메모가 폴더에 들어 있어요. 여기서 쓰는 새 메모는 폴더 없이 만들어져요.`
    : state.folder ? `${folderLabel(state.folder)} 폴더가 비어 있어요.\n여기서 쓰는 새 메모는 이 폴더에 들어가요. 다른 메모를 끌어 왼쪽 폴더에 놓아도 돼요.`
    : state.mode === 'work' ? '아직 Work 메모가 없어요.\n일할 때 쓸 메모를 적거나, 카드 메뉴의 "Work로 옮기기"로 옮겨 보세요.'
      : '아직 메모가 없어요.\n떠오른 생각을 바로 적어 보세요.';
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'btn primary';
  b.textContent = narrowed && elsewhere ? `${other}에서 보기` : folderEmpty ? folderEmpty.button : narrowed ? UI.clearFilters : '새 메모 (Ctrl+N)';
  b.addEventListener('click', () => {
    if (narrowed && elsewhere) return setMode(otherMode(state.mode));
    if (folderEmpty) return setFolder('');
    if (!narrowed) return newMemo();
    state.filter = { tags: [], colors: [], kinds: [] };
    el.search.value = '';
    runSearch();
  });
  const actions = document.createElement('span');
  actions.className = 'empty-actions';
  actions.append(b);
  if (!narrowed && state.workLife && state.mode === 'work') {
    const help = document.createElement('button');
    help.type = 'button';
    help.className = 'btn';
    help.textContent = UI.findWithHelper;
    help.addEventListener('click', () => openHelper());
    actions.append(help);
  }
  el.empty.replaceChildren(art, text, actions);
  // 찾는 메모가 없으면 휴지통도 본다 — 제목 · 미리 보기에 걸리면 "휴지통에서 N개 찾기" (지운 줄 모르고 찾는 일이 많아서, 휴대폰과 같음)
  const q = narrowed && !elsewhere && !folderEmpty ? parseQuery(state.query).text.trim() : '';
  if (q) api.trash.list().then((items) => {
    const match = textMatcher(q);
    const n = items.filter((t) => match(t.title, t.preview)).length;
    if (!n || !actions.isConnected || parseQuery(state.query).text.trim() !== q) return;
    const t = document.createElement('button');
    t.type = 'button';
    t.className = 'btn';
    t.textContent = `휴지통에서 ${n}개 찾기`;
    t.addEventListener('click', () => openTrash(q));
    actions.append(t);
  }, () => {});
}

// 바뀌지 않은 메모의 카드는 다시 만들지 않고 그대로 옮겨 쌓는다 (휴대폰과 같음)
//   — 검색 · 필터 · 저장 때마다 모든 카드를 새로 만들고 높이를 다시 재서, 메모가 많으면 그때마다 화면이 멈칫했다
const cardCache = new Map(); // 메모 id → { key, li }
const cardKey = (memo) => `${JSON.stringify(memo)}|${friendlyTime(memo.updated)}|${state.workLife ? 1 : 0}|${!state.folder ? 1 : 0}|${previewCap}`;
function cardFor(memo) {
  const key = cardKey(memo);
  const hit = cardCache.get(memo.id);
  if (hit?.key === key) {
    // 그릴 때마다 달라지는 것만 다시: 고르는 중 표시 · 방금 놓은 카드 표시
    const card = hit.li.querySelector('.card');
    card.classList.toggle('dropped', memo.id === state.droppedId && Date.now() < state.droppedUntil);
    card.classList.remove('drag-source');
    card.style.visibility = ''; // 지우며 숨긴 카드를 되돌렸을 때
    markPick(card);
    return hit.li;
  }
  const li = renderCard(memo);
  cardCache.set(memo.id, { key, li });
  return li;
}

function renderCard(memo) {
  const li = document.createElement('div');
  li.className = 'item';
  li.setAttribute('role', 'listitem');
  const card = document.createElement('button');
  const justDropped = memo.id === state.droppedId && Date.now() < state.droppedUntil;
  card.className = `card${memo.open ? ' open' : ''}${justDropped ? ' dropped' : ''}`;
  card.dataset.id = memo.id;
  if (state.picking) markPick(card);
  card.dataset.color = memo.color; // 카드 바탕·글씨 = 실제 메모 창의 색
  if (memo.open) card.title = '메모 창이 열려 있어요';

  // 제목 줄: 제목(두 줄까지) — 휴대폰과 같은 모양 (상단 고정은 압정 대신 목록의 묶음 · 선으로)
  const head = document.createElement('div');
  head.className = 'card-head';
  const title = document.createElement('div');
  title.className = 'card-title';
  title.textContent = memo.title;
  head.append(title);
  card.append(head);

  if (memo.preview) {
    const preview = document.createElement('div');
    preview.className = 'card-preview';
    // 태그는 카드 아래 줄에 따로 보이므로 미리 보기 글에서는 뺀다 (휴대폰과 같음)
    const tagSet = new Set((memo.tags ?? []).map((t) => t.toLocaleLowerCase('ko')));
    const clean = (s) => shortUrls(s).replace(/(^|\s)#([^\s#]+)/g, (m, sp, t) => (tagSet.has(t.toLocaleLowerCase('ko')) ? sp : m)).replace(/\s{2,}/g, ' ').trim();
    const lines = cardPreviewLines(memo, clean); // 할 일이 든 메모는 줄로 (☐ · ☑ — 휴대폰과 같음)
    preview.textContent = lines ?? clean(memo.preview.slice(0, previewCap));
    if (preview.textContent) card.append(preview);
  }
  if (memo.thumb) {
    const img = document.createElement('img');
    img.className = 'card-thumb';
    img.src = `${vaultUrl(memo.thumb)}?thumb=480`; // 줄인 그림 (원본 사진을 카드마다 통째로 풀지 않게 — PC Rust 판, 다른 판은 원본)
    img.alt = '';
    img.loading = 'lazy';
    img.decoding = 'async'; // 큰 사진을 푸는 동안 스크롤이 멈추지 않게
    img.draggable = false;
    retryBrokenImage(img, (b) => (img.hidden = b)); // 다른 기기에서 그림이 늦게 오면 잠시 숨겼다가 오면 보인다 (메모 창과 같이 — media.js)
    card.append(img);
  } else if (memo.video) card.append(videoThumb(memo.video)); // 사진이 없고 동영상이 있으면 첫 장면 + ▶

  // 체크리스트를 모두 끝낸 메모: CLEAR 도장 (v0.17.13)
  if (isAllClear(memo.tasks)) {
    const clear = document.createElement('span');
    clear.className = 'card-clear';
    clear.textContent = 'CLEAR';
    clear.setAttribute('aria-label', `체크리스트 ${memo.tasks.total}개를 모두 끝냈어요`);
    card.classList.add('all-clear');
    card.append(clear);
  }

  // 아랫줄: 왼쪽 태그(누르면 그 태그로 거르기), 오른쪽 표시 · 마지막 고친 때 (휴대폰과 같음)
  const foot = document.createElement('div');
  foot.className = 'card-foot';
  const tags = document.createElement('div');
  tags.className = 'card-tags';
  if (state.workLife) tags.append(fillModeTag(document.createElement('span'), memo, true));
  // 폴더 이름: 전체 보기에서만 (폴더 안에서는 다 같으니 빼서 조용하게) — 누르면 그 폴더로
  if (memo.folder && !state.folder) {
    const f = document.createElement('span');
    f.className = 'card-folder';
    f.dataset.cardFolder = memo.folder;
    f.title = `${memo.folder} 폴더 보기`;
    f.append(icon('folder'), Object.assign(document.createElement('span'), { textContent: memo.folder })); // 이름은 따로 — 길면 … 로 (태그 자리를 남기게)
    tags.append(f);
  }
  // 첫 줄이 태그뿐인 메모: 제목에 이미 보이는 태그는 아래 줄에서 뺀다 (#내일할일 이 두 번 보이던 것)
  const inTitle = titleTagsOnly(memo.title) ? new Set(String(memo.title).match(/#[^\s#]+/g).map((t) => t.slice(1).toLocaleLowerCase('ko'))) : null;
  for (const name of memo.tags ?? []) {
    if (inTitle?.has(name.toLocaleLowerCase('ko'))) continue;
    const t = document.createElement('span');
    t.className = 'card-tag';
    t.dataset.cardTag = name;
    t.title = `#${name} 태그만 보기`;
    t.textContent = `#${name}`;
    tags.append(t);
  }
  const meta = document.createElement('div');
  meta.className = 'card-meta';
  if (memo.locked) { // 잠근 메모: 미리 보기가 없어 빈 카드처럼 보이던 것
    const lk = badge('lock', '', 'locked');
    lk.title = '잠근 메모예요';
    meta.append(lk);
  }
  if (memo.reminderCount) meta.append(badge('bell', memo.reminderCount));
  if (memo.hasAudio) meta.append(badge('audio', ''));
  if (memo.hasVideo) meta.append(badge('video', ''));
  if (memo.hasFile) meta.append(badge('clip', ''));
  if (memo.stack) meta.append(badge('tabs', memo.stack, 'stack'));
  // 테이프로 바탕화면에 붙여 둔 메모 (창이 떠 있을 때)
  if (memo.taped) {
    const wg = badge('tape', '', 'taped');
    wg.title = '바탕화면에 붙어 있어요';
    meta.append(wg);
  }
  // 메모 단축키: Ctrl+Alt+숫자 로 어디서든 불러오는 메모 (메모 창 › 단축키로 불러오기)
  if (memo.hotkey) {
    const hk = badge('zap', memo.hotkey, 'hotkey');
    hk.title = `단축키 ${hotkeyLabel(memo.hotkey)}`;
    meta.append(hk);
  }
  const time = document.createElement('span');
  time.className = 'card-time';
  time.textContent = friendlyTime(memo.updated);
  time.title = `마지막으로 고친 때 ${new Date(memo.updated).toLocaleString('ko-KR')}`;
  meta.append(time);
  foot.append(tags, meta);
  card.append(foot);

  const del = document.createElement('button');
  del.className = 'icon-btn danger card-delete';
  // 이름은 오른쪽 클릭 메뉴 · 휴대폰과 같게 — 지우는 게 아니라 휴지통으로 (되돌릴 수 있다). 키는 Delete
  del.title = UI.toTrash;
  del.setAttribute('aria-label', `${memo.title} 휴지통으로 옮기기`);
  del.dataset.delete = memo.id;
  del.append(icon('trash'));

  // 마우스를 올리면(카드에 키보드 포커스가 있어도) 카드 오른쪽 아래에 뜨는 버튼 묶음 (데스크탑만 — 휴대폰은 길게 눌러 메뉴)
  const actions = document.createElement('div');
  actions.className = 'card-actions';
  // PDF 로 저장
  const pdf = document.createElement('button');
  pdf.className = 'icon-btn card-pdf';
  pdf.title = UI.saveAsPdf;
  pdf.setAttribute('aria-label', `${memo.title} PDF로 저장`);
  pdf.dataset.pdf = memo.id;
  pdf.append(icon('pdf'));
  actions.append(pdf, del);
  // 키보드는 카드 하나에 Tab 한 번 — 단추 둘은 Delete 키 · 메뉴 키(오른쪽 클릭 메뉴)로 (카드마다 Tab 4번이던 것)
  for (const b of actions.children) b.tabIndex = -1;

  li.append(card, actions);
  return li;
}

function badge(name, text, extra = '') {
  const span = document.createElement('span');
  span.className = `card-badge ${extra}`;
  span.append(icon(name));
  if (text !== '') span.append(String(text));
  return span;
}

let refreshSeq = 0; // 바뀜이 잇따르면 늦게 끝난 앞 읽기가 새 목록을 덮지 않게 (지운 메모가 잠깐 되살아 보였다)
async function refresh() {
  const seq = ++refreshSeq;
  const memos = await api.memos.list();
  if (seq !== refreshSeq) return;
  state.memos = memos;
  loadFolders();
  await runSearch();
}

// 검색창은 지금 보고 있는 탭을 검색한다
let searchSeq = 0; // 늦게 온 앞 검색어의 결과가 마지막 검색어 결과를 덮어쓰지 않게
async function runSearch() {
  if (activeTab === 'reminders') return remindersTab.setQuery(el.search.value);
  if (activeTab === 'history') return historyTab.setQuery(el.search.value);
  state.query = el.search.value.trim();
  // 검색어의 #태그 는 태그 필터로, 나머지는 글자 검색으로
  const { text, tags } = parseQuery(state.query);
  state.queryTags = tags;
  const seq = ++searchSeq;
  const results = text ? await busyWhile(el.cards, api.memos.search(text)) : null;
  if (seq !== searchSeq) return;
  state.results = results;
  render();
  aiAsk?.update(text);
}

// ---------- 동작 ----------

function confirmDialog(message, okLabel = '삭제') {
  el.confirmMessage.textContent = message;
  $('confirm-ok').textContent = okLabel;
  el.confirm.returnValue = '';
  el.confirm.showModal();
  // 처음 포커스는 취소에 (Enter · Space 한 번에 영구 삭제 · 휴지통 비우기가 되지 않게)
  el.confirm.querySelector('button[value="cancel"]')?.focus();
  return new Promise((resolve) => {
    el.confirm.addEventListener('close', () => resolve(el.confirm.returnValue === 'ok'), { once: true });
  });
}

async function deleteMemo(id) {
  const memo = findMemo(id);
  if (!memo) return;
  // 비밀 메모는 휴지통(잠기지 않는 곳)에 두지 않고 바로 지운다 — 되돌릴 수 없으니 먼저 묻는다
  if (memo.secret && !(await confirmDialog('비밀 메모를 삭제할까요?\n비밀 메모는 휴지통에 두지 않아 되돌릴 수 없어요.', '삭제'))) return;
  // 묻지 않고 바로 휴지통으로 — 카드의 떠 있는 복사본이 제자리에서 흐려지는 동안 목록은 곧바로 다시 그려져
  //   남은 카드가 빈자리로 미끄러진다, 아래에 "되돌리기"
  const card = el.cards.querySelector(`.card[data-id="${CSS.escape(id)}"]`);
  if (card && !reduceMotion()) {
    const r = card.getBoundingClientRect();
    const ghost = card.cloneNode(true);
    ghost.classList.add('card-ghost');
    ghost.removeAttribute('data-id');
    Object.assign(ghost.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
    document.body.append(ghost);
    card.style.visibility = 'hidden';
    ghost.addEventListener('animationend', () => ghost.remove(), { once: true });
    setTimeout(() => ghost.remove(), 600);
  }
  try {
    await api.memo.remove(id);
  } catch (err) {
    if (card) card.style.visibility = ''; // 지우지 못했으면 카드를 다시 보인다 (예전: 빈자리로 남았다)
    flashStatus(err?.message || '메모를 삭제하지 못했어요');
  }
}

// ---------- 파일을 끌어다 놓으면 메모로 (.md · .txt · 그림 · 그 밖의 파일) ----------
// 파일 하나에 메모 하나. 하나만 놓으면 그 메모 창을 바로 연다. 폴더는 넣지 않는다.
const MAX_DROP_FILES = 30;
const MAX_TEXT_BYTES = 5 * 1024 * 1024;
const dropShade = document.createElement('div');
dropShade.className = 'file-drop';
dropShade.hidden = true;
dropShade.innerHTML = '<div class="file-drop-box"><b>놓으면 메모로 만들어요</b><span>.md, .txt는 글 그대로, 이미지와 파일은 메모 안에</span></div>';
document.body.append(dropShade);
const hasFiles = (e) => [...(e.dataTransfer?.types ?? [])].includes('Files');
let dragDepth = 0;
window.addEventListener('dragenter', (e) => {
  if (!hasFiles(e) || el.main.hidden) return;
  e.preventDefault();
  dragDepth++;
  dropShade.hidden = false;
});
window.addEventListener('dragover', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault(); // 놓을 수 있게 (안 하면 Electron 이 파일을 창에 열어 버린다)
  e.dataTransfer.dropEffect = el.main.hidden ? 'none' : 'copy';
});
window.addEventListener('dragleave', (e) => {
  if (!hasFiles(e)) return;
  dragDepth = Math.max(0, dragDepth - 1);
  if (!dragDepth) dropShade.hidden = true;
});
window.addEventListener('drop', async (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dragDepth = 0;
  dropShade.hidden = true;
  if (el.main.hidden) return;
  // 폴더는 빼고 (폴더는 webkitGetAsEntry 로만 알 수 있다)
  const entries = [...e.dataTransfer.items].map((it) => it.webkitGetAsEntry?.());
  const all = [...e.dataTransfer.files].filter((_f, i) => !entries[i]?.isDirectory);
  const files = all.slice(0, MAX_DROP_FILES);
  const over = all.length - files.length; // 한 번에 넣는 수를 넘은 파일 (예전: 말없이 빠졌다)
  if (isOwnDragOut(e.dataTransfer)) return; // 메모에서 끌어낸 것을 목록에 도로 놓음 = 취소 (새 메모를 만들지 않는다)
  if (!files.length) return entries.some((x) => x?.isDirectory) && flashStatus(UI.folderDrop);
  const made = [];
  let failed = 0;
  for (const file of files) {
    try {
      let body;
      if (isTextDocument(file.name, file.type)) {
        if (file.size > MAX_TEXT_BYTES) throw new Error('글 파일이 너무 커요. 더 작게 나눠서 다시 해 주세요');
        body = memoBodyFromFile({ name: file.name, kind: 'text', text: await file.text() });
      } else {
        const rel = await api.attachments.save(new Uint8Array(await file.arrayBuffer()), fileExtension(file));
        // 문서(PDF · 한글 · Word …)는 제목만 두고 메모 창이 칩 + PDF 첫 쪽 썸네일로 넣는다 (그래서 창이 열린다)
        if (isDocumentFile(file)) {
          made.push(await api.memo.import(memoBodyFromFile({ name: file.name, kind: 'text' }), { items: [{ src: rel, name: file.name }] }));
          continue;
        }
        body = memoBodyFromFile({ name: file.name, kind: mediaKind(file) === 'image' ? 'image' : 'file', rel });
      }
      made.push(await api.memo.import(body, { open: files.length === 1 }));
    } catch (err) {
      console.error(err);
      failed++;
    }
  }
  if (activeTab !== 'memos') showTab('memos');
  flashStatus(made.length
    ? `파일 ${made.length}개로 메모를 만들었어요${failed ? ` (${failed}개는 못 만들었어요)` : ''}${over ? `. 한 번에 ${MAX_DROP_FILES}개까지라 ${over}개는 넣지 않았어요` : ''}`
    : '이 파일로는 메모를 만들지 못했어요');
});

// 잠깐 보이는 안내 한 줄 (되돌리기 막대와 같은 자리·모양)
let flashTimer = 0;
function flashStatus(message) {
  let bar = $('flash-bar');
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'flash-bar';
    bar.className = 'undo-bar flash-bar';
    bar.setAttribute('role', 'status');
    document.body.append(bar);
  }
  bar.textContent = message;
  bar.hidden = false;
  clearTimeout(flashTimer);
  flashTimer = setTimeout(() => (bar.hidden = true), 3500);
}

// 지운 뒤 잠깐 "되돌리기" (메모 창에서 지워도 여기에)
let undoTimer = 0;
function showUndo({ name, title }) {
  showUndoBar(trashedText(title), () => api.trash.restore(name));
}

/** 아래 "…했어요 · 되돌리기" 막대 (지우기 · 폴더로 옮기기) — run: 되돌리기 */
function showUndoBar(message, run, { label = '되돌리기', ms = 6000 } = {}) {
  let bar = $('undo-bar');
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'undo-bar';
    bar.className = 'undo-bar';
    bar.setAttribute('role', 'status');
    // 읽는 동안(마우스를 올리거나 되돌리기에 포커스) 사라지지 않게
    const hold = () => clearTimeout(undoTimer);
    const resume = () => {
      if (bar.hidden || bar.matches(':hover') || bar.contains(document.activeElement)) return;
      clearTimeout(undoTimer);
      undoTimer = setTimeout(() => (bar.hidden = true), 6000);
    };
    bar.addEventListener('pointerenter', hold);
    bar.addEventListener('focusin', hold);
    bar.addEventListener('pointerleave', resume);
    bar.addEventListener('focusout', () => setTimeout(resume, 0));
    // 옆으로 끌어 밀면 바로 닫힌다 (터치 화면 PC 도)
    swipeDismiss(bar, () => {
      clearTimeout(undoTimer);
      bar.hidden = true;
    });
    document.body.append(bar);
  }
  const text = document.createElement('span');
  text.textContent = message;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.textContent = label;
  btn.addEventListener('click', async () => {
    bar.hidden = true;
    await run();
  });
  bar.replaceChildren(text, btn);
  bar.hidden = false;
  clearTimeout(undoTimer);
  undoTimer = setTimeout(() => (bar.hidden = true), ms);
}
api.on('memo:trashed', showUndo);

// ---------- 이어 쓰기: 다른 기기에서 방금 고친 메모 → 위쪽에 "열기" 막대 (2분 뒤, 또는 열면 사라짐) ----------
let handoffTimer = null;
function showHandoff(h) {
  if (!h) return;
  let bar = $('handoff-bar');
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'handoff-bar';
    bar.className = 'undo-bar handoff-bar';
    bar.setAttribute('role', 'status');
    bar.addEventListener('pointerenter', () => clearTimeout(handoffTimer));
    bar.addEventListener('pointerleave', () => {
      clearTimeout(handoffTimer);
      handoffTimer = setTimeout(() => (bar.hidden = true), 20_000);
    });
    // × 말고도 옆으로 끌어 밀면 닫힌다 (터치 화면 PC 도) · Esc 는 아래 keydown
    swipeDismiss(bar, () => {
      clearTimeout(handoffTimer);
      bar.hidden = true;
    });
    document.body.append(bar);
  }
  // 두 줄: 작게 "휴대폰에서 방금 고친 메모" · 굵게 제목 (좁은 목록 창에서도 제목이 보이게)
  const text = document.createElement('span');
  text.className = 'handoff-text';
  const from = document.createElement('small');
  from.textContent = handoffText(h.from, '').replace(/:\s*$/, '');
  const title = document.createElement('b');
  title.textContent = h.title;
  text.append(from, title);
  text.title = handoffText(h.from, h.title);
  const open = document.createElement('button');
  open.type = 'button';
  open.textContent = '열기';
  bar.dataset.id = h.id;
  open.addEventListener('click', () => {
    bar.hidden = true;
    api.memo.open(h.id);
  });
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'handoff-close';
  close.setAttribute('aria-label', '안내 닫기');
  close.append(icon('close'));
  close.addEventListener('click', () => (bar.hidden = true));
  bar.replaceChildren(text, open, close);
  bar.hidden = false;
  clearTimeout(handoffTimer);
  handoffTimer = setTimeout(() => (bar.hidden = true), 120_000);
}
api.on('memo:handoff', showHandoff);
api.on('inbox:taken', (count) => flashStatus(`AI 비서가 보낸 새 메모 ${count}개를 가져왔어요`)); // PC 다리 (drive_bridge.rs)
api.on('sheet:applied', (count) => flashStatus(`AI 비서가 보낸 요청 ${count}개를 메모에 반영했어요`)); // AI 받은함 시트 (drive.rs)
api.memo.handoff().then(showHandoff).catch(() => {});

el.useSuggested.addEventListener('click', async () => applyInfo(await api.vault.use(state.info.suggestedPath)));
el.chooseFolder.addEventListener('click', async () => applyInfo(await api.vault.choose()));
// 쓰던 폴더를 찾지 못했을 때: 옮긴 폴더 고르기 · 다시 찾아보기 · (확인 뒤) 새 빈 폴더
$('lost-pick').addEventListener('click', async () => applyInfo(await api.vault.choose()));
$('lost-retry').addEventListener('click', async () => {
  const info = await api.vault.retry();
  applyInfo(info);
  if (info.stillMissing) $('lost-note').textContent = '아직 찾지 못했어요. 폴더를 옮겼다면 옮긴 폴더 고르기로 알려 주세요.';
});
$('lost-fresh').addEventListener('click', async () => {
  const ok = await confirmDialog(`${state.info.suggestedPath}에서 새로 시작할까요?\n찾지 못한 폴더의 메모는 그대로 있어요. 나중에 설정 › 메모 폴더에서 다시 고를 수 있어요.`, '새로 시작');
  if (ok) applyInfo(await api.vault.use(state.info.suggestedPath));
});

// ---------- 새 메모: + 를 누르면 위로 위성 버튼 (음성 메모 · 손 메모 · 글 메모) — 휴대폰과 같음 ----------
function setFabMenu(open, { keyboard = false } = {}) {
  if (open === !el.fabMenu.hidden) return false;
  el.fab.setAttribute('aria-expanded', String(open));
  el.fab.classList.toggle('open', open);
  el.fabScrim.hidden = !open;
  if (open) {
    el.fabMenu.hidden = false;
    el.fabMenu.classList.remove('closing');
    if (keyboard) el.fabMenu.querySelector('[data-new="text"]')?.focus({ preventScroll: true }); // 키보드로 열면 글 메모에 초점
  } else {
    el.fabMenu.classList.add('closing');
    setTimeout(() => {
      if (el.fab.getAttribute('aria-expanded') === 'false') el.fabMenu.hidden = true;
      el.fabMenu.classList.remove('closing');
    }, 160);
  }
  return true;
}
el.fab.addEventListener('click', (e) => setFabMenu(el.fabMenu.hidden, { keyboard: e.detail === 0 }));
el.fabScrim.addEventListener('click', () => setFabMenu(false));
el.fabMenu.addEventListener('click', (e) => {
  const b = e.target.closest('[data-new]');
  if (!b) return;
  setFabMenu(false);
  newMemo(b.dataset.new === 'voice' ? { record: true } : b.dataset.new === 'ink' ? { ink: true } : {});
});
el.settingsBtn.addEventListener('click', async () => {
  await busyWhile(el.settingsBtn, Promise.all([loadSettings(), drivePanel?.refresh()])); // 동기화 상태부터 — "폴더 바꾸기" 가 잠깐 보였다 사라지지 않게
  paintPhoneQr().catch((err) => console.warn('[휴대폰 앱 QR]', err));
  openPanelDialog(el.settings);
});

// ---------- 설정: 자동 실행 · 알림 보관 ----------

async function loadSettings() {
  const s = await api.settings.get();
  const auto = $('auto-start');
  auto.checked = s.autoStart.enabled;
  auto.disabled = !s.autoStart.available;
  $('auto-start-note').textContent = s.autoStart.available ? '알림 영역에서 조용히 시작해요' : '설치한 메모킹에서 쓸 수 있어요';
  $('history-enabled').checked = s.historyEnabled;
  showBlockedCount();
  $('magic-polish').checked = s.magicPolish !== false;
  showQuickMemo(s.quickMemo);
  $('trash-days').value = String(s.trashDays);
  renderWorkSettings($('work-settings'), {
    enabled: s.workLife === true,
    setEnabled: (on) => api.mode?.setWorkLife(on), // 목록은 mode:changed 로 따라간다
    hours: s.workHours,
    save: (h) => api.mode?.setHours(h),
    openHelper: () => openHelper(),
    quietNote: '업무 시간 밖 Work 알림은 보관함에만 모아요 (상단 고정은 울림)',
  });
  if (api.stt) renderStt(await api.stt.status());
  if (api.ai) renderAi(await api.ai.status());
  $('trash-count').textContent = s.trashCount ? `· ${s.trashCount}개` : '';
}
function showQuickMemo(q) {
  $('quick-memo').checked = q.enabled && q.registered;
  $('quick-memo-note').textContent = q.enabled && !q.registered
    ? '다른 앱이 이 단축키를 먼저 쓰고 있어서 작동하지 않아요. 단축키 설정에서 다른 키로 바꿔 주세요'
    : '어디서든 고른 내용을 바로 메모로 만들어요. 두 번 누르면 화면 영역 캡처';
}

// 다른 기기에 설치: 휴대폰 앱(QR 코드 · 링크 복사 · 브라우저로) · Windows PC 버전(링크 복사 · 브라우저로) — 늘 최신 설치 파일 주소
let phoneQrDone = false;
async function paintPhoneQr() {
  if (phoneQrDone) return;
  phoneQrDone = true;
  const { default: qrcode } = await import('../vendor/qrcode.js');
  const qr = qrcode(0, 'M');
  qr.addData(ANDROID_APK);
  qr.make();
  $('phone-qr').innerHTML = qr.createSvgTag({ cellSize: 3, margin: 2, scalable: true });
}
$('phone-copy').addEventListener('click', async () => {
  await api.copyText(ANDROID_APK);
  $('phone-note').textContent = '설치 링크를 복사했어요. 메신저나 메일로 휴대폰에 보내 열어 주세요';
});
$('phone-open').dataset.url = ANDROID_APK;
$('phone-open').addEventListener('click', () => api.links.open(ANDROID_APK));
$('pc-open').dataset.url = WINDOWS_SETUP;
$('pc-open').addEventListener('click', () => api.links.open(WINDOWS_SETUP));
$('pc-copy').addEventListener('click', async () => {
  await api.copyText(WINDOWS_SETUP);
  $('pc-note').textContent = 'PC 설치 링크를 복사했어요. 메신저나 메일로 보내 주세요';
});
$('share-both').addEventListener('click', async () => {
  await api.copyText(installShareText());
  $('pc-note').textContent = 'PC와 휴대폰 설치 링크를 함께 복사했어요';
});

// ---------- AI 비서에 연결: 누른 AI 에 맞는 스킬을 설치 (core/ai-skill.js) ----------
const SKILL_DONE = {
  'claude-code': (at) => `Claude Code 에 설치했어요 (${at}). Claude Code 를 새로 열고 "메모킹에서 회의 메모 찾아 줘" 처럼 말해 보세요`,
  'gemini-cli': (at) => `Gemini CLI 에 설치했어요 (${at}). gemini 를 새로 켜면 /extensions 에 memoking 이 보여요`,
  'claude-app': () => '다운로드 폴더에 memoking-skill.zip 을 만들었어요. 열린 Claude 설정 › 기능 › 스킬에서 "스킬 업로드" 로 올리고, Google Drive 연결도 켜 주세요',
  'gemini-web': () => 'Gemini 를 열었어요. 입력칸에 붙여 넣고(Ctrl+V) 보내면 연결돼요. Gem 을 만들어 지침에 붙여 두면 매번 붙이지 않아도 돼요',
};
for (const b of document.querySelectorAll('[data-skill]')) {
  b.addEventListener('click', async () => {
    const target = b.dataset.skill;
    const note = $('skill-note');
    try {
      const [{ vaultPath }, drive] = await Promise.all([api.info(), api.drive.status().catch(() => ({}))]);
      const bundle = skillBundle(target, { vaultPath, driveFolder: drive.folderName });
      let at = '';
      if (bundle.prompt) {
        await api.copyText(bundle.prompt);
        api.links.open('https://gemini.google.com/app');
      } else {
        at = await api.skill.install(target, bundle.files ?? [], bundle.zip ?? null);
        if (target === 'claude-app') api.links.open('https://claude.ai/settings/capabilities');
      }
      // 웹의 AI 는 Drive 에 있는 메모만 본다
      const web = target === 'claude-app' || target === 'gemini-web';
      note.textContent = SKILL_DONE[target](at) + (web && !drive.active ? '. 먼저 위의 Google Drive 동기화를 켜야 웹의 AI 가 메모를 볼 수 있어요' : '');
    } catch (err) {
      note.textContent = err?.message || '연결하지 못했어요';
    }
  });
}

// ---------- 단축키: 모두 단축키 설정 창에서 (shortcuts-window.js) ----------
$('keymap-open').addEventListener('click', () => api.keymap.openWindow());
// 단축키 창에서 바꿨거나, 다른 앱이 놓아 주어 1분마다 다시 잡기에 성공했을 때: 매직 카피 칸의 안내도 새로
api.on('shortcuts:changed', async () => showQuickMemo((await api.settings.get()).quickMemo));
// ---------- 음성 녹음 · 받아쓰기 (desktop-rs/app/src/stt.rs) ----------
// 데이터는 처음 한 번 받는다 (받아쓰기 약 80MB, 말한 사람 나누기 약 30MB) — 이 PC 의 앱 데이터 폴더에, 메모 폴더에는 넣지 않음
function renderStt(st) {
  if (!st || !api.stt) return;
  const asr = st.asr;
  const pct = (p) => `${Math.round((p ?? 0) * 100)}%`;
  $('stt-enabled').checked = st.enabled;
  $('stt-note').textContent = asr.state === 'ready' ? '말하면 문장마다 글로 나타나고, 끝내면 소리와 함께 음성 카드로'
    : asr.state === 'downloading' ? `받아쓰기 데이터를 받는 중 ${pct(asr.progress)}`
      : asr.error ? `받지 못했어요: ${asr.error}` : `받아쓰기 데이터(${asr.size})가 필요해요. 한 번만 받으면 돼요`;
  const dl = $('stt-download');
  dl.hidden = asr.state === 'ready';
  dl.disabled = asr.state === 'downloading';
  dl.textContent = asr.state === 'downloading' ? `받는 중 ${pct(asr.progress)}` : `받아쓰기 데이터 받기 (${asr.size})`;
  $('stt-remove').hidden = asr.state !== 'ready';
  const spk = st.speaker;
  const sw = $('stt-speaker');
  sw.checked = st.speakerOn;
  sw.disabled = !st.enabled;
  $('stt-speaker-note').textContent = spk.state === 'downloading' ? `말한 사람 나누기 데이터를 받는 중 ${pct(spk.progress)}`
    : spk.error && st.speakerOn ? `받지 못했어요: ${spk.error}`
      : st.speakerOn && spk.state !== 'ready' ? `데이터(${spk.size})를 받으면 켜져요`
        : '녹음 뒤 "화자 1:" 처럼 이름표를 붙여요';
}
if (api.stt) {
  api.on('stt:status', renderStt);
  $('stt-enabled').addEventListener('change', async (e) => renderStt(await api.stt.setOptions({ enabled: e.target.checked })));
  $('stt-download').addEventListener('click', async () => {
    const st = await api.stt.download('asr');
    renderStt(st);
  });
  $('stt-remove').addEventListener('click', async () => {
    if (!(await confirmDialog('받아쓰기 데이터를 삭제할까요?\n다시 쓰려면 다시 받아야 해요.', '삭제'))) return;
    renderStt(await api.stt.remove('asr'));
  });
  $('stt-speaker').addEventListener('change', async (e) => {
    let st = await api.stt.setOptions({ speaker: e.target.checked });
    renderStt(st);
    if (e.target.checked && st.speaker.state === 'missing') renderStt(await api.stt.download('speaker'));
  });
} else {
  for (const x of ['stt-enabled', 'stt-download', 'stt-speaker']) $(x).closest('label, div').hidden = true;
}
// ---------- AI 도우미 (desktop-rs/app/src/ai.rs — 인터넷 없이 이 PC 안에서) ----------
// 모델 파일(.gguf)은 사용자가 넣는다 (USB 로 옮긴 파일도). 이 PC 의 앱 데이터 폴더에 복사되고, 메모 폴더에는 넣지 않음
const AI_HINT = {
  chat: '맞춤법, 태그, 일정, 매직 에이전트에 써요. 아래에서 카나나2를 받아 주세요 (인터넷이 없는 PC는 받아 둔 파일 넣기)',
};
// 모델 이름: 기본 모델은 이름으로 (파일 이름은 사용자 말이 아님), 직접 넣은 모델은 파일 이름
const modelName = (m) => (DEFAULT_MODEL.file.test(m.name ?? '') ? DEFAULT_MODEL.label : m.name || '모델');
function renderAi(st, failed = {}) {
  if (!st) return;
  for (const role of ['chat']) {
    const m = st[role];
    const have = m.state === 'ready' || m.state === 'running';
    $(`ai-${role}-note`).textContent = !st.engine ? 'AI를 쓸 준비가 덜 됐어요. 백신이 AI 파일을 막았을 수 있어요. 아래에서 설치 파일을 다시 받아 덮어 설치하면 메모는 그대로예요'
      : failed[role] || m.error || (m.state === 'copying' ? (m.progress != null ? `${DEFAULT_MODEL.label}를 받는 중이에요 ${Math.round(m.progress * 100)}%` : '모델 파일을 복사하는 중이에요. 몇 분 걸릴 수 있어요')
        : have ? `${modelName(m)} · ${(m.size / 2 ** 30).toFixed(1)}GB${m.state === 'running' ? ' · 켜져 있어요' : ''}` : AI_HINT[role]);
    $(`ai-${role}-import`).disabled = !st.engine || m.state === 'copying';
    $(`ai-${role}-import`).title = !st.engine ? 'AI를 쓸 준비가 되면 넣을 수 있어요' : m.state === 'copying' ? '받거나 복사하는 중이에요' : '';
    $(`ai-${role}-import`).textContent = have ? '다른 파일로 바꾸기' : '받아 둔 파일 넣기';
    $(`ai-${role}-remove`).hidden = !have;
  }
  $('ai-reinstall-row').hidden = Boolean(st.engine);
  const ready = st.engine && ['ready', 'running'].includes(st.chat.state);
  // 기본 모델: 글 모델이 없을 때 한 번 받기 (인터넷이 없는 곳은 위 모델 파일 넣기). 예전 기본(젬마)을 받은 PC 는 바꾸기로, 받는 중이면 멈추기
  const old = st.chat.state === 'ready' && /gemma/i.test(st.chat.name ?? '');
  const downloading = st.chat.state === 'copying' && st.chat.progress != null;
  $('ai-default-row').hidden = !st.engine || !(st.chat.state === 'missing' || old || downloading);
  $('ai-default').hidden = downloading;
  $('ai-default-stop').hidden = !downloading;
  $('ai-default').textContent = old ? `${DEFAULT_MODEL.label}로 바꾸기 (${DEFAULT_MODEL.approx}, 한국어에 맞춘 모델)` : `${DEFAULT_MODEL.label} 받기 (${DEFAULT_MODEL.approx})`;
  $('ai-try').hidden = !ready;
  $('ai-auto-group').hidden = !ready; // 글 모델이 있으면 "AI가 자동으로 하는 일" (MagicKey 다듬기)
}
if (api.ai) {
  api.on('ai:status', (st) => renderAi(st));
  for (const role of ['chat']) {
    $(`ai-${role}-import`).addEventListener('click', async () => {
      const st = await api.ai.importModel(role);
      renderAi(st, st?.error ? { [role]: st.error } : {});
    });
    $(`ai-${role}-remove`).addEventListener('click', async () => {
      if (!(await confirmDialog('이 모델 파일을 삭제할까요?\n다시 쓰려면 다시 넣어야 해요.', '삭제'))) return;
      renderAi(await api.ai.remove(role));
    });
  }
  $('ai-default').addEventListener('click', async () => {
    $('ai-default').hidden = true;
    try {
      const st = await api.ai.downloadDefault();
      renderAi(st, st?.error ? { chat: st.error } : {});
    } catch (err) {
      $('ai-default').hidden = false; // 실패해도 단추가 숨은 채로 남지 않게
      $('ai-try-out').textContent = err?.message || '모델을 받지 못했어요';
    }
  });
  $('ai-default-stop').addEventListener('click', () => api.ai.cancelDownload());
  $('ai-reinstall').addEventListener('click', () => api.links.open(WINDOWS_SETUP));
  $('ai-try').addEventListener('click', async () => {
    const btn = $('ai-try');
    btn.disabled = true;
    $('ai-try-out').textContent = '모델을 올리고 묻는 중이에요…';
    const r = await api.ai.try().catch((err) => ({ error: err?.message || '모델에 묻지 못했어요' })); // 실패해도 단추가 잠긴 채 · "묻는 중" 으로 남지 않게
    btn.disabled = false;
    $('ai-try-out').textContent = r?.error ? r.error : `답: ${r.text} (${r.seconds.toFixed(1)}초)`;
  });
} else {
  $('local-ai-sec').hidden = true;
}
$('quick-memo').addEventListener('change', async (e) => showQuickMemo(await api.settings.setQuickMemo(e.target.checked)));
$('auto-start').addEventListener('change', async (e) => {
  e.target.checked = await api.settings.setAutoStart(e.target.checked);
});
$('magic-polish').addEventListener('change', async (e) => {
  e.target.checked = await api.settings.setMagicPolish(e.target.checked);
});

$('history-enabled').addEventListener('change', async (e) => {
  e.target.checked = await api.history.setEnabled(e.target.checked);
  historyTab.refresh();
});

// ---------- 탭: 메모 · 알림 예약 · 알림 보관함 ----------

const TAB_PLACEHOLDER = { memos: '메모 검색 (Ctrl+F)', reminders: '일정 검색', history: UI.searchHistory };
let activeTab = 'memos';

const remindersTab = setupRemindersTab({
  api, container: $('reminder-groups'), countEl: $('count-reminders'),
  notify: (text, isErr) => (isErr ? window.alert(text) : flashStatus(text)),
  // 다른 캘린더 함께 보기 (읽기만): 구독은 메인이 받는다, 일정 속 주소는 브라우저로
  calendars: api.calendars && { ...api.calendars, openUrl: (url) => api.links.open(url) },
  // 회상 "한 장으로": 미리보기에서 공유(Drive · LocalSend · 메일) · 복사 · 저장 · 메모로 만들기
  // 지금 모드의 메모 일정만 (목록에 아직 없는 새 메모의 일정은 우선 보인다)
  visible: (item) => {
    const memo = state.memos.find((m) => m.id === item.memoId);
    return !state.workLife || !memo || memoMode(memo) === state.mode;
  },
  memories: {
    mode: () => (state.workLife ? state.mode : null), // 회상도 지금 모드의 메모로 (나눠 쓰지 않으면 모두)
    notify: (text) => flashStatus(text),
    collage: {
      render: (o) => renderCollage(o),
      actions: (base64, o) => [
        { id: 'share', label: '공유', icon: 'share', run: async (button) => {
          const targets = await api.attachments.shareTargets();
          const via = await chooseShare(button, targets);
          if (!via) return '';
          if (!targets.find((t) => t.id === via)?.ready) {
            el.settingsBtn.click();
            return UI.driveFirst;
          }
          if (via === 'drive') flashStatus(UI.driveUploading);
          const r = await api.attachments.share({ name: collageName(o), mime: 'image/png', base64, via });
          if (r?.error) throw new Error(r.error);
          if (r?.missing) return SHARE_DONE['localsend-missing'];
          if (via === 'drive') {
            showSharePop({ title: UI.linkCopied, sub: UI.pasteHint });
            return '';
          }
          return SHARE_DONE[via] ?? '보냈어요';
        } },
        { id: 'copy', label: '복사', icon: 'copy', run: async () => {
          await api.image.copy(base64);
          return UI.imageCopied;
        } },
        { id: 'save', label: '저장', icon: 'folder', run: async () => {
          const r = await api.image.save(null, base64, collageName(o));
          return r?.file ? `${r.name}로 저장했어요` : '';
        } },
        { id: 'memo', label: UI.makeMemo, icon: 'note', close: true, run: async () => {
          const rel = await api.attachments.save(base64Bytes(base64), 'png');
          await api.memo.import(collageMemoBody(o.title, rel), { open: true });
          return UI.madeNewMemo;
        } },
      ],
    },
  },
});
// 앱 하나를 더 모으지 않기: 이미 모은 것도 지울지 묻는다
async function blockHistoryApp(appId, appName) {
  if (!(await confirmDialog(`${appName} 알림을 더 이상 보관하지 않을까요?\n알림 보관함의 모을 앱에서 다시 켤 수 있어요.`, '보관 중지'))) return false;
  const apps = await api.history.apps();
  const count = apps.find((a) => a.appId === appId)?.count ?? 0;
  const remove = count > 0 && await confirmDialog(`보관된 ${appName} 알림 ${count}개도 삭제할까요?`, '삭제');
  await api.history.blockApp(appId, appName, remove);
  historyTab.refresh();
  return true;
}

// 알림 모을 앱 고르기
async function renderApps() {
  const apps = (await api.history.apps()).sort((a, b) => b.count - a.count || a.app.localeCompare(b.app, 'ko'));
  $('apps-empty').hidden = apps.length > 0;
  $('apps-list').replaceChildren(...apps.map((a) => {
    const li = document.createElement('li');
    const row = document.createElement('label'); // 줄 어디를 눌러도 스위치 (휴대폰과 같게)
    row.className = `app-row${a.blocked ? ' off' : ''}`;
    const letter = document.createElement('span');
    letter.className = 'avatar letter';
    letter.textContent = (a.app || '?').trim().charAt(0).toUpperCase();
    let h = 0;
    for (const ch of a.app) h = (h * 31 + ch.codePointAt(0)) % 360;
    letter.style.background = `hsl(${h} 55% 50%)`;
    const name = document.createElement('span');
    name.className = 'app-name';
    const b = document.createElement('b');
    b.textContent = a.app;
    const small = document.createElement('small');
    small.textContent = a.blocked ? UI.noHistory : `알림 ${a.count}개 보관 중`;
    name.append(b, small);
    const sw = document.createElement('input');
    sw.type = 'checkbox';
    sw.className = 'switch';
    sw.checked = !a.blocked;
    sw.setAttribute('aria-label', `${a.app} 알림 모으기`);
    sw.addEventListener('change', async () => {
      if (sw.checked) await api.history.unblockApp(a.appId);
      else if (!(await blockHistoryApp(a.appId, a.app))) sw.checked = true;
      renderApps();
      showBlockedCount();
      historyTab.refresh();
    });
    row.append(letter, name, sw);
    li.append(row);
    return li;
  }));
}
async function showBlockedCount() {
  const n = (await api.history.apps()).filter((a) => a.blocked).length;
  $('blocked-count').textContent = n ? `${n}개 꺼짐` : '';
}
$('history-apps-btn').addEventListener('click', async () => {
  await busyWhile($('history-apps-btn'), renderApps());
  openPanelDialog($('apps-dialog'));
});

const historyTab = setupHistoryTab({
  // 보관함의 알림을 펼친 곳의 "이 앱 알림 그만 모으기"
  api: { ...api, history: { ...api.history, block: (e) => blockHistoryApp(e.appId, e.app) } },
  confirm: confirmDialog,
  notify: (text) => flashStatus(text),
  menu: (items, at) => api.menu.choose(items, at),
  els: {
    consent: $('history-consent'), body: $('history-body'), enable: $('history-enable'),
    clear: $('history-clear'), app: $('history-app'), rows: $('history-rows'), empty: $('history-empty'),
  },
});

// 탭의 흰 선택 표시가 다음 탭으로 미끄러진다 (seg-slider.js — 휴대폰·다른 고르기 칸과 같은 움직임)
attachSlider(document.querySelector('.tabs'), { className: 'tab-indicator' });

function showTab(tab) {
  if (!TAB_PLACEHOLDER[tab]) return;
  // 메모 탭을 떠날 때: 일정 · 보관함이 메모 칸과 같은 자리 · 크기로 그 위를 덮는다 (list.css) — 돌아올 때 카드 배치를 처음부터 다시 계산하지 않게
  const memosView = $('view-memos');
  if (tab !== 'memos' && !memosView.hidden) {
    el.main.style.setProperty('--park-top', `${memosView.offsetTop}px`);
  }
  activeTab = tab;
  for (const b of document.querySelectorAll('.tabs [data-tab]')) b.setAttribute('aria-selected', String(b.dataset.tab === tab));
  syncTabStops(document.querySelector('.tabs'));
  for (const name of Object.keys(TAB_PLACEHOLDER)) if (name !== 'memos') $(`view-${name}`).hidden = name !== tab;
  // 메모 칸은 숨기지 않고 덮는다 (누르기 · Tab · 화면 읽기 프로그램에서는 빠짐)
  memosView.inert = tab !== 'memos';
  memosView.classList.toggle('covered', tab !== 'memos');
  document.body.dataset.tab = tab;
  if (el.folderBtn) el.folderBtn.hidden = tab !== 'memos';
  el.search.placeholder = tab === 'memos' ? searchPlaceholder(folderLabel(state.folder), TAB_PLACEHOLDER.memos) : TAB_PLACEHOLDER[tab];
  el.search.value = '';
  // 메모 탭으로 돌아올 때: 그사이 바뀐 것이 없으면 다시 그리지 않는다 (숨겨 둔 카드는 그대로 남아 있다)
  //   — 늘 모든 카드를 다시 쌓아(배치 계산) 탭의 표시가 미끄러지는 동안 화면이 멈칫했다
  if (tab === 'memos' && (memosStale || state.query || lastCols !== columnsFor(el.cards.clientWidth || window.innerWidth))) runSearch();
  if (tab === 'reminders') {
    // 달력은 탭 표시가 먼저 바뀐 다음 프레임에, 바뀐 일정이 없으면 다시 그리지 않고 (달력 그리기가 탭 전환을 붙잡았다)
    remindersTab.setQuery('', { quiet: true });
    const my = ++tabSeq;
    requestAnimationFrame(() => setTimeout(() => my === tabSeq && activeTab === 'reminders' && remindersTab.refresh({ ifChanged: true }), 0));
  }
  if (tab === 'history') historyTab.setQuery('');
}
let tabSeq = 0;
for (const b of document.querySelectorAll('.tabs [data-tab]')) b.addEventListener('click', () => showTab(b.dataset.tab));
tabKeys(document.querySelector('.tabs'));
api.on('list:tab', showTab);
// 목록을 열면 검색칸에 커서 — 바로 쳐서 찾게. 대화 상자 · 튜토리얼 중이거나 다른 칸에서 쓰던 중이면 그대로
api.on('list:shown', () => {
  if (el.main.hidden || document.querySelector('dialog[open]') || document.body.classList.contains('coaching')) return;
  const at = document.activeElement;
  if (at && at !== document.body && at.matches('input:not([type=search]), textarea, [contenteditable="true"]')) return;
  el.search.focus({ preventScroll: true });
});
api.on('reminders:changed', () => remindersTab.refresh({ quiet: activeTab !== 'reminders' })); // 안 보이는 달력은 탭으로 갈 때 그린다
// 매직키 "일정 추가" (--new-schedule-file): 기다리는 글을 꺼내 일정 탭 빠른 추가와 같게 만들고 Windows 알림으로 알린다
//   목록 창이 켜지는 중에 온 글도 — 켤 때 한 번 꺼내 간다 (아래 준비 끝)
let takingMagic = null;
let magicAgain = false; // 꺼내는 중에 또 알려 왔다 — 끝나면 한 번 더
async function takeMagicSchedules() {
  if (!api.reminders.takeMagic) return;
  if (takingMagic) magicAgain = true;
  takingMagic ??= (async () => {
    try {
      // 꺼내는 동안 또 온 글도 (빌 때까지)
      for (let list = await api.reminders.takeMagic(); list.length; list = await api.reminders.takeMagic()) {
        for (const text of list) {
          const done = await remindersTab.addFromText(text).catch((err) => ({ error: err.message || '일정을 만들지 못했어요' }));
          await api.reminders.magicDone(done.memoIds?.[0] ?? null, done.error ? text.slice(0, 40) : done.title, done.error ?? `${done.text} · 눌러서 열기`).catch(() => {});
        }
      }
    } finally {
      takingMagic = null;
      if (magicAgain) {
        magicAgain = false;
        void takeMagicSchedules();
      }
    }
  })();
  return takingMagic;
}
api.on('schedule:magic', () => void takeMagicSchedules());
api.on('history:changed', () => activeTab === 'history' && historyTab.refresh());
$('reveal-vault').addEventListener('click', () => api.vault.reveal());
$('change-vault').addEventListener('click', async () => {
  el.settings.close();
  applyInfo(await api.vault.choose());
});

// 카드 오른쪽 클릭(또는 메뉴 키 · Shift+F10): 맨 위 아이콘 줄(복사 · 공유 · PDF · 휴지통) + 열기 · 고정 · 색 · 잠그기 · 이전 버전 (list-card-menu.js)
async function togglePin(m) {
  // 목록이 새로 오기 전에 한 번 더 눌러도 맞게 되도록 바로 바꿔 보여 준다
  m.pinned = !m.pinned;
  render();
  const want = m.pinned;
  const memo = await api.memo.set(m.id, { pinned: want });
  // 저장하지 못했다(파일이 잠깐 없는 등) — 바꿔 보여 준 것을 되돌린다
  if (!memo && m.pinned === want) {
    m.pinned = !want;
    render();
  }
}
// 카드 위에 마우스를 잠깐 두면(처음 한 번) 오른쪽 클릭 메뉴가 있다고 알려 준다
{
  let hoverTimer = 0;
  el.cards.addEventListener('mouseover', (e) => {
    clearTimeout(hoverTimer);
    const card = e.target.closest?.('.card');
    if (!card || !api.memo.cardCommand) return;
    hoverTimer = setTimeout(() => card.isConnected && card.matches(':hover') && hintOnce('card-menu', '카드를 오른쪽 클릭하면 복사, 공유, 색, 상단 고정, 폴더로 옮기기 같은 메뉴가 떠요', { anchor: card }), 1500);
  });
  el.cards.addEventListener('mouseleave', () => clearTimeout(hoverTimer));
}
el.cards.addEventListener('contextmenu', (e) => {
  const card = e.target.closest('.card');
  if (!card || e.defaultPrevented || !api.memo.cardCommand) return;
  e.preventDefault();
  const memo = findMemo(card.dataset.id);
  if (!memo) return;
  // 키보드(메뉴 키 · Shift+F10 — button 0)로 열면 마우스 자리가 아니라 그 카드 자리에
  const r = card.getBoundingClientRect();
  const at = e.button !== 2 ? { x: Math.round(r.left + 16), y: Math.round(r.top + 16) } : { x: e.clientX, y: e.clientY };
  openCardMenu({
    memo, at, api, workLife: state.workLife, secretOpen: openedSecrets().length > 0,
    run: {
      secret: (m) => moveSecret(m),
      open: (id) => busyUntilBlur(card, api.memo.open(id)),
      pin: togglePin,
      color: (m, color) => api.memo.set(m.id, { color }),
      day: async (m) => {
        const day = await openMemoryDay({ created: m.created, day: m.day });
        if (day === null) return;
        await api.memo.set(m.id, { day });
        flashStatus(day ? `회상 달력의 ${dayText(day)}에 두었어요` : UI.dateReset);
      },
      // Work ↔ Life로 옮기기: 카드는 지금 목록에서 빠진다
      mode: async (m) => {
        const to = otherMode(memoMode(m));
        if (await api.memo.set(m.id, { mode: to })) flashStatus(`${MODE_LABEL[to]}로 옮겼어요. 위의 ${MODE_LABEL[to]}에서 보여요`);
        else flashStatus(UI.moveFail);
      },
      folder: (m) => moveToFolder([m.id], m.folder ?? ''),
      pick: (m) => startPicking(m.id),
      trash: (id) => deleteMemo(id),
      flash: flashStatus,
      openSettings: () => el.settingsBtn.click(),
    },
  }).then(() => card.isConnected && document.activeElement === document.body && card.focus({ preventScroll: true }));
});

// 카드에 포커스가 있을 때 Delete: 그 메모를 휴지통으로 (아래 되돌리기 띠로 되살림)
// 키보드로 찾고 열기: 검색칸 Enter = 맨 앞 카드 열기 · ↓ = 맨 앞 카드로, 카드에서 화살표 = 보이는 자리대로 옆 카드 (맨 위에서 ↑ = 검색칸)
const shownCards = () => [...el.cards.querySelectorAll('.card')].filter((c) => c.getClientRects().length);
el.search.addEventListener('keydown', (e) => {
  if (e.isComposing || e.keyCode === 229 || e.ctrlKey || e.altKey || e.metaKey) return;
  if (e.key !== 'Enter' && e.key !== 'ArrowDown') return;
  const first = shownCards()[0];
  if (!first) return;
  e.preventDefault();
  if (e.key === 'Enter') first.click();
  else first.focus();
});
/** 지금 카드에서 dir 쪽으로 가장 가까운 카드 (격자가 엇갈려 쌓여 있어 순서가 아니라 화면 자리로) */
function cardToward(from, dir) {
  const a = from.getBoundingClientRect();
  const ax = a.left + a.width / 2;
  const ay = a.top + a.height / 2;
  let best = null;
  let bestScore = Infinity;
  for (const c of shownCards()) {
    if (c === from) continue;
    const r = c.getBoundingClientRect();
    const dx = r.left + r.width / 2 - ax;
    const dy = r.top + r.height / 2 - ay;
    const main = { ArrowDown: dy, ArrowUp: -dy, ArrowRight: dx, ArrowLeft: -dx }[dir];
    if (main <= 4) continue;
    const side = dir === 'ArrowDown' || dir === 'ArrowUp' ? Math.abs(dx) : Math.abs(dy);
    const score = main + side * 2; // 곧은 쪽을 먼저
    if (score < bestScore) {
      bestScore = score;
      best = c;
    }
  }
  return best;
}
el.cards.addEventListener('keydown', (e) => {
  if (!['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(e.key) || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
  const card = e.target.closest?.('.card');
  if (!card || e.target !== card) return;
  e.preventDefault();
  const next = cardToward(card, e.key);
  if (next) {
    next.focus();
    next.scrollIntoView({ block: 'nearest' });
  } else if (e.key === 'ArrowUp') el.search.focus();
});
el.cards.addEventListener('keydown', (e) => {
  if (e.key !== 'Delete' || e.ctrlKey || e.altKey || e.metaKey) return;
  const card = e.target.closest?.('.card');
  if (!card || e.target !== card) return;
  e.preventDefault();
  deleteMemo(card.dataset.id);
});
// 카드에 마우스를 잠깐(0.2초) 올려 두면 그 메모를 숨긴 창에 미리 그려 둔다 — 누르면 바로 뜨게 (PC Rust 판, 메인이 조건을 본다)
let preloadTimer = 0;
el.cards.addEventListener('pointerover', (e) => {
  if (e.pointerType !== 'mouse' || state.picking) return;
  const card = e.target.closest?.('.card');
  if (!card || card.contains(e.relatedTarget)) return;
  clearTimeout(preloadTimer);
  preloadTimer = setTimeout(() => api.memo.preload?.(card.dataset.id)?.catch(() => {}), 200);
});
el.cards.addEventListener('pointerout', (e) => {
  const card = e.target.closest?.('.card');
  if (card && !card.contains(e.relatedTarget)) clearTimeout(preloadTimer);
});
el.cards.addEventListener('click', async (e) => {
  if (suppressClick) {
    suppressClick = false; // 끌기가 끝난 직후의 클릭은 무시
    return;
  }
  const del = e.target.closest('[data-delete]');
  if (del) return deleteMemo(del.dataset.delete);
  const pdfBtn = e.target.closest('[data-pdf]');
  if (pdfBtn) return busyUntilBlur(pdfBtn, api.pdf.open(pdfBtn.dataset.pdf));
  const cardFolder = e.target.closest('[data-card-folder]');
  if (cardFolder) {
    el.search.value = '';
    state.query = '';
    setFolder(cardFolder.dataset.cardFolder);
    return runSearch();
  }
  const card0 = e.target.closest('.card');
  // Ctrl(⌘)+클릭: 여러 장 고르기 (아래 막대에서 폴더로 옮기기)
  if (card0 && (e.ctrlKey || e.metaKey || state.picking)) return togglePick(card0.dataset.id);
  const cardTag = e.target.closest('[data-card-tag]');
  if (cardTag) return toggleTagFilter(cardTag.dataset.cardTag, { only: true });
  const card = e.target.closest('.card');
  if (!card) return;
  // 충돌 사본만 보는 중: 사본을 누르면 원본과 나란히 견주는 창 (사본이 아니면 평소대로 연다)
  if (state.onlyFiles && api.conflict) {
    const pair = await api.conflict.get(card.dataset.id).catch(() => null);
    if (pair) return compareConflict(pair);
  }
  // 찾는 중이면 그 말을 넘겨, 메모가 열리면 찾은 자리로 가고 칠한다
  const findText = state.query ? parseQuery(state.query).text : '';
  busyUntilBlur(card, api.memo.open(card.dataset.id, findText ? { find: findText } : undefined)); // 창이 뜨기까지 누른 카드가 기다리는 모양
});

/** 충돌 사본 ↔ 원본 나란히: 사본 내용으로 바꾸기 · 사본 지우기 · 둘 다 두기 · 따로 열어 보기 */
function compareConflict({ copy, original }) {
  const dialog = document.createElement('dialog');
  dialog.className = 'compare-dialog';
  const h = document.createElement('h2');
  h.textContent = '충돌 사본 견주기';
  const note = document.createElement('p');
  note.className = 'compare-note';
  note.textContent = '두 기기에서 같은 메모를 동시에 고쳐 따로 남긴 사본이에요. 남길 쪽을 골라 주세요.';
  const col = (label, m) => {
    const box = document.createElement('section');
    box.className = 'compare-col';
    const t = document.createElement('h3');
    t.textContent = label;
    const sub = document.createElement('div');
    sub.className = 'compare-sub';
    sub.textContent = m ? `${m.file}${m.updated ? `, ${new Date(m.updated).toLocaleString('ko-KR')}` : ''}` : '원본을 찾지 못했어요 (이름을 바꿨거나 삭제했어요)';
    const pre = document.createElement('pre');
    pre.className = 'compare-body';
    pre.textContent = !m ? '' : m.locked ? '(잠긴 메모라 내용을 볼 수 없어요)' : m.body;
    box.append(t, sub, pre);
    if (m) {
      const open = document.createElement('button');
      open.type = 'button';
      open.className = 'link-btn';
      open.textContent = '따로 열기';
      open.addEventListener('click', () => api.memo.open(m.id));
      box.append(open);
    }
    return box;
  };
  const cols = document.createElement('div');
  cols.className = 'compare-cols';
  cols.append(col('지금 메모', original), col('충돌 사본', copy));
  const actions = document.createElement('div');
  actions.className = 'dialog-actions';
  const btn = (label, cls, run) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `btn${cls ? ` ${cls}` : ''}`;
    b.textContent = label;
    b.addEventListener('click', run);
    return b;
  };
  const resolve = (keep) => async () => {
    const r = await api.conflict.resolve(copy.id, keep).catch((err) => ({ ok: false, message: err.message }));
    flashStatus(r.message);
    if (r.ok) dialog.close();
  };
  const locked = copy.locked || original?.locked;
  actions.append(
    btn('둘 다 두기', '', () => dialog.close()),
    btn('사본 삭제', '', resolve('original')),
    btn('사본 내용으로 바꾸기', 'primary', resolve('copy')),
  );
  if (locked || !original) actions.lastChild.disabled = true;
  if (locked) actions.children[1].disabled = true;
  dialog.append(h, note, cols, actions);
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
}

// ---------- 카드를 끌어 화면에 놓기 ----------
// 목록 안: 카드 복제본이 커서를 따라온다. 목록 밖: 메인 프로세스가 실제 크기의 미리보기 창을 띄운다.
// 포인터 캡처 덕분에 커서가 창 밖에 있어도 이동·놓기 이벤트를 계속 받는다.

const DRAG_THRESHOLD = 6;
let press = null; // { id, card, x, y, pointerId, dragging, clone }
let suppressClick = false;

function beginDrag() {
  const { card } = press;
  const rect = card.getBoundingClientRect();
  const clone = card.cloneNode(true);
  clone.classList.add('drag-clone');
  clone.classList.remove('open');
  Object.assign(clone.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px` });
  // 커서가 잡은 지점을 기준으로 기울어지게
  clone.style.transformOrigin = `${press.x - rect.left}px ${press.y - rect.top}px`;
  document.body.append(clone);
  card.classList.add('drag-source');
  document.body.classList.add('is-dragging');
  el.dragHint.textContent = '목록 밖으로 끌어내면 그 자리에 열려요';
  press.clone = clone;
  // 끄는 동안은 작게 (커서 둘레에 들린 쪽지처럼 — 큰 카드가 폴더 막대와 다른 카드를 가리지 않게). 긴 카드일수록 더 작게
  press.small = Math.max(0.3, Math.min(0.6, 170 / rect.width, 190 / rect.height));
  void clone.offsetWidth; // 지금 크기에서 작아지는 움직임이 보이게
  press.dragging = true;
  api.drag.start(press.id);
}

async function finishDrag(p, point) {
  const result = await api.drag.end(point);
  document.body.classList.remove('is-dragging', 'drag-outside');
  const { clone, card } = p;
  if (result.opened) {
    // 밖으로 날아가 열린 경우: 복제본은 사라지고, 카드가 한 번 반짝인다
    clone.classList.add('drop-out');
    card.classList.remove('drag-source');
    state.droppedId = p.id;
    state.droppedUntil = Date.now() + 700;
    card.classList.add('dropped');
  } else if (p.into && !reduceMotion()) {
    // 폴더에 놓음: 복제본이 그 폴더 줄로 작아지며 들어간다
    const c = clone.getBoundingClientRect();
    const dx = p.into.left + p.into.width / 2 - (c.left + c.width / 2);
    const dy = p.into.top + p.into.height / 2 - (c.top + c.height / 2);
    clone.classList.add('returning');
    clone.style.translate = `${(p.dx ?? 0) + dx}px ${(p.dy ?? 0) + dy}px`;
    clone.style.scale = '0.08';
    clone.style.opacity = '0';
  } else {
    // 취소: 복제본이 제자리로 돌아간다
    clone.classList.add('returning');
    clone.style.translate = clone.style.scale = '';
    clone.style.rotate = '0deg';
  }
  const cleanup = () => {
    clone.remove();
    card.classList.remove('drag-source');
  };
  clone.addEventListener('transitionend', cleanup, { once: true });
  setTimeout(cleanup, 400);
  if (renderPending) render();
}

el.cards.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || e.target.closest('[data-delete], [data-pdf]')) return;
  const card = e.target.closest('.card');
  if (!card || press) return;
  press = { id: card.dataset.id, card, x: e.clientX, y: e.clientY, pointerId: e.pointerId, dragging: false, clone: null };
  try {
    card.setPointerCapture(e.pointerId);
  } catch {
    // 합성 이벤트 등 캡처할 수 없는 포인터
  }
});

el.cards.addEventListener('pointermove', (e) => {
  if (!press || e.pointerId !== press.pointerId) return;
  const dx = e.clientX - press.x;
  const dy = e.clientY - press.y;
  if (!press.dragging) {
    if (Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
    beginDrag();
  }
  // 폴더 위에서는 들린 카드가 작아진다 — 큰 카드가 놓을 폴더 줄을 가리지 않게 (잡은 자리를 기준으로 줄어든다)
  const over = markFolderDrop(e.clientX, e.clientY) != null;
  press.clone.classList.toggle('over-folder', over);
  press.clone.style.translate = `${dx}px ${dy}px`;
  press.clone.style.scale = String(over ? Math.min(press.small, 0.4) * 0.85 : press.small);
  press.dx = dx;
  press.dy = dy;
  api.drag.move(e.screenX, e.screenY);
});

el.cards.addEventListener('pointerup', (e) => {
  if (!press || e.pointerId !== press.pointerId) return;
  const p = press;
  press = null;
  if (!p.dragging) return; // 그냥 클릭 → click 이벤트가 연다
  suppressClick = true;
  setTimeout(() => (suppressClick = false), 0);
  // 왼쪽 폴더 막대에 놓으면 그 폴더로 (고른 카드가 여럿이고 이 카드도 골랐으면 모두)
  const target = markFolderDrop(e.clientX, e.clientY);
  markFolderDrop(-1, -1);
  if (target != null) {
    const row = [...el.folderSide.querySelectorAll('[data-folder]')].find((b) => b.dataset.folder === target);
    p.into = row?.getBoundingClientRect() ?? null;
    finishDrag(p, null);
    if (row && !reduceMotion()) row.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.06)' }, { transform: 'scale(1)' }], { duration: 260, easing: EASE_OUT }); // 받았다는 표시
    return moveToFolder(state.picked.has(p.id) ? [...state.picked] : [p.id], null, target);
  }
  finishDrag(p, { x: e.screenX, y: e.screenY });
});

el.cards.addEventListener('dragstart', (e) => e.preventDefault()); // 브라우저 기본 드래그 끄기

// 끄는 카드 아래의 폴더 (막대에 있으면 그 폴더 이름, "" 은 전체 = 폴더에서 빼기) — 표시도 한다
function markFolderDrop(x, y) {
  const item = document.elementFromPoint(x, y)?.closest('#folder-side [data-folder]'); // 접혀 있어도 끄는 동안은 떠오른다 (list.css)
  for (const b of el.folderSide.querySelectorAll('.drop-on')) if (b !== item) b.classList.remove('drop-on');
  item?.classList.add('drop-on');
  return item ? (item.dataset.folder === UNFILED ? '' : item.dataset.folder) : null; // 미분류에 놓기 = 폴더에서 빼기
}

// ---------- 폴더로 옮기기 (카드 메뉴 · 끌어 놓기 · 여러 장 고르기) ----------

// 여러 장 고르기: 카드 메뉴의 "여러 개 고르기" 나 Ctrl+클릭으로 시작 — 고르는 동안은 카드를 누르면(Enter · Space 도) 열지 않고 고른다
const pickBar = createPickBar({ onMove: () => moveToFolder([...state.picked], ''), onCancel: () => clearPicks() });

function showPicks() {
  for (const c of el.cards.querySelectorAll('.card')) markPick(c);
  pickBar.show(state.picked.size, state.picking);
  document.body.classList.toggle('picking', state.picking);
}

// 고른 카드 표시 (화면 읽기에는 눌림 상태로)
function markPick(card) {
  const on = state.picked.has(card.dataset.id);
  card.classList.toggle('picked', on);
  if (state.picking) card.setAttribute('aria-pressed', String(on));
  else card.removeAttribute('aria-pressed');
}

function startPicking(id) {
  state.picking = true;
  if (id) state.picked.add(id);
  showPicks();
}

function togglePick(id) {
  state.picking = true;
  if (state.picked.has(id)) state.picked.delete(id);
  else state.picked.add(id);
  showPicks();
}

function clearPicks() {
  if (!state.picking && !state.picked.size) return false;
  state.picking = false;
  state.picked.clear();
  showPicks();
  return true;
}

/** 메모들을 폴더로: to 가 없으면 폴더 고르기 창 (current: 지금 폴더 — 고르기 창에서 흐리게) */
async function moveToFolder(ids, current, to = undefined) {
  if (!ids.length) return;
  let target = to;
  if (target === undefined) {
    target = await pickFolder({ folders: folderList(state.folderDirs ?? [], [], state.pinnedFolders).map((f) => f.name), current: ids.length === 1 ? current : null, count: ids.length });
    if (target === null) return;
  }
  // 비밀 폴더로 넣거나 비밀 메모를 꺼낸다 (휴대폰 moveSecretAware 와 같음 — 비밀 폴더끼리는 아직 막는다)
  if (isSecretFolder(target) || ids.some((id) => findMemo(id)?.secret)) {
    let moved = 0;
    if (isSecretFolder(target) && secretFolders().find((f) => f.name === target)?.locked && !(await unlockFolder(target))) return; // 잠긴 폴더에 놓으면 비밀번호부터
    try {
      for (const id of ids) {
        const secret = Boolean(findMemo(id)?.secret);
        if (isSecretFolder(target) && !secret) await api.secret.moveIn(id, secretFid(target));
        else if (!isSecretFolder(target) && secret) await api.secret.moveOut(id, target === UNFILED ? '' : target);
        else continue;
        moved++;
      }
      clearPicks();
      flashStatus(isSecretFolder(target) ? `메모 ${moved}개를 ${folderLabel(target)} 비밀 폴더로 옮겼어요. 사진 · 파일까지 잠겼어요` : `비밀 메모 ${moved}개를 꺼냈어요`);
    } catch (err) {
      flashStatus(err.message || '옮기지 못했어요');
    }
    return;
  }
  const before = new Map(ids.map((id) => [id, state.memos.find((m) => m.id === id)?.folder ?? ''])); // 되돌리기용
  try {
    const moved = await api.memos.moveToFolder(ids, target);
    clearPicks();
    loadFolders();
    showUndoBar(movedText(moved, target), async () => {
      // 원래 폴더마다 한 번에
      const back = new Map();
      for (const [id, f] of before) if (f !== target) back.set(f, [...(back.get(f) ?? []), id]);
      for (const [f, list] of back) await api.memos.moveToFolder(list, f);
      loadFolders();
    });
    // 하나씩 옮겼으면 한 번: 여러 장을 한 번에 옮기는 법
    if (ids.length === 1) hintOnce('folder-pick', '카드 메뉴의 "여러 개 고르기"나 Ctrl+클릭으로 여러 장을 골라 한 번에 옮길 수 있어요', { anchor: el.folderBtn });
  } catch (err) {
    flashStatus(err.message || '옮기지 못했어요');
  }
}

el.cards.addEventListener('pointercancel', () => {
  if (!press) return;
  const p = press;
  press = null;
  if (p.dragging) finishDrag(p, null);
});

function cancelDrag() {
  if (!press?.dragging) return false;
  const p = press;
  press = null;
  finishDrag(p, null);
  return true;
}

api.on('drag:state', ({ outside }) => {
  document.body.classList.toggle('drag-outside', outside);
  el.dragHint.textContent = outside ? '놓으면 여기에 열려요. 취소는 Esc' : '목록 밖으로 끌어내면 그 자리에 열려요';
});

el.search.addEventListener('input', () => {
  if (state.onlyFiles) closeOnlyFiles(); // 검색하면 사본만 보기는 푼다 (메모가 바뀌어 검색을 다시 돌릴 때는 그대로)
  clearTimeout(searchTimer);
  searchTimer = setTimeout(runSearch, 150);
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && cancelDrag()) return;
  if (e.key === 'Escape' && clearPicks()) return;
  if (e.key === 'Escape' && setFabMenu(false)) return;
  if (e.key === 'Escape' && !el.filterPanel.hidden) {
    setFilterPanel(false);
    el.filterBtn.focus();
    return;
  }
  if (el.settings.open || el.confirm.open || el.main.hidden) return;
  const mod = e.ctrlKey || e.metaKey;
  if (mod && e.code === 'KeyN') {
    e.preventDefault();
    newMemo();
  } else if (mod && e.code === 'KeyF') {
    e.preventDefault();
    el.search.focus();
    el.search.select();
  } else if (e.key === 'Escape' && !e.isComposing && document.activeElement === el.search && el.search.value) {
    el.search.value = ''; // 찾던 글부터 지우고, 한 번 더 Esc 면 닫는다
    runSearch();
  } else if (isCloseKey(e)) {
    e.preventDefault();
    api.win.close(); // 목록은 숨기만 한다 (메모킹은 알림 영역에서 계속)
  }
});

// 잠긴 비밀 메모의 알림을 눌렀다 → 비밀번호부터
api.on('secret:ask', (fid) => fid && setFolder(`${SECRET}${fid}`)); // 잠긴 비밀 메모의 알림을 눌렀다 → 그 폴더의 비밀번호부터
function normSecret(snap) {
  return { folders: snap?.folders ?? [], memos: snap?.memos ?? {} };
}
// 비밀 폴더: 열고 잠그거나 그 안 메모가 바뀌면 (메모 목록(memos:changed)에는 들지 않는다)
api.on('secret:changed', (snap) => {
  state.secret = normSecret(snap);
  if (activeTab === 'memos' && !document.hidden) render();
  else memosStale = true;
});
api.secret?.state().then((snap) => {
  state.secret = normSecret(snap);
  render();
}).catch(() => {});

api.on('memos:changed', (memos) => {
  state.memos = memos;
  // 폴더 목록: 아직 읽지 않았으면 지금 (앱을 켠 뒤 처음 — 빈 폴더가 목록에 빠져 있었다), 그 뒤로는 다른 기기 · 탐색기에서 생긴 폴더가 보일 때
  loadFolders(); // 폴더 목록도 늘 다시 묻는다 — 다른 기기에서 만들거나 지운 빈 폴더는 메모만 봐서는 알 수 없다 (그대로면 다시 그리지 않음)
  // 이어 쓰기 막대의 메모를 다른 길(카드 두 번 누르기 등)로 열었으면 막대를 치운다
  const hb = $('handoff-bar');
  if (hb && !hb.hidden && memos.some((m) => m.id === hb.dataset.id && m.open)) hb.hidden = true;
  if (activeTab !== 'memos') {
    memosStale = true; // 메모 탭으로 돌아오면 다시 그린다
    return remindersTab.refresh({ quiet: activeTab !== 'reminders' }); // 메모 제목이 바뀌면 알림 탭에도
  }
  // 목록이 숨어 있으면 다시 보일 때 그린다. 보일 때도 잇따른 변경(글을 치는 동안 0.6초마다 저장)은 1초에 한 번만:
  //   메모 2,000장을 다시 그리는 데 0.15초쯤 걸려, 같은 렌더러를 쓰는 메모 창(PC Rust 판)의 입력이 그때마다 끊겼다
  if (document.hidden) {
    memosStale = true;
    return;
  }
  clearTimeout(changedTimer);
  changedTimer = setTimeout(() => {
    lastChangedRender = performance.now();
    if (state.query) runSearch();
    else render();
  }, Math.max(0, lastChangedRender + 1000 - performance.now()));
});
let changedTimer = 0;
let lastChangedRender = -Infinity;
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && memosStale && activeTab === 'memos') {
    if (state.query) runSearch();
    else render();
  }
});
api.on('vault:opened', (info) => {
  applyInfo(info);
  refresh();
});

// ---------- 시작 ----------

injectIcons();
// 튜토리얼 뒷정리: 연습하라고 바꾸게 한 것(카드 모양 · 확대 · 태그 고르기 · Work/Life · 목록 늘 위에)은 끝나면 처음대로
//   첫 말풍선이 이 창에 뜰 때 지금 모습을 적어 두고, 끝나거나 그만두면(tutorial:finished) 되돌린다
let tutBefore = null;
const coach = setupCoach(api, {
  onStep: (step) => {
    if (step && !tutBefore) tutBefore = { layout, zoom: listZoom, tags: [...state.filter.tags], mode: state.mode, top: Boolean(listTop), panel: !el.filterPanel.hidden };
  },
});
api.on('tutorial:finished', () => {
  const b = tutBefore;
  tutBefore = null;
  if (!b) return;
  if (layout !== b.layout) {
    layout = b.layout;
    applyLayout();
    try {
      localStorage.setItem(LAYOUT_KEY, layout);
    } catch {
      // 지금 창에서만
    }
  }
  if (listZoom !== b.zoom) setListZoom(b.zoom, { show: false });
  state.filter.tags = b.tags;
  if (state.workLife && state.mode !== b.mode) setMode(b.mode);
  if (!b.top && listTop) api.win.toggleListTop();
  if (!b.panel && !el.filterPanel.hidden) el.filterBtn.click(); // "보기"를 열어 보라고 했던 칸도 닫는다
  render();
});
/** 튜토리얼 직접 해 보기: 지금 단계가 이 일을 기다리면 알린다 */
const tutEvent = (name) => {
  if (coach.step?.advance === name) api.tutorial.event(name);
};
// 목록 폭이 바뀌어 줄 수가 달라지면 다시 쌓는다 (다음 화면에서 한 번만)
let relayoutFrame = 0;
function relayoutIfNeeded() {
  relayoutFrame = 0;
  if (el.main.hidden || activeTab !== 'memos') return;
  if (columnsFor(el.cards.clientWidth || window.innerWidth) !== lastCols || el.cards.clientWidth > previewCapFor * 1.5) render();
}
const scheduleRelayout = () => {
  if (!relayoutFrame) relayoutFrame = requestAnimationFrame(relayoutIfNeeded);
};
// ---------- 메모 카드 확대·축소 (Ctrl+마우스 휠, Ctrl+= / Ctrl+-), 이 PC 에 기억 ----------
// 카드 목록 전체를 키우고 줄인다(CSS zoom). 줄이면 한 줄에 카드가 더 들어가고(격자 줄 수가 늘고), 키우면 준다.
const LIST_ZOOM_KEY = 'memoking.listZoom';
try {
  listZoom = clampZoom(localStorage.getItem(LIST_ZOOM_KEY) ?? 1);
} catch {
  // 저장소를 못 써도 100% 로
}
const listZoomBadge = document.createElement('div');
listZoomBadge.className = 'zoom-badge';
listZoomBadge.setAttribute('role', 'status');
const listZoomText = document.createElement('span');
const listZoomReset = document.createElement('button');
listZoomReset.type = 'button';
listZoomReset.textContent = '원래대로';
listZoomReset.addEventListener('click', () => setListZoom(1));
listZoomBadge.append(listZoomText, listZoomReset);
document.body.append(listZoomBadge);
let listZoomTimer = 0;
const LIST_ZOOM_MAX = 1.75;
function setListZoom(z, { show = true } = {}) {
  listZoom = Math.min(LIST_ZOOM_MAX, clampZoom(z));
  el.cards.style.zoom = listZoom === 1 ? '' : String(listZoom);
  document.body.dataset.listZoom = String(listZoom);
  try {
    if (listZoom === 1) localStorage.removeItem(LIST_ZOOM_KEY);
    else localStorage.setItem(LIST_ZOOM_KEY, String(listZoom));
  } catch {
    // 기억 못 해도 지금 창에서는 그대로
  }
  scheduleRelayout();
  if (!show) return;
  tutEvent('list-zoomed'); // 튜토리얼: 카드를 크게, 작게
  listZoomText.textContent = `메모 ${zoomLabel(listZoom)}`;
  listZoomReset.hidden = listZoom === 1;
  listZoomBadge.classList.add('show');
  clearTimeout(listZoomTimer);
  listZoomTimer = setTimeout(() => listZoomBadge.classList.remove('show'), 1600);
}
setListZoom(listZoom, { show: false });
/** 카드 확대·축소는 메모 탭에서만 (일정·보관함은 카드가 아니라서) */
const zoomable = () => activeTab === 'memos' && !el.main.hidden;
window.addEventListener('wheel', (e) => {
  if (!e.ctrlKey) return;
  e.preventDefault(); // 창 전체(Chromium) 확대는 막는다
  if (!zoomable()) return; // 메모 카드에만 — 일정·보관함 탭에서는 아무 일 없음
  if (e.deltaY) setListZoom(stepZoom(listZoom, e.deltaY < 0 ? 1 : -1));
}, { passive: false });
window.addEventListener('keydown', (e) => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || (e.shiftKey && e.code !== 'Equal')) return;
  if (e.target.closest?.('input, textarea, [contenteditable="true"]') && e.code !== 'Equal' && e.code !== 'Minus') return;
  if (!zoomable() && /^(Equal|Minus|NumpadAdd|NumpadSubtract)$/.test(e.code)) return void e.preventDefault();
  if (e.code === 'Equal' || e.code === 'NumpadAdd') setListZoom(stepZoom(listZoom, 1));
  else if (e.code === 'Minus' || e.code === 'NumpadSubtract') setListZoom(stepZoom(listZoom, -1));
  else return;
  e.preventDefault();
});

new ResizeObserver(scheduleRelayout).observe(el.cards);

// ---------- 정렬 (최신순 · 오래된순 · 많이 본 순 · 이름순) — "보기" 패널, 휴대폰과 같은 규칙(core/memo-sort.js), 이 PC 에 기억 ----------
//   고정한 메모는 늘 맨 앞. 많이 본 순은 이 PC 에서 메모 창을 연 횟수 (main.js noteOpened)
const SORT_KEY = 'memoking.sort';
// 보기 패널의 고르기 칩 (정렬 · 카드 모양): 하나만 켜짐
function radioChips(box, options, current) {
  box.replaceChildren(...options.map((o) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'filter-chip';
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String(o.id === current));
    b.tabIndex = o.id === current ? 0 : -1;
    b.dataset.value = o.id;
    b.textContent = o.label;
    return b;
  }));
}
function applySortLabel() {
  radioChips(el.sortGroup, SORTS, sort);
  el.sortGroup.setAttribute('aria-label', `정렬: ${sortLabel(sort)}`);
}
applySortLabel();
el.sortGroup.addEventListener('click', (e) => {
  const b = e.target.closest('[data-value]');
  if (!b || b.dataset.value === sort) return;
  sort = validSort(b.dataset.value);
  applySortLabel();
  try {
    localStorage.setItem(SORT_KEY, sort);
  } catch {
    // 지금 창에서만
  }
  render(); // 카드들이 새 순서로 미끄러져 간다 (animateCards)
  el.sortGroup.querySelector('[aria-checked="true"]')?.focus({ preventScroll: true });
});

// ---------- 카드 모양 (격자 / 한 줄씩) — 휴대폰과 같은 단추, 이 PC 에 기억 ----------
const LAYOUTS = [{ id: 'grid', label: '격자' }, { id: 'rows', label: '한 줄씩' }];
function applyLayout() {
  el.cards.dataset.layout = layout;
  radioChips(el.layoutGroup, LAYOUTS, layout);
}
try {
  layout = localStorage.getItem(LAYOUT_KEY) === 'rows' ? 'rows' : 'grid';
} catch {
  // 기본은 격자
}
applyLayout();
// 카드들이 새 자리로 미끄러져 간다 (옛 자리 → 새 자리) — 모양이 바뀐 것을 눈으로 따라갈 수 있게
function glideCards(change) {
  // 카드를 감싼 칸(.item)을 잰다 — 화면 밖 칸은 그리기를 건너뛰는데(base.css), 그 안의 카드를 재면 건너뛴 것을 모두 다시 계산한다.
  //   미끄러짐도 화면 근처 칸만 (보이지 않는 칸은 움직여도 보이지 않는다)
  const vh = window.innerHeight;
  const near = (r) => r.bottom > -vh && r.top < vh * 2;
  const idOf = (item) => item.firstElementChild?.dataset.id;
  const before = new Map([...el.cards.querySelectorAll('.item')].map((it) => [idOf(it), it.getBoundingClientRect()]));
  change();
  if (reduceMotion()) return;
  for (const it of el.cards.querySelectorAll('.item')) {
    const a = before.get(idOf(it));
    if (!a || !a.width || !near(a)) continue;
    const b = it.getBoundingClientRect();
    const dx = a.left - b.left;
    const dy = a.top - b.top;
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
    it.animate([{ transform: `translate(${dx}px, ${dy}px) scale(${a.width / b.width}, ${a.height / b.height})`, transformOrigin: '0 0' }, { transform: 'none', transformOrigin: '0 0' }], { duration: 320, easing: 'cubic-bezier(0.2, 0.9, 0.3, 1)' });
  }
}

el.layoutGroup.addEventListener('click', (e) => {
  const b = e.target.closest('[data-value]');
  if (!b || b.dataset.value === layout) return;
  layout = b.dataset.value === 'rows' ? 'rows' : 'grid';
  tutEvent('layout-changed');
  glideCards(() => {
    applyLayout();
    renderNow();
  });
  el.layoutGroup.querySelector('[aria-checked="true"]')?.focus({ preventScroll: true });
  try {
    localStorage.setItem(LAYOUT_KEY, layout);
  } catch {
    // 지금 창에서만
  }
});
// 목록 창 늘 위에 두기 (창 제목 줄, 최소화 버튼 옆)
const listTopBtn = $('list-top-btn');
// 스티커를 붙이고 떼는 느낌: 누르면 버튼의 왕관이 떨어져 나가 창 위 가장자리 스티커가 되고(버튼은 빈 자리),
// 스티커를 누르면 떼어져 늘 위에 두기가 꺼지고 왕관이 버튼으로 돌아온다.
// 창이 좁아지거나 최대화 · 화면 끝이라 스티커가 잘릴 때는 스티커가 작아져 이 단추 자리에 작은 왕관으로 들어온다 (docked — 누르면 떼어짐).
//   자리가 나면 작은 왕관이 들려 나가고 다시 스티커가 붙는다 (window-manager listStickerFits)
let listTop = null;
let crownDocked = false;
const crownMini = listTopBtn.querySelector('.crown-mini');
const crownLine = listTopBtn.querySelector('.crown-line');
function paintListTop() {
  const on = Boolean(listTop);
  const docked = on && crownDocked;
  listTopBtn.setAttribute('aria-pressed', String(on));
  listTopBtn.classList.toggle('peeled', on && !docked);
  listTopBtn.classList.toggle('docked', docked);
  listTopBtn.tabIndex = on && !docked ? -1 : 0;
  listTopBtn.setAttribute('aria-hidden', String(on && !docked));
  listTopBtn.title = docked ? '늘 위에 두는 중이에요. 창이 좁아 왕관 스티커를 여기에 넣어 두었어요. 누르면 늘 위에 두기가 꺼져요'
    : on ? '창 위의 왕관 스티커를 누르면 늘 위에 두기가 꺼져요' : '왕관 스티커를 붙여 목록을 다른 창보다 늘 위에 두기';
  listTopBtn.setAttribute('aria-label', on ? '목록 늘 위에 두기 끄기' : '목록을 다른 창보다 늘 위에 두기');
}
const showListTop = (on, animate = true) => {
  const was = { top: Boolean(listTop), docked: Boolean(listTop) && crownDocked };
  const first = listTop === null;
  listTop = on;
  if (!on) crownDocked = false; // 떼면 다음에 붙일 때는 메인이 다시 알려 준다 (처음부터 잘릴 자리면 list:crown-docked 가 먼저 온다)
  paintListTop();
  if (first || !animate || reduceMotion() || was.top === on) return;
  if (on && crownDocked) {
    // 좁은 창에서 붙임: 스티커 대신 줄 그림 왕관이 작은 왕관으로 바뀌며 통 하고 들어앉는다
    crownMini.animate([{ opacity: 0, transform: 'scale(0.4) rotate(12deg)' }, { opacity: 1, transform: 'scale(1.15)', offset: 0.7 }, { opacity: 1, transform: 'none' }], { duration: 280, easing: EASE_OUT });
    return;
  }
  const lineAnim = () => crownLine.animate(on
    ? [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-12px) rotate(-12deg) scale(0.7)' }]
    : [{ opacity: 0, transform: 'scale(0.4) rotate(12deg)' }, { opacity: 1, transform: 'scale(1.15)', offset: 0.7 }, { opacity: 1, transform: 'none' }],
  { duration: on ? 200 : 280, easing: EASE_OUT });
  if (!(was.docked && !on)) return lineAnim();
  // 작은 왕관을 눌러 뗌: 작은 왕관이 들리며 사라진 뒤(그동안은 작은 왕관을 보인 채로) 줄 그림 왕관이 돌아온다
  listTopBtn.classList.add('undocking');
  crownMini.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-8px) rotate(10deg) scale(1.2)' }], { duration: 160, easing: EASE_OUT })
    .finished.catch(() => {}).finally(() => {
      listTopBtn.classList.remove('undocking');
      if (!listTop) lineAnim(); // 그사이 다시 붙였으면 그 상태 그대로
    });
};
// 스티커 ↔ 작은 왕관 (늘 위에 두는 동안 창 크기 · 자리에 따라)
function setCrownDocked(docked, animate = true) {
  if (docked === crownDocked) return;
  crownDocked = docked;
  const shown = Boolean(listTop);
  if (!shown || !animate || reduceMotion()) return paintListTop();
  if (docked) {
    paintListTop();
    // 스티커가 작아지며 사라지는 사이(0.15초) 작은 왕관이 위에서 내려와 들어앉는다
    crownMini.animate([{ opacity: 0, transform: 'translateY(-10px) scale(1.6) rotate(-10deg)' }, { opacity: 1, transform: 'none' }], { duration: 240, delay: 60, easing: EASE_OUT, fill: 'backwards' });
  } else {
    // 작은 왕관이 들려 나간 뒤 단추는 빈 자리 (곧 창 위에 스티커가 붙는다)
    listTopBtn.classList.add('undocking');
    crownMini.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-10px) scale(1.3)' }], { duration: 160, easing: EASE_OUT })
      .finished.catch(() => {}).finally(() => {
        listTopBtn.classList.remove('undocking');
        paintListTop();
      });
  }
}
// 버튼: 붙이기 · 작은 왕관이면 떼기 (스티커는 창 위의 스티커를 눌러서). 상태는 list:on-top 으로 돌아온다
listTopBtn.addEventListener('click', () => {
  if (!listTop || crownDocked) api.win.toggleListTop();
});
api.on('list:on-top', (on) => {
  showListTop(on);
  if (on) tutEvent('list-crown-on'); // 튜토리얼: 목록도 늘 위에
});
api.on('list:crown-docked', ({ docked, animate } = {}) => setCrownDocked(Boolean(docked), animate !== false));
// 창 위 왕관에 마우스를 올리면 무엇을 누르는지 (메모 창과 같게 — 처음 한 번만. 스티커 창은 글을 띄우지 못한다)
api.on('sticker:hover', ({ over } = {}) => {
  if (!over) return;
  try {
    const seen = JSON.parse(localStorage.getItem('memoking.stickerHintSeen') ?? '[]');
    if (seen.includes('list-crown')) return;
    localStorage.setItem('memoking.stickerHintSeen', JSON.stringify([...seen, 'list-crown']));
  } catch {
    // 기억 못 하면 다음에 한 번 더 볼 뿐
  }
  flashStatus('왕관을 누르면 떼어져요. 목록이 다시 다른 창 아래로 갈 수 있어요');
});
Promise.all([api.win.listOnTop(), api.win.listCrownDocked?.() ?? false]).then(([on, docked]) => {
  crownDocked = Boolean(docked);
  showListTop(on, false);
});
// ---------- 휴지통 ----------
const trashEl = {
  dialog: $('trash-dialog'), list: $('trash-list'), empty: $('trash-empty'), note: $('trash-note'), clear: $('trash-clear'), search: $('trash-search'),
};
// 휴지통 검색: 제목 · 미리보기 · 본문(앞 1500자, trash:preview) — 본문은 처음 찾을 때 한 번만 읽어 둔다
let trashBodies = null;
async function filterTrash() {
  const match = textMatcher(trashEl.search.value);
  const rows = [...trashEl.list.children];
  if (trashEl.search.value.trim()) {
    trashBodies ??= Promise.all(rows.map((li) => api.trash.preview(li.dataset.name).catch(() => '')))
      .then((bodies) => new Map(rows.map((li, i) => [li.dataset.name, bodies[i] ?? ''])));
  }
  const bodies = trashBodies && (await trashBodies);
  let shown = 0;
  for (const li of rows) {
    li.hidden = !match(li.querySelector('.trash-text').textContent, bodies?.get(li.dataset.name));
    if (!li.hidden) shown++;
  }
  trashEl.search.hidden = rows.length === 0;
  trashEl.empty.hidden = shown > 0;
  trashEl.empty.textContent = rows.length ? '찾는 메모가 없어요.' : '휴지통이 비어 있어요.';
}
trashEl.search.addEventListener('input', filterTrash);
const DAYS_LABEL = { 7: '7일', 30: '30일', 90: '90일', 365: '1년' };
const agoText = (iso) => daysAgoText(iso);

// 설정·휴지통처럼 둘러보는 창: 열 때 창 자체에 포커스 (첫 단추에 굵은 포커스 테두리가 먼저 생기지 않게, Tab 을 누르면 첫 단추부터)
// 설정·휴지통·알림 모을 앱 창: 위 오른쪽 × 로 닫기 (긴 설정을 끝까지 내려가지 않아도 되게, Esc 도 그대로)
document.addEventListener('click', (e) => e.target.closest('[data-dialog-close]')?.closest('dialog')?.close());
// 설정의 › 줄(휴지통 · 단축키 · 받기): 줄 어디를 눌러도 그 단추 — CSS 덮개(::after)가 안 먹는 WebView 에서도 (휴대폰 app.js 와 같이)
document.addEventListener('click', (e) => {
  const act = e.target.closest('.setting-row.nav-row')?.querySelector(':scope > .nav-act');
  if (!act || act.disabled || e.target.closest('button, a, input, select')) return;
  act.click();
});
function openPanelDialog(dialog) {
  dialog.tabIndex = -1;
  dialog.showModal();
  dialog.focus();
}
async function renderTrash() {
  const [items, s] = await Promise.all([api.trash.list(), api.settings.get()]);
  $('trash-count').textContent = items.length ? `· ${items.length}개` : '';
  trashEl.note.textContent = s.trashDays > 0
    ? `삭제한 메모는 여기에 있다가 ${DAYS_LABEL[s.trashDays] ?? `${s.trashDays}일`}이 지나면 저절로 삭제돼요.`
    : '삭제한 메모는 직접 삭제할 때까지 여기에 있어요.';
  trashEl.clear.disabled = items.length === 0;
  trashBodies = null;
  trashEl.list.replaceChildren(...items.map((t) => {
    const li = document.createElement('li');
    li.className = 'trash-row';
    li.dataset.color = t.color;
    li.dataset.name = t.name;
    const dot = document.createElement('span');
    dot.className = 'row-dot';
    const text = document.createElement('div');
    text.className = 'trash-text';
    const title = document.createElement('div');
    title.className = 'trash-title';
    title.textContent = t.title;
    const sub = document.createElement('div');
    sub.className = 'trash-sub';
    // 저절로 비우는 휴지통이면 남은 날도 (언제 사라지는지 몰라 불안하지 않게)
    const left = s.trashDays > 0 ? Math.ceil(s.trashDays - (Date.now() - Date.parse(t.deletedAt)) / 86400e3) : null;
    const leftText = left == null || Number.isNaN(left) ? '' : left <= 1 ? '곧 영구 삭제' : `${left}일 뒤 영구 삭제`;
    sub.textContent = [`${agoText(t.deletedAt)} 지움`, leftText, t.preview].filter(Boolean).join(', ');
    text.append(title, sub);
    const restore = document.createElement('button');
    restore.className = 'btn trash-restore';
    restore.dataset.restore = t.name;
    restore.textContent = '되살리기';
    const remove = document.createElement('button');
    remove.className = 'icon-btn danger trash-remove';
    remove.dataset.remove = t.name;
    remove.title = '영구 삭제';
    remove.setAttribute('aria-label', `${t.title} 영구 삭제`);
    remove.append(icon('trash'));
    li.append(dot, text, restore, remove);
    return li;
  }));
  await filterTrash();
}
async function refreshTrashCount() {
  const items = await api.trash.list();
  $('trash-count').textContent = items.length ? `· ${items.length}개` : '';
}
// 목록의 "검색 결과 없음" → 휴지통을 같은 검색어로 (설정을 거치지 않으니 닫으면 목록으로)
async function openTrash(query) {
  trashEl.search.value = query;
  await renderTrash();
  openPanelDialog(trashEl.dialog);
}
$('trash-btn').addEventListener('click', async () => {
  trashEl.search.value = '';
  await busyWhile($('trash-btn'), renderTrash());
  el.settings.close();
  openPanelDialog(trashEl.dialog);
  // 설정에서 왔으면 휴지통을 닫을 때 설정으로 돌아간다 (막다른 길이 되지 않게)
  trashEl.dialog.addEventListener('close', () => openPanelDialog(el.settings), { once: true });
});
$('trash-close').addEventListener('click', () => trashEl.dialog.close());
trashEl.list.addEventListener('click', async (e) => {
  // 줄(제목 · 미리보기)을 누르면 글을 더 펼쳐 본다 — 되살리기 전에 무엇인지 알게
  const text = e.target.closest('.trash-text');
  if (text) {
    const row = text.closest('.trash-row');
    const open = row.querySelector('.trash-body');
    if (open) return open.remove();
    const body = document.createElement('div');
    body.className = 'trash-body';
    body.textContent = (await api.trash.preview(row.dataset.name).catch(() => null)) || '(내용이 없어요)';
    text.append(body);
    return;
  }
  const restore = e.target.closest('[data-restore]');
  if (restore) {
    restore.disabled = true;
    try {
      await api.trash.restore(restore.dataset.restore);
    } catch (err) {
      await confirmDialog(`메모를 되살리지 못했어요.\n${err?.message ?? ''}`.trim(), '확인'); // 예전: 단추만 잠기고 아무 말이 없었다
    }
    return renderTrash();
  }
  const remove = e.target.closest('[data-remove]');
  if (!remove) return;
  const title = remove.closest('.trash-row').querySelector('.trash-title').textContent;
  if (await confirmDialog(`"${title}" 메모를 영구 삭제할까요?\n되돌릴 수 없어요.`, '영구 삭제')) {
    await api.trash.remove(remove.dataset.remove);
    renderTrash();
  }
});
trashEl.clear.addEventListener('click', async () => {
  const n = trashEl.list.children.length;
  if (await confirmDialog(`휴지통의 메모 ${n}개를 모두 영구 삭제할까요?\n되돌릴 수 없어요.`, '휴지통 비우기')) {
    await api.trash.empty();
    renderTrash();
  }
});
$('trash-days').addEventListener('change', async (e) => {
  const s = await api.settings.setTrashDays(Number(e.target.value));
  e.target.value = String(s.trashDays);
  refreshTrashCount();
});

// 문제 보내기: 최근 오류 기록을 붙인 새 메일 (전체 기록은 클립보드에) — 보낼지는 사용자가
$('report-btn').addEventListener('click', async () => {
  const r = await api.reportProblem?.();
  $('report-btn').textContent = r?.ok ? '메일 앱을 열었어요 · 기록은 클립보드에' : '메일 앱을 열지 못했어요';
  setTimeout(() => ($('report-btn').textContent = '문제 보내기'), 4000);
});
$('tutorial-btn').addEventListener('click', () => {
  el.settings.close();
  api.tutorial.start();
});
// 처음 한 번만 뜨던 작은 안내(hints.js · 왕관/테이프 안내)를 다시 — 지나간 안내를 다시 볼 길 (모든 창이 같은 기억을 쓴다)
$('hints-reset').addEventListener('click', () => {
  try {
    for (const k of ['memoking.hints', 'memoking.stickerHintSeen']) localStorage.removeItem(k);
  } catch {
    // 기억을 못 지우면 그대로
  }
  flashStatus('작은 안내를 그 상황이 되면 다시 보여 드릴게요');
});
applyInfo(await api.info());
// 업데이트 뒤 한 번: 개선된 점 (메인이 한 번만 준다)
api.whatsNew?.().then((n) => {
  if (!n?.items?.length || !$('whatsnew-dialog')) return;
  $('whatsnew-title').textContent = `v${n.version}으로 업데이트했어요`;
  $('whatsnew-list').replaceChildren(...n.items.map((it) => Object.assign(document.createElement('li'), { textContent: it.title })));
  $('whatsnew-dialog').showModal();
}, () => {});
$('whatsnew-ok')?.addEventListener('click', () => $('whatsnew-dialog').close());
if (api.drive) drivePanel = setupDrivePanel({ api, onVault: (info) => applyInfo(info), confirm: confirmDialog, showFiles: (files) => showOnlyFiles(files),
  memoFiles: () => (state.memos.length ? new Set(state.memos.map((m) => String(m.file ?? '').replace(/\\/g, '/'))) : null) });
{
  const s = await api.settings.get().catch(() => null);
  state.workLife = s?.workLife === true;
  state.mode = state.workLife ? validMode(s?.mode) : 'life';
}
showMode();
for (const b of document.querySelectorAll('#mode-switch [data-mode]')) b.addEventListener('click', () => setMode(b.dataset.mode));
// 다른 곳에서 모드 · 나누기가 바뀜 (업무 시간 시계 · 설정)
api.on('mode:changed', ({ mode, enabled } = {}) => {
  const next = enabled ? validMode(mode) : 'life';
  if (next === state.mode && Boolean(enabled) === state.workLife) return;
  state.workLife = Boolean(enabled);
  state.mode = next;
  withViewTransition(() => {
    showMode({ later: true });
    render();
    remindersTab.modeChanged();
  }).then(syncSwitch);
});
// 처음 그리기에서 오류가 나도 아래 준비(탭 · 준비 끝 표시)는 이어 간다 — 오류는 기록만 (문제 보내기에 남는다).
//   예전엔 카드 그리기 오류 하나로 폴더 · 메모가 통째로 비었다 (1.2.2)
await refresh().catch(reportError);
showMode();
// 설정 파일이 깨져 새로 시작했으면: 메모 폴더가 기본 폴더로 바뀌어 메모가 사라진 것처럼 보인다 → 쓰던 폴더를 고르게
if (state.info?.settingsReset) {
  showUndoBar('설정을 읽지 못해 새로 시작했어요. 쓰던 메모 폴더가 따로 있으면 골라 주세요', async () => applyInfo(await api.vault.choose()), { label: '폴더 고르기', ms: 30_000 });
}
// 창을 닫으며 저장하지 못해 따로 남긴 글이 있으면: 한 번에 메모로 되살리기 (예전: 앱 폴더의 파일을 찾아 직접 붙여 넣어야 했다)
api.recovered?.count().then((n) => {
  if (!n || state.info?.settingsReset) return; // 설정 안내를 덮지 않게 (다음에 켤 때 다시 알린다)
  showUndoBar(`저장하지 못한 글 ${n}개를 따로 남겨 뒀어요`, async () => {
    const back = await api.recovered.restore().catch(() => 0);
    flashStatus(back ? `메모 ${back}개로 되살렸어요` : '되살리지 못했어요. 메모 폴더를 확인하고 다시 해 주세요');
  }, { label: '되살리기', ms: 20_000 });
}, () => {});
await remindersTab.refresh().catch(reportError);
showTab(new URLSearchParams(location.search).get('tab') ?? 'memos');
void takeMagicSchedules(); // 켜지는 동안 매직키가 넘긴 일정
document.documentElement.dataset.ready = 'true';
liftBoot();

// 고르기 칸(role=radiogroup): 칸마다 radio, 화살표로 고르기 (dom.js)
radioGroups();

// ---------- 자동 업데이트 (desktop-rs/app/src/services.rs) ----------
// 새 버전: 바뀐 점을 보여 주고 받기 → 진행률 → 다 받으면 "지금 재시작" / "나중에 (끝낼 때 설치)".
//   "나중에" 를 고른 버전은 24시간 다시 묻지 않는다 (main 이 기억). 설정 › 업데이트 확인 은 숨겨 둔 버전도 다시 보여 준다
const updateEl = {
  dialog: $('update-dialog'), title: $('update-title'), version: $('update-version'), notes: $('update-notes'),
  progress: $('update-progress'), fill: $('update-bar-fill'), progressText: $('update-progress-text'), error: $('update-error'),
  later: $('update-later'), go: $('update-go'), note: $('update-note'), current: $('update-current'), check: $('update-check'),
};
const mb = (n) => `${(n / 1048576).toFixed(1)}MB`;
let updateSt = { status: 'idle' };

function showUpdateRow(st) {
  updateEl.current.textContent = st.current ? `v${st.current}` : '';
  const text = {
    idle: UI.updWait,
    checking: UI.updChecking,
    latest: UI.updLatest,
    dev: '개발 중에는 확인하지 않아요',
    available: `새 버전 v${st.version}이 나왔어요`,
    downloading: UI.updDownloading,
    ready: `v${st.version}을 받아 뒀어요. 끝낼 때도 설치돼요`,
    error: st.message ?? '',
  }[st.status] ?? '';
  updateEl.note.textContent = text;
  updateEl.note.classList.toggle('warn', st.status === 'error');
  // 단추: 최신이면 초록 "최신 버전", 새 버전이 있으면 노랑 "업데이트" (누르면 바뀐 점 · 받기), 받는 중 · 받아 둠도 그 자리에서
  const label = {
    checking: UI.updCheckingShort,
    latest: UI.updLatestShort,
    available: `업데이트 v${st.version}`,
    downloading: `받는 중 ${st.percent ?? 0}%`,
    ready: '재시작해서 설치',
  }[st.status];
  updateEl.check.dataset.state = label ? st.status : 'idle';
  updateEl.check.textContent = label ?? UI.updCheck;
  updateEl.check.classList.toggle('primary', st.status === 'available' || st.status === 'ready'); // 노랑 (기본 단추 모양)
  updateEl.check.title = { latest: '눌러서 다시 확인', available: '다시 확인한 뒤 바뀐 점을 보고 받아요', ready: '쓰던 메모를 저장하고 다시 시작해 설치해요' }[st.status] ?? '';
  updateEl.check.disabled = st.status === 'checking';
}

function renderUpdateDialog(st, fresh = false) {
  const ready = st.status === 'ready';
  const downloading = st.status === 'downloading';
  updateEl.title.textContent = ready ? UI.updReady : UI.updNew;
  // "v0.44.0 → v0.45.0": 지금 버전은 흐리게, 새 버전은 또렷하게 (화면 읽기 프로그램에는 "에서 로" 로 읽힌다)
  const from = document.createElement('span');
  from.className = 'from';
  from.textContent = `v${st.current ?? ''}`;
  const arrow = document.createElement('span');
  arrow.className = 'arrow';
  arrow.setAttribute('aria-hidden', 'true');
  arrow.textContent = '→';
  const to = document.createElement('span');
  to.className = 'to';
  to.textContent = `v${st.version ?? ''}`;
  updateEl.version.replaceChildren(from, arrow, to);
  updateEl.version.setAttribute('aria-label', `지금 ${from.textContent}에서 ${to.textContent}으로`);
  // 바뀐 점은 창을 열 때 · 버전이 바뀔 때만 다시 그린다 (받는 중 진행률마다 다시 그리면 글이 맨 위로 튀었다)
  const notesKey = `${st.version}\n${st.notes}`;
  if (fresh || updateEl.notes.dataset.key !== notesKey) {
    updateEl.notes.dataset.key = notesKey;
    renderReleaseNotes(updateEl.notes, st.notes);
    updateEl.notes.scrollTop = 0;
  }
  updateEl.progress.hidden = !downloading;
  updateEl.fill.style.transform = `scaleX(${Math.max(0, Math.min(100, st.percent ?? 0)) / 100})`;
  updateEl.progressText.textContent = downloading
    ? `${st.percent ?? 0}%${st.total ? ` · ${mb(st.transferred ?? 0)} / ${mb(st.total)}` : ''}${st.bytesPerSecond ? ` · 초당 ${mb(st.bytesPerSecond)}` : ''}`
    : '';
  updateEl.error.hidden = st.status !== 'error';
  updateEl.error.textContent = st.status === 'error' ? st.message ?? '' : '';
  updateEl.go.textContent = ready && st.restarting ? '곧 다시 시작해요' : ready ? '지금 재시작' : downloading ? '받는 중' : st.status === 'error' ? '다시 확인' : '받기';
  updateEl.go.disabled = downloading || Boolean(ready && st.restarting); // 받기를 누른 것은 다 받으면 저절로 설치하고 다시 켠다 (updater.js)
  if (downloading) updateEl.progressText.textContent += ' · 다 받으면 다시 시작해요';
  updateEl.later.textContent = ready ? '나중에 (끝낼 때 설치)' : downloading ? UI.updCloseKeep : '나중에';
}

function onUpdate(st, { open = false } = {}) {
  updateSt = st ?? updateSt;
  showUpdateRow(updateSt);
  if (updateEl.dialog.open || open) renderUpdateDialog(updateSt, open && !updateEl.dialog.open);
  if (open && !updateEl.dialog.open) updateEl.dialog.showModal();
}

api.on('update:state', (st) => onUpdate(st));
api.on('update:available', (st) => onUpdate(st, { open: true }));
api.on('update:ready', (st) => onUpdate(st, { open: true }));
updateEl.check.addEventListener('click', async () => {
  if (updateSt.status === 'ready') return api.update.install(); // 받아 둔 것: 메모를 저장하고 바로 재시작
  if (updateSt.status === 'downloading') return onUpdate(updateSt, { open: true }); // 진행률
  // 그 밖(새 버전이 있어도): 다시 확인하고 — 더 새 버전이 나왔거나 내려갔을 수 있다 — 새 버전이면 바뀐 점
  const before = updateSt;
  onUpdate({ ...updateSt, status: 'checking' });
  let st;
  try {
    st = await api.update.check();
  } catch {
    st = { ...before, status: 'error', message: '업데이트를 확인하지 못했어요. 잠시 뒤 다시 눌러 주세요' };
  }
  onUpdate(st, { open: st.status === 'available' || st.status === 'ready' });
});
updateEl.go.addEventListener('click', async () => {
  if (updateSt.status === 'ready') return api.update.install(); // 쓰던 메모를 저장하고 다시 시작
  if (updateSt.status === 'error') {
    const st = await api.update.check();
    if (st.status === 'available' || st.status === 'ready' || st.status === 'error') return onUpdate(st, { open: true });
    updateEl.dialog.close(); // 최신이거나 확인 중 — 받을 것이 없으니 대화 상자를 닫고 설정 칸에만
    return onUpdate(st);
  }
  onUpdate(await api.update.download());
});
updateEl.later.addEventListener('click', async () => {
  if (updateSt.status !== 'downloading') onUpdate(await api.update.later());
  updateEl.dialog.close();
});
// 목록 창을 열 때: 숨기지 않은 새 버전 · 받아 둔 업데이트가 있으면 (알림을 눌러 열었을 때 등)
api.update.state().then((st) => onUpdate(st, { open: st.ask }), () => {});

// 켤 때 로딩 화면 (index.html #boot): 목록이 준비됐고, 열어 둔 메모 창들도 함께 뜰 때(메인의 app:ready) 걷는다 — 기다릴 것이 없으면 바로
function liftBoot() {
  const boot = document.getElementById('boot');
  if (!boot) return;
  let off = () => {};
  const done = () => {
    if (!boot.isConnected || boot.classList.contains('done')) return;
    off();
    boot.classList.add('done');
    setTimeout(() => boot.remove(), 300);
  };
  off = api.on?.('app:ready', done) ?? off;
  Promise.resolve(api.app?.restoring?.()).then((r) => !r && done(), done);
  setTimeout(done, 4000); // 안전망 (메인이 알리지 못해도 목록은 쓸 수 있게)
}
