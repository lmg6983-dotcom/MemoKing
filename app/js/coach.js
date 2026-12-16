import { flipFrom, haptic, reduceMotion, replayClass } from './dom.js';
import { icon } from './icons.js';
// 튜토리얼 말풍선 — 비출 요소 둘레만 밝게 두고 나머지를 어둡게, 옆에 안내 말풍선. (PC·휴대폰 함께)
// 화면은 그대로 눌러지므로(따라 하기) 비춘 버튼을 실제로 눌러 볼 수 있다.
//   - 머리: 단계 아이콘 · 진행 막대 · 몇 번째인지
//   - 직접 해 보기 단계: 눌러야 할 곳 하나만 노란 테두리로 비춘다 + "이렇게 해 보세요" — 해 내면 다음 말풍선에 "잘했어요" 와 꽃가루
//   - 안내만 하는 단계는 아무것도 비추지 않는다 (눌러야 할 곳으로 헷갈리지 않게) — 말풍선만 그 근처에
//   - 실제 화면 사진(app/assets/tutorial/): 누르면 크게
//   - 말풍선은 비춘 곳 · 직접 해 볼 곳(step.keep)을 가장 덜 가리는 자리에, 해 보기 시작하면 작은 알약으로 접힘
// 단계 진행은 PC 는 메인 프로세스, 휴대폰은 tutorial.js 가 맡고(core/tutorial.js), 여기서는 보여 주고 버튼만 전한다.

const shotUrl = (name) => new URL(`../assets/tutorial/${name}`, import.meta.url).href;

/** @param {{ onStep?: (step: object|null) => void }} [o] onStep: 단계가 바뀔 때 (직접 해 보기 판정의 시작점) */
export function setupCoach(api, o = {}) {
  const spot = document.createElement('div');
  spot.className = 'coach-spot';
  const bubble = document.createElement('div');
  bubble.className = 'coach-bubble';
  bubble.setAttribute('role', 'dialog');
  bubble.setAttribute('aria-live', 'polite');
  spot.hidden = true;
  bubble.hidden = true;
  document.body.append(spot, bubble);

  let step = null;
  let timer = null;

  function targetEl() {
    for (const selector of step?.target ?? []) {
      const found = document.querySelector(selector);
      if (found && found.getClientRects().length) return found;
    }
    return null;
  }

  // 말풍선 자리: 비춘 곳(target)과 직접 해 볼 곳(step.keep — 본문 글, 열린 메뉴 등)을 가장 덜 가리는 곳.
  //   비춘 곳 아래 · 위 · 오른쪽 · 왼쪽 · 네 귀퉁이를 견주고, 메뉴가 열리고 닫히면 따라 옮긴다 (조금 나은 정도로는 안 움직임)
  const visibleRects = (selectors, limit = 60) => {
    const out = [];
    for (const sel of selectors ?? []) {
      for (const e of document.querySelectorAll(sel)) {
        if (!e.getClientRects().length) continue;
        const r = e.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) out.push(r);
        if (out.length >= limit) return out;
      }
    }
    return out;
  };
  const overlap = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  let placedAt = null;
  let autoMini = false; // 이 단계에서 자리가 없어 저절로 접었음 (한 번만 — 사람이 펼치면 그대로 둔다)

  function place() {
    if (!step) return;
    const target = targetEl();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const pad = 6;
    let r = null;
    const prevSpot = spot.hidden ? null : spot.getBoundingClientRect();
    // 노란 테두리는 직접 눌러 볼 곳에만 — 안내만 하는 단계는 비추지 않고 말풍선만 그 곁에 둔다 (강조가 여럿이면 헷갈림)
    spot.hidden = Boolean(target) && !step.advance;
    if (target) {
      const t = target.getBoundingClientRect();
      r = {
        left: Math.max(2, t.left - pad), top: Math.max(2, t.top - pad),
        right: Math.min(vw - 2, t.right + pad), bottom: Math.min(vh - 2, t.bottom + pad),
      };
      if (!spot.hidden) {
        Object.assign(spot.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.right - r.left}px`, height: `${r.bottom - r.top}px` });
        spot.classList.remove('center');
        flipFrom(spot, prevSpot);
      }
    } else {
      // 비출 곳이 없으면 화면 전체를 어둡게 하고 가운데에 말풍선
      Object.assign(spot.style, { left: `${vw / 2}px`, top: `${vh / 2}px`, width: '0px', height: '0px' });
      spot.classList.add('center');
    }
    const bw = bubble.offsetWidth;
    const bh = bubble.offsetHeight;
    const m = 8;
    const clampX = (x) => Math.min(Math.max(m, x), Math.max(m, vw - bw - m));
    const clampY = (y) => Math.min(Math.max(m, y), Math.max(m, vh - bh - m));
    let best;
    if (!r && !step.keep?.length) best = { left: (vw - bw) / 2, top: (vh - bh) / 2 };
    else {
      const avoid = visibleRects(step.keep);
      // 글 쓰는 단계: 쓰고 있는 줄과 그 아래 몇 줄은 비워 둔다 (치는 글자가 말풍선 밑으로 들어가지 않게)
      if (step.write) {
        const room = writeRoom();
        if (room) avoid.push(room, room); // 다른 것보다 두 배로 피한다
        avoid.push(...visibleRects(['#note-screen > .bar', '#format-bar'])); // 쓰면서 누를 위·아래 막대도
      }
      const candidates = [];
      if (r) {
        candidates.push(
          { left: clampX(r.left), top: r.bottom + 12 }, // 아래
          { left: clampX(r.left), top: r.top - 12 - bh }, // 위
          { left: r.right + 12, top: r.top }, // 오른쪽 (위 맞춤)
          { left: r.right + 12, top: r.bottom - bh }, // 오른쪽 (아래 맞춤)
          { left: r.left - 12 - bw, top: r.top }, // 왼쪽
          { left: r.left - 12 - bw, top: r.bottom - bh },
          { left: clampX(r.right - bw), top: r.top - 12 - bh }, // 위 (오른쪽 맞춤)
          { left: clampX(r.right - bw), top: r.bottom + 12 },
        );
      } else candidates.push({ left: (vw - bw) / 2, top: (vh - bh) / 2 });
      candidates.push({ left: vw - bw - m, top: m }, { left: m, top: m }, { left: vw - bw - m, top: vh - bh - m }, { left: m, top: vh - bh - m });
      // 휴대폰처럼 좁은 화면: 가운데 줄을 위아래로 훑어 가장 덜 가리는 높이 (키보드가 올라와 화면이 낮아도)
      if (vw < 560) for (let y = m; y <= vh - bh - m; y += 12) candidates.push({ left: (vw - bw) / 2, top: y });
      const score = (c) => {
        const box = { left: c.left, top: c.top, right: c.left + bw, bottom: c.top + bh };
        const onTarget = r ? overlap(box, r) : 0;
        let sum = onTarget * 4 + (onTarget > 0 ? 1e6 : 0); // 눌러야 할 곳은 절대 가리지 않게 (해 볼 곳이 아무리 넓어도 조금이라도 가리면 뒤로)
        for (const k of avoid) sum += overlap(box, k);
        return sum;
      };
      let bestScore = Infinity;
      let bestCover = 0;
      // 화면 안으로 당긴 자리끼리 견준다 (가리는 넓이가 같으면 비춘 곳 가까운 자리 먼저)
      for (const [i, c] of candidates.map((c) => ({ left: clampX(c.left), top: clampY(c.top) })).entries()) {
        const cover = score(c);
        if (cover + i < bestScore) {
          bestScore = cover + i;
          bestCover = cover;
          best = c;
        }
      }
      // 어디에 두어도 해 볼 곳을 꽤 가리면(키보드가 올라온 채 메뉴가 펼쳐진 휴대폰 등) 처음부터 작은 알약으로
      const keepArea = avoid.reduce((sum, k) => sum + (k.right - k.left) * (k.bottom - k.top), 0) + (r ? (r.right - r.left) * (r.bottom - r.top) * 4 : 0);
      if (step.advance && !bubble.classList.contains('mini') && !autoMini && keepArea && bestCover > keepArea * 0.08) {
        autoMini = true;
        return setMini(true);
      }
      // 지금 자리가 거의 같은 정도면 그대로 (말풍선이 이리저리 뛰지 않게)
      if (placedAt) {
        const cur = { left: clampX(placedAt.left), top: clampY(placedAt.top) };
        if (score(cur) <= bestScore * 1.1 + 40) best = cur;
      }
    }
    placedAt = best;
    bubble.style.left = `${Math.max(m, best.left)}px`;
    bubble.style.top = `${Math.max(m, best.top)}px`;
  }

  // 쓰고 있는 자리: 글자 커서(없으면 본문 마지막 줄)부터 아래로 몇 줄 — 화면 폭 전체
  function writeRoom() {
    const doc = document.querySelector('.ProseMirror');
    if (!doc || !doc.getClientRects().length) return null;
    let line = null;
    const sel = getSelection();
    if (sel?.rangeCount && doc.contains(sel.anchorNode)) {
      const rs = sel.getRangeAt(0).getClientRects();
      const rr = rs.length ? rs[rs.length - 1] : sel.anchorNode.nodeType === 1 ? sel.anchorNode.getBoundingClientRect() : sel.anchorNode.parentElement?.getBoundingClientRect();
      if (rr && rr.height) line = rr;
    }
    line ??= doc.lastElementChild?.getBoundingClientRect();
    if (!line) return null;
    return { left: 0, right: window.innerWidth, top: line.top - 6, bottom: line.bottom + 96 };
  }

  // 직접 해 보는 동안: 말풍선을 작은 알약으로 접어 둔다 (밖을 누르거나 글을 치면 저절로, 누르면 다시 펼침)
  function setMini(on) {
    if (bubble.classList.contains('mini') === on) return;
    bubble.classList.toggle('mini', on);
    placedAt = null;
    place();
  }
  document.addEventListener('pointerdown', (e) => {
    if (step?.advance && !bubble.hidden && !bubble.contains(e.target)) setMini(true);
  }, true);
  document.addEventListener('keydown', (e) => {
    if (step?.advance && !bubble.hidden && !bubble.contains(e.target) && !e.ctrlKey && !e.metaKey && e.key.length === 1) setMini(true);
  }, true);
  // 휴대폰 키보드는 keydown 에 글자를 알려 주지 않으므로(Unidentified) 글이 들어올 때·한글 조합을 시작할 때도
  for (const type of ['beforeinput', 'compositionstart']) {
    document.addEventListener(type, (e) => {
      if (step?.advance && !bubble.hidden && !bubble.contains(e.target)) setMini(true);
    }, true);
  }

  function button(label, className, action) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = className;
    b.textContent = label;
    b.dataset.coachAction = action;
    return b;
  }

  function show(next) {
    const prevId = step?.id;
    step = next;
    clearInterval(timer);
    if (!step) {
      spot.hidden = true;
      bubble.hidden = true;
      document.body.classList.remove('coaching');
      if (prevId) o.onStep?.(null);
      return;
    }
    const el = (tag, className, text) => {
      const e = document.createElement(tag);
      if (className) e.className = className;
      if (text != null) e.textContent = text;
      return e;
    };
    // 머리: 아이콘 · 진행 막대 · 몇 번째
    const head = el('div', 'coach-head');
    const mark = el('span', 'coach-icon');
    mark.append(icon(step.icon ?? 'sparkle'));
    const bar = el('div', 'coach-progress');
    const fill = el('i');
    fill.style.transform = `scaleX(${(step.index + 1) / step.total})`;
    bar.append(fill);
    // 몇 번째: 묶음 안에서 ("목록 2/7") — 전체는 막대와 풀이 글로
    //   한 단계뿐인 묶음(처음 · 마무리)은 숫자 없이: 처음에는 모두 몇 단계인지, 끝에는 묶음 이름만
    const c = step.chapter;
    const count = el('span', 'coach-count', !c ? `${step.index + 1} / ${step.total}` : c.of > 1 ? `${c.name} ${c.at}/${c.of}` : step.index === 0 ? `모두 ${step.total}단계` : c.name);
    count.title = `전체 ${step.total}단계 중 ${step.index + 1}번째`;
    head.append(mark, bar, count);
    if (step.sandbox) {
      // 연습 공간: 여기서 만든 메모는 끝나면 사라진다 (내 메모는 그대로)
      const box = el('span', 'coach-sandbox', '연습 공간');
      box.title = '내 메모는 그대로 두고 예시 메모로 연습해요. 튜토리얼을 마치면 원래 메모로 돌아가요';
      head.append(box);
    }
    if (step.advance) {
      // 접기·펴기 (직접 해 볼 때 가리지 않게)
      const fold = button('', 'coach-fold', 'fold');
      fold.title = '말풍선 접기와 펴기';
      fold.setAttribute('aria-label', '말풍선 접기와 펴기');
      head.append(fold);
    }
    const parts = [head];
    if (step.praise) parts.push(el('div', 'coach-praise', '잘했어요'));
    parts.push(el('h3', '', step.title), el('p', '', step.text));
    if (step.image) {
      const img = el('img', 'coach-shot');
      img.src = shotUrl(step.image);
      img.alt = `${step.title} 화면`;
      img.title = '눌러서 크게 보기';
      img.addEventListener('click', () => {
        bubble.classList.toggle('wide');
        place();
      });
      img.addEventListener('load', place);
      parts.push(img);
    }
    if (step.advance) parts.push(el('div', 'coach-try', step.try ?? '직접 해 보세요'));
    // 꺼진 기능은 여기서 바로 켜고 그 자리에서 해 본다 (본문 바로 아래 한 줄 — 단추 줄은 그만하기 · 다음 그대로)
    if (step.enable) parts.push(button(step.enable.label, 'btn primary coach-enable', `enable:${step.enable.need}`));
    // 다시 볼 때: 어디부터 볼지 (처음부터는 아래 "시작할게요")
    if (step.jumps?.length) {
      const row = el('div', 'coach-jumps');
      row.append(el('span', 'coach-jumps-label', '바로 가기'));
      for (const j of step.jumps) row.append(button(j.name, 'coach-jump', `jump:${j.index}`));
      parts.push(row);
    }
    // 접힌 알약에서도 이 단계만 건너뛸 수 있게 (펼치지 않아도)
    if (step.advance && step.next) parts.push(button('건너뛰기', 'coach-mini-skip', 'next'));
    const actions = el('div', 'coach-actions');
    actions.append(button(step.skip ?? '튜토리얼 그만하기', 'coach-skip', 'skip'));
    // 직접 해 보는 단계의 "다음"은 이 단계만 건너뛰기 (옅은 단추) — 안내만 하는 단계는 노란 다음
    if (step.next) actions.append(button(step.next, step.advance || step.enable ? 'btn coach-next coach-later' : 'btn primary coach-next', 'next'));
    parts.push(actions);
    bubble.replaceChildren(...parts);
    bubble.dataset.step = step.id;
    bubble.classList.remove('wide', 'mini');
    if (step.id !== prevId) {
      placedAt = null;
      autoMini = false;
    }
    bubble.classList.toggle('trying', Boolean(step.advance));
    spot.classList.toggle('pulse', Boolean(step.advance));
    bubble.hidden = false;
    document.body.classList.add('coaching');
    if (step.praise) confetti();
    // 바뀐 단계마다 다시 나타나는 움직임
    replayClass(bubble, 'enter');
    place();
    // 창 크기·목록 내용이 바뀌어도 따라가게
    timer = setInterval(place, 400);
    if (!step.advance) bubble.querySelector('.coach-enable, .coach-next')?.focus({ preventScroll: true });
    if (step.id !== prevId) o.onStep?.(step);
  }

  // 해 냈을 때: 말풍선에서 색종이 조각 (움직임 줄이기에서는 생략)
  function confetti() {
    if (reduceMotion()) return;
    const colors = ['var(--brand-yellow)', 'var(--ok-blue-300, #74c0fc)', 'var(--ok-green-300, #8ce99a)', 'var(--ok-red-300, #ffa8a8)'];
    for (let i = 0; i < 12; i++) {
      const p = document.createElement('span');
      p.className = 'coach-confetti';
      p.style.background = colors[i % colors.length];
      p.style.left = `${8 + Math.random() * 84}%`;
      p.style.setProperty('--dx', `${(Math.random() - 0.5) * 120}px`);
      p.style.setProperty('--dy', `${-60 - Math.random() * 90}px`);
      p.style.setProperty('--r', `${(Math.random() - 0.5) * 220}deg`);
      p.style.animationDelay = `${Math.random() * 0.12}s`;
      bubble.append(p);
      setTimeout(() => p.remove(), 1300);
    }
    haptic([10, 40, 14]); // 휴대폰만 (PC 크롬은 막고 경고를 남긴다)
  }

  bubble.addEventListener('click', (e) => {
    const b = e.target.closest('[data-coach-action]');
    if (b?.dataset.coachAction === 'fold') return setMini(!bubble.classList.contains('mini'));
    if (b) return api.tutorial.action(b.dataset.coachAction);
    if (bubble.classList.contains('mini')) setMini(false); // 접힌 알약을 누르면 펼침
  });
  window.addEventListener('resize', place);
  api.on('tutorial:step', show);
  // 창이 늦게 열렸을 때: 지금 이 창의 단계가 있으면 이어서
  api.tutorial.current().then((s) => s && show(s));

  // 첫 인사 말풍선은 화면을 막는 창 — 휴대폰 뒤로 가기 · PC Esc 는 "나중에 볼게요" 와 같다
  //   (예전: 뒤로 가기가 말풍선을 지나쳐 앱을 나가고, Esc 는 목록 창만 숨겨 말풍선이 남았다)
  const welcomeShown = () => step?.id === 'welcome' && !bubble.hidden;
  function back() {
    if (!welcomeShown()) return false;
    api.tutorial.action('skip');
    return true;
  }
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.isComposing || !welcomeShown()) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    back();
  }, true);

  return {
    get step() {
      return step;
    },
    back,
  };
}
