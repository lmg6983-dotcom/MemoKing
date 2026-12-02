// 화면 쪽 작은 도우미 — PC·휴대폰이 같이 쓴다

/** 강한 ease-out (CSS 의 --ease-out 과 같은 곡선): 처음이 빨라 바로 반응하는 느낌 — JS 움직임은 모두 이것 */
export const EASE_OUT = 'cubic-bezier(0.23, 1, 0.32, 1)';

// 톡 하는 진동: 손가락으로 쓰는 기기만 (PC 크롬은 막고 경고를 남긴다)
export function haptic(pattern) {
  if (matchMedia('(pointer: coarse)').matches) navigator.vibrate?.(pattern);
}

/** 창 닫기 키 — Esc · Ctrl+W (모든 창 같게). 한글 조합을 그만두는 Esc · 메뉴 · 판이 먼저 받은 키 · 열린 대화 상자의 Esc 는 빼고.
 *  편집기(ProseMirror)는 Esc 를 늘 preventDefault 한다 — 메모 창은 prevented: false 로 묻고, Esc 를 받은 판은 stopPropagation 한다 */
export function isCloseKey(e, { prevented = e.defaultPrevented } = {}) {
  if (e.isComposing || e.keyCode === 229 || prevented || e.altKey || e.shiftKey) return false;
  const mod = e.ctrlKey || e.metaKey;
  if (e.key === 'Escape') return !mod && !document.querySelector('dialog[open]');
  return mod && e.code === 'KeyW';
}

// 움직임 줄이기를 켠 사람에게는 날아다니는 효과를 쉬게
export const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** 화면이 크게 바뀌는 일(Work ↔ Life)을 부드럽게: 바꾸기 전후를 겹쳐 보인다 (base.css ::view-transition-*) — 안 되면 바로
 *  @returns {Promise<void>} 바뀐 화면이 그려지기 시작할 때 (겹쳐 보이기를 못 쓰면 곧바로) */
export function withViewTransition(update) {
  if (reduceMotion() || typeof document.startViewTransition !== 'function' || document.hidden) {
    update();
    return Promise.resolve();
  }
  try {
    const t = document.startViewTransition(update);
    t.ready.catch(() => {});
    return t.updateCallbackDone.catch(() => {});
  } catch {
    update();
    return Promise.resolve();
  }
}

/**
 * 해 · 달 스위치 (base.css .mode-switch): 해가 달 자리까지 갈 거리(--ms-travel)를 재고 지금 모드를 보인다.
 *   처음(아직 모드를 보인 적 없음)에는 움직이지 않고 그 자리에 둔다.
 *   모드를 바꿀 때는 withViewTransition 이 바뀐 화면을 그리기 시작한 뒤에 부른다 — 바꾸는 동안 목록을 새로 그리느라
 *   화면이 멈춘 사이에 움직임이 먼저 흘러가 버려, 처음 바꿀 때 해가 뚝 건너뛰어 보였다
 */
export function setModeSwitch(sw, mode) {
  if (!sw) return;
  const fit = () => {
    const orb = parseFloat(getComputedStyle(sw, '::before').width) || 0;
    if (sw.clientWidth && orb) sw.style.setProperty('--ms-travel', `${Math.max(0, sw.clientWidth - orb - 6)}px`);
  };
  if (!sw.msFit) {
    sw.msFit = new ResizeObserver(fit);
    sw.msFit.observe(sw);
  }
  fit();
  const first = !sw.dataset.on;
  if (first) sw.classList.add('ms-still');
  sw.dataset.on = mode;
  if (first) requestAnimationFrame(() => requestAnimationFrame(() => sw.classList.remove('ms-still')));
}

/** 오래 걸릴 수 있는 일 동안 누른 것(단추 · 카드 · 탭)에 aria-busy (base.css: 흐리게 · 기다리는 커서).
 *  금방 끝나는 일에는 깜빡이지 않게 잠시 뒤에 붙이고, 끝나거나 실패하면 걷는다 → work 의 결과 */
export async function busyWhile(el, work, after = 250) {
  const t = setTimeout(() => el?.setAttribute('aria-busy', 'true'), after);
  try {
    return await work;
  } finally {
    clearTimeout(t);
    el?.removeAttribute('aria-busy');
  }
}

/** 다른 창을 띄우는 일(처음 여는 창은 화면을 새로 읽어 늦다): 그 창이 앞으로 와 이 창이 포커스를 잃을 때까지(늦어도 3초) busyWhile */
export function busyUntilBlur(el, work) {
  const covered = new Promise((res) => {
    window.addEventListener('blur', res, { once: true });
    setTimeout(res, 3000);
  });
  return busyWhile(el, Promise.all([work, covered]));
}

// 같은 애니메이션 클래스를 다시 붙여 처음부터 다시 돌린다
export function replayClass(el, cls) {
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
}

// 자리·크기가 바뀐 요소를 transform 으로만 옛 자리에서 미끄러져 오게 (FLIP).
//   width·left 같은 배치 속성을 애니메이션하지 않아 매 프레임 레이아웃을 다시 잡지 않는다.
//   prev: 바꾸기 전 getBoundingClientRect(). 요소의 인라인 transform(자리 잡기용 translate)은 끝값으로 지킨다
export function flipFrom(el, prev, { duration = 200, easing = EASE_OUT } = {}) {
  const next = el.getBoundingClientRect();
  if (!prev?.width || !prev.height || !next.width || !next.height || reduceMotion()) return;
  const dx = prev.left - next.left;
  const dy = prev.top - next.top;
  const sx = prev.width / next.width;
  const sy = prev.height / next.height;
  if (!dx && !dy && sx === 1 && sy === 1) return;
  const base = el.style.transform || '';
  el.animate([
    { transformOrigin: '0 0', transform: `translate(${dx}px, ${dy}px) ${base} scale(${sx}, ${sy})` },
    { transformOrigin: '0 0', transform: base || 'none' },
  ], { duration, easing });
}

/**
 * 탭 줄(role=tablist)을 키보드로: ←→ 로 옆 탭, Home·End 로 처음·끝 (누른 것과 같게 click)
 * Tab 키로는 고른 탭 하나에만 들르게(나머지는 tabindex -1) — 고를 때마다 syncTabStops 를 부른다
 */
export function tabKeys(tablist) {
  tablist.addEventListener('keydown', (e) => {
    const tabs = [...tablist.querySelectorAll('[role="tab"]')].filter((t) => !t.hidden);
    const i = tabs.indexOf(document.activeElement);
    if (i < 0) return;
    const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    const t = tabs[(next + tabs.length) % tabs.length];
    t.focus();
    t.click();
  });
  syncTabStops(tablist);
}
export function syncTabStops(tablist) {
  for (const t of tablist.querySelectorAll('[role="tab"]')) t.tabIndex = t.getAttribute('aria-selected') === 'true' ? 0 : -1;
}

/**
 * 메뉴(펼친 단추 목록)를 키보드로: ↑↓(←→도) 로 다음·이전 항목, Home·End 로 처음·끝. 숨은 항목은 건너뛴다
 * @param {HTMLElement} menu
 * @param {string} items 항목 선택자
 */
export function menuKeys(menu, items) {
  menu.addEventListener('keydown', (e) => {
    const list = [...menu.querySelectorAll(items)].filter((b) => !b.hidden && !b.disabled && b.getClientRects().length);
    if (!list.length) return;
    const i = list.indexOf(document.activeElement);
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    let next;
    if (step) next = i < 0 ? (step > 0 ? 0 : list.length - 1) : (i + step + list.length) % list.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = list.length - 1;
    else return;
    e.preventDefault();
    list[next].focus();
  });
}

/** 메뉴를 키보드로 열었으면(click 의 detail 0) 첫 항목에 포커스 — 마우스로 열면 그대로 */
export function focusFirstIfKeyboard(event, menu, items) {
  if (event?.detail !== 0) return;
  requestAnimationFrame(() => [...menu.querySelectorAll(items)].find((b) => !b.hidden && !b.disabled && b.getClientRects().length)?.focus());
}

/**
 * 화면의 모든 고르기 칸(role=radiogroup)을 제대로: 칸마다 role=radio, ←→↑↓ 로 옆 칸을 고르고(누른 것과 같게 click),
 * Tab 으로는 고른 칸 하나에만 들른다. 나중에 생긴 칸·바뀐 선택도 따라간다 (aria-checked 를 지켜봄)
 */
export function radioGroups(root = document) {
  const radios = (g) => [...g.children].filter((c) => c.matches('button[aria-checked], [role="radio"]') && !c.hidden && !c.disabled);
  const sync = (g) => {
    const list = radios(g);
    const on = list.find((r) => r.getAttribute('aria-checked') === 'true') ?? list[0];
    for (const r of list) {
      if (!r.hasAttribute('role')) r.setAttribute('role', 'radio');
      r.tabIndex = r === on ? 0 : -1;
    }
  };
  const seen = new WeakSet();
  const adopt = () => {
    for (const g of root.querySelectorAll('[role="radiogroup"]')) {
      sync(g);
      if (seen.has(g)) continue;
      seen.add(g);
      g.addEventListener('keydown', (e) => {
        const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
        if (!step) return;
        const list = radios(g);
        const i = list.indexOf(document.activeElement);
        if (i < 0) return;
        e.preventDefault();
        const next = list[(i + step + list.length) % list.length];
        next.focus();
        next.click();
      });
    }
  };
  adopt();
  // 글을 쓰는 동안에도 바뀜이 많으므로 한 화면(프레임)에 한 번만
  let queued = false;
  new MutationObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      adopt();
    });
  }).observe(root.body ?? root, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-checked', 'hidden'] });
}

// 가장 짧은 줄에 차례로 쌓기. 카드를 하나 넣을 때마다 줄 높이를 재면 카드 수만큼 화면 배치를 다시 계산해
//   메모가 많으면 검색 한 번에 몇 초씩 걸렸다 (1,500개에 1초 넘게) — 첫 줄에 모두 넣어 높이를 한 번에 재고 나눈다 (줄 폭은 모두 같다)
/** 카드 목록(PC · 휴대폰)의 엇갈려 쌓기 */
export function stackCards(columns, items, { late, chunk = true } = {}) {
  const run = ++stackRun;
  const single = columns.length < 2;
  const width = columns[0].clientWidth;
  const gap = single ? 0 : parseFloat(getComputedStyle(columns[0]).rowGap) || 0;
  const sums = columns.map(() => 0);
  const known = (it) => it.mkEpoch === stackEpoch && it.mkW === width && it.mkH > 0;
  // 한 묶음을 쌓는다: 높이를 모르는 카드만 첫 줄에 붙여 한 번에 재고(화면 배치 계산 한 번), 줄마다 한 번씩 붙인다
  const place = (batch) => {
    if (single) {
      for (const it of batch) {
        it.mkEpoch ??= stackEpoch; // 한 번 놓인 카드 (다시 그릴 때는 한 번에)
        it.style.containIntrinsicBlockSize = ''; // 격자에서 잰 높이가 한 줄 보기에 남아 내용이 잘리지 않게
      }
      return void columns[0].append(...batch);
    }
    const fresh = batch.filter((it) => !known(it));
    if (fresh.length) {
      // 화면 밖 카드는 그리기를 건너뛰므로(base.css .mk-skip) 잴 때만 잠깐 다 그리게 하고, 잰 높이를 건너뛸 때의 자리 크기로 남긴다
      for (const it of fresh) it.classList.add('mk-measure');
      columns[0].append(...fresh);
      const heights = fresh.map((it) => it.offsetHeight);
      fresh.forEach((it, i) => {
        if (heights[i] > 0) {
          Object.assign(it, { mkH: heights[i], mkW: width, mkEpoch: stackEpoch });
          it.style.containIntrinsicBlockSize = `auto ${heights[i]}px`;
        }
        it.classList.remove('mk-measure');
      });
    }
    const buckets = columns.map(() => []);
    for (const it of batch) {
      let k = 0;
      for (let c = 1; c < columns.length; c++) if (sums[c] < sums[k]) k = c;
      buckets[k].push(it);
      sums[k] += it.mkH + gap;
    }
    columns.forEach((c, i) => buckets[i].length && c.append(...buckets[i]));
  };
  // 처음 보는 카드가 많을 때(앱을 켠 직후 · 폭이 바뀐 뒤)만 나눠 쌓는다: 화면에 보이는 것 먼저, 나머지는 다음 화면 그리기마다 조금씩
  //   (한꺼번에 쌓으면 메모 수백 개에서 화면이 몇 초 멈췄다). 높이를 아는 카드뿐이면 한 번에 — 보던 자리(스크롤)가 그대로 있게
  const unknown = single ? items.reduce((n, it) => n + (it.mkEpoch === undefined ? 1 : 0), 0) : items.reduce((n, it) => n + (known(it) ? 0 : 1), 0);
  // 나눠 쌓기는 목록이 비어 있던 처음에만 (chunk) — 카드가 있던 목록을 나눠 쌓으면 잠깐 짧아진 목록 때문에 보던 자리가 맨 위로 튀었다
  if (!chunk || unknown <= STACK_SYNC_MAX || !width) return void place(items);
  place(items.slice(0, STACK_FIRST));
  let i = STACK_FIRST;
  const step = () => {
    if (run !== stackRun || !columns[0].isConnected) return; // 그사이 다시 그렸다
    const batch = items.slice(i, i + STACK_CHUNK);
    i += STACK_CHUNK;
    late?.(batch);
    place(batch);
    if (i < items.length) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
let stackRun = 0;
// 글꼴이 늦게 실리면 카드 높이가 달라진다 — 그 뒤 처음 쌓을 때 다시 잰다
let stackEpoch = 0;
if (typeof document !== 'undefined') document.fonts?.ready?.then(() => stackEpoch++);
const STACK_SYNC_MAX = 60;
const STACK_FIRST = 40;
const STACK_CHUNK = 80;

/**
 * 밀어서 닫기 (잠깐 뜨는 알림 · 막대): 옆으로(up 이면 위로도) 밀면 손을 따라오다가, 놓으면 날아가며 닫힌다.
 *   조금만 밀었으면 제자리로 돌아온다. 단추 위에서 시작한 것은 그 단추 누르기로 둔다.
 *   onHold(true/false): 손을 대고 있는 동안 저절로 사라지지 않게 (부른 쪽의 시간 재기를 멈추고 다시)
 * @param {HTMLElement} el
 * @param {() => void} onDismiss 다 날아간 뒤에
 *   can(): 지금 닫아도 되는가 (골라야 할 것이 남은 안내는 밀어도 제자리로)
 * @param {{ up?: boolean, onHold?: (holding: boolean) => void, can?: () => boolean }} [o]
 */
export function swipeDismiss(el, onDismiss, { up = false, down = false, onHold = () => {}, can = () => true } = {}) {
  if (el.dataset.swipe) return;
  el.dataset.swipe = '1';
  let s = null;
  const reset = () => {
    el.style.transition = '';
    el.style.translate = '';
    el.style.opacity = '';
  };
  el.addEventListener('pointerdown', (e) => {
    if (e.button > 0 || e.target.closest('button, a, input, textarea')) return;
    s = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId, axis: null, d: 0 };
    onHold(true);
  });
  el.addEventListener('pointermove', (e) => {
    if (!s || e.pointerId !== s.id) return;
    const dx = e.clientX - s.x;
    const dy = e.clientY - s.y;
    if (!s.axis) {
      if (Math.hypot(dx, dy) < 6) return;
      s.axis = Math.abs(dx) >= Math.abs(dy) ? 'x' : (up && dy < 0) || (down && dy > 0) ? 'y' : 'none'; // up · down: 위 · 아래로 밀어도 닫힘
      if (s.axis === 'none') return;
      el.setPointerCapture?.(e.pointerId);
      el.style.transition = 'none';
    }
    if (s.axis === 'none') return;
    s.d = s.axis === 'x' ? dx : up ? Math.min(0, dy) : Math.max(0, dy);
    const span = s.axis === 'x' ? el.offsetWidth : el.offsetHeight * 1.5;
    el.style.translate = s.axis === 'x' ? `${s.d}px 0` : `0 ${s.d}px`;
    el.style.opacity = String(Math.max(0.15, 1 - Math.abs(s.d) / Math.max(1, span)));
  });
  const end = (e) => {
    if (!s || e.pointerId !== s.id) return;
    const g = s;
    s = null;
    if (!g.axis || g.axis === 'none') return onHold(false);
    const speed = Math.abs(g.d) / Math.max(1, performance.now() - g.t); // px/ms
    const far = g.axis === 'x' ? Math.abs(g.d) > Math.min(90, el.offsetWidth * 0.3) : Math.abs(g.d) > 28;
    if (e.type !== 'pointercancel' && can() && (far || (speed > 0.6 && Math.abs(g.d) > 16))) {
      // 민 쪽으로 날아가며 사라짐 (나가는 움직임은 짧게)
      el.style.transition = 'translate 0.18s ease-out, opacity 0.18s ease-out';
      el.style.translate = g.axis === 'x' ? `${Math.sign(g.d) * (el.offsetWidth + 48)}px 0` : `0 ${Math.sign(g.d) * (el.offsetHeight + 48)}px`;
      el.style.opacity = '0';
      setTimeout(() => {
        reset();
        onDismiss();
      }, 180);
      return;
    }
    el.style.transition = `translate 0.22s ${EASE_OUT}, opacity 0.22s ease-out`;
    el.style.translate = '';
    el.style.opacity = '';
    setTimeout(() => (el.style.transition = ''), 240);
    onHold(false);
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
}

/**
 * 옆 목록(폴더)을 펴고 접기 — 바뀐 뒤의 배치를 한 번에 정하고(relayout: 카드는 그 안에서 새 자리로 미끄러진다),
 *   목록은 transform 으로만 옆에서 미끄러진다. 예전에는 여백(margin)을 프레임마다 바꿔 카드 배치를 매번 다시 계산해 끊겼다.
 *   접을 때는 목록을 그 자리에 띄워(배치에서 빼고) 카드가 먼저 넓어진 뒤 목록이 밀려 들어간다
 * @param {HTMLElement} side
 * @param {boolean} show
 * @param {() => void} relayout 펴거나 접은 뒤의 화면으로 다시 그리기 (카드를 스스로 움직이지 않게 — 여기서 움직인다)
 * @param {HTMLElement} [cards] 카드 칸들(.item)이 든 곳 — 카드는 크기는 바로, 자리만 옛 자리에서 미끄러진다
 */
export async function slideSide(side, show, relayout, cards) {
  const keep = side.style.cssText;
  // 카드를 감싼 칸(.item)을 잰다 (화면 밖 칸은 그리기를 건너뛰어, 안의 카드를 재면 모두 다시 계산한다). 화면 근처만
  const vh = window.innerHeight;
  const near = (r) => r.width && r.bottom > -vh * 0.5 && r.top < vh * 1.5;
  const idOf = (it) => it.firstElementChild?.dataset.id;
  const before = new Map();
  for (const it of cards?.querySelectorAll('.item') ?? []) {
    const r = it.getBoundingClientRect();
    if (near(r)) before.set(idOf(it), r);
  }
  if (show) side.hidden = false;
  else {
    const r = side.getBoundingClientRect();
    Object.assign(side.style, { position: 'fixed', left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, maxHeight: 'none', margin: '0', zIndex: '30', background: 'var(--bg)' });
  }
  relayout();
  const moves = [];
  for (const it of cards?.querySelectorAll('.item') ?? []) {
    const a = before.get(idOf(it));
    if (a) moves.push([it, a, it.getBoundingClientRect()]); // 먼저 모두 재고 나서 움직인다
  }
  for (const [it, a, b] of moves) {
    const dx = a.left - b.left;
    const dy = a.top - b.top;
    if (Math.abs(dx) >= 1 || Math.abs(dy) >= 1) it.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: 220, easing: EASE_OUT });
  }
  const w = side.offsetWidth;
  const off = { transform: `translateX(${-w}px)`, opacity: 0 };
  const on = { transform: 'none', opacity: 1 };
  const anim = side.animate(show ? [off, on] : [on, off], { duration: 220, easing: EASE_OUT, fill: 'forwards' });
  await anim.finished.catch(() => {});
  if (!show) {
    side.hidden = true;
    side.style.cssText = keep;
  }
  anim.cancel();
}
