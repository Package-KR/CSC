import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { stripVTControlCharacters } from 'node:util';

import { pick, Picker } from '../src/ui/picker.js';
import { setLanguage } from '../src/i18n/locale.js';
import { terminalText } from '../src/ui/terminal.js';

import type { SessionSummary } from '../src/sessions/inventory.js';

setLanguage('ko');

// 입력 순서와 프로젝트명, 활동 시각이 다른 테스트 대화 생성
function chat(name: string, cwd: string, time: number, archived = false): SessionSummary {
  return { id: 'id-' + name, title: '대화-' + name, cwd, updatedAt: 1700000000000 + time * 60000, archived };
}

const sessions = [
  chat('old', '/z/App2', 1),
  chat('saved', '/a/App10', 9, true),
  chat('loose', '', 10),
  chat('other', '/a/App10', 8),
  chat('prior', '/z/App2', 2, true),
  chat('new', '/z/App2', 5),
  chat('recent', '/z/App2', 7, true),
];

// 선택 화면에서 연속 키 입력 재현
function press(picker: Picker, ...keys: string[]) {
  let result;
  for (const name of keys) result = picker.press({ name, sequence: name }, 10);
  return result;
}

// 선택 순서와 무관하게 검토 대상 전체 확인
function expectSelection(picker: Picker, ...names: string[]) {
  const ids = press(picker, 'enter');
  assert.deepEqual(ids?.slice().sort(), names.length ? names.map(name => 'id-' + name).sort() : undefined);
}

test('tabs isolate rows, sort projects naturally, then show the newest chats first', () => {
  const picker = new Picker(sessions);
  expectSelection(picker);
  const active = picker.lines(100, 25).join('\n');
  assert.match(active, /App2.*대화-new.*대화-old.*App10.*대화-other.*대화-loose/s);
  assert.doesNotMatch(active, /대화-(saved|prior|recent)|id-|\/z\/|\/a\//);
  press(picker, 'right');
  const archived = picker.lines(100, 25).join('\n');
  assert.match(archived, /App2.*대화-recent.*대화-prior.*App10.*대화-saved/s);
  assert.doesNotMatch(archived, /대화-(new|old|other|loose)/);
  press(picker, 'left', 'space', 'down', 'down', 'space');
  expectSelection(picker, 'new', 'other');
});

test('identically named directories stay in distinct project groups', () => {
  const picker = new Picker([
    chat('start', '/dev/Shared', 3),
    chat('middle', '/work/Shared', 2),
    chat('last', '/dev/Shared', 1),
  ]);
  const text = picker.lines(100, 20).join('\n');
  assert.equal(text.match(/Shared/g)?.length, 2);
  assert.match(text, /대화-start.*대화-last/s);
  assert.match(text, /대화-middle/);
  assert.doesNotMatch(text, /대화-start.*대화-middle.*대화-last/s);
});

test('each tab keeps its own cursor and selections across switches', () => {
  const picker = new Picker(sessions);
  press(picker, 'down', 'space', 'right', 'end', 'space');
  expectSelection(picker, 'old', 'saved');
  press(picker, 'left', 'space');
  expectSelection(picker, 'saved');
  press(picker, 'right', 'space');
  expectSelection(picker);
});

test('A toggles only the current tab and preserves individual picks in the other tab', () => {
  const picker = new Picker(sessions);
  press(picker, 'a');
  expectSelection(picker, 'new', 'old', 'other', 'loose');
  press(picker, 'down', 'space', 'right', 'a');
  expectSelection(picker, 'new', 'other', 'loose', 'saved', 'prior', 'recent');
  press(picker, 'a');
  expectSelection(picker, 'new', 'other', 'loose');
  press(picker, 'left', 'a', 'a');
  expectSelection(picker);
});

test('an archive-only inventory opens in the archive and the empty tab cannot alter picks', () => {
  const picker = new Picker(sessions.filter(s => s.archived));
  assert.match(picker.lines(80, 16).join('\n'), /대화-recent/);
  press(picker, 'space', 'left', 'a', 'space', 'down');
  assert.doesNotMatch(picker.lines(80, 16).join('\n'), /대화-/);
  expectSelection(picker, 'recent');
});

test('project counts, tab counts and selection labels are readable with and without color', () => {
  const picker = new Picker(sessions);
  press(picker, 'space', 'right', 'a', 'left');
  const plain = picker.lines(80, 24);
  assert.match(plain.join('\n'), /\[일반 대화 4\].*보관함 3/);
  assert.match(plain.join('\n'), /App2 +2개 +1개 선택/);
  assert.match(plain.join('\n'), /4개 선택.*일반 1 \/ 보관함 3/);
  assert.match(plain.join('\n'), /프로젝트 없음/);
  assert.deepEqual(picker.lines(80, 24, true).map(line => stripVTControlCharacters(line)), plain);
});

test('project spacing, indented chats and a quiet cursor keep focus distinct from selection', () => {
  const picker = new Picker(sessions);
  const screen = picker.lines(136, 20, true);
  const plain = screen.map(line => stripVTControlCharacters(line));
  const first = plain.findIndex(line => line.includes('App2'));
  assert.equal(plain[first], '  App2  2개');
  assert.match(plain[first + 1], /^>   \[ \] 대화-new/);
  assert.match(plain[first + 2], /^    \[ \] 대화-old/);
  assert.equal(plain[first + 3], '');
  assert.equal(plain[first + 4], '  App10  1개');
  assert.doesNotMatch(screen.join('\n'), /\x1b\[(?:\d+;)*7(?:;\d+)*m/);
  assert.match(screen[first + 1], /\x1b\[1;36m>/);
  assert.match(screen.join('\n'), /\x1b\[2mEnter 삭제 검토/);
  press(picker, 'space', 'down');
  const moved = picker.lines(136, 20);
  assert.match(moved[first + 1], /^    \[✓\] 대화-new/);
  assert.match(moved[first + 2], /^>   \[ \] 대화-old/);
  expectSelection(picker, 'new');
});

test('project gaps share the paging budget and disappear on short screens', () => {
  const items = Array.from({ length: 9 }, (_, n) => chat('row' + n, '/dev/App' + n, n));
  const picker = new Picker(items);
  const page = picker.lines(80, 15);
  assert.equal(page.length, 15);
  assert.equal(page.filter(line => !line).length, 2);
  assert.ok(page.some(line => line.includes('대화-row2')));
  picker.press({ name: 'pagedown', sequence: '' }, 15);
  assert.match(picker.lines(80, 15).join('\n'), /^> .*대화-row3/m);
  const compact = picker.lines(80, 10);
  assert.ok(compact.length <= 10);
  assert.ok(!compact.includes(''));
  assert.match(compact.join('\n'), /^> .*대화-row3/m);
  picker.press({ name: 'pageup', sequence: '' }, 15);
  assert.match(picker.lines(80, 15).join('\n'), /^> .*대화-row0/m);
});

test('the large heading fits above the tabs and all five chats in a 22-line window', () => {
  const chats = Array.from({ length: 5 }, (_, i) => chat(String(i), '/Project' + Math.max(1, i), i));
  const picker = new Picker(chats);
  for (const columns of [80, 136]) {
    const screen = picker.lines(columns, 22);
    assert.equal(screen.length, columns === 80 ? 22 : 21);
    assert.ok(screen.slice(0, 3).every(line => /[▀▄█]/.test(line) && !line.includes('…')));
    assert.equal(screen[3], '');
    assert.match(screen[4], /\[일반 대화 5\] +보관함 0 {4,}프로젝트명 ↑ +최근 활동 ↓$/);
    assert.match(screen[5], /^ +─+$/);
    assert.match(screen[6], /Project1/);
    const bottom = screen.lastIndexOf(screen[5]);
    assert.match(screen[bottom - 1], /대화-4/);
    assert.match(screen[bottom + 1], /0개 선택/);
    assert.match(screen[bottom + 2], /←→ 목록 전환 +↑↓ 이동/);
    assert.equal(screen.filter(line => line.includes('대화-')).length, 5);
  }
  const snug = picker.lines(136, 21);
  assert.match(snug[3], /일반 대화 5/);
  assert.equal(snug.filter(line => line.includes('대화-')).length, 5);
  for (const [columns, height] of [[79, 24], [136, 20], [80, 15], [38, 16]]) {
    const screen = picker.lines(columns, height);
    assert.equal(screen[0].replaceAll(' ', '').toLowerCase(), 'codexsessioncleanup');
    assert.ok(screen.length <= height);
  }
});

test('the toolbar hides sort hints before clipping either tab and keeps all actions in the footer', () => {
  const picker = new Picker(sessions);
  const screen = picker.lines(136, 24, true);
  const plain = screen.map(line => stripVTControlCharacters(line));
  const bar = plain.findIndex(line => line.includes('일반 대화'));
  assert.match(screen[bar], /\x1b\[2m프로젝트명 ↑ +최근 활동 ↓\x1b\[0m$/);
  assert.equal(plain[bar].replace(/[가-힣]/g, 'xx').length, plain[bar + 1].length);
  assert.doesNotMatch(plain[bar], /←|목록 전환/);
  press(picker, 'right');
  const narrow = picker.lines(38, 20);
  const nav = narrow.find(line => line.includes('보관함 3'));
  assert.ok(nav);
  assert.match(nav, /일반 4 +\[보관함 3\]/);
  assert.doesNotMatch(nav, /프로젝트명|최근 활동|…/);
  assert.match(narrow.slice(-3).join('\n'), /←→.*↑↓.*Space.*A.*Enter.*Q/s);
});

test('wide archive screens keep timestamps aligned near the titles and actions together', () => {
  const chats = ['Build 42', 'Build 42', 'Test connection'].map((title, i) => ({
    ...chat(String(i), '/dev/atlas', i, true), title, updatedAt: 0,
  }));
  const picker = new Picker(chats);
  const color = picker.lines(136, 37, true);
  const plain = color.map(line => stripVTControlCharacters(line));
  const header = plain.findIndex(line => line.includes('프로젝트명'));
  assert.ok(header >= 0);
  assert.match(plain[header + 1], /^ +─+$/);
  assert.equal(plain[header + 2], '');
  assert.match(color[header + 3], /\x1b\[1;35m  atlas/);
  const entries = plain.slice(header + 4, header + 7);
  const start = entries[0].indexOf('날짜 미상');
  assert.ok(start > 0 && start < 55);
  assert.ok(entries.every(line => line.indexOf('날짜 미상') === start));
  assert.doesNotMatch(color[header + 4], /\x1b\[2m날짜 미상/);
  assert.equal(plain.at(-4), '');
  assert.equal(plain.at(-3), plain[header + 1]);
  assert.match(plain.at(-1)!, /←→ 목록 전환 +↑↓ 이동 +Space 선택 +A 보관함 전체 선택 +Enter 삭제 검토 +Q 종료$/);
  assert.doesNotMatch(plain.at(-1)!, / {6}/);
});

test('timestamps leave space for longer titles and shortcuts survive smaller windows', () => {
  const title = '가나다라'.repeat(10);
  const picker = new Picker([{ ...sessions[0], title, updatedAt: 0 }]);
  assert.ok(picker.lines(136, 24).some(line => line.includes(title) && line.endsWith('날짜 미상')));
  assert.match(picker.lines(45, 13).join('\n'), /가나다라.*… +날짜 미상/);
  for (const [width, height] of [[38, 7], [38, 10], [55, 13], [65, 13], [80, 20]]) {
    const lines = picker.lines(width, height);
    assert.ok(lines.length <= height);
    assert.match(lines.join('\n'), /↑↓.*Space.*A.*Enter.*Q/s);
  }
});

test('scrolling and resizing retain a project heading and keep the cursor on the intended chat', () => {
  const items = Array.from({ length: 20 }, (_, i) => chat(String(i), '/dev/One', i));
  const picker = new Picker(items);
  press(picker, 'end', 'space');
  for (const [width, height] of [[80, 24], [38, 10], [68, 12], [80, 24]]) {
    const screen = picker.lines(width, height);
    assert.ok(screen.length <= height);
    assert.match(screen.join('\n'), /One +20개 +1개 선택/);
    assert.ok(screen.some(line => line.startsWith('>') && line.includes('대화-0')));
  }
  expectSelection(picker, '0');
});

test('paging through many projects keeps the current conversation visible and selectable', () => {
  const items = Array.from({ length: 30 }, (_, i) => chat('item' + i, '/dev/Project' + i, i));
  const picker = new Picker(items);
  press(picker, 'up', 'space', 'pagedown', 'space');
  const page = press(picker, 'return');
  assert.equal(page?.length, 2);
  const second = page?.find(id => id !== 'id-item0');
  assert.ok(second);
  const lines = picker.lines(80, 10);
  assert.ok(lines.length <= 10);
  assert.ok(lines.some(line => line.includes(second.replace('id-', '대화-'))));
  press(picker, 'pageup', 'space');
  expectSelection(picker, second.slice(3));
  press(picker, 'end', 'down', 'space');
  expectSelection(picker, second.slice(3), 'item29');
  assert.match(picker.lines(80, 10).join('\n'), /대화-item29/);
  press(picker, 'a');
  expectSelection(picker, ...items.map(item => item.id.slice(3)));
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
  assert.match(long.lines(25, 12).join('\n'), /한+…/);
  for (const [width, height] of [[1, 1], [8, 3], [25, 10]]) {
    const lines = long.lines(width, height);
    assert.ok(lines.length <= height);
    for (const line of lines) assert.ok(Array.from(line).length <= width);
  }
});

test('empty lists cancel, and piped input cannot drive selection', async () => {
  assert.deepEqual(await pick([]), []);
  if (!process.stdin.isTTY || !process.stdout.isTTY) await assert.rejects(pick(sessions), /터미널/);
});

test('all supported locales expose tab switching, selection and review shortcuts', () => {
  const cases = [
    ['ko', /보관/, /선택/],
    ['en', /Archive/i, /Select/i],
    ['ja', /アーカイブ/, /選択/],
    ['zh', /归档/, /选/],
    ['zh-Hant', /封存|歸檔/, /選/],
  ] as const;
  try {
    for (const [locale, archive, select] of cases) {
      setLanguage(locale);
      const picker = new Picker(sessions);
      const full = picker.lines(110, 24).join('\n');
      assert.match(full, archive);
      assert.match(full, select);
      for (const key of ['←', '→', 'Space', 'Enter', 'A', 'Q']) assert.ok(full.includes(key), locale + ' ' + key);
      assert.deepEqual(press(picker, 'space', 'return'), ['id-new']);
      press(picker, 'right');
      for (const columns of [80, 136]) {
        const before = picker.lines(columns, 24);
        press(picker, 'a');
        const after = picker.lines(columns, 24);
        assert.equal(after.length, before.length);
        const keys = after.slice(after.findIndex(line => line.includes('←→'))).join('\n');
        assert.match(keys, /←→ \S+.*↑↓ \S+.*Space \S+.*A \S+.*Enter \S+.*Q \S+/s);
        press(picker, 'a');
      }
    }
  } finally {
    setLanguage('ko');
  }
});
