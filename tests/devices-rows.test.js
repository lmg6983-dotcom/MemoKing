import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deviceRows, staleCopies, ALIVE_MS, HIDE_AFTER_MS } from '../app/js/core/devices.js';

const now = Date.UTC(2026, 11, 1);
const h = 3_600_000;

test('같은 이름의 꺼진 휴대폰은 가장 최근 한 줄, 30일 넘은 기기는 숨김, 이 기기가 맨 앞', () => {
  const list = [
    { name: 'SM-F731N', kind: 'phone', alive: now - 2 * h, lastSync: now - 2 * h },
    { name: 'SM-F731N', kind: 'phone', alive: now - 50 * h },
    { name: 'SM-F731N', kind: 'phone', alive: now - 100 * h },
    { name: 'OLD', kind: 'pc', alive: now - HIDE_AFTER_MS - h },
    { name: 'MKLEE', kind: 'pc', alive: now - 96 * h, lastSync: now - 96 * h },
    { name: 'MINKYUNLEE', kind: 'pc', alive: now - 60_000, lastSync: now - 5 * 60_000, me: true },
  ];
  const rows = deviceRows(list, now);
  assert.deepEqual(rows.map((r) => r.text), [
    'MINKYUNLEE · 이 PC · 5분 전 동기화',
    'SM-F731N · 휴대폰 · 2시간 전 마지막 동기화',
    'MKLEE · PC · 4일 전 마지막 동기화',
  ]);
  assert.deepEqual(rows.map((r) => r.on), [true, false, false]);
});

test('같은 모델의 휴대폰 둘이 함께 켜져 있으면 둘 다 보인다', () => {
  const list = [{ name: 'A', kind: 'phone', alive: now - 60_000 }, { name: 'A', kind: 'phone', alive: now - ALIVE_MS + 60_000 }];
  assert.equal(deviceRows(list, now).length, 2);
});

test('지울 옛 파일: 이 휴대폰과 이름이 같고 30일 넘게 소식 없는 다른 파일만', () => {
  const me = { file: 'me', kind: 'phone', name: 'A' };
  const list = [
    { file: 'me', kind: 'phone', name: 'A', alive: now },
    { file: 'old', kind: 'phone', name: 'A', alive: now - HIDE_AFTER_MS - h },
    { file: 'recent', kind: 'phone', name: 'A', alive: now - 5 * h },
    { file: 'other', kind: 'phone', name: 'B', alive: now - HIDE_AFTER_MS - h },
  ];
  assert.deepEqual(staleCopies(list, me, now), ['old']);
});
