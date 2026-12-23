import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { zstdCompressSync } from 'node:zlib';
import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import {
  mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync,
} from 'node:fs';

import { chooseDeletion } from '../src/ui/terminal.js';

import type { TestContext } from 'node:test';

const cli = join(import.meta.dirname, '../src/cli.js');
const current = '01991234-5678-7012-8456-123456789abc';
const archived = '01991234-5678-7012-8456-123456789def';
const remote = '01991234-5678-7012-8456-123456789123';

// 실제 사용자 데이터와 격리된 테스트 환경 구성
function fixture(t: TestContext, withInternal = false) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'codex cli test-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const home = join(root, '.codex');
  mkdirSync(join(home, 'sqlite'), { recursive: true });
  mkdirSync(join(root, '.Trash'));

  const state = new DatabaseSync(join(home, 'state_5.sqlite'));
  const catalog = new DatabaseSync(join(home, 'sqlite', 'codex.db'));
  try {
    state.exec(`CREATE TABLE threads (
      id TEXT PRIMARY KEY, title TEXT, cwd TEXT, updated_at INTEGER, archived INTEGER, rollout_path TEXT
    )`);
    catalog.exec(`CREATE TABLE local_thread_catalog (
      host_id TEXT, thread_id TEXT, display_title TEXT, cwd TEXT, source_updated_at REAL
    )`);
    const addThread = state.prepare('INSERT INTO threads VALUES (?, ?, ?, ?, ?, ?)');
    const addEntry = catalog.prepare('INSERT INTO local_thread_catalog VALUES (?, ?, ?, ?, ?)');
    for (const id of withInternal ? [current] : [current, archived]) {
      const archivedSession = id === archived;
      const title = archivedSession ? '보관 대화' : '새 대화';
      const dir = join(home, archivedSession ? 'archived_sessions' : 'sessions/2026/09/10');
      mkdirSync(dir, { recursive: true });
      const ext = archivedSession ? '.jsonl.zst' : '.jsonl';
      const path = join(dir, `rollout-2026-09-10T12-34-56-${id}${ext}`);
      const payload = { id, cwd: root, timestamp: '2026-09-10T12:34:56Z' };
      const data = Buffer.from(JSON.stringify({ type: 'session_meta', payload }) + '\n');
      writeFileSync(path, archivedSession ? zstdCompressSync(data) : data);
      addThread.run(id, title, root, 1789043696, Number(archivedSession), path);
      addEntry.run('local', id, title, root, 1789043696);
    }
    addEntry.run('chatgpt', remote, '원격 전용 테스트 대화', root, 1789043696);
    if (withInternal) {
      state.exec("ALTER TABLE threads ADD COLUMN thread_source TEXT DEFAULT 'user'");
      const addInternal = state.prepare('INSERT INTO threads (id, thread_source, title, rollout_path) VALUES (?,?,?,?)');
      for (let i = 0; i < 11; i++) {
        const id = '01991234-5678-7012-8456-' + String(i).padStart(12, '0');
        const title = i < 3 ? 'Fermat' : 'Guardian review';
        const path = join(home, 'sessions', 'rollout-test-' + id + '.jsonl');
        writeFileSync(path, '{}');
        addInternal.run(id, i < 3 ? 'subagent' : 'guardian_review', title, path);
        if (i === 0) addEntry.run('local', id, title, root, 1789043696);
      }
    }
  } finally {
    state.close();
    catalog.close();
  }
  writeFileSync(join(home, '.codex-global-state.json'), JSON.stringify({
    'local-projects': { app: { id: 'app', name: 'Atlas', rootPaths: [] } },
    'thread-project-assignments': { [current]: { projectKind: 'local', projectId: 'app' } },
  }));

  // 검증용 변경 전후 상태 수집
  function snapshot() {
    return new Map(readdirSync(root, { recursive: true, withFileTypes: true }).map(entry => {
      const path = join(entry.parentPath, entry.name);
      return [path, entry.isFile() ? readFileSync(path) : null];
    }));
  }

  const before = snapshot();
  return (...args: string[]) => {
    const result = spawnSync(process.execPath, [cli, ...args], {
      cwd: root,
      env: { HOME: root, CODEX_HOME: home, TMPDIR: root, PATH: '/usr/bin:/bin:/usr/sbin:/sbin' },
      encoding: 'utf8',
      input: '',
      timeout: 10_000,
    });
    assert.ifError(result.error);
    assert.notEqual(result.status, null, result.stderr);
    assert.deepEqual(snapshot(), before, `Unexpected writes for ${args.join(' ')}`);
    assert.ok(!result.stdout.includes(remote));
    assert.ok(!result.stdout.includes('원격 전용 테스트 대화'));
    return result;
  };
}

test('deletion defaults to Trash and requires a distinct confirmation for permanent deletion', async () => {
  // 주어진 입력으로만 삭제 방식과 최종 확인 진행
  async function answer(...entries: (string | null)[]) {
    const result = await chooseDeletion(3, async () => {
      assert.ok(entries.length);
      return entries.shift()!;
    });
    assert.equal(entries.length, 0);
    return result;
  }
  assert.equal(await answer('', 'y'), 'trash');
  assert.equal(await answer('1', 'yes'), 'trash');
  assert.equal(await answer('2', 'DELETE'), 'permanent');
  assert.equal(await answer(null), 'back');
  assert.equal(await answer('2', null, null), 'back');
  assert.equal(await answer('1', null, '2', 'DELETE'), 'permanent');
  assert.equal(await answer('2', null, '1', 'y'), 'trash');
  for (const input of [
    ['', ''], ['1', 'n'], ['1', 'DELETE'], ['2', ''], ['2', 'y'], ['2', 'delete'], ['2', ' DELETE '], ['q'], ['3'],
  ]) {
    assert.equal(await answer(...input), undefined);
  }
});

test('help describes selection, listing and safe preview', t => {
  const result = fixture(t)('--help');
  assert.equal(result.status, 0, result.stderr);
  assert.doesNotMatch(result.stdout, /--id|--older-than|--include-internal/);
  for (const option of ['--list', '--all', '--dry-run', '--lang']) {
    assert.ok(result.stdout.includes(option), result.stdout);
  }
});

test('list and all-session preview include active and archived local sessions', t => {
  const run = fixture(t);
  for (const result of [run('--list'), run('--all', '--dry-run')]) {
    assert.equal(result.status, 0, result.stderr);
    assert.ok(result.stdout.includes(current), result.stdout);
    assert.match(result.stdout, /새 대화  \(Atlas\)/);
    assert.ok(result.stdout.includes(archived), result.stdout);
  }
});

test('one user chat and eleven internal threads count as one chat in list and all', t => {
  const run = fixture(t, true);
  for (const args of [['--list'], ['--all', '--dry-run']]) {
    const result = run('--lang', 'ko', ...args);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /로컬 세션 1개/);
    assert.ok(result.stdout.includes(current));
    assert.doesNotMatch(result.stdout, /Guardian review|Fermat|01991234-5678-7012-8456-000/);
  }
});

test('removed selectors and conflicting arguments fail closed', t => {
  const run = fixture(t);
  for (const args of [
    ['--id', current, '--dry-run'],
    ['--older-than', '30d'],
    ['--include-internal'],
    ['--list', '--all'],
    ['--id', 'bad-id', '--dry-run'],
    ['--all', '--id', current, '--dry-run'],
    ['--id'],
    ['--unknown', '--dry-run'],
  ]) {
    const result = run(...args);
    assert.notEqual(result.status, 0, args.join(' '));
    assert.ok(result.stderr.trim(), args.join(' '));
  }
});

test('non-interactive calls cannot silently confirm deletion', t => {
  const run = fixture(t);
  for (const args of [[], ['--all']]) {
    const result = run(...args);
    assert.notEqual(result.status, 0, args.join(' '));
  }
});

test('explicit all reviews both lists in distinct sections before asking for confirmation', t => {
  const result = fixture(t)('--all', '--lang', 'ko');
  assert.notEqual(result.status, 0);
  assert.match(result.stdout, /일반 대화 1개[\s\S]*새 대화  \(Atlas\)[\s\S]*보관함 1개[\s\S]*보관 대화/);
});

test('language overrides translate help, previews and errors without altering titles or UUIDs', t => {
  const run = fixture(t);
  for (const [lang, help, notice, archivedLabel, error] of [
    ['ko', '표시 언어', '미리보기 완료', '[보관]', '오류'],
    ['en', 'Display language', 'Preview complete', '[Archived]', 'Error'],
    ['ja', '表示言語', 'プレビューが完了', '[アーカイブ済み]', 'エラー'],
    ['zh', '显示语言', '预览完成', '[已归档]', '错误'],
    ['zh-TW', '顯示語言', '預覽完成', '[已封存]', '錯誤'],
  ]) {
    const usage = run('--help', '--lang', lang);
    assert.equal(usage.status, 0, usage.stderr);
    assert.ok(usage.stdout.includes(help));
    const preview = run('--lang=' + lang, '--all', '--dry-run');
    assert.equal(preview.status, 0, preview.stderr);
    assert.doesNotMatch(preview.stdout, /DELETE|\[y\/N\]|\[1\] ›/);
    for (const expected of [notice, archivedLabel, archived, '보관 대화']) {
      assert.ok(preview.stdout.includes(expected), preview.stdout);
    }
    for (const args of [['--unknown'], ['--list', '--all'], ['--all']]) {
      const failure = run(...args, '--lang', lang);
      assert.equal(failure.status, 1);
      assert.ok(failure.stderr.startsWith('[' + error + '] '), failure.stderr);
    }
  }
});

test('unsupported or missing explicit language fails before processing sessions', t => {
  const run = fixture(t);
  for (const flag of [['--lang', 'fr'], ['--lang'], ['--lang=']]) {
    const result = run('--all', ...flag);
    assert.equal(result.status, 1);
    assert.ok(result.stderr.includes('--lang'));
    assert.equal(result.stdout, '');
  }
});
