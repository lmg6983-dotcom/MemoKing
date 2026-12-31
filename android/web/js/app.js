// 메모킹 안드로이드 — 시작, 화면 바꾸기, 설정·휴지통, 다른 앱에서 받은 것, 예약 알림
import { daysAgoText } from '../../app/js/core/time.js';
import { clampPrintScale, clampMarginMm, MARGINS, PAPERS, RATIOS, pageSize, keepRatio, clampMm } from '../../app/js/core/pdf-page.js';
import { trashedText } from '../../app/js/core/format.js';
import { textMatcher } from '../../app/js/core/text-match.js';
import { injectIcons, icon } from '../../app/js/icons.js';
import { normalizeReminder } from '../../app/js/core/reminders.js';
import { FeedStore, feedResponseText, MAX_FEED_BYTES, normalizeCals } from '../../app/js/core/calendar-feed-list.js';
import { caldavIcs } from '../../app/js/core/caldav.js';
import { extractTitle, isBlankBody, COLORS, COLOR_NAMES, toLocalIso } from '../../app/js/core/memo-file.js';
import { seedTutorialSandbox } from '../../app/js/core/tutorial.js';
import { loneUrl } from '../../app/js/core/link-preview.js';
import { shareText } from '../../app/js/core/share-text.js';
import { importText, isTextDocument, stripFrontMatter } from '../../app/js/core/markdown-import.js';
import { mediaKind } from '../../app/js/media.js';
import { vocabularyFrom, fixTranscript } from '../../app/js/core/transcript-fix.js';
import { voiceCardMarkdown, attachTranscript, recordingWhen } from '../../app/js/core/voice-card.js';
import { native, call, on, setBackHandler, drive, history, fs, setSandbox, awayForPick } from './native.js';
import { matchesQuery } from '../../app/js/core/notifications.js';
import { startConnect, renderStatus as renderDrive, syncNow } from './drive.js';
import { Vault } from './vault.js';
import { writeDevice, inboxTurn } from './device.js';
import { processSheet } from './sheet-inbox.js';
import { LinkPreviews } from './web-fetch.js';
import { createAlarms } from './alarms.js';
import { injectMobileIcons } from './m-icons.js';
import { app } from './state.js';
import { openSheet, closeSheet, closeTopSheet, closeAllSheets, sheetOpen, toast, copiedToast, confirmDialog, closeConfirm, cancelTopDialog, matchChrome, isTwoPane } from './ui.js';
import * as recorder from './recorder.js';
import { renderMemoImages } from '../../app/js/share-image.js';
import * as widgets from './widgets.js';
import { lockDialog } from '../../app/js/lock-ui.js';
import { newLockSession } from '../../app/js/core/memo-lock.js';
import { pickHandoff, recentlyUpdated, handoffText } from '../../app/js/core/handoff.js';
import * as list from './list-view.js';
import { pickSecretFolder } from '../../app/js/secret-ui.js';
import { isSecretId, parseSecretId } from '../../app/js/core/secret-folders.js';
import { setupUpdates, checkForUpdate, refreshUpdateRow } from './updates.js';
import * as note from './note-view.js';
import { setupTutorial, maybeStartTutorial, startTutorial, tutEvent, tutorialWaitsFor, tutorialBack } from './tutorial.js';
import * as panes from './panes.js';
import { attachSliders } from '../../app/js/seg-slider.js';
import { printHtml, pagePx, pageFullPx } from './print-html.js';
import { originalFileOf } from '../../app/js/core/conflicts.js';
import { fitPages, spaceBreaks } from '../../app/js/print-fit.js';
import { haptic, reduceMotion, radioGroups } from '../../app/js/dom.js';
import { renderVersions } from '../../app/js/versions-view.js';
import { openMemoryDay, dayText } from '../../app/js/memory-day.js';
import { memoMode, otherMode, moveLabel, MODE_LABEL } from '../../app/js/core/modes.js';
import { folderOf } from '../../app/js/core/folders.js';
import { renderWorkSettings } from '../../app/js/work-settings.js';
import { workHours, saveWorkHours } from './work-mode.js';
import { UI } from '../../app/js/core/ui-text.js';

const $ = (x) => document.getElementById(x);

// 공용 코드(app/js/media.js)가 첨부 주소를 만들 때 쓴다
window.memoking = { ...window.memoking, platform: 'android', vaultBase: `${location.origin}/vault/`, posterBase: `${location.origin}/poster/`, historyBase: `${location.origin}/history/` };

injectIcons();
attachSliders(); // 탭·고르기 칸: 선택 표시가 미끄러진다
// 켜기 · 끄기 스위치를 바꾸면 손끝에 짧게 (화면만 바뀌면 눌렸는지 손으로 알기 어렵다)
document.addEventListener('change', (e) => {
  if (e.target instanceof HTMLInputElement && e.target.classList.contains('switch')) haptic(6);
});
injectMobileIcons();

// ---------- 일정 탭의 다른 캘린더 (list-reminders.js 가 씀) ----------
// 구독 주소 · CalDAV 비밀번호는 비밀(누구나 그 캘린더를 볼 수 있음)이라 메모 폴더(Drive 동기화)가 아니라 이 휴대폰에만 둔다
const FEEDS_KEY = 'memoking.calendarFeeds';
const DEVICE_KEY = 'memoking.deviceCalendar';
const DEVICE_CALS_KEY = 'memoking.deviceCalendars'; // 캘린더 ID → { on, color } (휴대폰 캘린더별 켜기 · 색)
const FEED_CACHE_MAX = 400 * 1024; // 이보다 큰 캘린더는 앱을 켤 때마다 다시 받는다
const lsGet = (k) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const lsSet = (k, v) => {
  try {
    if (v == null) localStorage.removeItem(k);
    else localStorage.setItem(k, v);
  } catch {
    // 저장 공간이 꽉 참 — 다음에 다시 받는다
  }
};
// 예전(0.27.0)의 Google 캘린더 상호 동기화는 없앴다 — 그 설정만 지운다 (Google 의 "메모킹" 캘린더는 그대로)
for (const k of ['memoking.gcal', 'memoking.gcalDevice', 'memoking.gcalMine']) lsSet(k, null);

// 앱의 인터넷 요청: 안드로이드가 준 영어 오류("Unable to resolve host ...")는 알기 쉬운 한국어로 (PC 와 같은 문구)
//   앱이 쓴 한국어 오류(너무 큰 파일 등)는 그대로
async function netCall(method, args) {
  try {
    return await call(method, args);
  } catch (err) {
    if (/[가-힣]/.test(err?.message ?? '')) throw err;
    throw new Error('캘린더 서버에 연결하지 못했어요 (인터넷 확인)');
  }
}

function calendarApi() {
  const mem = new Map(); // id → { url, text, at }
  const cacheKey = (id) => `memoking.calendarFeed.${id}`;
  // 받는 규칙(15분 · 겹쳐 받지 않기 · 끊은 구독은 남기지 않기)은 PC 와 같은 FeedStore
  const store = new FeedStore({
    getList: () => {
      try {
        return JSON.parse(lsGet(FEEDS_KEY) ?? '[]');
      } catch {
        return [];
      }
    },
    setList: (list) => lsSet(FEEDS_KEY, JSON.stringify(list)),
    download: async (url, feed) => {
      // CalDAV 계정(네이버 캘린더): PROPFIND · REPORT 는 앱(Http.dav)이 보낸다
      if (feed?.user) return caldavIcs(feed, (u, init) => netCall('dav', { url: u, ...init, limit: MAX_FEED_BYTES }));
      const res = await netCall('http', { url, accept: 'text/calendar, */*;q=0.5', limit: MAX_FEED_BYTES, timeout: 20_000 });
      return feedResponseText(res.status, new TextDecoder().decode(Uint8Array.from(res.latin1 ?? '', (c) => c.charCodeAt(0) & 0xff)));
    },
    cache: {
      read: (f) => {
        if (!mem.has(f.id)) {
          try {
            const c = JSON.parse(lsGet(cacheKey(f.id)) ?? 'null');
            if (c) mem.set(f.id, c);
          } catch {
            // 깨진 저장 — 다시 받는다
          }
        }
        return mem.get(f.id) ?? null;
      },
      write: (f, entry) => {
        mem.set(f.id, entry);
        // 다시 켰을 때 · 인터넷이 없을 때 보이게 작은 캘린더만 저장 (localStorage 는 몇 MB 뿐 — 다른 설정을 밀어내지 않게)
        lsSet(cacheKey(f.id), entry.text.length <= FEED_CACHE_MAX ? JSON.stringify(entry) : null);
      },
      remove: (id) => {
        mem.delete(id);
        lsSet(cacheKey(id), null);
      },
    },
  });
  return {
    feeds: async () => store.list(),
    setFeeds: async (list) => store.save(list),
    fetch: (id, force = false) => store.get(id, { force }),
    openUrl: (url) => call('openUrl', { url }), // 일정 속 주소 (회의 링크 등)
    // 휴대폰 캘린더 (삼성 캘린더 · Google 캘린더 등 — 안드로이드 CalendarContract)
    device: {
      enabled: () => lsGet(DEVICE_KEY) === '1',
      // 켜기: 권한을 물어 허용해야 켜짐 → 켜졌는가
      setEnabled: async (on) => {
        if (!on) {
          lsSet(DEVICE_KEY, null);
          return false;
        }
        const granted = await call('calendarPermission').catch(() => false);
        lsSet(DEVICE_KEY, granted ? '1' : null);
        return Boolean(granted);
      },
      // 이 휴대폰의 캘린더 목록 · 캘린더별 설정
      list: async () => (await call('calendarList')).calendars ?? [],
      prefs: () => {
        try {
          return normalizeCals(JSON.parse(lsGet(DEVICE_CALS_KEY) ?? 'null')) ?? {};
        } catch {
          return {};
        }
      },
      setPrefs: (prefs) => lsSet(DEVICE_CALS_KEY, JSON.stringify(normalizeCals(prefs) ?? {})),
      // 그 일정을 캘린더 앱(삼성 캘린더 · Google 캘린더)에서 연다
      open: (e) => call('calendarOpen', { id: e.deviceId, begin: e.rawStart ?? e.start.getTime(), end: e.rawEnd ?? e.end.getTime() }),
      events: async (from, to) => {
        const res = await call('calendarEvents', { from: from.getTime(), to: to.getTime() });
        if (!res.granted) lsSet(DEVICE_KEY, null); // 설정에서 권한을 거둬 갔다
        return res;
      },
    },
  };
}

// ---------- 데스크탑 모양의 API (reminder-panel.js · list-reminders.js 가 씀) ----------

app.api = {
  reminders: {
    set: async (memoId, next) => app.setReminders(memoId ?? note.currentId(), next),
    all: async () => app.vault?.allReminders() ?? [],
    // 일정 탭 달력에서 바로 만들기 (PC 의 reminders:add 와 같음): 고른 메모, 없으면 일정 이름으로 새 메모
    //   body: 새 메모의 본문 (다른 캘린더 일정 가져오기 — 달력 그림 · 장소 · 설명). 없으면 "# 일정 이름" 만
    add: async (memoId, reminder, newTitle, body) => {
      if (!app.vault) return null;
      let id = memoId;
      if (!id) {
        const title = String(newTitle ?? '').replace(/\s+/g, ' ').trim().slice(0, 80) || '새 일정';
        id = app.vault.import({ body: typeof body === 'string' && /^# \S/.test(body) ? body.slice(0, 20000) : `# ${title}\n` });
      }
      const memo = id ? app.vault.get(id) : null;
      if (!memo) throw new Error(UI.memoPickAgain);
      app.setReminders(id, [...(memo.reminders ?? []), reminder]);
      list.refresh();
      return id;
    },
  },
  memos: {
    list: async () => app.vault?.list() ?? [],
    search: async (query) => app.vault?.search(String(query ?? '')) ?? [],
  },
  // 첨부 저장 (PC 의 attachments.save 와 같음) — 가져온 일정의 달력 그림
  attachments: { save: async (bytes, ext) => (app.vault ? app.vault.saveAttachment(bytes, ext) : null) },
  // 일정 탭이 함께 보는 다른 캘린더 — .ics 구독(이 휴대폰에만 저장) · 휴대폰 캘린더(삼성 캘린더 · Google 캘린더)
  calendars: calendarApi(),
  memo: { open: (id) => app.openMemo(id) },
  copyText: async (text) => {
    native.copyText(text);
    copiedToast('복사했어요');
  },
  // 알림 보관함 (app/js/list-history.js 가 씀) — 거르기·검색은 여기서
  history: {
    list: async ({ query = '', app: appName = '' } = {}) => {
      const { enabled, granted, entries } = history.all();
      const counts = new Map();
      for (const e of entries) counts.set(e.app, (counts.get(e.app) ?? 0) + 1);
      const shown = entries.filter((e) => (!appName || e.app === appName) && matchesQuery(e, query));
      return {
        enabled: enabled && granted,
        total: entries.length,
        apps: [...counts].sort((a, b) => b[1] - a[1]).map(([name, count]) => ({ name, count })),
        entries: shown.slice(0, 500),
      };
    },
    setEnabled: async (on) => enableHistory(on),
    remove: async (id) => {
      history.remove(id);
      list.refreshHistory();
    },
    clear: async () => {
      history.clear();
      list.refreshHistory();
    },
    // 이 앱 알림 그만 모으기 (보관함의 알림을 펼친 곳)
    block: async (e) => {
      await blockApp(e.appId, e.app);
      list.refreshHistory();
    },
    toMemo: async (id) => {
      const e = history.all().entries.find((x) => x.id === id);
      if (!e || !app.vault) return null;
      const when = new Date(e.time).toLocaleString('ko-KR');
      const memoId = app.vault.import({ body: `# ${e.title || e.app}\n\n${e.body ? `${e.body}\n\n` : ''}> ${e.app} 알림, ${when}` });
      await app.openMemo(memoId);
      toast('알림으로 메모를 만들었어요');
      return memoId;
    },
  },
};

// 알림 모아두기 켜기: 안드로이드 설정의 "알림 접근" 을 허용해야 한다 (켜고 돌아오면 바로 시작)
async function enableHistory(on) {
  const granted = history.setEnabled(on);
  if (on && !granted) {
    toast('설정에서 "메모킹" 알림 접근을 켜 주세요');
    await call('historyPermission').catch(() => {});
  }
  list.refreshHistory();
  refreshHistoryRow();
  return granted;
}

// 앱 하나를 더 모으지 않기: 이미 모은 것도 지울지 묻는다
async function blockApp(appId, appName) {
  if (!(await confirmDialog(`${appName} 알림을 더 이상 보관하지 않을까요?\n알림 보관함의 모을 앱에서 다시 켤 수 있어요.`, '보관 중지'))) return false;
  const count = history.all().entries.filter((x) => x.appId === appId && x.source !== 'memoking').length;
  const remove = count > 0 && await confirmDialog(`보관된 ${appName} 알림 ${count}개도 삭제할까요?`, '삭제', { cancelLabel: '남겨 두기' });
  const removed = history.block(appId, appName, remove);
  toast(removed ? `${appName} 알림 보관을 멈추고 ${removed}개를 삭제했어요` : `${appName} 알림을 더 이상 보관하지 않아요`);
  return true;
}

// 알림 모을 앱 고르기: 지금까지 알림이 온 앱 + 끈 앱, 앱마다 스위치
function renderApps() {
  const { entries, blocked } = history.all();
  const apps = new Map();
  for (const e of entries) {
    if (e.source === 'memoking') continue;
    const a = apps.get(e.appId) ?? { appId: e.appId, app: e.app, image: e.image, count: 0 };
    a.count++;
    apps.set(e.appId, a);
  }
  for (const [appId, app] of Object.entries(blocked ?? {})) if (!apps.has(appId)) apps.set(appId, { appId, app, image: `${appId}.png`, count: 0 });
  const rows = [...apps.values()].sort((a, b) => b.count - a.count || a.app.localeCompare(b.app, 'ko'));
  $('apps-empty').hidden = rows.length > 0;
  $('apps-list').replaceChildren(...rows.map((a) => {
    const off = Boolean(blocked?.[a.appId]);
    const li = document.createElement('li');
    const row = document.createElement('label'); // 줄 어디를 눌러도 스위치 (스위치만 누르기에는 작다)
    row.className = `app-row${off ? ' off' : ''}`;
    const img = document.createElement('img');
    img.className = 'avatar';
    img.alt = '';
    img.src = `${window.memoking.historyBase}${encodeURIComponent(a.image ?? `${a.appId}.png`)}`;
    img.onerror = () => {
      const letter = document.createElement('span');
      letter.className = 'avatar letter';
      letter.textContent = (a.app || '?').charAt(0).toUpperCase();
      let h = 0;
      for (const ch of a.app) h = (h * 31 + ch.codePointAt(0)) % 360;
      letter.style.background = `hsl(${h} 55% 50%)`;
      img.replaceWith(letter);
    };
    const name = document.createElement('span');
    name.className = 'app-name';
    const b = document.createElement('b');
    b.textContent = a.app;
    const small = document.createElement('small');
    small.textContent = off ? UI.noHistory : `알림 ${a.count}개 보관 중`;
    name.append(b, small);
    const sw = document.createElement('input');
    sw.type = 'checkbox';
    sw.className = 'switch';
    sw.checked = !off;
    sw.setAttribute('aria-label', `${a.app} 알림 모으기`);
    sw.addEventListener('change', async () => {
      if (sw.checked) {
        history.unblock(a.appId);
        toast(`${a.app} 알림을 다시 보관해요`);
      } else if (!(await blockApp(a.appId, a.app))) sw.checked = true;
      renderApps();
      refreshHistoryRow();
      list.refreshHistory();
    });
    row.append(img, name, sw);
    li.append(row);
    return li;
  }));
}

function openAppsSheet() {
  renderApps();
  openSheet($('apps-sheet'));
}
$('history-apps').addEventListener('click', openAppsSheet);
$('history-apps-2').addEventListener('click', openAppsSheet);
// 설정의 "줄 + 오른쪽 단추"(모을 앱 · 휴지통 · 사용법 · 나눠 주기): 줄 어디를 눌러도 그 단추 (단추만 누르기에는 작다)
document.addEventListener('click', (e) => {
  const row = e.target.closest?.('.nav-row');
  const act = row?.querySelector('.nav-act');
  if (!act || act.disabled || e.target.closest('button, a, input, select')) return;
  act.click();
});

function refreshHistoryRow() {
  const { enabled, granted } = history.all();
  $('history-enabled').checked = enabled && granted;
  const blockedCount = Object.keys(history.all().blocked ?? {}).length;
  $('blocked-count').textContent = blockedCount ? `${blockedCount}개 꺼짐` : '';
  $('history-apps-2').disabled = !(enabled && granted); // 모으기가 꺼져 있으면 고를 것이 없다
  $('history-note').textContent = enabled && !granted
    ? '휴대폰 설정에서 "알림 접근"을 허용해 주세요'
    : '알림 보관함 탭에 모아요. 이 휴대폰에만 저장해요'
}

let notifyAsked = false;
app.setReminders = (memoId, next) => {
  if (!app.vault || !memoId || !Array.isArray(next)) return null;
  note.flush(); // 아직 파일이 없는 새 메모면 먼저 저장
  const reminders = next.map((r) => normalizeReminder(r)).filter(Boolean);
  const saved = app.vault.setReminders(memoId, reminders);
  if (!saved) throw new Error(UI.savedElsewhere);
  alarms.schedule();
  alarms.tick(); // 방금 만든 알림이 이미 울릴 때면 바로
  if (!notifyAsked && reminders.some((r) => r.enabled)) {
    notifyAsked = true;
    call('notifyPermission').then((ok) => {
      if (!ok) toast('알림이 꺼져 있어요. 휴대폰 설정에서 메모킹 알림을 켜 주세요.', true);
      refreshNotifyRow();
    }).catch(() => {});
  }
  return saved;
};

// ---------- 예약 알림 ----------

const alarms = createAlarms({
  getVault: () => app.vault,
  getHours: () => (list.workLifeOn() ? workHours() : null), // 퇴근 뒤 Work 알림은 조용히 (나눠 쓸 때만)
  onFire: (memoId, reminder, alarm) => {
    // "메모 띄우기" 알림: 앱이 보이고 있으면 바로 그 메모를 연다
    if (reminder.action === 'open' && !document.hidden) app.openMemo(memoId, { alarm, highlight: true });
  },
});

app.rescheduleAlarms = () => alarms.schedule(); // 업무 시간 설정이 바뀌면 (list-view.js)

// ---------- 화면 바꾸기 ----------

function showSetup(error = '') {
  $('list-screen').hidden = true;
  $('note-screen').hidden = true;
  $('setup').hidden = false;
  $('setup-error').hidden = !error;
  $('setup-error').textContent = error;
  matchChrome($('setup'));
}

app.showList = () => {
  closeAllSheets();
  note.closeNote();
  list.refresh();
  list.show();
  syncPane();
};

// ---------- 비밀 폴더 (vault-secret.js · secret-ui.js) ----------
/** 비밀 폴더를 잠근다 (fid 없으면 모두) — 그 폴더의 메모를 보고 있었으면 목록으로 */
app.lockSecrets = (fid = null) => {
  const cur = note.currentId();
  const curSecret = cur ? app.vault?.get(cur)?.secret : null;
  if (curSecret && (!fid || curSecret === fid)) app.showList();
  if (app.vault?.lockSecrets(fid)) list.refresh();
};
app.confirmDanger = (title, detail, label) => confirmDialog(`${title}\n${detail}`, label);
// 메모 위 막대의 ← (휴대폰: 목록으로) · ≡ (태블릿: 목록을 옆에 꺼내기·넣기)
//   튜토리얼이 "목록으로 돌아가요"를 기다리는 동안은 태블릿도 메모를 닫는다 (옆에 꺼내기만 하면 다음 단계로 못 감)
app.noteBack = () => {
  if (isTwoPane() && !tutorialWaitsFor('note-closed')) panes.toggleList();
  else app.showList();
};
app.workLifeOn = () => list.workLifeOn(); // Work / Life 나누기 (note-view: 메모의 모드 태그)

// 넓은 화면: 메모를 고르지 않았으면 오른쪽에 안내
function syncPane() {
  $('pane-empty').hidden = true; // v0.14.0: 메모가 없으면 목록이 화면 가득 (빈 오른쪽 안내는 쓰지 않음)
  panes.sync();
}
window.addEventListener('memoking:pane', () => {
  syncPane();
  if (note.isOpen() && !isTwoPane()) matchChrome(document.querySelector('#note-screen .bar'));
  else if (!$('list-screen').hidden) matchChrome($('list-screen'));
});

// 태그를 눌러 그 태그의 메모 모아 보기 (연결 패널 · 추천 태그)
app.filterByTag = (name) => {
  closeAllSheets();
  if (!isTwoPane()) note.closeNote();
  list.filterTag(name);
  list.show();
  syncPane();
};

app.openMemo = async (id, options = {}) => {
  if (!app.vault) return;
  // 잠긴 비밀 폴더의 메모 (비밀 메모 알림을 눌렀다 등): 비밀번호부터
  if (isSecretId(id) && !app.vault.get(id)) {
    app.showList();
    return list.openFolder(`secret:${parseSecretId(id).fid}`);
  } // 잠긴 비밀 폴더의 메모: 그 폴더의 비밀번호부터
  // 위젯에 보일 메모를 고르는 중: 목록 카드를 누른 것만 고른 것으로, 다른 길(새 메모·알림 등)로 열면 고르기를 그만둔다
  if (options.fromList && widgets.takePick(id, { toast })) return;
  widgets.cancelPick();
  closeAllSheets();
  // 태블릿: 새로 열면 목록은 숨기고 메모를 가득
  if (isTwoPane()) panes.hideListForMemo();
  $('list-screen').hidden = false; // 메모 뒤에 목록이 있어야 닫을 때 바로 보인다
  list.countView(id); // 목록 "많이 본 순"
  await note.openNote(id, options);
  syncPane();
};

let creatingMemo = false; // 빠르게 두 번 눌러도 새 메모는 하나만
app.newMemo = async ({ color, voice = false, ink = false } = {}) => {
  if (!app.vault || creatingMemo) return null;
  creatingMemo = true;
  setTimeout(() => (creatingMemo = false), 500);
  let pick = color;
  if (!pick) {
    try {
      pick = localStorage.getItem('memoking.newColor') ?? undefined;
    } catch {
      // 기본 노랑
    }
  }
  const id = app.vault.create({ color: pick, folder: list.currentFolder() }); // 보고 있는 폴더에
  await app.openMemo(id, { fresh: true, record: Boolean(voice), ink: Boolean(ink) });
  if (!voice && !ink) tutEvent('memo-created');
  return id;
};

// ---------- 메모 메뉴 (메모 화면 ⋮ · 카드 길게 누르기) ----------

let menuFor = null;
const memoSheet = $('memo-sheet');
const swatches = $('swatches');
for (const color of COLORS) {
  const s = document.createElement('button');
  s.className = 'swatch';
  s.dataset.color = color;
  s.setAttribute('role', 'radio');
  s.setAttribute('aria-label', COLOR_NAMES[color]);
  swatches.append(s);
}

app.memoMenu = (id) => {
  const memo = app.vault?.get(id);
  if (!memo) return;
  menuFor = id;
  const inNote = note.currentId() === id;
  const body = inNote ? note.editorMarkdown() : memo.body;
  $('memo-sheet-title').textContent = isBlankBody(body) ? '새 메모' : extractTitle(body);
  for (const s of swatches.children) s.setAttribute('aria-checked', String(s.dataset.color === memo.color));
  memoSheet.querySelector('[data-memo-action="open"]').hidden = inNote;
  memoSheet.querySelector('[data-memo-action="print"]').hidden = !inNote;
  memoSheet.querySelector('[data-memo-action="find"]').hidden = !inNote; // 열어 둔 메모에서만
  const pin = memoSheet.querySelector('[data-memo-action="pin"]');
  pin.querySelector('span').textContent = memo.pinned ? UI.unpin : UI.pin;
  memoSheet.querySelector('[data-memo-action="lock"] span').textContent = memo.locked ? '잠금 풀기' : '잠그기';
  memoSheet.querySelector('[data-memo-action="day"] small').textContent = memo.day ? dayText(memo.day) : UI.madeDay;
  memoSheet.querySelector('[data-memo-action="mode"] span').textContent = moveLabel(memo);
  memoSheet.querySelector('[data-memo-action="mode"]').hidden = !list.workLifeOn(); // Work / Life 를 나눠 쓸 때만
  memoSheet.querySelector('[data-memo-action="folder"] small').textContent = folderOf(memo.file) || '폴더 없음';
  memoSheet.querySelector('[data-memo-action="pick"]').hidden = inNote; // 여러 장 고르기는 목록에서만
  memoSheet.querySelector('[data-memo-action="compare"]').hidden = !conflictOriginal(memo); // 충돌 사본이고 원본이 있을 때만
  // 비밀 메모: 비밀 폴더에서 꺼내기만 — 잠그기 · 위젯(홈 화면에 글이 드러남) · 버전 · 보통 폴더로 옮기기는 없다
  const secretItem = memoSheet.querySelector('[data-memo-action="secret"]');
  secretItem.hidden = !memo.secret && !app.vault.secret.opened().length;
  secretItem.querySelector('span').textContent = memo.secret ? '비밀 폴더에서 꺼내기' : '비밀 폴더로 옮기기';
  for (const a of ['lock', 'widget', 'versions', 'folder']) {
    const b = memoSheet.querySelector(`[data-memo-action="${a}"]`);
    if (b) b.hidden = Boolean(memo.secret);
  }
  pin.querySelector('svg').replaceWith(icon(memo.pinned ? 'pin-fill' : 'pin'));
  openSheet(memoSheet);
};

swatches.addEventListener('click', (e) => {
  const s = e.target.closest('[data-color]');
  if (!s || !swatches.contains(s) || !menuFor) return; // 칩 사이 빈 곳을 눌러 바깥의 [data-color] 를 잡지 않게
  note.flush();
  if (!app.vault.setMeta(menuFor, { color: s.dataset.color })) {
    toast('색을 저장하지 못했어요. 잠시 뒤 다시 해 주세요', true);
    return;
  }
  try {
    localStorage.setItem('memoking.newColor', s.dataset.color); // 다음 새 메모도 이 색으로
  } catch {
    // 무시
  }
  for (const x of swatches.children) x.setAttribute('aria-checked', String(x === s));
});

memoSheet.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-memo-action]');
  if (!b || !menuFor) return;
  const id = menuFor;
  const memo = app.vault.get(id);
  if (!memo) {
    // 메뉴를 연 사이 다른 기기에서 지워졌다 (예전: 고정 등을 누르면 오류로 멈췄다)
    closeSheet(memoSheet);
    toast('이 메모는 이미 삭제됐어요', true);
    return;
  }
  const body = note.currentId() === id ? note.editorMarkdown() : memo?.body ?? '';
  switch (b.dataset.memoAction) {
    case 'find':
      closeSheet(memoSheet);
      note.openFind();
      break;
    case 'open':
      closeSheet(memoSheet);
      app.openMemo(id);
      break;
    case 'pin':
      note.flush();
      closeSheet(memoSheet);
      if (!app.vault.setMeta(id, { pinned: !memo.pinned })) toast('상단 고정을 저장하지 못했어요. 잠시 뒤 다시 해 주세요', true);
      else toast(memo.pinned ? '상단 고정을 풀었어요' : '상단 고정했어요');
      break;
    case 'day': {
      // 회상 달력에서 이 메모를 둘 날 (memory-day.js)
      note.flush();
      closeSheet(memoSheet);
      const day = await openMemoryDay({ created: memo?.created, day: memo?.day });
      if (day === null) break;
      if (!app.vault.setMeta(id, { day })) toast('날짜를 저장하지 못했어요. 잠시 뒤 다시 해 주세요', true);
      else toast(day ? `회상 달력의 ${dayText(day)}에 두었어요` : UI.dateReset);
      break;
    }
    case 'mode': {
      // Work ↔ Life로 옮기기 (목록에서는 그 모드에서 보인다)
      note.flush();
      closeSheet(memoSheet);
      const to = otherMode(memoMode(memo));
      if (!app.vault.setMeta(id, { mode: to })) toast(UI.moveFail, true);
      else toast(`${MODE_LABEL[to]}로 옮겼어요`);
      break;
    }
    case 'folder':
      // 다른 폴더로 (folder-ui.js · core/folders.js)
      note.flush();
      closeSheet(memoSheet);
      await list.moveToFolder([id], folderOf(memo?.file));
      break;
    case 'pick':
      closeSheet(memoSheet);
      list.startPicking(id);
      break;
    case 'share':
      closeSheet(memoSheet);
      openShare(id);
      break;
    case 'copy':
      closeSheet(memoSheet);
      native.copyText(shareText(body)); // 마크다운 원문(<br /> · \* · - [ ]) 대신 보이는 글 그대로
      copiedToast(UI.textCopied);
      break;
    case 'print':
      closeSheet(memoSheet);
      openPrint(id, 'print');
      break;
    case 'delete':
      closeSheet(memoSheet);
      deleteMemo(id);
      break;
    case 'secret': {
      closeSheet(memoSheet);
      note.flush();
      try {
        if (memo.secret) {
          if (note.currentId() === id) app.showList();
          await app.vault.moveOutOfSecret(id, '');
          toast('비밀 폴더에서 꺼냈어요. 이제 잠기지 않은 보통 메모예요');
        } else {
          const opened = app.vault.secret.opened();
          const fid = opened.length === 1 ? opened[0].fid : await pickSecretFolder(opened);
          if (!fid) break;
          if (note.currentId() === id) app.showList();
          await app.vault.moveToSecret(id, fid);
          toast(`${opened.find((f) => f.fid === fid)?.name ?? '비밀'} 폴더로 옮겼어요. 사진 · 파일까지 잠겼어요`);
        }
      } catch (err) {
        toast(err.message || '옮기지 못했어요', true);
      }
      list.refresh();
      break;
    }
    case 'versions':
      closeSheet(memoSheet);
      openVersions(id);
      break;
    case 'compare':
      closeSheet(memoSheet);
      openCompare(id);
      break;
    case 'lock':
      closeSheet(memoSheet);
      note.flush();
      if (memo.locked) {
        if (note.currentId() !== id || memo.needsPassword) {
          toast('먼저 비밀번호로 열고, 메뉴에서 잠금을 풀어 주세요');
          app.openMemo(id);
          break;
        }
        if (!(await confirmDialog(UI.unlockAsk, '잠금 풀기'))) break;
        if (app.vault.unlock(id)) {
          note.lockChanged(false);
          toast(UI.unlocked);
        } else toast('잠금을 풀지 못했어요. 그사이 다른 기기에서 다시 잠갔을 수 있어요. 메모를 다시 열어 주세요', true);
        break;
      }
      if (await lockDialog({
        title: memo.title,
        onLock: async (password, { hideTitle }) => {
          try {
            note.flush();
            const session = await newLockSession(password);
            // 목록에서 잠갔으면 열쇠를 들고 있지 않는다 — 바로 눌러도 비밀번호를 묻게
            if (!app.vault.lock(id, session, { keepOpen: note.currentId() === id, hideTitle })) return '잠그지 못했어요. 그사이 다른 기기에서 잠갔을 수 있어요';
            if (note.currentId() === id) note.lockChanged(true);
            return null;
          } catch (err) {
            return err.message;
          }
        },
      })) toast(note.currentId() === id ? '잠갔어요. 메모를 닫으면 다시 비밀번호로 열려요' : '잠갔어요');
      break;
    case 'widget':
      closeSheet(memoSheet);
      note.flush();
      widgets.pin(id, { toast });
      break;
    default:
  }
});

// ---------- 충돌 사본 ↔ 원본 견주기 (PC 목록 창과 같은 일, core/conflicts.js) ----------

function conflictOriginal(memo) {
  const file = originalFileOf(memo?.file);
  return file ? app.vault.list().find((m) => m.file === file) ?? null : null;
}
const compareSheet = $('compare-sheet');
let compareFor = null;
function openCompare(copyId) {
  const copy = app.vault.get(copyId);
  const orig = conflictOriginal(copy);
  if (!copy || !orig) return toast('원본 메모를 찾지 못했어요. 이름을 바꿨거나 삭제했을 수 있어요', true);
  note.flush();
  const original = app.vault.get(orig.id);
  compareFor = { copyId, origId: orig.id };
  const col = (label, m) => {
    const box = document.createElement('section');
    box.className = 'compare-col';
    const t = document.createElement('b');
    t.textContent = `${label}${m.updated ? `, ${new Date(m.updated).toLocaleString('ko-KR')}` : ''}`;
    const pre = document.createElement('pre');
    pre.className = 'compare-text';
    pre.textContent = m.locked ? '(잠긴 메모라 내용을 볼 수 없어요)' : m.body;
    box.append(t, pre);
    return box;
  };
  $('compare-body').replaceChildren(col('지금 메모', original), col('충돌 사본', copy));
  const locked = copy.locked || original.locked;
  $('compare-take').disabled = locked;
  $('compare-drop').disabled = locked;
  openSheet(compareSheet);
}
$('compare-close').addEventListener('click', () => closeSheet(compareSheet));
async function resolveCompare(take) {
  const job = compareFor;
  if (!job) return;
  const copy = app.vault.get(job.copyId);
  if (!copy) return closeSheet(compareSheet);
  if (take && app.vault.save(job.origId, copy.body)?.refused) return toast('원본을 바꾸지 못했어요. 잠시 뒤 다시 해 주세요', true);
  closeSheet(compareSheet);
  if (note.currentId() === job.copyId) {
    note.discardAndClose(); // 사본을 보던 중이면 닫고 목록으로 (지울 메모)
    app.showList();
  }
  if (take && note.currentId() === job.origId) note.showRestored(app.vault.get(job.origId)); // 원본을 보던 중이면 바꾼 글로
  try {
    app.vault.trash(job.copyId);
  } catch (err) {
    return toast(err.message, true);
  }
  list.refresh();
  toast(take ? '사본 내용으로 바꾸고 사본은 휴지통으로 옮겼어요' : '사본을 휴지통으로 옮겼어요');
}
$('compare-take').addEventListener('click', () => resolveCompare(true));
$('compare-drop').addEventListener('click', () => resolveCompare(false));

// ---------- 이전 버전 ----------

const versionsSheet = $('versions-sheet');
function openVersions(id) {
  note.flush(); // 지금 내용이 버전으로 남도록 먼저 저장
  const show = () => renderVersions($('versions-list'), app.vault.versions(id), (name) => {
    if (note.currentId() === id) note.flush();
    const restored = app.vault.restoreVersion(id, name);
    if (!restored) return toast(UI.versionMissing, true);
    if (restored.error) return toast(restored.error, true);
    if (note.currentId() === id) note.showRestored(restored);
    toast('되돌렸어요');
    show();
  });
  show();
  openSheet(versionsSheet);
}
$('versions-close').addEventListener('click', () => closeSheet(versionsSheet));

// ---------- 지우기: 묻지 않고 바로 휴지통으로 (애니메이션 + 되돌리기) ----------

const titleOf = (body) => (isBlankBody(body) ? '새 메모' : extractTitle(body));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** 메모를 지운다. 열려 있으면 메모 화면이 휴지통으로 빨려 들어가듯, 목록이면 카드가 접히며 사라진다 */
/** @param {{ flown?: boolean }} [o] flown: 카드가 이미 밀려 날아갔다 (목록 밀어 지우기) — 따로 날리지 않는다 */
async function deleteMemo(id, { flown = false } = {}) {
  if (!app.vault?.get(id)) return;
  // 비밀 메모는 휴지통(잠기지 않는 곳)에 두지 않으므로 되돌릴 수 없다 — 한 번 더 묻는다
  if (app.vault.get(id).secret && !(await confirmDialog('비밀 메모를 삭제할까요?\n비밀 메모는 휴지통에 두지 않아 되돌릴 수 없어요.', '삭제'))) return;
  const inNote = note.currentId() === id;
  const body = inNote ? note.editorMarkdown() : app.vault.get(id)?.body ?? '';
  const motion = !reduceMotion();
  if (inNote) {
    note.flush();
    if (motion) {
      $('note-screen').classList.add('trashing');
      await wait(260);
    }
    note.discardAndClose();
    $('note-screen').classList.remove('trashing');
  } else if (motion && !flown) {
    list.animateRemove(id);
    // 날아가는 카드를 먼저 화면에 올린 뒤 (그다음부터는 따로 움직여 안 끊김) 무거운 일(지우기 · 다시 그리기)
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  }
  haptic(10);
  let name;
  try {
    name = app.vault.trash(id);
  } catch (err) {
    toast(err.message, true);
    if (inNote) app.showList(); // 메모 화면은 이미 닫았다 — 목록으로 (예전: 빈 화면에 남았다)
    else list.refresh();
    return;
  }
  if (inNote) app.showList();
  else list.refresh();
  if (isBlankBody(body) || typeof name !== 'string') {
    toast('메모를 삭제했어요');
    return;
  }
  toast(trashedText(titleOf(body)), false, {
    label: '되돌리기',
    run: () => {
      const restored = app.vault.restoreTrash(name);
      list.refresh();
      toast(restored ? '메모를 되살렸어요' : '되살리지 못했어요', !restored);
    },
  });
}
app.deleteMemo = deleteMemo;

// ---------- 보내기: 글(목록 모양 그대로) · 그림 · PDF ----------

let shareFor = null;
const shareSheet = $('share-sheet');
function openShare(id) {
  shareFor = id;
  $('share-sheet-title').textContent = '공유';
  $('share-busy').hidden = true;
  for (const b of shareSheet.querySelectorAll('[data-share]')) b.disabled = false;
  openSheet(shareSheet);
}

const PDF_WAIT_MS = 30_000; // 앱 쪽은 15초 안에 못 만들면 인쇄 화면으로 넘어간다
const withTimeout = (promise, ms, message) => {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(message)), ms); })]).finally(() => clearTimeout(timer));
};

const fileName = (title, ext) => `${title.replace(/[\\/:*?"<>|#]+/g, ' ').trim().slice(0, 60) || '메모'}.${ext}`;

shareSheet.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-share]');
  if (!b || !shareFor) return;
  const id = shareFor;
  const kind = b.dataset.share;
  const body = note.currentId() === id ? note.editorMarkdown() : app.vault.get(id)?.body ?? '';
  const title = titleOf(body);
  if (kind === 'text') {
    closeSheet(shareSheet);
    call('share', { title, text: shareText(body) }).catch((err) => toast(err.message, true));
    return;
  }
  // PDF 는 먼저 종이에 담을 내용 크기를 고른다 (미리보기와 함께)
  if (kind === 'pdf') {
    closeSheet(shareSheet);
    openPrint(id, 'share');
    return;
  }
  // 그림은 메모 화면에 그려진 모습으로 만든다 (닫혀 있으면 연다)
  for (const x of shareSheet.querySelectorAll('[data-share]')) x.disabled = true;
  $('share-busy').hidden = false;
  $('share-busy-text').textContent = '이미지를 만드는 중';
  try {
    if (note.currentId() !== id) {
      closeSheet(shareSheet);
      await app.openMemo(id);
      openSheet(shareSheet);
    }
    note.flush();
    await note.settled();
    // 길면 문단 사이에서 나눠 여러 장으로 (메신저에 차례로 붙는다)
    const images = await renderMemoImages(note.getEditor(), { color: app.vault.get(id)?.color });
    if (images.length === 1) await call('shareFile', { base64: images[0], name: fileName(title, 'png'), mime: 'image/png', title });
    else await call('shareFiles', { files: images.map((base64, k) => ({ base64, name: fileName(`${title} ${k + 1}`, 'png') })), mime: 'image/png', title });
    closeSheet(shareSheet);
  } catch (err) {
    console.error(err);
    // 너무 길어 그림 한 장이 안 되면 알림에서 바로 PDF 로 (예전: 말만 하고 다시 메뉴를 찾아가야 했다)
    const toPdf = /PDF로 저장/.test(err?.message ?? '') ? { label: 'PDF로 저장', run: () => openPrint(id, 'share') } : undefined;
    if (toPdf) closeSheet(shareSheet);
    toast(err.message || UI.shareFail, true, toPdf);
  } finally {
    $('share-busy').hidden = true;
    for (const x of shareSheet.querySelectorAll('[data-share]')) x.disabled = false;
  }
});

// ---------- PDF로 저장 · 인쇄 (PC 의 PDF 만들기 창과 같은 고르기 · 같은 말) ----------
//   크기(종이 · 카드 비율 · 직접 입력, 방향) · 여백 · 글자 크기 · 메모 색 바탕 · 날짜 표시 · 그림 맞추기.
//   고르면 첫 쪽 미리보기가 바로 바뀐다. 고른 것은 다음에도 (이 휴대폰에만)
const printSheet = $('print-sheet');
const SCALE_KEY = 'memoking.printScale';
const FIT_KEY = 'memoking.printFit';
const MARGIN_KEY = 'memoking.printMargin';
const PAGE_KEY = 'memoking.printPage';
const BREAKS_KEY = 'memoking.printBreaks';
const printJob = { id: null, mode: 'share', scale: 1, fit: true, margin: MARGINS.normal,
  page: { kind: 'paper', paper: 'a4', orientation: 'portrait', ratio: '4:3', long: 150, width: 100, height: 150, lock: true, bg: false, date: true } };
try {
  printJob.scale = clampPrintScale(localStorage.getItem(SCALE_KEY));
  printJob.fit = localStorage.getItem(FIT_KEY) !== 'off';
  printJob.breaks = localStorage.getItem(BREAKS_KEY) === 'on';
  printJob.margin = clampMarginMm(localStorage.getItem(MARGIN_KEY));
  printJob.page = { ...printJob.page, ...JSON.parse(localStorage.getItem(PAGE_KEY) ?? '{}') };
} catch {
  // 기본 크기
}
const savePrintPage = () => {
  try {
    localStorage.setItem(PAGE_KEY, JSON.stringify(printJob.page));
  } catch {
    // 이번만
  }
};
const printSize = () => pageSize(printJob.page);
// 실제로 쓸 여백: 작은 종이에 큰 여백을 고르면 글 칸이 없어지므로 짧은 변에 글 칸 20mm 는 남긴다 (PC pdf.js 와 같다)
const printMargin = (s = printSize()) => Math.max(0, Math.min(printJob.margin, Math.floor((Math.min(s.width, s.height) - 20) / 2)));
// 날짜 줄: PC 와 같은 말 ("만듦 · 고침")
function printDateLine(id) {
  const m = app.vault.get(id);
  if (!printJob.page.date || !m?.created) return '';
  const f = (v) => new Date(v).toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric' });
  return f(m.created) === f(m.updated ?? m.created) ? f(m.created) : `${f(m.created)} 만듦, ${f(m.updated)} 고침`;
}

function printTitle(id) {
  return titleOf(note.currentId() === id ? note.editorMarkdown() : app.vault.get(id)?.body ?? '');
}
function printDoc(id, preview = false) {
  const s = printSize();
  const pageBg = getComputedStyle(note.getEditor().dom()).getPropertyValue('--note-bg').trim(); // 화면의 메모 색 그대로
  return printHtml(note.getEditor().dom(), { title: printTitle(id), color: app.vault.get(id)?.color, scale: printJob.scale, fit: printJob.fit,
    margin: printMargin(s), page: s, bg: printJob.page.bg, pageBg, date: printDateLine(id), preview });
}
// 쪽 나눔 다듬기(print-fit.js)는 그려진 높이를 재야 한다 — 인쇄용 WebView 는 스크립트 없이 그대로 찍으므로
//   여기서 보이지 않는 틀에 쪽 폭으로 그려 고친 뒤 그 HTML 을 넘긴다 (미리보기 틀은 그 자리에서 고친다)
const imagesLoaded = (d) => Promise.all([...d.images].map((i) => (i.complete ? null : new Promise((r) => { i.onload = i.onerror = r; }))));
async function fitFrame(frame, pageH) {
  const d = frame.contentDocument;
  const doc = d?.querySelector('.mk-doc');
  if (!doc) return;
  await imagesLoaded(d);
  await d.fonts?.ready;
  if (printJob.breaks) spaceBreaks(doc, { pageH, zoom: printJob.scale }); // 구분선에서 다음 쪽으로 (그림 맞추기가 그 자리를 알게 먼저)
  if (printJob.fit) fitPages(doc, { pageH, zoom: printJob.scale });
}
async function fittedDoc(id) {
  const html = printDoc(id);
  if (!printJob.fit && !printJob.breaks) return html;
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  const page = pagePx(printSize(), printMargin());
  frame.style.cssText = `position: fixed; left: -10000px; top: 0; width: ${pageFullPx(printSize()).width}px; height: ${page.height}px; border: 0; visibility: hidden;`;
  const loaded = new Promise((r) => frame.addEventListener('load', r, { once: true }));
  frame.srcdoc = html;
  document.body.append(frame);
  try {
    await loaded;
    await fitFrame(frame, page.height);
    return `<!doctype html>\n${frame.contentDocument.documentElement.outerHTML}`;
  } finally {
    frame.remove();
  }
}
let previewTimer = 0;
function drawPrintSize() {
  const pct = Math.round(printJob.scale * 100);
  $('print-scale').value = String(pct);
  $('print-scale-out').textContent = `${pct}%`;
  for (const b of printSheet.querySelectorAll('[data-scale]')) b.setAttribute('aria-checked', String(Math.abs(Number(b.dataset.scale) - printJob.scale) < 0.001));
  $('print-fit').checked = printJob.fit;
  $('print-breaks').checked = printJob.breaks === true;
  $('print-margin').value = String(printJob.margin);
  $('print-margin-out').textContent = `${printMargin()}mm`; // 작은 종이라 줄여 쓰면 줄인 값
  // 크기 (종이 · 카드 비율 · 직접 입력)
  const pg = printJob.page;
  const radio = (box, attr, value) => box.querySelectorAll(`[data-${attr}]`).forEach((b) => b.setAttribute('aria-checked', String(b.dataset[attr] === value)));
  radio($('print-kind'), 'kind', pg.kind);
  for (const panel of printSheet.querySelectorAll('[data-print-panel]')) panel.hidden = panel.dataset.printPanel !== pg.kind;
  const chips = (box, list, attr) => box.replaceChildren(...list.map((x) => {
    const b = Object.assign(document.createElement('button'), { type: 'button', textContent: x.label });
    b.setAttribute(`data-${attr}`, x.id);
    b.setAttribute('role', 'radio');
    return b;
  }));
  if (!$('print-papers').childElementCount) chips($('print-papers'), PAPERS, 'paper');
  if (!$('print-ratios').childElementCount) chips($('print-ratios'), RATIOS, 'ratio');
  radio($('print-papers'), 'paper', pg.paper);
  radio($('print-ratios'), 'ratio', pg.ratio);
  radio($('print-orientation'), 'o', pg.orientation);
  $('print-long').value = String(pg.long);
  $('print-long-out').textContent = `${pg.long}mm`;
  $('print-cw').value = String(pg.width);
  $('print-ch').value = String(pg.height);
  $('print-lock').checked = pg.lock !== false;
  $('print-bg').checked = Boolean(pg.bg);
  $('print-date').checked = pg.date !== false;
  const s = printSize();
  $('print-summary').textContent = `${Math.round(s.width)} × ${Math.round(s.height)}mm`;
  fitPreview();
  for (const b of printSheet.querySelectorAll('[data-margin]')) b.setAttribute('aria-checked', String(Number(b.dataset.margin) === printJob.margin));
  clearTimeout(previewTimer);
  previewTimer = setTimeout(() => {
    if (!printJob.id || printSheet.hidden) return;
    const frame = $('print-frame');
    const contentH = pageFullPx(printSize()).height - 2 * Math.round(printMargin() * 96 / 25.4); // 미리보기 쪽: 쪽 전체 크기, 안쪽 여백 = 고른 여백 (print-html.js)
    frame.addEventListener('load', async () => {
      if (printJob.fit || printJob.breaks) await fitFrame(frame, contentH);
      // 미리보기는 첫 쪽만 — 모두 몇 쪽인지 크기 옆에 (PC PDF 창처럼)
      const main = frame.contentDocument?.querySelector('main');
      const pages = main ? Math.max(1, Math.ceil((main.getBoundingClientRect().height - 1) / contentH)) : 0;
      const s = printSize();
      $('print-summary').textContent = `${Math.round(s.width)} × ${Math.round(s.height)}mm${pages > 1 ? ` · ${pages}쪽` : ''}`;
      if (pages > 1) paginatePreview(frame, Math.min(pages, PREVIEW_PAGES), contentH);
    }, { once: true });
    frame.style.height = ''; // 한 쪽 모양으로 (여러 쪽이면 load 뒤 paginatePreview 가 다시)
    $('print-preview').classList.remove('multi');
    $('print-preview').scrollTop = 0;
    frame.srcdoc = printDoc(printJob.id, true);
  }, 120);
}
// 여러 쪽 미리보기 (PC print.js paginate 와 같다): 본문을 쪽마다 복사해 쪽의 글 칸 높이만큼씩 올려 보이고, 미리보기 칸은 위아래로 넘긴다
const PREVIEW_PAGES = 30; // 이보다 긴 메모는 앞 30쪽만 (복사본이 많으면 시트가 무거워진다)
const PREVIEW_GAP = 28; // 쪽 사이 (print.css .pv-pages)
function paginatePreview(frame, n, contentH) {
  const d = frame.contentDocument;
  const main = d?.querySelector('main');
  if (!main) return;
  const date = d.querySelector('.print-date');
  const list = d.createElement('div');
  list.className = 'pv-pages';
  for (let i = 0; i < n; i++) {
    const page = d.createElement('section');
    page.className = 'pv-page';
    const view = d.createElement('div');
    view.className = 'pv-view';
    const flow = d.createElement('div');
    flow.style.transform = `translateY(${-i * contentH}px)`;
    flow.append(main.cloneNode(true));
    if (date) flow.append(date.cloneNode(true));
    view.append(flow);
    page.append(view);
    list.append(page);
  }
  main.remove();
  date?.remove();
  d.body.append(list);
  d.documentElement.classList.add('multi');
  const full = pageFullPx(printSize()).height;
  const total = n * full + (n - 1) * PREVIEW_GAP;
  frame.style.height = `${total}px`;
  const box = $('print-preview');
  box.classList.add('multi');
  box.querySelector('.pv-spacer')?.style.setProperty('height', `${total * Number(box.style.getPropertyValue('--fit') || 0.35)}px`);
}
function fitPreview() {
  const box = $('print-preview');
  const full = pageFullPx(printSize());
  box.style.setProperty('--page-ratio', `${full.width} / ${full.height}`);
  box.style.setProperty('--page-pw', `${full.width}px`);
  box.style.setProperty('--page-ph', `${full.height}px`);
  box.style.setProperty('--fit', String(box.clientWidth / full.width));
}
async function openPrint(id, mode) {
  if (note.currentId() !== id) await app.openMemo(id);
  note.flush();
  await note.settled();
  printJob.id = id;
  printJob.mode = mode;
  // PC 와 같은 말: "PDF로 저장" (휴대폰은 만든 PDF 를 저장 · 공유 창으로) · "인쇄"
  $('print-sheet-title').textContent = mode === 'print' ? '인쇄' : 'PDF로 저장';
  $('print-go').textContent = mode === 'print' ? '인쇄' : 'PDF로 저장';
  $('print-go').disabled = false;
  $('print-busy').hidden = true;
  openSheet(printSheet);
  fitPreview();
  drawPrintSize();
}
function setPrintScale(v) {
  printJob.scale = clampPrintScale(v);
  try {
    localStorage.setItem(SCALE_KEY, String(printJob.scale));
  } catch {
    // 이번만
  }
  drawPrintSize();
}
printSheet.querySelector('#print-size-seg').addEventListener('click', (e) => {
  const b = e.target.closest('[data-scale]');
  if (b) setPrintScale(Number(b.dataset.scale));
});
$('print-scale').addEventListener('input', (e) => setPrintScale(Number(e.target.value) / 100));
// 여백: 단계(없음 · 좁게 · 보통 · 넓게) 또는 직접 mm — PC PDF 만들기 창과 같은 단계
function setPrintMargin(v) {
  printJob.margin = clampMarginMm(v);
  try {
    localStorage.setItem(MARGIN_KEY, String(printJob.margin));
  } catch {
    // 이번만
  }
  drawPrintSize();
}
printSheet.querySelector('#print-margin-seg').addEventListener('click', (e) => {
  const b = e.target.closest('[data-margin]');
  if (b) setPrintMargin(Number(b.dataset.margin));
});
$('print-margin').addEventListener('input', (e) => setPrintMargin(Number(e.target.value)));
// 크기 · 방향 · 바탕 · 날짜 (PC PDF 만들기 창과 같은 고르기)
const setPrintPage = (patch) => {
  Object.assign(printJob.page, patch);
  savePrintPage();
  drawPrintSize();
};
printSheet.addEventListener('click', (e) => {
  const b = e.target.closest('[data-kind], [data-paper], [data-ratio], [data-o]');
  if (!b || !printSheet.contains(b)) return;
  if (b.dataset.kind) setPrintPage({ kind: b.dataset.kind });
  else if (b.dataset.paper) setPrintPage({ paper: b.dataset.paper });
  else if (b.dataset.ratio) setPrintPage({ ratio: b.dataset.ratio });
  else if (b.dataset.o) setPrintPage({ orientation: b.dataset.o });
});
$('print-long').addEventListener('input', (e) => setPrintPage({ long: Number(e.target.value) }));
for (const [input, side] of [[$('print-cw'), 'width'], [$('print-ch'), 'height']]) {
  input.addEventListener('change', () => {
    const v = Number(input.value);
    const pg = printJob.page;
    setPrintPage($('print-lock').checked ? keepRatio(side, v, { width: pg.width, height: pg.height }) : { [side]: clampMm(v) });
  });
}
$('print-lock').addEventListener('change', (e) => setPrintPage({ lock: e.target.checked }));
$('print-bg').addEventListener('change', (e) => setPrintPage({ bg: e.target.checked }));
$('print-date').addEventListener('change', (e) => setPrintPage({ date: e.target.checked }));
$('print-breaks').addEventListener('change', (e) => {
  printJob.breaks = e.target.checked;
  try {
    localStorage.setItem(BREAKS_KEY, printJob.breaks ? 'on' : 'off');
  } catch {
    // 이번만
  }
  drawPrintSize();
});
$('print-fit').addEventListener('change', (e) => {
  printJob.fit = e.target.checked;
  try {
    localStorage.setItem(FIT_KEY, printJob.fit ? 'on' : 'off');
  } catch {
    // 이번만
  }
  drawPrintSize();
});
window.addEventListener('resize', () => !printSheet.hidden && fitPreview());
$('print-go').addEventListener('click', async () => {
  const id = printJob.id;
  if (!id) return;
  const title = printTitle(id);
  // 쪽에 맞추기(fittedDoc)는 그림이 많으면 한참 걸린다 — 누르자마자 단추를 잠그고, PDF 면 "만드는 중" 부터
  $('print-go').disabled = true;
  $('print-busy').hidden = printJob.mode === 'print';
  try {
    const html = await fittedDoc(id);
    if (printJob.mode === 'print') {
      closeSheet(printSheet);
      call('print', { title, html, ...printSize() }).catch((err) => toast(err.message, true));
      return;
    }
    // 앱이 PDF 를 바로 만들지 못하면 스스로 인쇄 화면("PDF로 저장")을 연다. 그래도 답이 없으면 계속 기다리지 않는다
    await withTimeout(call('sharePdf', { title, name: fileName(title, 'pdf'), html, ...printSize() }), PDF_WAIT_MS, 'PDF를 만들지 못했어요. 잠시 뒤 다시 해 주세요');
    closeSheet(printSheet);
  } catch (err) {
    console.error(err);
    toast(err.message || 'PDF를 만들지 못했어요', true);
  } finally {
    $('print-go').disabled = false;
    $('print-busy').hidden = true;
  }
});

// ---------- 녹음을 메모에 넣기 (녹음을 끝냈을 때 · 앱이 꺼져 있는 동안 끝난 녹음) ----------


// 받아쓰기 말모음: 이 메모 폴더의 태그·제목에 자주 나온 낱말 (힌트로 넘기고, 받아쓴 글을 고칠 때 쓴다)
let vocabCache = { at: 0, list: [] };
function sttVocab() {
  if (!app.vault) return [];
  if (Date.now() - vocabCache.at > 60_000) vocabCache = { at: Date.now(), list: vocabularyFrom(app.vault.bodies()) };
  return vocabCache.list;
}
app.sttTerms = () => sttVocab().map((t) => t.term);
const polish = (text) => fixTranscript(text, sttVocab());

const whenLabel = recordingWhen;

// 녹음하던 잠긴 메모를 닫았을 때 들고 있는 열쇠 (memoId → 세션) — 녹음·받아쓰기를 넣을 때만 잠깐 연다
app.heldLocks = new Map();
// 열쇠는 늦어도 30분 뒤 버린다 (녹음이 버려지는 등 넣을 일이 끝내 없을 때 닫힌 잠긴 메모의 열쇠가 남지 않게)
app.holdLock = (memoId, session) => {
  app.heldLocks.set(memoId, session);
  const expire = () => {
    if (app.heldLocks.get(memoId) !== session) return;
    // 아직 녹음·받아쓰기 중이면 더 기다린다 (긴 회의 녹음이 끝났을 때 넣을 열쇠가 없어지지 않게)
    if (recorder.recordingFor() === memoId || app.transcribing?.has(memoId)) setTimeout(expire, 10 * 60_000);
    else app.heldLocks.delete(memoId);
  };
  setTimeout(expire, 30 * 60_000);
};
/** 닫힌 잠긴 메모를 잠깐 연다: 열었으면 true, 열 필요가 없으면 null, 못 열면 false */
function openHeld(memoId) {
  const memo = memoId && app.vault.get(memoId);
  if (!memo?.needsPassword) return null;
  const session = app.heldLocks.get(memoId);
  return Boolean(session && app.vault.openLock(memoId, session));
}
function closeHeld(memoId, opened) {
  // 편집기로 연 메모가 아니면 다시 잠근다 (비밀번호 화면이 떠 있는 중이어도 — 그 화면이 열쇠를 다시 받는다)
  if (opened && !(note.currentId() === memoId && note.getEditor())) app.vault.closeLock(memoId);
}

// r.title: 끝낼 때 사용자가 붙인 이름 (알림에서 끝냈으면 없음 → 녹음한 때)
app.deliverRecording = async (r) => {
  if (!app.vault || !r?.temp) return;
  const duration = recorder.formatDuration(r.durationMs ?? 0);
  const alt = `${r.title || `녹음 ${whenLabel(r.startedAt)}`} (${duration})`;
  const [item] = note.tempsToItems([{ temp: r.temp, name: r.name || 'recording.m4a', mime: r.mime || 'audio/mp4' }]);
  item.alt = alt;
  const transcript = polish(String(r.transcript ?? '').trim());
  // 소리와 받아쓴 글을 한 칸(음성 카드)에 — 문장마다 줄, 말한 사람이 바뀌면 이름표
  const card = voiceCardMarkdown(item, transcript);
  let memoId = r.memoId;
  let lockedOut = false;
  let missing = false;
  let secretOut = false; // 잠긴 메모의 녹음을 풀린 새 메모에 넣었다
  // 편집기가 떠 있을 때만 화면에 (잠긴 메모의 비밀번호 화면이면 아직 편집기가 없다 — 파일에 넣는다)
  if (note.currentId() === memoId && note.getEditor()) {
    note.insertRecording(card, r.title || `음성 메모 ${whenLabel(r.startedAt)}`);
  } else {
    const opened = openHeld(memoId);
    const memo = memoId && app.vault.get(memoId);
    const parts = card;
    const heading = `# ${r.title || `음성 메모 ${whenLabel(r.startedAt)}`}`;
    if (memo?.needsPassword) {
      // 잠긴 메모를 열 열쇠가 없다(앱을 다시 켬 등) — 잠긴 글에 덧붙이면 저장되지 않으므로, 소리만 새 메모에 (받아쓴 글은 넣지 않음)
      lockedOut = true;
      memoId = app.vault.import({ body: `${heading}\n\n${voiceCardMarkdown(item, '')}\n` });
    } else if (memo) {
      const nextOf = (m) => (isBlankBody(m.body) ? `${heading}\n\n${parts}\n` : `${m.body.replace(/\s+$/, '')}\n\n${parts}\n`);
      let res = app.vault.save(memoId, nextOf(memo));
      if (res?.retry) {
        app.vault.scan(); // 파일이 잠깐 없었다 — 다시 읽은 글에 덧붙여 한 번 더
        const fresh = app.vault.get(memoId);
        res = fresh && !fresh.needsPassword ? app.vault.save(memoId, nextOf(fresh)) : { refused: true, gone: !fresh };
      }
      if (res?.retry || res?.gone) {
        // 다시 읽어도 메모 파일이 없다 — 녹음을 잃지 않게 새 메모에 (잠긴 메모였으면 받아쓴 글은 넣지 않음)
        missing = true;
        secretOut = memo.locked;
        memoId = app.vault.import({ body: `${heading}\n\n${memo.locked ? voiceCardMarkdown(item, '') : parts}\n` });
      } else if (res?.refused && !res.copied) {
        // 그사이 다른 기기가 다시 잠가 넣지 못했다 — 소리만 새 메모에 (받아쓴 글은 잠긴 글이었을 수 있어 넣지 않음)
        lockedOut = true;
        memoId = app.vault.import({ body: `${heading}\n\n${voiceCardMarkdown(item, '')}\n` });
      }
    } else memoId = app.vault.import({ body: `${heading}\n\n${parts}\n` });
    closeHeld(r.memoId, opened);
    list.refresh();
  }
  if (lockedOut) toast(`잠긴 메모를 열 수 없어 녹음(${duration})은 새 메모에 저장했어요`, true);
  else if (missing) toast(`원래 메모에 넣지 못해 녹음(${duration})은 새 메모에 저장했어요`, true);
  else toast(transcript ? `녹음(${duration})과 받아쓴 내용을 저장했어요` : `녹음(${duration})을 저장했어요`);
  // 잠긴 메모의 녹음을 (파일이 없어) 풀린 새 메모에 넣었으면 나중에 받아쓴 글도 넣지 않는다
  const transcribeLater = !lockedOut && !secretOut && r.sttPending && recorder.sttOn() && recorder.sttReady();
  if (!transcribeLater || memoId !== r.memoId) app.heldLocks.delete(r.memoId); // 받아쓸 곳이 다른 메모면 원래 메모의 열쇠는 지금 거둔다
  // 녹음 중에 받아쓰지 못했으면(음성 인식이 잠깐 안 됐음) 이제 녹음 파일로
  if (transcribeLater) transcribeInto(memoId, [item]); // 끝나면 transcribeInto 가 열쇠를 거둔다
};

// ---------- 설정 ----------

const TRASH_DAYS_KEY = 'memoking.trashDays';
const trashDays = () => {
  try {
    const v = localStorage.getItem(TRASH_DAYS_KEY);
    return v == null ? 30 : Number(v);
  } catch {
    return 30;
  }
};

function refreshNotifyRow(info = native.info()) {
  const exact = info.exactAlarms;
  $('notify-note').textContent = exact
    ? '알림이 오지 않으면 허용해 주세요'
    : '정확한 시각에 받으려면 "알람 및 리마인더" 권한이 필요해요';
  $('notify-btn').textContent = exact ? '허용' : '설정 열기';
  $('notify-btn').onclick = () => (exact ? call('notifyPermission').then((ok) => toast(ok ? '알림을 허용했어요' : '휴대폰 설정에서 메모킹 알림을 켜 주세요', !ok)) : call('exactAlarmSettings'));
}

// 설정: 누르면 시트부터 바로 띄우고, 휴대폰에 묻는 일(폴더 정보 · 권한 · 동기화 · 휴지통 · 받아쓰기)은 시트가 뜬 다음에 채운다
//   (예전: 이것들을 다 묻고 휴지통 메모까지 모두 읽은 뒤에야 시트가 떠, 누르고 한참 멈칫했다)
let settingsSeq = 0;
function fillSettingsFromPhone() {
  const info = native.info();
  $('vault-path').textContent = info.vault?.label || '(없음)';
  // Google Drive 와 맞추는 동안은 메모 폴더를 바꾸지 않는다 (PC 와 같게 — 폴더는 로그인하면 정해진다, 헷갈리지 않게)
  const ds = drive.status();
  const synced = Boolean(ds.connected && ds.active);
  $('use-internal-2').hidden = synced || Boolean(info.vault?.internal);
  $('change-vault').hidden = synced;
  $('change-vault').textContent = info.vault?.drive ? '휴대폰 폴더 선택' : '위치 변경';
  $('vault-hint').textContent = synced ? 'Google Drive 동기화가 맞추는 폴더예요. 바꾸려면 먼저 연결을 끊어요' : 'PC와 함께 쓰려면 Google Drive를 연결해요';
  $('vault-hint').hidden = !synced && Boolean(info.vault?.drive);
  $('version').textContent = `메모킹 ${info.version}`;
  refreshUpdateRow(info.version);
  const n = app.vault?.trashCount() ?? 0;
  $('trash-count').textContent = n ? `· ${n}개` : '';
  refreshNotifyRow(info);
  refreshHistoryRow();
  renderDrive();
  $('rec-stt').checked = recorder.sttOn();
  $('rec-stt-note').textContent = recorder.sttReady()
    ? '말하는 대로 바로 글로 받아써요'
    : '이 휴대폰은 Google 음성 인식(안드로이드 13 이상)을 쓸 수 없어 녹음만 해요';
  $('rec-stt').disabled = !recorder.sttReady();
  refreshSpeakerRow();
}

function openSettings() {
  $('trash-days').value = String(trashDays());
  $('auto-tags').checked = note.autoTagsOn();
  $('pen-writing').checked = note.penWriting() !== 'off';
  renderWorkSettings($('work-settings'), {
    enabled: list.workLifeOn(),
    setEnabled: (on) => list.setWorkLife(on),
    hours: workHours(),
    save: saveWorkHours,
    openHelper: () => {
      closeSheet($('settings-sheet'));
      list.openHelper();
    },
    quietNote: '업무 시간 밖 Work 알림은 울리지 않아요 (상단 고정은 울림)',
  });
  openSheet($('settings-sheet'));
  const my = ++settingsSeq;
  requestAnimationFrame(() => setTimeout(() => {
    if (my === settingsSeq && !$('settings-sheet').hidden) fillSettingsFromPhone();
  }, 0));
}

// 말한 사람 나누기: 다른 켜고 끄기와 같은 스위치 (PC 설정과 같음). 데이터(약 28MB)가 없으면 켤 때 받고, 받는 동안은 켜진 채 잠금
function refreshSpeakerRow(progress) {
  const st = recorder.sttStatus();
  $('spk-row').hidden = !recorder.sttReady() || st.speakerSupported === false;
  const busy = progress != null || st.speaker === 'downloading';
  const ready = st.speaker === 'ready';
  $('spk-note').textContent = busy
    ? `데이터를 받는 중 ${progress ?? 0}%`
    : `녹음 뒤 "화자 1:" 처럼 이름표를 붙여요${ready ? '' : ` (데이터 ${(st.speakerSize ?? '약 28MB').replace('약 ', '')})`}`;
  $('spk-switch').checked = busy || (ready && st.speakerOn);
  $('spk-switch').disabled = busy;
}
$('spk-switch').addEventListener('change', async () => {
  const on = $('spk-switch').checked;
  const st = recorder.sttStatus();
  try {
    if (st.speaker === 'ready') await call('speakerModel', { on });
    else if (on) {
      refreshSpeakerRow(0);
      await call('speakerModel', {});
      toast('말한 사람 나누기를 켰어요. 다음 녹음부터 붙어요');
    }
  } catch (err) {
    toast(err.message || UI.downloadFail, true);
  }
  refreshSpeakerRow();
});
on('speakerModel', ({ progress }) => {
  if (!$('settings-sheet').hidden) refreshSpeakerRow(progress < 100 ? progress : undefined);
});

$('auto-tags').addEventListener('change', () => note.setAutoTags($('auto-tags').checked));
$('pen-writing').addEventListener('change', () => note.setPenWriting($('pen-writing').checked ? 'edit' : 'off'));
$('rec-stt').addEventListener('change', () => recorder.setStt($('rec-stt').checked));
$('settings-btn').addEventListener('click', openSettings);
$('history-enabled').addEventListener('change', () => enableHistory($('history-enabled').checked));
$('trash-days').addEventListener('change', () => {
  try {
    localStorage.setItem(TRASH_DAYS_KEY, $('trash-days').value);
  } catch {
    // 무시
  }
  purgeOldTrash();
});

async function chooseFolder() {
  let info;
  try {
    info = await call('pickFolder');
  } catch (err) {
    return err.message;
  }
  if (!info) return null; // 취소
  openVault();
  return '';
}

// Google Drive 연결 (처음 화면 · 설정)
$('choose-drive').addEventListener('click', () => startConnect(() => openVault()));
$('drive-connect').addEventListener('click', () => startConnect(() => openVault()));
$('drive-sync-now').addEventListener('click', () => syncNow());
// 구름 단추: 연결돼 있으면 지금 동기화, 로그인이 끊겼으면 알림만 띄우지 않고 바로 연결하기로
$('sync-btn').addEventListener('click', () => (drive.status().connected ? syncNow() : startConnect(() => openVault())));
$('drive-disconnect').addEventListener('click', async () => {
  const ok = await confirmDialog('Google Drive 연결을 끊을까요?\n휴대폰에 받아 둔 메모는 그대로 볼 수 있지만, 다시 연결할 때까지 PC와 맞추지 않아요.', '연결 끊기');
  if (!ok) return;
  drive.disconnect();
  renderDrive();
  toast('Google Drive 연결을 끊었어요');
});

$('choose-folder').addEventListener('click', async () => {
  const error = await chooseFolder();
  if (error) showSetup(error);
});
$('use-internal').addEventListener('click', () => {
  native.useInternalVault();
  openVault();
});
$('change-vault').addEventListener('click', async () => {
  note.flush();
  const error = await chooseFolder();
  if (error) toast(error, true);
  else if (error === '') toast('메모 폴더를 바꿨어요');
});
$('use-internal-2').addEventListener('click', async () => {
  // 지금 폴더의 메모는 옮겨지지 않아 목록에서 사라져 보인다 — 지워진 줄 알지 않게 미리 알린다
  const ok = await confirmDialog('메모 폴더를 이 휴대폰 안으로 바꿀까요?\n지금 폴더의 메모는 옮겨지지 않아요. 바꾸면 목록에는 이 휴대폰에 새로 쓴 메모만 보여요.', '위치 바꾸기', { danger: false });
  if (!ok) return;
  note.flush();
  native.useInternalVault();
  openVault();
  toast('이 휴대폰에 저장해요');
});

// ---------- 휴지통 ----------

function renderTrash() {
  const items = app.vault.trashList();
  const days = trashDays();
  $('trash-note').textContent = days
    ? `삭제한 메모는 ${days}일 동안 보관한 뒤 영구 삭제돼요.`
    : '삭제한 메모는 직접 삭제할 때까지 보관돼요.';
  $('trash-clear').disabled = items.length === 0;
  trashBodies = new Map();
  $('trash-list').replaceChildren(...items.map((t) => {
    const li = document.createElement('li');
    li.className = 'trash-item';
    li.dataset.name = t.name;
    li.dataset.color = t.color;
    const dot = document.createElement('span');
    dot.className = 'row-dot';
    const text = document.createElement('div');
    text.className = 'trash-text';
    const title = document.createElement('span');
    title.className = 'trash-title';
    title.textContent = t.title;
    const sub = document.createElement('span');
    sub.className = 'trash-sub';
    sub.textContent = [`${daysAgoText(t.deletedAt)} 지움`, t.attachments ? `첨부 ${t.attachments}개` : ''].filter(Boolean).join(', ');
    text.append(title, sub);
    // 누르면 글을 펼쳐 본다 — 되살리기 전에 무엇인지 알게 (다시 누르면 접힌다)
    text.addEventListener('click', () => {
      const open = text.querySelector('.trash-body');
      if (open) return open.remove();
      const body = document.createElement('span');
      body.className = 'trash-body';
      body.textContent = app.vault.trashPreview(t.name) || '(내용이 없어요)';
      text.append(body);
    });
    const restore = document.createElement('button');
    restore.className = 'btn';
    restore.textContent = '되살리기';
    restore.addEventListener('click', () => {
      const id = app.vault.restoreTrash(t.name);
      renderTrash();
      list.refresh();
      toast(id ? '메모를 되살렸어요' : '되살리지 못했어요', !id);
    });
    const del = document.createElement('button');
    del.className = 'icon-btn danger';
    del.setAttribute('aria-label', `${t.title} 영구 삭제`);
    del.append(icon('trash'));
    del.addEventListener('click', async () => {
      if (!(await confirmDialog(`"${t.title}" 메모를 영구 삭제할까요?\n되돌릴 수 없어요.`, '영구 삭제'))) return;
      app.vault.deleteTrash(t.name);
      renderTrash();
    });
    li.append(dot, text, restore, del);
    return li;
  }));
  filterTrash();
}
// 휴지통 검색: 제목 · 본문(앞 1500자) — PC list.js filterTrash 와 같이. 본문은 찾을 때 한 번만 읽어 둔다
let trashBodies = new Map();
function filterTrash() {
  const q = $('trash-search').value;
  const match = textMatcher(q);
  const rows = [...$('trash-list').children];
  let shown = 0;
  for (const li of rows) {
    const name = li.dataset.name;
    if (q.trim() && !trashBodies.has(name)) trashBodies.set(name, app.vault.trashPreview(name) ?? '');
    li.hidden = !match(li.querySelector('.trash-text').textContent, trashBodies.get(name));
    if (!li.hidden) shown++;
  }
  $('trash-search').hidden = rows.length === 0;
  $('trash-empty').hidden = shown > 0;
  $('trash-empty').textContent = rows.length ? '찾는 메모가 없어요.' : '휴지통이 비어 있어요.';
}
$('trash-search').addEventListener('input', filterTrash);
$('tutorial-btn').addEventListener('click', () => {
  closeAllSheets();
  if (note.isOpen()) app.showList();
  setTimeout(startTutorial, 250);
});
function openTrash(query = '') {
  $('trash-search').value = query;
  renderTrash();
  openSheet($('trash-sheet'));
}
$('trash-btn').addEventListener('click', () => openTrash());
app.openTrash = openTrash; // 목록의 "검색 결과 없음" → 휴지통에서 같은 말로 (PC list.js 와 같이)
$('trash-clear').addEventListener('click', async () => {
  if (!(await confirmDialog('휴지통의 메모를 모두 영구 삭제할까요?\n되돌릴 수 없어요.', '휴지통 비우기'))) return;
  const { memos } = app.vault.emptyTrash();
  renderTrash();
  toast(`메모 ${memos}개를 영구 삭제했어요`);
});

function purgeOldTrash() {
  const days = trashDays();
  if (!days || !app.vault) return;
  try {
    app.vault.emptyTrash({ olderThanDays: days });
  } catch (err) {
    console.warn('휴지통 정리 실패', err);
  }
}

// ---------- 다른 앱에서 들어온 것 ----------

const esc = (s) => String(s).replace(/([\\[\]*_`<>])/g, '\\$1');

function sourceLine(appName) {
  const d = new Date();
  const pad = (v) => String(v).padStart(2, '0');
  const when = `${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return `> 출처: ${esc(appName || '공유하기')}, ${when}`;
}

// 받은 소리 파일: 받아쓸지 그때마다 묻는다 (지난번 고른 것이 기본)
const IMPORT_STT_KEY = 'memoking.importStt';
function askAudioImport(files) {
  const sheet = $('import-sheet');
  $('import-files').replaceChildren(...files.map((f) => {
    const li = document.createElement('li');
    li.append(icon('audio'), f.name || '소리 파일');
    if (f.size) {
      const small = document.createElement('small');
      small.textContent = f.size > 1048576 ? `${(f.size / 1048576).toFixed(1)}MB` : `${Math.max(1, Math.round(f.size / 1024))}KB`;
      li.append(small);
    }
    return li;
  }));
  const canStt = recorder.sttReady(); // 휴대폰의 Google 음성 인식 (안드로이드 13+)
  let last = true;
  try {
    last = localStorage.getItem(IMPORT_STT_KEY) !== 'off';
  } catch {
    // 기본은 받아쓰기
  }
  $('import-stt').checked = canStt && last;
  $('import-stt').disabled = !canStt;
  $('import-stt-note').textContent = canStt
    ? '소리 내용을 Google 음성 인식으로 글로 옮겨 메모에 함께 넣어요 (길면 시간이 걸려요)'
    : '이 휴대폰은 Google 음성 인식(안드로이드 13 이상)을 쓸 수 없어 소리 파일만 넣어요';
  $('import-sheet-title').textContent = files.length > 1 ? `음성 파일 ${files.length}개로 메모 만들기` : '음성 파일로 메모 만들기';
  return new Promise((resolve) => {
    let done = false;
    const finish = (value) => {
      if (done) return;
      done = true;
      $('import-ok').onclick = null;
      $('import-cancel').onclick = null;
      closeSheet(sheet);
      resolve(value);
    };
    $('import-ok').onclick = () => {
      const stt = $('import-stt').checked;
      try {
        localStorage.setItem(IMPORT_STT_KEY, stt ? 'on' : 'off');
      } catch {
        // 이번에만
      }
      finish({ stt });
    };
    $('import-cancel').onclick = () => finish(null);
    openSheet(sheet, { onClose: () => finish(null) });
  });
}

// 메모 폴더의 소리 파일을 받아써서 그 메모 끝에 넣는다 (오래 걸리므로 메모를 만든 뒤 따로)
// 받아쓰는 중인 메모 (그사이 잠긴 메모를 닫아도 열쇠를 들고 있다가 넣게)
app.transcribing = new Map(); // memoId → 진행 중인 수
async function transcribeInto(memoId, items) {
  app.transcribing.set(memoId, (app.transcribing.get(memoId) ?? 0) + 1);
  try {
    await transcribeEach(memoId, items);
  } finally {
    const n = (app.transcribing.get(memoId) ?? 1) - 1;
    if (n > 0) app.transcribing.set(memoId, n);
    else {
      app.transcribing.delete(memoId);
      app.heldLocks.delete(memoId);
    }
  }
}
async function transcribeEach(memoId, items) {
  for (const item of items) {
    try {
      toast(UI.transcribing);
      const res = await call('transcribe', { rel: item.src, terms: app.sttTerms() });
      const text = polish(String(res?.text ?? '').trim());
      if (!text) {
        toast('인식된 말소리가 없어요');
        continue;
      }
      // 그 소리 줄에 붙여 음성 카드로 (소리 줄을 못 찾으면 메모 끝에)
      if (note.currentId() === memoId && note.getEditor()) {
        if (!note.attachTranscript(item.src, text)) note.appendText(importText(text).markdown);
      } else {
        const opened = openHeld(memoId);
        const memo = app.vault.get(memoId);
        if (memo?.needsPassword) {
          closeHeld(memoId, opened);
          toast('잠긴 메모라 받아쓴 내용을 넣지 못했어요. 메모를 열고 다시 받아써 주세요', true);
          continue;
        }
        const next = memo && attachTranscript(memo.body, item.src, text);
        if (next) app.vault.save(memoId, next);
        else if (memo) app.vault.save(memoId, `${memo.body.replace(/\s+$/, '')}\n\n${importText(text).markdown}\n`);
        closeHeld(memoId, opened);
      }
      toast('받아쓴 내용을 추가했어요');
    } catch (err) {
      toast(err.message || '받아쓰지 못했어요', true);
    }
  }
}

// 공유하기로 받은 글·주소·파일로 새 메모 (PC의 매직 카피와 같은 모양: 제목 → 글 → 파일 → 출처)
//   마크다운 글·.md 파일은 서식대로, 소리 파일은 받아쓸지 묻는다
async function memoFromShare(payload) {
  const text = String(payload.text ?? '').trim();
  const subject = String(payload.subject ?? '').trim();
  let files = payload.files ?? [];
  if (!text && !files.length) return;
  const docs = files.filter((f) => isTextDocument(f.name, f.mime));
  const audio = files.filter((f) => !docs.includes(f) && mediaKind({ name: f.name || '', type: f.mime || '' }) === 'audio');
  let stt = false;
  if (audio.length) {
    const answer = await askAudioImport(audio);
    if (!answer) {
      for (const f of files) {
        try {
          fs.dropTemp(f.temp);
        } catch {
          // 임시 파일은 하루 뒤 치워진다
        }
      }
      return;
    }
    stt = answer.stt;
  }
  // .md · .txt는 첨부가 아니라 글로
  const docTexts = [];
  for (const f of docs) {
    try {
      docTexts.push(stripFrontMatter(fs.readTempText(f.temp) ?? ''));
      fs.dropTemp(f.temp);
    } catch {
      docTexts.push('');
    }
  }
  files = files.filter((f) => !docs.includes(f));
  const id = app.vault.create({});
  let audioItems = [];
  await app.openMemo(id, {
    capture: async (editor) => {
      const url = loneUrl(text);
      const docHasTitle = docTexts.some((t) => /^#\s/.test(t));
      if (subject && !text.includes(subject) && !url && !docHasTitle) editor.setMarkdown(`# ${esc(subject)}\n`);
      else if (!text && !docTexts.length && files.length) editor.setMarkdown(`# ${esc(sharedFilesTitle(files, audio.length, payload.app))}\n`);
      editor.focusEnd();
      // 주소 하나는 링크 카드, 마크다운 글은 서식대로, 그냥 글은 줄마다 문단으로
      if (text) editor.pasteData({ text: url ?? importText(text).markdown });
      for (const t of docTexts) if (t) editor.pasteData({ text: importText(t).markdown });
      if (files.length) {
        const items = note.tempsToItems(files);
        audioItems = items.filter((it) => it.kind === 'audio');
        editor.insertItems(await editor.arrangeItems(items)); // 사진 여러 장은 어떻게 넣을지 묻고, 문서는 첫 쪽 썸네일과 함께
      }
      await new Promise((r) => setTimeout(r, 30));
      editor.appendMarkdown(sourceLine(payload.app));
      await editor.imagesSettled();
      // 태그를 저절로: 그림만 받았으면 화면 캡처, 주소 하나면 링크, 소리면 음성, 그 밖은 공유
      const onlyImages = !text && !docTexts.length && files.length > 0 && files.every((f) => mediaKind({ name: f.name || '', type: f.mime || '' }) === 'image');
      const source = onlyImages ? 'capture' : url ? 'link' : audio.length ? 'audio' : 'share';
      const tags = note.autoTagIncoming(source);
      note.flush();
      document.activeElement?.blur(); // 키보드는 올리지 않는다 (이어 쓰려면 누르기)
      toast(tags.length ? `메모를 만들었어요, ${tags.map((t) => `#${t}`).join(' ')}` : UI.memoCreated);
    },
  });
  if (stt && audioItems.length && recorder.sttReady()) transcribeInto(id, audioItems);
}

// 글 없이 파일만 받았을 때의 제목: 파일 이름(Screenshot_2026….png) 대신 사람이 읽는 이름 — 음성 메모와 같은 모양
//   화면 캡처 · 10월 5일 오전 8:34 / 사진 3장 · … / 음성 메모 · … / 파일 하나는 그 이름 (보고서.pdf)
const SCREENSHOT = /screen ?shot|screencap|스크린샷|화면 ?캡처|캡처/i;
function sharedFilesTitle(files, audioCount, fromApp = '') {
  const when = whenLabel(Date.now());
  if (audioCount === files.length) return `음성 메모 ${when}`;
  const images = files.filter((f) => mediaKind({ name: f.name || '', type: f.mime || '' }) === 'image');
  if (images.length === files.length) {
    if (files.some((f) => SCREENSHOT.test(f.name || '')) || SCREENSHOT.test(fromApp)) return `화면 캡처 ${when}`;
    return files.length === 1 ? `이미지 ${when}` : `이미지 ${files.length}장 ${when}`;
  }
  return files.length === 1 ? files[0].name : `파일 ${files.length}개 ${when}`;
}

async function handleIntent() {
  let payload;
  try {
    payload = native.takeIntent();
  } catch {
    return;
  }
  if (!payload || !app.vault) {
    pendingIntent = payload ?? pendingIntent;
    return;
  }
  if (payload.type === 'open' && payload.memoId) {
    app.openMemo(payload.memoId, { alarm: payload.label ? { label: payload.label } : undefined, highlight: true });
  } else if (payload.type === 'new') {
    app.newMemo({ voice: payload.voice === true });
  } else if (payload.type === 'widget-pick') {
    widgets.startPick(payload.widgetId, { toast });
  } else if (payload.type === 'share') {
    await memoFromShare(payload);
  }
}
let pendingIntent = null;

// ---------- 새 메모: + 를 누르면 위성 버튼 (음성 메모 · 글 메모) ----------

const fab = $('fab');
const fabMenu = $('fab-menu');
function setFabMenu(open) {
  if (open === !fabMenu.hidden) return false;
  fab.setAttribute('aria-expanded', String(open));
  fab.classList.toggle('open', open);
  $('fab-scrim').hidden = !open;
  if (open) {
    fabMenu.hidden = false;
    fabMenu.classList.remove('closing');
    haptic(8);
  } else {
    fabMenu.classList.add('closing');
    setTimeout(() => {
      if (fab.getAttribute('aria-expanded') === 'false') fabMenu.hidden = true;
      fabMenu.classList.remove('closing');
    }, 160);
  }
  return true;
}
app.closeFabMenu = () => setFabMenu(false);
fab.addEventListener('click', () => setFabMenu(fabMenu.hidden));
$('fab-scrim').addEventListener('click', () => setFabMenu(false));
fabMenu.addEventListener('click', (e) => {
  const b = e.target.closest('[data-new]');
  if (!b) return;
  setFabMenu(false);
  app.newMemo({ voice: b.dataset.new === 'voice', ink: b.dataset.new === 'ink' });
});

// ---------- 메모 폴더 열기 ----------

let started = false;
let changeTimer = null;

function openVault() {
  app.vault?.close();
  note.closeNote({ quiet: true });
  closeAllSheets();
  const vault = new Vault();
  try {
    vault.open();
  } catch (err) {
    console.error(err);
    showSetup(`메모 폴더를 열지 못했어요. 다른 폴더를 골라 주세요. (${err.message})`);
    return;
  }
  app.vault = vault;
  app.vaultInfo = native.info().vault;
  app.previews ??= new LinkPreviews();
  app.previews.reset();
  vault.on('changed', (detail) => {
    note.onVaultChanged(detail);
    clearTimeout(changeTimer);
    changeTimer = setTimeout(() => list.refresh(), 60);
    alarms.scheduleSoon();
    widgets.publishSoon();
    // 이어 쓰기 안내는 다른 기기에서 내용이 바뀌어 들어온 것만 (휴대폰에서 고정·색·알림을 바꾼 것으로 뜨지 않게)
    showHandoff((detail.external ?? []).filter((id) => !detail.removed?.includes(id)));
  });
  vault.on('error', (err) => console.warn('[메모 폴더]', err));
  $('setup').hidden = true;
  list.refresh();
  list.show();
  if (app.sandbox) return; // 연습 공간: 알림 · 위젯 · 동기화 · 이어 쓰기 안내 · 휴지통 비우기는 실제 폴더 것 그대로
  purgeOldTrash();
  if (!started) {
    started = true;
    alarms.startup();
  }
  alarms.start();
  alarms.schedule();
  renderDrive();
  setTimeout(maybeStartTutorial, 700); // 처음이면 튜토리얼 (메모 폴더를 연 뒤 한 번)
  if (app.vaultInfo?.drive) {
    drive.syncSoon();
    call('notifyPermission').then(() => refreshNotifyRow()).catch(() => {}); // 다른 기기의 새 메모 · 고친 메모 알림 (거절하면 안드로이드가 더 묻지 않는다)
  }
  recorder.resume(); // 녹음이 도는 중인지, 꺼져 있는 동안 끝난 녹음이 있는지
  widgets.publishSoon(0); // 앱이 꺼져 있는 동안 바뀐 메모(동기화 등)를 위젯에도
  // 켜기 전에 PC에서 방금 고친 메모가 있으면 (가장 최근 하나)
  if (!pendingIntent) showHandoff(recentlyUpdated(vault.list()).map((m) => m.id));
  if (pendingIntent) {
    const p = pendingIntent;
    pendingIntent = null;
    if (p.type === 'open' && !p.memoId) app.showList(); // 묶은 놓친 알림 (휴대폰을 다시 켠 뒤) — 메모 하나가 아니라 목록으로
    else if (p.type === 'open') app.openMemo(p.memoId, { alarm: p.label ? { label: p.label } : undefined, highlight: true });
    else if (p.type === 'new') app.newMemo({ voice: p.voice === true });
    else if (p.type === 'widget-pick') widgets.startPick(p.widgetId, { toast });
    else if (p.type === 'share') memoFromShare(p);
  }
}

// ---------- 튜토리얼 연습 공간: 내 메모는 그대로 두고 앱 안의 빈 폴더(예시 메모)에서 연습, 끝나면 폴더째 지운다 ----------
async function enterSandbox() {
  if (app.sandbox || !app.vault) return;
  try {
    setSandbox(true);
  } catch (err) {
    console.warn('연습 공간을 열지 못해 내 메모 폴더에서 해요', err);
    return;
  }
  app.sandbox = true;
  openVault();
  const vault = app.vault;
  // 예시 사진: 앱에 든 사진을 연습 폴더 첨부로
  const photo = async (name) => {
    const r = await fetch(new URL(`../../app/assets/tutorial/sample/${name}.jpg`, import.meta.url));
    return r.ok ? vault.saveAttachment(new Uint8Array(await r.arrayBuffer()), 'jpg') : null;
  };
  try {
    await seedTutorialSandbox(vault, toLocalIso, { photo });
  } catch (err) {
    // 채우는 사이 튜토리얼을 끝내 연습 폴더가 닫혔으면 그만 (예시 메모는 연습 폴더와 함께 사라진다)
    if (app.vault === vault) console.warn('예시 메모를 다 넣지 못했어요', err);
  }
  if (app.vault === vault) list.refresh();
}
function leaveSandbox() {
  if (!app.sandbox) return;
  note.closeNote({ quiet: true });
  app.vault?.close();
  app.vault = null;
  try {
    setSandbox(false);
  } catch (err) {
    console.warn('연습 공간을 닫지 못했어요', err);
  }
  app.sandbox = false;
  openVault();
}

// ---------- 이어 쓰기: PC·AI 비서에서 방금 고친 메모 → "PC에서 방금 고친 메모: 장보기 [열기]" ----------
const handoffSeen = new Set();
// 규칙(지금 보고 있는 메모는 본 것으로, 처음 하나만)은 core/handoff.js의 pickHandoff — PC와 같음
function showHandoff(ids) {
  const hit = pickHandoff(ids.map((id) => app.vault?.get(id)), { mine: 'phone', seen: handoffSeen, isOpen: (id) => note.currentId() === id });
  if (hit) toast(handoffText(hit.from, hit.memo.title), false, { label: '열기', run: () => app.openMemo(hit.memo.id) });
}

// ---------- 앱의 소식 ----------

on('intent', handleIntent);
on('widget', () => app.vault?.scan()); // 위젯에서 할 일을 체크함 → 파일을 다시 읽는다
on('history', () => list.refreshHistory());
// Google Drive 동기화 소식: 내려받은 게 있으면 메모 폴더를 바로 다시 읽는다
on('sync', (st) => {
  renderDrive();
  const deviceSt = !st.error && st.sheetError ? { ...st, error: `AI 받은함: ${st.sheetError}` } : st;
  if (app.vault && drive.status().active) writeDevice(deviceSt, app.vaultInfo?.label ?? ''); // 기기 상태 파일 (다른 기기 · AI 가 본다 — device.js)
  if (st.changed) app.vault?.scan();
  else if (app.vault && !app.vault.list().length) list.render(); // 빈 목록의 "받는 중" 안내를 맞춘다
  if (st.conflicts?.length) toast(`두 기기에서 동시에 고친 메모 ${st.conflicts.length}개는 사본으로 남겼어요`);
  if (st.sheetApplied > 0) toast(`AI 비서가 보낸 요청 ${st.sheetApplied}개를 메모에 반영했어요`);
  if (st.sheetError) toast(`AI 받은함 오류: ${st.sheetError}`, true);
  // 구 네이티브 앱(sheetApplied 필드 미지원) 호환 폴백 — 신 네이티브(DriveSync.kt)가 직접 처리하면 건너뛴다
  if (st.sheetApplied === undefined && st.state === 'idle' && app.vault && drive.status().active && inboxTurn()) {
    processSheet(app.vault)
      .then((n) => n && toast(`AI 비서가 보낸 요청 ${n}개를 메모에 반영했어요`))
      .catch((err) => {
        const msg = err?.message ?? String(err);
        console.warn('AI 받은함', msg);
        toast(`AI 받은함 오류: ${msg}`, true);
      });
  }
});
on('alarm', () => alarms.tick());
// S펜 버튼을 누르고 있는지 (앱이 알려 줌) → 손 메모 그리기가 지우개로 (app/js/ink-editor.js)
on('penButton', ({ down }) => window.dispatchEvent(new CustomEvent('memoking:pen-button', { detail: Boolean(down) })));
on('keyboard', ({ open }) => {
  nativeKeyboard = true;
  note.setKeyboard(open);
});
// 안드로이드 11 아래는 앱이 키보드 소식을 못 보내므로 화면 높이로 짐작한다
let nativeKeyboard = false;
let fullHeight = window.innerHeight;
window.addEventListener('resize', () => {
  if (nativeKeyboard) return;
  fullHeight = Math.max(fullHeight, window.innerHeight);
  note.setKeyboard(window.innerHeight < fullHeight * 0.8);
});
document.addEventListener('input', () => app.vault?.typing(), true); // 글 쓰는 동안 폴더 살피기를 쉰다 (vault.js resume)
on('app', (state) => {
  if (state === 'pause') {
    note.flush();
    app.vault?.pause();
    alarms.stop();
  } else if (state === 'resume' && app.vault) {
    app.vault.scan();
    renderDrive();
    list.refreshHistory(); // "알림 접근" 을 켜고 돌아왔을 때
    app.vault.resume();
    recorder.resume();
    alarms.start();
  }
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) return;
  note.flush();
  // 앱을 나가면 비밀 폴더는 바로 잠근다 — 사진 · 파일을 고르거나 공유하러 잠깐 다른 화면에 간 것은 빼고
  if (!awayForPick()) app.lockSecrets();
  widgets.cancelPick(); // 위젯 고르기 중에 앱을 떠나면 그만 (돌아와 연 메모가 위젯에 놓이지 않게)
});

// 뒤로 가기: 확인 창 → 열린 창(다른 캘린더 · 일정 만들기 등) → 색판 → 시트 → 메모 → 목록의 검색·필터 → (앱이 뒤로)
setBackHandler(() => {
  if (closeConfirm()) return true;
  if (tutorialBack()) return true; // 첫 인사 말풍선: 나중에 볼게요
  if (note.closeFind()) return true; // 메모 안 찾기 막대
  if (cancelTopDialog()) return true;
  if (note.closePalette()) return true;
  if (note.closeStyleMenu()) return true;
  if (note.closeInk()) return true;
  if (note.closeAddMenu()) return true;
  if (setFabMenu(false)) return true;
  if (sheetOpen()) return closeTopSheet();
  if (panes.back()) return true; // 태블릿: 옆에 꺼낸 목록부터 넣기
  if (note.isOpen()) {
    app.showList();
    return true;
  }
  if (!$('list-screen').hidden) return list.back();
  return false;
});

// ---------- 시작 ----------

list.setup();
panes.setupPanes({ note });
let tutBefore = null;
setupTutorial({
  screen: () => (note.isOpen() ? 'note' : 'list'),
  markdown: () => (note.isOpen() ? note.editorMarkdown() : ''),
  append: (md) => note.appendText(md),
  edit: () => note.useEditMode(),
  zoom: { get: note.noteZoom, set: note.setNoteZoom },
  has: (need) => need !== 'workLife' || list.workLifeOn(), // Work / Life 나누기가 꺼져 있으면 그 단계는 안내만 (켜기 단추로 바로 켤 수 있음)
  enable: (need) => need === 'workLife' && list.setWorkLife(true),
  // 연습하며 바꾼 카드 모양 · 태그 고르기 · 모드는 끝나면 처음대로
  onStart: () => {
    tutBefore = list.tutorialSnapshot();
    enterSandbox();
  },
  onFinish: () => {
    list.tutorialRestore(tutBefore);
    tutBefore = null;
    leaveSandbox();
  },
  sandbox: () => app.sandbox === true,
});
const info = native.info();
if (info.vault?.ok) openVault();
else showSetup(info.vault ? '메모 폴더에 더 이상 접근할 수 없어요. 폴더를 다시 골라 주세요.' : '');
native.ready();
// 앱 안 업데이트: 설정의 줄을 맡기고, 켠 뒤 조금 있다 조용히 새 버전 확인 (목록이 먼저 뜨게. 새 버전이 있을 때만 시트가 뜬다)
setupUpdates({ currentVersion: info.version });
setTimeout(() => checkForUpdate({ silent: true }), 4000);
// 지난번에 앱이 멈췄거나 위젯에서 오류가 났으면: 알리고 그 내용을 복사해 보낼 수 있게 (휴대폰에서만 나는 오류를 고치려고)
try {
  const lastError = native.lastError();
  if (lastError) {
    setTimeout(() => toast('지난번에 메모킹에 오류가 있었어요', true, {
      label: '내용 복사',
      run: () => {
        native.copyText(lastError);
        toast('오류 내용을 복사했어요. 개발자에게 붙여 넣어 보내 주세요');
      },
    }), 800);
  }
} catch (err) {
  console.warn('오류 기록', err);
}
await handleIntent();
// 업데이트로 Drive 연결 방식이 바뀐 경우: 한 번 알려 주고, 누르면 바로 다시 연결 (메모는 그대로)
try {
  const ds = drive.status();
  if (ds.reconnect && !ds.connected && app.vault) {
    toast('Google Drive 동기화를 다시 켜 주세요 (메모는 그대로예요)', false, { label: '연결', run: () => startConnect(() => openVault()) });
  } else if (ds.restored && !localStorage.getItem('memoking.restoredHint')) {
    // 새 휴대폰으로 옮겨 왔다(Drive 로그인은 백업하지 않는다) · 연결을 끊었다 — 한 번만 알린다
    localStorage.setItem('memoking.restoredHint', '1');
    toast('Google Drive와 연결되어 있지 않아요. 다시 연결하면 PC와 메모를 맞춰요', false, { label: '연결', run: () => startConnect(() => openVault()) });
  }
} catch {
  // 미리보기 등
}
document.documentElement.dataset.ready = 'true';

// 고르기 칸(role=radiogroup): 칸마다 radio, 화살표로 고르기 (dom.js)
radioGroups();
