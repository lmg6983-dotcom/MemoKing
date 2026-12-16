// 앱 안 PDF 미리보기 (PC · 휴대폰 함께) — PDFium(pdf-engine.js)으로 쪽을 그린다. 상용 PDF 앱(Acrobat · 미리보기 · 삼성 노트)의 모양을 따른다
//   - 위 막대(반투명): 닫기 · 제목(쪽 수) · 주석 · 다른 앱으로 열기
//   - 쪽은 화면에 보일 때만, 가운데에 가까운 쪽부터 한 프레임에 하나씩 그린다 (긴 PDF 도 바로 열림 · 멀리 지나간 쪽은 놓는다)
//   - 아래 쪽 번호 알약: 넘기는 동안 보이고 멈추면 사라진다 · 누르면 쪽 번호로 가기
//   - 확대: 두 손가락 · Ctrl+휠 · 두 번 누르기(100% ↔ 200%) · PC 는 오른쪽 아래 확대 막대. 100% = 종이 실제 크기 (화면이 좁으면 폭에 맞춤)
//   - Ctrl+Z · Ctrl+Y: 형광펜 · 테두리 되돌리기 · 다시 하기 (주석 중에는 주석 도구의 되돌리기)
//   - 주석(onSave 가 있을 때): 쪽 위에 펜 · 형광펜 · 지우개 (메모 주석과 같은 도구 막대) — 완료하면 PDF 안에 잉크 주석으로 저장
//     (원본은 그대로, 주석을 넣은 새 PDF 를 onSave 로 넘긴다). 손가락 하나는 그리기, 두 손가락은 넘기기
//   - 글자 고르기: PC 는 끌기 · 두 번 눌러 낱말, 휴대폰은 꾹 눌러 낱말 → 그대로 끌어 늘리기
//   - 네모 고르기: 글자가 없는 곳에서 끌면(휴대폰은 꾹 눌러 끌면) 네모 — 스캔 · 그림 · 표도
//     고르면 위에 [복사 · 형광펜 색들 · 네모 테두리]. 형광펜 · 테두리는 획으로 넣는다 (주석과 같이 PDF 에 저장 · 주석 모드의 지우개 · 되돌리기로 고친다)
//   Esc · 휴대폰 뒤로 가기: 주석 중이면 주석 끝내기(저장), 아니면 닫기
import { openPdf } from './pdf-engine.js';
import { saveFile } from './copy-content.js';
import { bytesBase64 } from './core/base64.js';
import { icon } from './icons.js';
import { createInkSurface, createInkToolbar, inkHistory, inkTools, inkKeys, strokeEl } from './ink-editor.js';
import { point, HIGHLIGHT_COLORS, PT_PER_MM } from './core/ink.js';

const SVGNS = 'http://www.w3.org/2000/svg';
const el = (tag, cls, props = {}) => Object.assign(document.createElement(tag), cls ? { className: cls } : {}, props);
let current = null; // 열린 보기의 닫기 (뒤로 가기)
const PAGE_KEYS = { ArrowDown: 1, ArrowUp: -1, PageDown: 2, PageUp: -2, ' ': 2, Home: 'top', End: 'end' };
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 4;

/** 떠 있는 미리보기를 닫는다 (주석 중이면 주석만 끝낸다) → 무언가 했는가 (휴대폰 뒤로 가기) */
export const closePdfViewer = () => {
  if (!current) return false;
  current();
  return true;
};

// ---------- 도구 줄 손잡이 ----------
const RAIL_POS_KEY = 'memoking.pdfRailPos'; // { x, y }: 보기 안의 자리 (0~1 비율 — 창 크기가 바뀌어도 그 근처)
function loadRailPos() {
  try {
    const p = JSON.parse(localStorage.getItem(RAIL_POS_KEY) ?? 'null');
    return p && Number.isFinite(p.x) && Number.isFinite(p.y) ? p : null;
  } catch {
    return null;
  }
}
function saveRailPos(p) {
  try {
    if (p) localStorage.setItem(RAIL_POS_KEY, JSON.stringify(p));
    else localStorage.removeItem(RAIL_POS_KEY);
  } catch {
    // 이번에만
  }
}
/** 도구 줄 맨 위 손잡이: 끌면 보기 안 어디로든 옮긴다 (마우스 · 손가락 · 펜). 두 번 누르면 오른쪽 기본 자리로 */
function railGrip(rail, getView) {
  const grip = el('button', 'mk-pdf-grip', { type: 'button', title: '끌어서 옮기기 (두 번 누르면 오른쪽으로)', ariaLabel: '도구 줄 옮기기' });
  grip.append(el('span', 'mk-pdf-grip-dots', { ariaHidden: 'true' }));
  // 비율 자리 → 화면 자리 (보기 밖으로 나가지 않게)
  const place = (p) => {
    const view = getView();
    if (!p) {
      rail.classList.remove('moved');
      Object.assign(rail.style, { left: '', top: '', right: '' });
      return;
    }
    const vw = view.clientWidth;
    const vh = view.clientHeight;
    const w = rail.offsetWidth;
    const h = rail.offsetHeight;
    const left = Math.min(Math.max(4, p.x * vw), Math.max(4, vw - w - 4));
    const top = Math.min(Math.max(48, p.y * vh), Math.max(48, vh - h - 4)); // 위 막대 아래
    rail.classList.add('moved');
    Object.assign(rail.style, { left: `${left}px`, top: `${top}px`, right: 'auto' });
  };
  let drag = null;
  grip.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    e.preventDefault();
    e.stopPropagation();
    const r = rail.getBoundingClientRect();
    const v = getView().getBoundingClientRect();
    drag = { id: e.pointerId, dx: e.clientX - r.left, dy: e.clientY - r.top, v };
    grip.setPointerCapture(e.pointerId);
    rail.classList.add('dragging');
  });
  grip.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const { v } = drag;
    place({ x: (e.clientX - drag.dx - v.left) / v.width, y: (e.clientY - drag.dy - v.top) / v.height });
  });
  const end = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    drag = null;
    rail.classList.remove('dragging');
    if (!rail.classList.contains('moved')) return;
    const v = getView().getBoundingClientRect();
    const r = rail.getBoundingClientRect();
    saveRailPos({ x: (r.left - v.left) / v.width, y: (r.top - v.top) / v.height });
  };
  grip.addEventListener('pointerup', end);
  grip.addEventListener('pointercancel', end);
  grip.addEventListener('dblclick', () => {
    saveRailPos(null);
    place(null);
  });
  // 처음 · 창 크기가 바뀔 때 기억한 자리로 (다 붙은 뒤에 재야 크기를 안다)
  requestAnimationFrame(() => place(loadRailPos()));
  const ro = new ResizeObserver(() => {
    if (!rail.isConnected) return ro.disconnect(); // 보기를 닫았다
    if (rail.classList.contains('moved')) place(loadRailPos());
  });
  requestAnimationFrame(() => ro.observe(getView()));
  return grip;
}

/**
 * @param {{ bytes: Uint8Array | ArrayBuffer | Promise<ArrayBuffer>, name?: string, onExternal?: () => void,
 *           onSave?: (pdf: Uint8Array) => Promise<void> }} o
 *   bytes 가 Promise 면 보기를 먼저 띄우고 기다린다 (못 읽으면 보기 안에 알린다)
 *   onExternal: "다른 앱으로 열기" (없으면 단추 없음) · onSave: 주석을 넣은 PDF 저장 (없으면 주석 단추 없음)
 */
export async function openPdfViewer({ bytes, name = 'PDF', onExternal = null, onSave = null }) {
  closePdfViewer();
  const view = el('div', 'mk-pdf-view', { role: 'dialog', ariaModal: 'true', ariaLabel: `${name} 미리보기` });
  view.dataset.mode = 'view';
  const iconBtn = (label, iconName, run, cls = '') => {
    const b = el('button', `mk-pdf-ibtn ${cls}`.trim(), { type: 'button', title: label, ariaLabel: label });
    b.append(icon(iconName));
    b.addEventListener('click', run);
    return b;
  };
  // 위 막대: [PDF 표 · 제목 / 쪽] …… [다른 앱으로 열기] | [닫기] — 닫기는 늘 오른쪽 끝 (Windows 창 · 상용 PDF 보기처럼)
  const bar = el('div', 'mk-pdf-bar');
  const close = iconBtn('닫기 (Esc)', 'close', () => shut({ all: true }), 'mk-pdf-close');
  const badge = el('span', 'mk-pdf-badge', { textContent: 'PDF', ariaHidden: 'true' }); // 메모 속 썸네일의 PDF 표와 같은 빨강
  const heading = el('div', 'mk-pdf-heading');
  const title = el('div', 'mk-pdf-title', { textContent: name, title: name });
  const sub = el('div', 'mk-pdf-sub', { textContent: '여는 중' });
  heading.append(title, sub);
  const ext = onExternal ? iconBtn('다른 앱으로 열기', 'share', () => onExternal()) : null;
  const down = iconBtn('PDF 저장', 'download', () => download());
  down.disabled = true; // 다 열리면
  bar.append(badge, heading, down, ...(ext ? [ext] : []), el('span', 'mk-pdf-sep', { ariaHidden: 'true' }), close);
  // 오른쪽 도구 줄 (주석을 넣을 수 있을 때): [손잡이] 고르기 · 펜 · 형광펜 · 지우개 — 펜을 고르면 바로 그리고, 고르기로 돌아오면 저장
  //   손잡이를 끌어 옮길 수 있다 (기기마다 기억, 손잡이를 두 번 누르면 오른쪽으로 돌아감)
  //   색 · 굵기 · 되돌리기 · 완료는 그리는 동안 아래 막대 (ink-editor.js 공용 — 도구 단추는 이 줄이 맡아 거기서는 숨긴다)
  const rail = onSave ? el('div', 'mk-pdf-rail', { role: 'toolbar', ariaLabel: '주석 도구', ariaOrientation: 'vertical' }) : null;
  const railBtns = {};
  if (rail) rail.append(railGrip(rail, () => view));
  for (const [t, label, ic] of rail ? [['select', '고르기 · 넘겨 보기 (Esc)', 'cursor'], ['pen', '펜 (P)', 'pen'], ['highlighter', '형광펜 (H)', 'highlighter'], ['eraser', '지우개 (E)', 'eraser']] : []) {
    const b = iconBtn(label, ic, () => pickTool(t), 'mk-pdf-tool');
    b.setAttribute('aria-pressed', String(t === 'select'));
    railBtns[t] = b;
    rail.append(b);
  }
  // 쪽들
  const scroller = el('div', 'mk-pdf-scroll');
  const list = el('div', 'mk-pdf-pages');
  const note = el('div', 'mk-pdf-note', { role: 'status' });
  note.append(el('span', 'mk-pdf-spinner'), document.createTextNode('PDF 를 여는 중이에요'));
  scroller.append(list, note);
  // 아래: 쪽 번호 알약 · 확대 막대 (PC)
  const pill = el('button', 'mk-pdf-pill', { type: 'button', title: '쪽 번호로 가기' });
  const zoomBar = el('div', 'mk-pdf-zoombar');
  const zoomLabel = el('button', 'mk-pdf-zoomval', { type: 'button', title: '화면 폭에 맞추기 (Ctrl+0)' });
  zoomLabel.addEventListener('click', () => setZoom(1));
  const zoomBtn = (label, sym, run) => {
    const b = el('button', 'mk-pdf-ibtn mk-pdf-zsym', { type: 'button', title: label, ariaLabel: label, textContent: sym });
    b.addEventListener('click', run);
    return b;
  };
  zoomBar.append(zoomBtn('작게 (Ctrl+−)', '−', () => setZoom(zoom / 1.25)), zoomLabel, zoomBtn('크게 (Ctrl++)', '+', () => setZoom(zoom * 1.25)));
  const toast = el('div', 'mk-pdf-toast', { role: 'status' });
  view.append(bar, ...(rail ? [rail] : []), scroller, pill, zoomBar, toast);
  view.classList.toggle('has-rail', Boolean(rail));
  document.body.append(view);
  const restore = document.activeElement;
  close.focus();

  let pdf = null;
  let shownBytes = null; // 지금 보이는 PDF 의 바이트 (주석을 저장하면 그 PDF) — 저장(내려받기) 단추가 쓴다
  let zoom = 1;
  let shutDown = false;
  const pages = []; // { box, svg, w, h (pt), drawnAt, failed }
  const near = new Set();
  let pumping = 0;

  // ---------- 주석 상태: 쪽 → 획들 (쪽 왼쪽 위 기준 pt). 되돌리기는 모든 쪽을 함께 ----------
  const base = new Map(); // PDF 에서 꺼낸 획
  let hist = inkHistory({}); // { [쪽]: 획들 } — 고친 쪽만
  const tools = inkTools();
  let inking = false;
  let surfaces = new Map(); // 쪽 → 그리기판
  let toolbar = null;
  let saving = null;
  const inkOf = (i) => hist.get()[i] ?? base.get(i) ?? [];
  let savedState = hist.get(); // 마지막으로 PDF 에 넣은 주석 상태 — 저장 뒤에도 되돌리기 기록은 남긴다 (Ctrl+Z)
  const dirty = () => hist.get() !== savedState;

  function paintInk(i) {
    const p = pages[i];
    if (!p) return;
    if (!p.svg) {
      p.svg = document.createElementNS(SVGNS, 'svg');
      p.svg.setAttribute('class', 'mk-pdf-ink');
      p.svg.setAttribute('viewBox', `0 0 ${p.w} ${p.h}`);
      p.svg.setAttribute('preserveAspectRatio', 'none');
      p.box.append(p.svg);
    }
    if (surfaces.has(i)) return surfaces.get(i).render();
    const g = document.createElementNS(SVGNS, 'g');
    g.append(...inkOf(i).map(strokeEl));
    p.svg.replaceChildren(g);
  }
  function surfaceFor(i) {
    if (surfaces.has(i)) return;
    const p = pages[i];
    paintInk(i);
    p.svg.replaceChildren();
    const surface = createInkSurface(p.svg, {
      tools,
      scroller,
      scale: () => p.svg.getBoundingClientRect().width / p.w,
      unitPerMm: PT_PER_MM, // 쪽 좌표는 pt — 굵기 mm 를 종이 크기 그대로 (A4 에 0.5mm 볼펜 = 1.42pt)
      getStrokes: () => inkOf(i),
      setStrokes: (next, { undoable, before }) => {
        const all = hist.get();
        hist.set({ ...all, [i]: next }, { undoable, before: before ? { ...all, [i]: before } : all });
        toolbar?.update();
      },
      onDrawStart: () => toolbar?.closePopover(),
    });
    surfaces.set(i, surface);
    surface.render();
  }
  const repaintAll = () => pages.forEach((p, i) => (p.svg || inkOf(i).length) && paintInk(i));

  function syncRail() {
    for (const [t, b] of Object.entries(railBtns)) b.setAttribute('aria-pressed', String(inking ? tools.tool === t : t === 'select'));
  }
  async function pickTool(t) {
    if (t === 'select') return setInk(false);
    tools.tool = t;
    tools.save();
    if (!inking) return setInk(true);
    toolbar?.update();
    syncRail();
  }

  async function setInk(on) {
    if (on === inking || !pdf) return;
    if (on) {
      clearSel();
      inking = true;
      view.dataset.mode = 'ink';
      syncRail();
      hist = inkHistory(hist.get());
      pages.forEach((_, i) => surfaceFor(i));
      toolbar = createInkToolbar({
        tools,
        onChange: syncRail,
        onUndo: () => hist.undo() && afterUndo(),
        onRedo: () => hist.redo() && afterUndo(),
        canUndo: hist.canUndo,
        canRedo: hist.canRedo,
        onClear: () => {
          const all = {};
          pages.forEach((_, i) => { if (inkOf(i).length) all[i] = []; });
          hist.set({ ...hist.get(), ...all });
          afterUndo();
        },
        canClear: () => pages.some((_, i) => inkOf(i).length),
        done: { label: '완료', run: () => setInk(false) },
      });
      view.append(toolbar.el);
      showToast('손가락 하나로 그리고, 두 손가락으로 넘겨요');
      return;
    }
    // 끝내기: 바뀐 것이 있으면 PDF 에 넣어 저장
    inking = false;
    view.dataset.mode = 'view';
    syncRail();
    for (const s of surfaces.values()) s.destroy();
    surfaces = new Map();
    toolbar?.el.remove();
    toolbar = null;
    repaintAll();
    if (dirty()) await persist();
  }
  function afterUndo() {
    for (const s of surfaces.values()) s.render();
    toolbar?.update();
  }
  /** 주석을 PDF 에 넣어 저장 → 새 PDF 로 다시 연다 (이어서 고칠 수 있게) */
  function persist() {
    saving ??= (async () => {
      const ink = new Map();
      for (const i of new Set([...base.keys(), ...Object.keys(hist.get()).map(Number)])) ink.set(i, inkOf(i));
      showToast('주석을 저장하는 중이에요', true);
      const snap = hist.get();
      let out = null;
      try {
        out = pdf.save(ink); // 이 문서에 주석이 다시 들어간다 — 저장이 되든 안 되든 아래에서 out 으로 다시 연다 (두 번 그려지지 않게)
        await onSave(out);
        shownBytes = out;
        savedState = snap; // 저장됨 — 못 했으면 dirty 로 남아 다음에 다시 저장한다
        showToast('주석을 저장했어요');
      } catch (err) {
        console.warn('[PDF 주석]', err);
        showToast(err?.message || '주석을 저장하지 못했어요');
      }
      try {
        if (out) {
          const next = await openPdf(out);
          pdf.close();
          pdf = next;
          base.clear();
          for (const i of ink.keys()) base.set(i, pdf.takeInk(i)); // 방금 넣은 주석을 다시 꺼내 위 층으로
        }
      } finally {
        saving = null;
      }
    })();
    return saving;
  }

  /** 저장(내려받기): 그리던 주석이 있으면 먼저 PDF 에 넣고, 보이는 그대로의 PDF 를 저장 창으로 (PC · 휴대폰) */
  async function download() {
    if (!shownBytes || down.disabled) return;
    down.disabled = true;
    try {
      if (dirty()) await persist();
      const fileName = /\.pdf$/i.test(name) ? name : `${name}.pdf`;
      const r = await saveFile({ base64: bytesBase64(shownBytes), name: fileName, mime: 'application/pdf' });
      if (r && r !== 'cancelled') showToast('PDF 를 저장했어요');
    } catch (err) {
      showToast(err?.message || 'PDF 를 저장하지 못했어요');
    } finally {
      down.disabled = false;
    }
  }

  let toastTimer = 0;
  function showToast(text, stay = false) {
    toast.textContent = text;
    toast.classList.add('show');
    clearTimeout(toastTimer);
    if (!stay) toastTimer = setTimeout(() => toast.classList.remove('show'), 2200);
  }

  // ---------- 쪽 그리기 ----------
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      const i = Number(e.target.dataset.i);
      if (e.isIntersecting) near.add(i);
      else {
        near.delete(i);
        drop(i);
      }
    }
    pump();
    showCount();
  }, { root: scroller, rootMargin: '800px 0px' });

  function pump() {
    if (pumping || shutDown || !pdf) return;
    pumping = requestAnimationFrame(() => {
      pumping = 0;
      const mid = scroller.scrollTop + scroller.clientHeight / 2;
      let best = -1;
      let gap = Infinity;
      for (const i of near) {
        const p = pages[i];
        if (!stale(p)) continue;
        const d = Math.abs(p.box.offsetTop + p.box.offsetHeight / 2 - mid);
        if (d < gap) [best, gap] = [i, d];
      }
      if (best < 0) return;
      draw(best);
      pump();
    });
  }
  const want = (p) => Math.min(4096, Math.round(p.box.clientWidth * Math.min(2.5, window.devicePixelRatio || 1))); // 크게 확대해도 캔버스는 4096px 까지 (메모리)
  const stale = (p) => !p.failed && !(p.drawnAt && Math.abs(p.drawnAt - want(p)) < 8);
  const PT = 96 / 72; // PDF 1pt → 화면 px (100% = 종이 실제 크기)
  // 쪽 폭 (확대 1) — 실제 크기, 화면이 좁으면 폭에 맞춘다. 양옆 여백은 CSS 가 정한 대로 (도구 줄 자리 포함 — note.css .mk-pdf-pages)
  const sidePad = () => {
    const s = getComputedStyle(list);
    return parseFloat(s.paddingLeft) + parseFloat(s.paddingRight);
  };
  const baseWidth = () => Math.min(scroller.clientWidth - sidePad(), Math.round((pages[0]?.w ?? 690) * PT));
  const layout = () => {
    const w = Math.round(baseWidth() * zoom);
    for (const p of pages) {
      p.box.style.width = `${w}px`;
      p.box.style.height = `${Math.round((w * p.h) / p.w)}px`;
    }
    zoomLabel.textContent = `${Math.round(zoom * 100)}%`;
    view.classList.toggle('zoomed', zoom > 1.01);
  };
  function draw(i) {
    const p = pages[i];
    if (!p || shutDown || !stale(p)) return;
    const w = want(p);
    try {
      if (!base.has(i)) base.set(i, pdf.takeInk(i)); // 이 쪽의 메모킹 주석은 꺼내서 위 층에 (그림에는 빼고)
      const canvas = pdf.render(i, w);
      canvas.className = 'mk-pdf-canvas';
      const old = p.box.querySelector('canvas');
      if (old) {
        old.width = old.height = 0;
        old.replaceWith(canvas);
      } else p.box.prepend(canvas);
      p.box.classList.add('drawn');
      p.drawnAt = w;
      if (inkOf(i).length || inking) {
        if (inking) surfaceFor(i);
        else paintInk(i);
      }
    } catch (err) {
      p.failed = true;
      p.box.classList.add('drawn', 'failed');
      p.box.dataset.msg = '이 쪽을 그리지 못했어요';
      console.warn('[PDF 미리보기]', err);
    }
  }
  // 멀리 지나간 쪽은 그림을 놓는다 — 긴 PDF 를 끝까지 내려도 메모리가 쌓이지 않게 (쪽 하나 최대 수십 MB)
  function drop(i) {
    const p = pages[i];
    if (!p?.drawnAt) return;
    const c = p.box.querySelector('canvas');
    if (c) {
      c.width = c.height = 0;
      c.remove();
    }
    p.box.classList.remove('drawn');
    p.drawnAt = 0;
  }

  // ---------- 쪽 번호 ----------
  let pillTimer = 0;
  let at = 0;
  function showCount() {
    if (!pages.length) return;
    const mid = scroller.scrollTop + scroller.clientHeight / 3;
    let k = 0;
    for (let i = 0; i < pages.length; i++) if (pages[i].box.offsetTop <= mid) k = i;
    at = k;
    if (!pill.classList.contains('editing')) pill.textContent = `${k + 1} / ${pages.length}`;
  }
  function flashPill() {
    pill.classList.add('show');
    clearTimeout(pillTimer);
    pillTimer = setTimeout(() => pill.classList.remove('show'), 1400);
  }
  const goPage = (i) => {
    const p = pages[Math.max(0, Math.min(pages.length - 1, i))];
    if (p) scroller.scrollTo({ top: p.box.offsetTop - 12 });
  };
  // 알약을 누르면 쪽 번호 칸으로 바뀐다 (Enter 로 가기 · Esc 나 밖을 누르면 그대로)
  pill.addEventListener('click', () => {
    if (pill.querySelector('input')) return;
    const input = el('input', 'mk-pdf-goto', { type: 'number', min: '1', max: String(pages.length), value: String(at + 1), ariaLabel: '갈 쪽 번호' });
    pill.classList.add('show', 'editing');
    clearTimeout(pillTimer);
    pill.replaceChildren(input, document.createTextNode(` / ${pages.length}`));
    input.select();
    const end = (go) => {
      const n = Number.parseInt(input.value, 10);
      pill.classList.remove('editing');
      showCount();
      flashPill();
      if (go && Number.isFinite(n)) goPage(n - 1);
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') end(true);
      else if (e.key === 'Escape') {
        e.stopPropagation();
        end(false);
      }
    });
    input.addEventListener('blur', () => pill.classList.contains('editing') && end(false));
  });

  // ---------- 확대 ----------
  function setZoom(z, anchor = null) {
    const next = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z));
    if (Math.abs(next - zoom) < 0.01) return;
    // 보던 자리(또는 누른 자리)를 지킨다
    const r = scroller.getBoundingClientRect();
    const ax = anchor ? anchor.x - r.left : scroller.clientWidth / 2;
    const ay = anchor ? anchor.y - r.top : 0;
    const fx = (scroller.scrollLeft + ax) / Math.max(1, scroller.scrollWidth);
    const fy = (scroller.scrollTop + ay) / Math.max(1, scroller.scrollHeight);
    zoom = next;
    layout();
    scroller.scrollLeft = fx * scroller.scrollWidth - ax;
    scroller.scrollTop = fy * scroller.scrollHeight - ay;
    clearTimeout(setZoom.t);
    setZoom.t = setTimeout(pump, 150); // 확대하는 동안은 있던 그림을 늘려 보여 주고, 멈추면 또렷하게
  }
  scroller.addEventListener('wheel', (e) => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    setZoom(zoom * Math.exp(-e.deltaY * 0.01), { x: e.clientX, y: e.clientY });
  }, { passive: false });
  // 두 번 누르기: 100% ↔ 200% (누른 자리를 가운데로)
  let lastTap = null;
  scroller.addEventListener('pointerup', (e) => {
    if (inking || touches.size || e.button || selecting || justSelected) return;
    if (e.pointerType === 'mouse' && hit(e)?.c >= 0) return; // 글자 위 두 번 누르기는 낱말 고르기 (dblclick)
    const now = performance.now();
    if (lastTap && now - lastTap.t < 320 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 30) {
      lastTap = null;
      setZoom(zoom > 1.2 ? 1 : 2, { x: e.clientX, y: e.clientY });
      return;
    }
    lastTap = { t: now, x: e.clientX, y: e.clientY };
  });
  // 두 손가락 벌리기 (주석 중에는 두 손가락이 넘기기)
  const touches = new Map();
  let pinch = null;
  scroller.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch' || inking) return;
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.size === 2) {
      const [a, b] = [...touches.values()];
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, z: zoom };
    }
  });
  scroller.addEventListener('pointermove', (e) => {
    if (!touches.has(e.pointerId)) return;
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && touches.size === 2) {
      const [a, b] = [...touches.values()];
      setZoom(pinch.z * (Math.hypot(a.x - b.x, a.y - b.y) / pinch.d), { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    }
  });
  const lift = (e) => {
    touches.delete(e.pointerId);
    if (touches.size < 2) pinch = null;
  };
  scroller.addEventListener('pointerup', lift);
  scroller.addEventListener('pointercancel', lift);
  // 두 손가락일 때는 브라우저가 스크롤로 가져가지 않게 (가져가면 pointercancel 로 확대가 끊긴다)
  scroller.addEventListener('touchmove', (e) => {
    if ((e.touches.length > 1 && !inking) || selecting) e.preventDefault(); // 고르는 동안은 넘기지 않는다
  }, { passive: false });
  scroller.addEventListener('scroll', () => {
    showCount();
    placeMenu();
    if (!inking) flashPill();
  }, { passive: true });

  // ---------- 글자 고르기 · 복사 · 형광펜 ----------
  let sel = null; // 글자: { i, a, b } 글자 번호 (a: 시작, b: 끝) · 네모: { i, box: { x, y, w, h } } (pt)
  let selecting = null; // 끌고 있는 { id, i, anchor: [a, b] } | { id, i, area: true, x0, y0 }
  let justSelected = false; // 막 고른 뒤의 pointerup 은 두 번 누르기로 세지 않는다
  let pressTimer = 0;
  const menu = el('div', 'mk-pdf-selmenu', { role: 'toolbar', ariaLabel: '고른 글자' });
  const copyBtn = el('button', 'mk-pdf-selbtn', { type: 'button', textContent: '복사' });
  copyBtn.addEventListener('click', () => copySel());
  menu.append(copyBtn);
  if (onSave) {
    menu.append(el('span', 'mk-pdf-selsep'));
    for (const color of HIGHLIGHT_COLORS) {
      const b = el('button', 'mk-pdf-seldot', { type: 'button', title: '형광펜', ariaLabel: `형광펜 ${color}` });
      b.style.setProperty('--c', color);
      b.addEventListener('click', () => highlightSel(color));
      menu.append(b);
    }
    const frame = el('button', 'mk-pdf-selframe', { type: 'button', title: '네모 테두리', ariaLabel: '네모 테두리' });
    frame.addEventListener('click', () => frameSel());
    menu.append(frame);
  }
  menu.hidden = true;
  view.append(menu);
  for (const b of menu.querySelectorAll('button')) b.addEventListener('pointerdown', (e) => e.stopPropagation());

  const textOf = (i) => {
    try {
      return pdf?.text(i) ?? null;
    } catch {
      return null;
    }
  };
  /** 누른 자리 → { i, x, y (pt), c (글자 번호 | -1) } */
  function hit(e, tol) {
    if (!pdf) return null;
    // 쪽은 누른 자리로 찾는다 (포인터를 붙잡은 뒤의 이벤트는 대상이 스크롤 상자로 바뀐다)
    const under = document.elementFromPoint(e.clientX, e.clientY);
    const box = (selecting ? pages[selecting.i]?.box : null) ?? under?.closest?.('.mk-pdf-page');
    if (!box) return null;
    const i = Number(box.dataset.i);
    const p = pages[i];
    const r = box.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * p.w;
    const y = ((e.clientY - r.top) / r.height) * p.h;
    const t = textOf(i);
    return { i, x, y, c: t ? t.charAt(x, y, tol ?? 6) : -1 };
  }
  function layerOf(i) {
    const p = pages[i];
    let l = p.box.querySelector('.mk-pdf-sel');
    if (!l) {
      l = el('div', 'mk-pdf-sel');
      p.box.querySelector('canvas') ? p.box.querySelector('canvas').after(l) : p.box.prepend(l);
    }
    return l;
  }
  const rectsOf = (s) => (s.box ? [s.box] : textOf(s.i)?.rects(s.a, s.b) ?? []);
  function paintSel() {
    for (const l of view.querySelectorAll('.mk-pdf-sel')) l.replaceChildren();
    if (!sel) return;
    const p = pages[sel.i];
    layerOf(sel.i).append(...rectsOf(sel).map((r) => {
      const d = el('div', sel.box ? 'area' : '');
      Object.assign(d.style, { left: `${(r.x / p.w) * 100}%`, top: `${(r.y / p.h) * 100}%`, width: `${(r.w / p.w) * 100}%`, height: `${(r.h / p.h) * 100}%` });
      return d;
    }));
  }
  function placeMenu() {
    if (!sel || selecting) {
      menu.hidden = true;
      return;
    }
    const marks = [...(pages[sel.i]?.box.querySelectorAll('.mk-pdf-sel > div') ?? [])];
    if (!marks.length) {
      menu.hidden = true;
      return;
    }
    const first = marks[0].getBoundingClientRect();
    const last = marks[marks.length - 1].getBoundingClientRect();
    const vr = view.getBoundingClientRect();
    menu.hidden = false;
    const mw = menu.offsetWidth;
    const mh = menu.offsetHeight;
    const top = first.top - mh - 10 > vr.top + 70 ? first.top - mh - 10 : last.bottom + 10; // 위에 자리가 없으면 아래에
    const left = Math.max(8, Math.min(vr.width - mw - 8, (first.left + last.right) / 2 - mw / 2 - vr.left));
    menu.style.transform = `translate(${Math.round(left)}px, ${Math.round(top - vr.top)}px)`;
    menu.hidden = top < vr.top + 56 || top > vr.bottom - 40; // 고른 데가 화면 밖이면 숨긴다
  }
  function setSel(next) {
    sel = next && (next.box || (next.a >= 0 && next.b >= 0)) ? next : null;
    paintSel();
    placeMenu();
  }
  const clearSel = () => sel && setSel(null);
  function startSel(e, h, word) {
    const t = textOf(h.i);
    const [a, b] = word ? t.word(h.c) : [h.c, h.c];
    selecting = { id: e.pointerId, i: h.i, anchor: [a, b], moved: false };
    setSel({ i: h.i, a, b });
    try {
      scroller.setPointerCapture(e.pointerId);
    } catch {
      // 합성 이벤트
    }
  }
  function startArea(e, h) {
    selecting = { id: e.pointerId, i: h.i, area: true, x0: h.x, y0: h.y, moved: false };
    setSel({ i: h.i, box: { x: h.x, y: h.y, w: 0, h: 0 } });
    try {
      scroller.setPointerCapture(e.pointerId);
    } catch {
      // 합성 이벤트
    }
  }
  scroller.addEventListener('pointerdown', (e) => {
    if (inking || !pdf || e.button || (e.target instanceof Element && e.target.closest('.mk-pdf-selmenu'))) return;
    clearTimeout(pressTimer);
    if (e.pointerType === 'mouse') {
      const h = hit(e);
      if (!h) return clearSel();
      e.preventDefault();
      if (h.c >= 0) startSel(e, h, false);
      else startArea(e, h); // 글자가 없는 곳: 네모
      return;
    }
    // 손가락 · 펜: 꾹 누르면 낱말을 고르고, 떼지 않고 끌면 늘린다 (움직이면 넘기기)
    if (touches.size > 1) return;
    const start = { x: e.clientX, y: e.clientY, id: e.pointerId };
    const cancel = (ev) => {
      if (ev.pointerId === start.id && (ev.type !== 'pointermove' || Math.hypot(ev.clientX - start.x, ev.clientY - start.y) > 8)) {
        clearTimeout(pressTimer);
        scroller.removeEventListener('pointermove', cancel);
      }
    };
    scroller.addEventListener('pointermove', cancel);
    scroller.addEventListener('pointerup', cancel, { once: true });
    scroller.addEventListener('pointercancel', cancel, { once: true });
    const target = e.target;
    pressTimer = setTimeout(() => {
      scroller.removeEventListener('pointermove', cancel);
      if (touches.size > 1) return;
      const h = hit({ target, clientX: start.x, clientY: start.y }, 8);
      if (!h) return;
      navigator.vibrate?.(10);
      if (h.c >= 0) startSel({ pointerId: start.id }, h, true);
      else startArea({ pointerId: start.id }, h);
    }, 450);
  });
  scroller.addEventListener('pointermove', (e) => {
    if (!selecting || e.pointerId !== selecting.id) return;
    const h = hit(e, 12);
    if (selecting.area) {
      if (!h) return;
      const p = pages[selecting.i];
      const x = Math.max(0, Math.min(p.w, h.x));
      const y = Math.max(0, Math.min(p.h, h.y));
      selecting.moved = true;
      const { x0, y0 } = selecting;
      return setSel({ i: selecting.i, box: { x: Math.min(x0, x), y: Math.min(y0, y), w: Math.abs(x - x0), h: Math.abs(y - y0) } });
    }
    if (!h || h.i !== selecting.i || h.c < 0) return;
    selecting.moved = true;
    const [a, b] = selecting.anchor;
    setSel(h.c < a ? { i: h.i, a: b, b: h.c } : { i: h.i, a, b: Math.max(b, h.c) });
  });
  const endSel = (e) => {
    if (!selecting || e.pointerId !== selecting.id) return;
    const { moved, area } = selecting;
    selecting = null;
    justSelected = moved; // 끌어서 고른 뒤의 떼기는 두 번 누르기로 세지 않는다
    setTimeout(() => (justSelected = false), 0);
    if (e.pointerType === 'mouse' && !moved) return setSel(null); // 한 번 누르기만: 고르지 않음
    if (area && (sel?.box.w < 4 || sel?.box.h < 4)) return setSel(null); // 너무 작은 네모
    if (area) navigator.vibrate?.(5);
    placeMenu();
  };
  scroller.addEventListener('pointerup', endSel);
  scroller.addEventListener('pointercancel', endSel);
  scroller.addEventListener('dblclick', (e) => {
    if (inking) return;
    const h = hit(e);
    if (!h || h.c < 0) return;
    const [a, b] = textOf(h.i).word(h.c);
    setSel({ i: h.i, a, b });
  });
  scroller.addEventListener('contextmenu', (e) => e.preventDefault()); // 휴대폰 꾹 누르기의 기본 메뉴 대신 우리 메뉴

  async function copySel() {
    if (!sel) return;
    const t = textOf(sel.i);
    const txt = (sel.box ? t?.textIn(sel.box) : t?.text(sel.a, sel.b)) ?? '';
    if (!txt.trim()) return showToast('고른 곳에 글자가 없어요');
    try {
      await navigator.clipboard.writeText(txt);
    } catch {
      const ta = el('textarea', '', { value: txt });
      ta.style.cssText = 'position:fixed;opacity:0';
      view.append(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    setSel(null);
    showToast('복사했어요');
  }
  let hlTimer = 0;
  function highlightSel(color) {
    if (!sel || !onSave) return;
    const strokes = rectsOf(sel).map((r) => ({ tool: 'highlighter', color, size: Math.max(4, r.h * 1.1), pen: false, pts: [point(r.x, r.y + r.h / 2), point(r.x + r.w, r.y + r.h / 2)] }));
    addStrokes(sel.i, strokes);
  }
  /** 고른 곳(글자 줄들을 감싼 네모 · 고른 네모)에 빨간 테두리 */
  function frameSel() {
    if (!sel || !onSave) return;
    const rs = rectsOf(sel);
    if (!rs.length) return;
    const pad = sel.box ? 0 : 2;
    const x0 = Math.min(...rs.map((r) => r.x)) - pad;
    const y0 = Math.min(...rs.map((r) => r.y)) - pad;
    const x1 = Math.max(...rs.map((r) => r.x + r.w)) + pad;
    const y1 = Math.max(...rs.map((r) => r.y + r.h)) + pad;
    // 모서리가 둥글게 뭉개지지 않게 변마다 점을 촘촘히
    const pts = [];
    const corners = [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]];
    for (let k = 0; k < 4; k++) {
      const [[ax, ay], [bx, by]] = [corners[k], corners[k + 1]];
      const steps = Math.max(2, Math.ceil(Math.hypot(bx - ax, by - ay) / 4));
      for (let j = 0; j < steps; j++) pts.push(point(ax + ((bx - ax) * j) / steps, ay + ((by - ay) * j) / steps));
    }
    pts.push(point(x0, y0 + 0.1));
    addStrokes(sel.i, [{ tool: 'pen', color: '#e5484d', size: 2.5, pen: false, pts }]);
  }
  function addStrokes(i, strokes) {
    if (!strokes.length) return;
    hist.set({ ...hist.get(), [i]: [...inkOf(i), ...strokes] }, { before: { ...hist.get(), [i]: inkOf(i) } });
    setSel(null);
    paintInk(i);
    clearTimeout(hlTimer);
    hlTimer = setTimeout(() => persist(), 600); // 연달아 칠하면 한 번에 저장
  }

  // ---------- 키 ----------
  const onKey = (e) => {
    if (e.target instanceof HTMLInputElement) { // 쪽 번호 칸: Esc 는 칸만 닫는다
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        e.target.blur();
      }
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (sel) clearSel();
      else if (toolbar?.popoverOpen) toolbar.closePopover();
      else if (inking) setInk(false);
      else shut();
      return;
    }
    if (inking && inkKeys(e, { undo: () => hist.undo() && afterUndo(), redo: () => hist.redo() && afterUndo(), setTool: (t) => { tools.tool = t; tools.save(); toolbar?.update(); syncRail(); } })) {
      e.preventDefault();
      return;
    }
    const mod = e.ctrlKey || e.metaKey;
    // 보기 중 되돌리기 · 다시 하기 (형광펜 · 테두리) — 뒤에 있는 메모 글이 되돌려지지 않게 늘 여기서 받는다
    if (mod && (e.code === 'KeyZ' || e.code === 'KeyY')) {
      e.preventDefault();
      e.stopPropagation();
      if (!saving && (e.code === 'KeyY' || e.shiftKey ? hist.redo() : hist.undo())) {
        setSel(null);
        repaintAll();
        clearTimeout(hlTimer);
        hlTimer = setTimeout(() => dirty() && persist(), 600);
        showToast(e.code === 'KeyY' || e.shiftKey ? '다시 했어요' : '되돌렸어요');
      } else if (!saving) showToast(e.code === 'KeyY' || e.shiftKey ? '다시 할 것이 없어요' : '되돌릴 것이 없어요');
      return;
    }
    if (mod && e.code === 'KeyC' && sel) {
      e.preventDefault();
      copySel();
      return;
    }
    if (!mod && !e.altKey && PAGE_KEYS[e.key] && !(e.key === ' ' && e.target instanceof HTMLButtonElement)) {
      // 단추에 초점이 있어도 넘기기 (↑↓ 조금 · PageUp/Down · Space 한 화면 · Home/End) — 단추 위 Space 는 단추 누르기
      e.preventDefault();
      const k = PAGE_KEYS[e.key];
      if (k === 'top' || k === 'end') scroller.scrollTo({ top: k === 'top' ? 0 : scroller.scrollHeight });
      else scroller.scrollBy({ top: Math.abs(k) === 1 ? k * 60 : Math.sign(k) * scroller.clientHeight * 0.9 });
    } else if (mod && (e.key === '+' || e.key === '=')) {
      e.preventDefault();
      setZoom(zoom * 1.25);
    } else if (mod && e.key === '-') {
      e.preventDefault();
      setZoom(zoom / 1.25);
    } else if (mod && e.key === '0') {
      e.preventDefault();
      setZoom(1);
    }
  };
  document.addEventListener('keydown', onKey, true);
  const onResize = () => {
    layout();
    showCount();
    pump();
  };
  window.addEventListener('resize', onResize);

  // 닫기 — 주석 중이면 먼저 저장. 뒤로 가기 · Esc 한 번은 주석만 끝내고, 닫기 단추(all)는 저장하고 바로 닫는다
  //   (예전: 펜 · 형광펜 · 지우개를 켠 채 닫기를 누르면 주석만 끝나 두 번 눌러야 닫혔다). 저장을 못 했으면 닫지 않는다 (주석을 잃지 않게)
  let closing = false;
  async function shut({ all = false } = {}) {
    if (shutDown || closing) return;
    if (inking) {
      closing = true;
      await setInk(false);
      closing = false;
      if (!all || dirty()) return;
    }
    closing = true;
    if (saving) await saving;
    shutDown = true;
    current = null;
    cancelAnimationFrame(pumping);
    clearTimeout(setZoom.t);
    io.disconnect();
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', onResize);
    pdf?.close();
    view.classList.add('closing');
    setTimeout(() => view.remove(), 140);
    window.dispatchEvent(new Event('mk:pdf-closed'));
    if (restore instanceof HTMLElement && restore.isConnected) restore.focus({ preventScroll: true });
  }
  current = () => (sel ? clearSel() : void shut()); // 휴대폰 뒤로 가기: 고른 글자부터 풀고, 그다음 주석 끝내기 · 닫기

  try {
    const data = await bytes;
    if (shutDown) return shut;
    shownBytes = data instanceof Uint8Array ? data : new Uint8Array(data);
    pdf = await openPdf(shownBytes);
    down.disabled = false;
  } catch (err) {
    note.replaceChildren(document.createTextNode(err?.message || 'PDF 를 열지 못했어요'));
    note.classList.add('error');
    sub.textContent = '열지 못함';
    return shut;
  }
  if (shutDown) {
    pdf.close();
    return shut;
  }
  note.remove();
  sub.textContent = `${pdf.pageCount}쪽`;
  for (let i = 0; i < pdf.pageCount; i++) {
    const { width, height } = pdf.size(i);
    const box = el('div', 'mk-pdf-page', { ariaLabel: `${i + 1}쪽` });
    box.dataset.i = String(i);
    list.append(box);
    pages.push({ box, svg: null, w: width || 595, h: height || 842, drawnAt: 0, failed: false });
    io.observe(box);
  }
  view.classList.add('ready');
  if (pages[0]) window.dispatchEvent(new CustomEvent('mk:pdf-opened', { detail: { width: Math.round(pages[0].w * PT), height: Math.round(pages[0].h * PT) } }));
  layout();
  showCount();
  flashPill();
  pump();
  return shut;
}
