// AI 비서에 연결 (설정 › AI 비서에 연결) — Claude · Gemini 가 내 메모를 찾고 정리하게 하는 스킬 · 안내 글 (순수 함수, desktop-rs/app/src/skill.rs 가 파일로 쓴다)
//   PC 의 AI(Claude Code · Gemini CLI)는 이 PC 메모 폴더를 바로 읽고 쓴다 — 메모킹이 2초마다 다시 읽어 동기화하므로 직접 써도 된다.
//   웹의 AI(Claude 앱 · Gemini 웹)는 Google Drive 의 메모킹 폴더를 읽고, 만들기 · 고치기는 AI 받은함 시트로 (Drive 에 직접 만든 파일은 메모킹이 못 본다)
import { SHEET_NAME } from './sheet-inbox.js';

export const SKILL_NAME = 'memoking';
export const SKILL_TARGETS = ['claude-code', 'gemini-cli', 'claude-app', 'gemini-web'];

const DESCRIPTION = '메모킹(MemoKing) 스티커 메모를 찾고, 읽고, 요약하고, 새 메모를 만들거나 고친다. 사용자가 메모 · 메모킹 · 적어 둔 것 · 지난 메모를 말하거나, 무언가를 메모해 달라고 할 때 쓴다.';

const COMMON_READ = (where) => `## 찾기 · 읽기
1. 먼저 ${where('_memoking/index.json')} 을 읽는다 — 모든 메모의 제목 · 요약 · 핵심어 · 태그 · 관련 메모(related).
2. 후보 메모의 \`file\` 을 열어 본문을 읽는다. 관련도(score)가 높은 related 도 함께 본다.
3. 메모 형식 · 머리말 · 받은함 규칙은 ${where('_memoking/README.md')} 에 자세히 있다.
- 답할 때는 어느 메모에서 찾았는지 제목을 함께 알려 준다.
- 잠긴 메모(본문에 \`<!-- memoking-lock\` 암호문이 있는 것)와 비밀 폴더(\`_memoking/secret/\`)는 열 수 없다. 풀어 달라고 하지 말고 메모킹에서 열어 달라고 한다.
- \`_memoking/trash/\` 는 삭제된 메모라 찾지 않는다.`;

function localBody(vaultPath) {
  const where = (rel) => `\`${vaultPath}/${rel}\``;
  return `# 메모킹 메모 다루기

메모 폴더: \`${vaultPath}\` — 메모 1개 = 마크다운 파일 1개 (첫 줄이 제목). 폴더 안 하위 폴더가 메모킹 폴더.

${COMMON_READ(where)}

## 만들기 · 고치기 (이 PC 메모 폴더에 바로)
메모킹이 몇 초마다 폴더를 다시 읽어 목록 · 동기화에 반영한다. 고치기 전 글은 메모킹의 이전 버전에 남는다.
- 새 메모: 메모 폴더(넣을 폴더가 있으면 그 하위 폴더)에 새 \`.md\` 파일. 첫 줄은 \`# 제목\`, 머리말(\`---\`)은 쓰지 않는다 (메모킹이 id 를 붙인다). 파일 이름은 제목으로.
- 고치기: 맨 위 머리말(\`---\` 사이)은 그대로 두고 그 아래 본문만 고친다.
- 지우기 · 옮기기: 하지 않는다. 사용자에게 메모킹에서 하라고 안내한다.
- \`_memoking/\` 안의 파일과 \`attachments/\` 의 파일은 고치지 않는다 (첨부는 본문에서 \`![설명](attachments/파일)\` 로 참조만).
- 사용자가 부탁하지 않은 메모는 고치지 않는다. 여러 메모를 바꿀 때는 먼저 무엇을 바꿀지 보여 주고 확인받는다.
`;
}

function webBody(driveFolder) {
  const folder = driveFolder || '메모킹 동기화';
  const where = (rel) => `Google Drive \`${folder}/${rel}\``;
  return `# 메모킹 메모 다루기

메모는 Google Drive 의 \`${folder}\` 폴더에 있다 — 메모 1개 = 마크다운 파일 1개 (첫 줄이 제목). 하위 폴더가 메모킹 폴더.

${COMMON_READ(where)}

## 만들기 · 고치기 (Google 시트 \`${folder}/_memoking/${SHEET_NAME}\` 로만)
Drive 에 .md 파일을 직접 만들거나 지우면 메모킹이 보지 못한다. 메모 파일은 건드리지 말고 시트에 줄을 하나 더한다 (머리 줄 · 열 이름은 그대로).
- 열: req_id(요청마다 새 값, 예 20261203-101500-01) · action(create · append · replace · trash) · memo_id(고칠 메모의 머리말 id, create 는 비움) · folder · color · body · find(replace 할 때 바꿀 원래 글, 본문에 정확히 한 번) · status(\`pending\`)
- create 의 body 는 첫 줄이 \`# 제목\` 인 마크다운 전체, append 는 끝에 덧붙일 글, replace 는 바꿀 새 글.
- 켜져 있는 메모킹이 몇 초 ~ 몇 분 안에 처리하고 status 를 \`done\` 이나 \`error: 까닭\` 으로 바꾼다.
- 시트를 고칠 수 없으면, 더할 줄의 칸 값을 표로 보여 주고 사용자에게 붙여 넣어 달라고 한다.
- 사용자가 부탁하지 않은 메모는 고치지 않는다. 여러 메모를 바꿀 때는 먼저 무엇을 바꿀지 보여 주고 확인받는다.
`;
}

const skillMd = (body) => `---\nname: ${SKILL_NAME}\ndescription: ${DESCRIPTION}\n---\n\n${body}`;

/**
 * 대상마다 설치할 것
 * @param {'claude-code'|'gemini-cli'|'claude-app'|'gemini-web'} target
 * @param {{ vaultPath?: string, driveFolder?: string }} ctx 메모 폴더 경로(PC) · Drive 동기화 폴더 이름
 * @returns {{ files: { path: string, text: string }[] } | { zip: Uint8Array, name: string } | { prompt: string }}
 */
export function skillBundle(target, { vaultPath = '', driveFolder = '' } = {}) {
  const root = String(vaultPath).replace(/\\/g, '/').replace(/\/+$/, '');
  if (target === 'claude-code') return { files: [{ path: 'SKILL.md', text: skillMd(localBody(root)) }] };
  if (target === 'gemini-cli') {
    return {
      files: [
        { path: 'gemini-extension.json', text: `${JSON.stringify({ name: SKILL_NAME, version: '1.0.0', description: DESCRIPTION, contextFileName: 'GEMINI.md' }, null, 2)}\n` },
        { path: 'GEMINI.md', text: localBody(root) },
      ],
    };
  }
  if (target === 'claude-app') return { name: 'memoking-skill.zip', zip: storedZip([{ path: `${SKILL_NAME}/SKILL.md`, text: skillMd(webBody(driveFolder)) }]) };
  if (target === 'gemini-web') return { prompt: `앞으로 이 대화에서 너는 내 메모 앱 "메모킹" 의 비서야. 아래 규칙을 따라 줘.\n\n${webBody(driveFolder)}` };
  throw new Error(`모르는 대상: ${target}`);
}

// ---------- 압축하지 않은 ZIP (Claude 앱 스킬 올리기용 — 파일 몇 개라 압축할 까닭이 없다) ----------

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
export function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** [{ path, text }] → ZIP 바이트 (stored · UTF-8 이름 표시) */
export function storedZip(files) {
  const enc = new TextEncoder();
  const parts = [];
  const central = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.path);
    const data = enc.encode(f.text);
    const crc = crc32(data);
    const head = (sig, extra) => {
      const b = new DataView(new ArrayBuffer(extra ? 46 : 30));
      let i = 0;
      const u32 = (v) => (b.setUint32(i, v, true), (i += 4));
      const u16 = (v) => (b.setUint16(i, v, true), (i += 2));
      u32(sig);
      if (extra) u16(20); // 만든 버전
      u16(20); // 풀 때 필요한 버전
      u16(0x0800); // 이름이 UTF-8
      u16(0); // 압축 없음
      u16(0); // 시각
      u16(0x21); // 날짜 1980-01-01
      u32(crc);
      u32(data.length);
      u32(data.length);
      u16(name.length);
      u16(0); // extra
      if (extra) {
        u16(0); // comment
        u16(0); // disk
        u16(0); // 내부 속성
        u32(0); // 외부 속성
        u32(offset);
      }
      return new Uint8Array(b.buffer);
    };
    const local = head(0x04034b50, false);
    parts.push(local, name, data);
    central.push(head(0x02014b50, true), name);
    offset += local.length + name.length + data.length;
  }
  const size = central.reduce((n, p) => n + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, size, true);
  end.setUint32(16, offset, true);
  const all = [...parts, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of all) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
