import { test } from 'node:test';
import assert from 'node:assert/strict';
import { skillBundle, crc32, SKILL_TARGETS } from '../app/js/core/ai-skill.js';

test('crc32 (zip 과 같은 값)', () => {
  assert.equal(crc32(new TextEncoder().encode('hello')), 0x3610a686);
});

test('PC 스킬: 메모 폴더 경로 · 앞머리', () => {
  const { files } = skillBundle('claude-code', { vaultPath: 'C:\\Users\\me\\메모킹\\' });
  assert.equal(files[0].path, 'SKILL.md');
  assert.match(files[0].text, /^---\nname: memoking\ndescription: .+\n---\n/);
  assert.match(files[0].text, /`C:\/Users\/me\/메모킹\/_memoking\/index\.json`/);
  const gem = skillBundle('gemini-cli', { vaultPath: '/m' }).files;
  assert.deepEqual(gem.map((f) => f.path), ['gemini-extension.json', 'GEMINI.md']);
  assert.equal(JSON.parse(gem[0].text).contextFileName, 'GEMINI.md');
});

test('웹 스킬: Drive 폴더 · 받은함 시트', () => {
  const { prompt } = skillBundle('gemini-web', { driveFolder: '내 메모' });
  assert.match(prompt, /`내 메모\/_memoking\/AI 받은함`/);
  const { zip, name } = skillBundle('claude-app', {});
  assert.equal(name, 'memoking-skill.zip');
  const v = new DataView(zip.buffer);
  assert.equal(v.getUint32(0, true), 0x04034b50);
  assert.equal(v.getUint32(zip.length - 22, true), 0x06054b50);
  assert.ok(new TextDecoder().decode(zip).includes('memoking/SKILL.md'));
  assert.equal(SKILL_TARGETS.length, 4);
});
