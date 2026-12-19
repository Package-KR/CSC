import { test } from 'node:test';
import { strict as assert } from 'node:assert';

import { pick, Picker } from '../src/ui/picker.js';
import { setLanguage } from '../src/i18n/locale.js';
import { terminalText } from '../src/ui/terminal.js';

import type { SessionSummary } from '../src/sessions/inventory.js';

setLanguage('ko');

const sessions: SessionSummary[] = Array.from({ length: 12 }, (_, i) => ({
  id: `id-${i}`,
  title: `대화 ${i}`,
  cwd: i < 2 ? '/work/Shared' : '/work/Main',
  updatedAt: 1700000000000,
  archived: i === 1,
}));

// 선택 화면에서 연속 키 입력 재현
function press(picker: Picker, ...keys: string[]) {
  let result;
  for (const name of keys) result = picker.press({ name, sequence: name }, 10);
  return result;
}

test('requires deliberate selection, supports multiple rows and page navigation', () => {
  const picker = new Picker(sessions);
  assert.equal(press(picker, 'return'), undefined);
  press(picker, 'up', 'space', 'pagedown', 'space', 'end', 'down', 'space');
  const screen = picker.lines(80, 10);
  assert.ok(screen.length <= 10);
  assert.match(screen.join('\n'), /> \[x\].*대화 11/);
  assert.deepEqual(press(picker, 'return'), ['id-0', 'id-6', 'id-11']);
});

test('A selects and deselects all, including archived sessions', () => {
  const picker = new Picker(sessions);
  assert.match(picker.lines(80, 10).join('\n'), /\[보관\] 대화 1/);
  assert.equal(press(picker, 'a', 'a', 'enter'), undefined);
  assert.deepEqual(press(picker, 'a', 'enter'), sessions.map(s => s.id));
});

test('all applies to the full list and individual rows can be unchecked', () => {
  const picker = new Picker(sessions);
  press(picker, 'a', 'down', 'space');
  const screen = picker.lines(100, 18).join('\n');
  assert.match(screen, /선택 11개.*전체 12개/);
  assert.doesNotMatch(screen, /검색|id-1|\/work\//);
  assert.deepEqual(press(picker, 'return'), sessions.filter(s => s.id !== 'id-1').map(s => s.id));
});

test('cancel never returns selected IDs', () => {
  for (const key of ['escape', 'q']) assert.deepEqual(press(new Picker(sessions), 'a', key), []);
  const picker = new Picker(sessions);
  press(picker, 'space');
  assert.deepEqual(picker.press({ name: 'c', ctrl: true }, 10), []);
});

test('removes terminal controls, line breaks and bidi overrides from labels', () => {
  const unsafe = '\x1b[31mTitle\x1b[0m\r\n\x07\u202eFake';
  assert.equal(terminalText(unsafe), 'Title Fake');
  const picker = new Picker([{ ...sessions[0], title: unsafe, id: unsafe, cwd: unsafe }]);
  for (const line of picker.lines(88, 12)) assert.doesNotMatch(line, /[\p{Cc}\p{Cf}]/u);
  const long = new Picker([{ ...sessions[0], title: '한'.repeat(100) }]);
  assert.match(long.lines(25, 10)[1], /^> \[ \] 한{8}…$/);
});

test('empty lists cancel, and piped input cannot drive selection', async () => {
  assert.deepEqual(await pick([]), []);
  if (!process.stdin.isTTY || !process.stdout.isTTY) await assert.rejects(pick(sessions), /터미널/);
});

test('localizes individual and all selection without extra modes', () => {
  const cases = [
    ['ko', '보관', '선택', '전체 선택', '취소'],
    ['en', 'Archived', 'Select', 'Select all', 'Cancel'],
    ['ja', 'アーカイブ', '選択', '全選択', '中止'],
    ['zh', '已归档', '选择', '全选', '取消'],
    ['zh-Hant', '已封存', '選取', '全選', '取消'],
  ] as const;
  try {
    for (const [locale, archived, select, all, cancel] of cases) {
      setLanguage(locale);
      const picker = new Picker(sessions);
      const full = picker.lines(80, 10).join('\n');
      assert.ok(full.includes('[' + archived + '] 대화 1'));
      assert.ok(full.includes('Space ' + select));
      assert.ok(full.includes('A ' + all));
      assert.ok(picker.lines(40, 10).at(-1)?.endsWith('Q ' + cancel));
      assert.deepEqual(press(picker, 'space', 'return'), ['id-0']);
    }
  } finally {
    setLanguage('ko');
  }
});
