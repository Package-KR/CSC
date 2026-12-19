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
  bytes: 1024,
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
  assert.deepEqual(press(picker, 'return'), ['id-0', 'id-4', 'id-11']);
});

test('A selects and deselects all, including archived sessions', () => {
  const picker = new Picker(sessions);
  assert.match(picker.lines(80, 10).join('\n'), /\[보관\] 대화 1/);
  assert.equal(press(picker, 'a', 'a', 'enter'), undefined);
  assert.deepEqual(press(picker, 'a', 'enter'), sessions.map(s => s.id));
});

test('search narrows A to matches and discloses hidden selections', () => {
  const picker = new Picker(sessions);
  press(picker, 'end', 'space', '/', ...'shared', 'return', 'a');
  assert.match(picker.lines(80, 10).join('\n'), /선택 중 1개 숨김/);
  assert.deepEqual(press(picker, 'return'), ['id-11', 'id-0', 'id-1']);
});

test('handles Korean input and empty results, and cancels without returning IDs', () => {
  const picker = new Picker(sessions);
  press(picker, '/', ...'대화 8', 'return', 'a', 'escape', '/', ...'none', 'return');
  assert.match(picker.lines(80, 10).join('\n'), /일치하는 세션이 없습니다/);
  assert.deepEqual(press(picker, 'space', 'a', 'enter'), ['id-8']);
  assert.deepEqual(press(picker, 'escape', 'escape'), []);
  assert.deepEqual(press(picker, 'q'), []);
  assert.deepEqual(picker.press({ name: 'c', ctrl: true }, 10), []);
});

test('removes terminal controls, line breaks and bidi overrides from labels', () => {
  const unsafe = '\x1b[31mTitle\x1b[0m\r\n\x07\u202eFake';
  assert.equal(terminalText(unsafe), 'Title Fake');
  const picker = new Picker([{ ...sessions[0], title: unsafe, id: unsafe, cwd: unsafe }]);
  for (const line of picker.lines(88, 12)) assert.doesNotMatch(line, /[\p{Cc}\p{Cf}]/u);
  const long = new Picker([{ ...sessions[0], title: '한'.repeat(100) }]);
  assert.match(long.lines(25, 10)[2], /^> \[ \] 한{8}…$/);
});

test('empty lists cancel, and piped input cannot drive selection', async () => {
  assert.deepEqual(await pick([]), []);
  if (!process.stdin.isTTY || !process.stdout.isTTY) await assert.rejects(pick(sessions), /터미널/);
});

test('localizes session labels, search and keyboard hints without changing selection', () => {
  const cases = [
    ['ko', '보관', '검색', '취소', '일치하는 세션이 없습니다.'],
    ['en', 'Archived', 'Search', 'Cancel', 'No matching sessions.'],
    ['ja', 'アーカイブ', '検索', '中止', '一致するセッションはありません。'],
    ['zh', '已归档', '搜索', '取消', '没有匹配的会话。'],
    ['zh-Hant', '已封存', '搜尋', '取消', '沒有符合條件的對話。'],
  ] as const;
  try {
    for (const [locale, archived, search, cancel, empty] of cases) {
      setLanguage(locale);
      const picker = new Picker(sessions);
      const full = picker.lines(80, 10).join('\n');
      assert.ok(full.includes(`[${archived}] 대화 1`));
      assert.ok(full.includes(`/ ${search}`));
      press(picker, 'space', '/', ...'none');
      const filtered = picker.lines(80, 10).join('\n');
      assert.ok(filtered.includes(empty));
      assert.ok(filtered.includes(`Ctrl+C ${cancel}`));
      press(picker, 'return');
      assert.ok(picker.lines(40, 10).at(-1)?.endsWith(`Q ${cancel}`));
      assert.deepEqual(press(picker, 'return'), ['id-0']);
    }
  } finally {
    setLanguage('ko');
  }
});
