// 창 닫기 키 (dom.js isCloseKey) — Esc · Ctrl+W, 한글 조합 · 먼저 받은 키 · 열린 대화 상자는 빼고
import test from 'node:test';
import assert from 'node:assert/strict';
import { isCloseKey } from '../app/js/dom.js';

const key = (o) => ({ key: '', code: '', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, isComposing: false, keyCode: 0, defaultPrevented: false, ...o });
const withDialog = (open, fn) => {
  globalThis.document = { querySelector: () => (open ? {} : null) };
  try { fn(); } finally { delete globalThis.document; }
};

test('Esc 와 Ctrl+W 는 창을 닫는다', () => withDialog(false, () => {
  assert.equal(isCloseKey(key({ key: 'Escape', code: 'Escape' })), true);
  assert.equal(isCloseKey(key({ key: 'w', code: 'KeyW', ctrlKey: true })), true);
  assert.equal(isCloseKey(key({ key: 'ㅈ', code: 'KeyW', ctrlKey: true })), true, '한글 입력 상태의 Ctrl+W');
}));

test('닫지 않는 경우 · 메모 창', () => withDialog(false, () => {
  assert.equal(isCloseKey(key({ key: 'Escape', isComposing: true })), false, '한글 조합을 그만두는 Esc');
  assert.equal(isCloseKey(key({ key: 'Process', keyCode: 229 })), false);
  assert.equal(isCloseKey(key({ key: 'Escape', defaultPrevented: true })), false, '메뉴가 먼저 받은 Esc');
  assert.equal(isCloseKey(key({ key: 'Escape', defaultPrevented: true }), { prevented: false }), true, '메모 창: 편집기가 늘 막는 Esc 는 보지 않는다');
  assert.equal(isCloseKey(key({ key: 'Escape', ctrlKey: true })), false);
  assert.equal(isCloseKey(key({ key: 'w', code: 'KeyW' })), false, 'Ctrl 없는 w');
  assert.equal(isCloseKey(key({ key: 'W', code: 'KeyW', ctrlKey: true, shiftKey: true })), false);
}));

test('대화 상자가 열려 있으면 Esc 는 대화 상자만', () => withDialog(true, () => {
  assert.equal(isCloseKey(key({ key: 'Escape' })), false);
  assert.equal(isCloseKey(key({ key: 'w', code: 'KeyW', ctrlKey: true })), true);
}));
