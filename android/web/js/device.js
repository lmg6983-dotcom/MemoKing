// 이 휴대폰의 기기 상태 파일 (_memoking/기기/<이름> (<id>).md — app/js/core/devices.js, PC 는 desktop-rs/app/src/devices.rs)
//   동기화를 마칠 때마다 적고(바뀐 것이 있거나 5분마다), AI 받은함 시트를 이 휴대폰이 처리할 차례인지 정한다 (켜져 있는 PC 가 있으면 PC 가)
import { DEVICES_DIR, deviceFile, deviceText, parseDevice, inboxLeader, needsWrite, staleCopies } from '../../app/js/core/devices.js';
import { fs, native } from './native.js';

const KEY = 'memoking.deviceId';
function me() {
  // 휴대폰 고유 번호(앱마다 · 기기마다 그대로 — 업데이트 · 다시 설치해도)의 앞 네 자리. 예전 앱에는 없어 웹 저장소의 번호로
  //   (웹 저장소 번호는 업데이트 뒤 새로 만들어지기도 해 같은 휴대폰이 기기 목록에 수십 개 쌓였다)
  const fixed = String(native.info()?.deviceId ?? '').slice(0, 4);
  const name = native.info()?.model || '휴대폰';
  if (fixed.length === 4) return { name, file: deviceFile(name, fixed) };
  let id = '';
  try {
    id = localStorage.getItem(KEY) ?? '';
    if (!id) localStorage.setItem(KEY, (id = Math.random().toString(16).slice(2, 6).padEnd(4, '0')));
  } catch {
    id ||= '0000';
  }
  return { name, file: deviceFile(name, id) };
}

/** 동기화 소식(st: { state, lastSync, error }) 뒤에 */
export function writeDevice(st, folder) {
  if (st.state !== 'idle' && st.state !== 'error') return;
  const { name, file } = me();
  const now = Date.now();
  const prev = fs.readText(file);
  const d = { name, kind: 'phone', lastSync: st.state === 'idle' ? st.lastSync || now : parseDevice(prev)?.lastSync, folder, error: st.state === 'error' ? st.error : '' };
  if (needsWrite(prev, d, now)) fs.writeText(file, deviceText({ ...d, alive: now }));
  // 고유 번호로 바꾼 뒤: 웹 저장소에 남은 예전 번호의 이 휴대폰 파일은 바로 지운다 (같은 휴대폰이 "켜짐" 으로 두 줄 보였다)
  try {
    const oldId = localStorage.getItem(KEY);
    const oldFile = oldId ? deviceFile(name, oldId) : '';
    if (oldFile && oldFile !== file) {
      if (fs.readText(oldFile) != null) fs.remove(oldFile); // 이미 없으면(지웠거나 다른 기기가 정리) 기억만 지운다
      localStorage.removeItem(KEY);
    }
  } catch {
    // 다음 차례에
  }
  // 예전 번호로 적힌 이 휴대폰의 옛 파일은 지운다 (오래 소식 없는 것만 — 같은 모델의 다른 휴대폰을 지우지 않게)
  for (const old of staleCopies(devices(), { file, kind: 'phone', name }, now)) {
    try {
      fs.remove(old);
    } catch {}
  }
}

/** 다른 기기들 { file, name, kind, alive, lastSync, lines } */
export function devices() {
  let list = [];
  try {
    list = fs.list(DEVICES_DIR) ?? [];
  } catch {}
  return list
    .filter((e) => !e.dir && e.name.endsWith('.md'))
    .map((e) => ({ file: `${DEVICES_DIR}/${e.name}`, ...parseDevice(fs.readText(`${DEVICES_DIR}/${e.name}`)) }))
    .filter((d) => d.name);
}

/** AI 받은함 시트를 이 휴대폰이 처리할 차례인가 */
export const inboxTurn = () => inboxLeader(devices(), { file: me().file, kind: 'phone' }, Date.now());
/** 이 휴대폰의 파일 */
export const myFile = () => me().file;
