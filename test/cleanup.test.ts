import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { strict as assert } from 'node:assert';
import {
  appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';

import { scan } from '../src/sessions/inventory.js';
import { setLanguage } from '../src/i18n/locale.js';
import { cleanup, preview } from '../src/sessions/cleanup.js';

import type { TestContext } from 'node:test';

setLanguage('ko');

const one = '01234567-0123-7123-8123-000000000001';
const two = '01234567-0123-7123-8123-000000000002';
const stale = '01234567-0123-7123-8123-000000000003';
const state = 'state_5.sqlite';
const catalog = 'sqlite/codex.db';
const globalDb = '.codex-global-state.sqlite';
const json = '.codex-global-state.json';
const first = 'sessions/2026/12/01/rollout-2026-12-01T12-00-00-' + one + '.jsonl';
const second = 'archived_sessions/rollout-2026-12-01T13-00-00-' + two + '.jsonl.zst';

// 실행 중인 프로세스가 없는 상황 재현
const idle = () => {};

// 테스트 데이터베이스의 행 조회
function query(root: string, file: string, sql: string) {
  const db = new DatabaseSync(join(root, file), { readOnly: true });
  try { return db.prepare(sql).all().map(row => Object.values(row)); }
  finally { db.close(); }
}

// 실제 사용자 데이터와 격리된 테스트 환경 구성
function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'codex-cleanup-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const trash = join(root, '.Trash');
  const home = join(root, '.codex');
  const project = join(root, 'project');
  for (const dir of [trash, project, ...['sqlite', 'sessions/2026/12/01', 'archived_sessions'].map(d => join(home, d))]) {
    mkdirSync(dir, { recursive: true });
  }

  // 테스트 전용 Codex 홈 내부 경로 생성
  const file = (name: string) => join(home, name);

  // 테스트 데이터베이스 초기화
  function init(name: string, sql: string) {
    const db = new DatabaseSync(file(name));
    try { db.exec('PRAGMA journal_mode=WAL; ' + sql); }
    finally { db.close(); }
  }
  writeFileSync(join(project, 'work.txt'), 'unrelated work');
  writeFileSync(file(first), JSON.stringify({ type: 'session_meta', payload: { id: one } }));
  writeFileSync(file(second), 'archive');
  writeFileSync(file('config.toml'), 'keep me');
  writeFileSync(file('sessions/other.jsonl'), 'unrelated');
  writeFileSync(file('history.jsonl'), [one, two].map(session_id => JSON.stringify({ session_id, text: one })).join('\r\n'));
  writeFileSync(file('session_index.jsonl'), [one, two, one].map(id => JSON.stringify({ id, thread_name: 'session ' + id })).join('\n') + '\n');
  writeFileSync(file(json), JSON.stringify({
    'pinned-thread-ids': [two, one], 'pinned-project-ids': [one],
    'thread-project-assignments': { [one]: 'work', [two]: 'keep' }, 'other': [one],
  }));
  init(state, `
    CREATE TABLE threads (id TEXT PRIMARY KEY, rollout_path TEXT, archived INTEGER, updated_at INTEGER, is_pinned INTEGER);
    INSERT INTO threads VALUES ('${one}','${first}',0,20,1), ('${two}','${second}',1,10,1);
    CREATE TABLE thread_attachments (thread_id TEXT REFERENCES threads(id) ON DELETE CASCADE);
    INSERT INTO thread_attachments VALUES ('${one}'),('${two}');
    CREATE TABLE thread_spawn_edges (parent_thread_id TEXT, child_thread_id TEXT);
    INSERT INTO thread_spawn_edges VALUES ('${one}','${two}');
    CREATE TABLE projects (id TEXT);
    INSERT INTO projects VALUES ('${one}');
  `);
  init('thread_history_1.sqlite', ['thread_turns', 'thread_items', 'thread_history_projection_state'].map(name =>
    `CREATE TABLE ${name}(thread_id TEXT); INSERT INTO ${name} VALUES ('${one}'),('${two}');`).join(' '));
  init('turn_metadata_1.sqlite', `
    CREATE TABLE turns (id INTEGER PRIMARY KEY, rollout TEXT);
    CREATE TABLE facts (turn INTEGER REFERENCES turns(id) ON DELETE CASCADE);
    INSERT INTO turns VALUES (1, '${one}'),(2, '${two}');
    INSERT INTO facts VALUES (1),(2);
  `);
  init(catalog, `
    CREATE TABLE local_thread_catalog (host_id TEXT, thread_id TEXT, display_title TEXT);
    INSERT INTO local_thread_catalog VALUES ('local','${one}','one'),('local','${two}','two'),
      ('chatgpt','${one}','cloud'), ('local','${stale}','no file');
    CREATE TABLE local_thread_catalog_metadata (id INTEGER, catalog_revision INTEGER);
    INSERT INTO local_thread_catalog_metadata VALUES (1,5);
    CREATE TABLE automations (target_thread_id TEXT);
    INSERT INTO automations VALUES ('${one}');
  `);
  init(globalDb, `
    CREATE TABLE settings(scope TEXT, key TEXT, value TEXT, PRIMARY KEY(scope, key)) WITHOUT ROWID;
    INSERT INTO settings VALUES ('global','pinned-thread-ids','["${one}","${two}"]');
  `);
  return { home, trash, project, file, init };
}

test('selective cleanup verifies app lists, keeps projects, other chats and original backup', async t => {
  const { home, trash, project, file } = fixture(t);
  const sessions = scan(home);
  assert.equal(sessions.length, 3);
  const plan = preview(home, sessions, new Set([one]));
  assert.equal(plan.files.length, 1);
  assert.equal(readdirSync(trash).length, 0);
  const original = readFileSync(file(first));
  const result = await cleanup(home, trash, plan.selected, idle);
  assert.equal(result.mode, 'trash');
  assert.ok(result.folder);
  assert.deepEqual(readFileSync(join(result.folder, first)), original);
  assert.equal(existsSync(file(first)), false);
  assert.equal(readFileSync(file(second), 'utf8'), 'archive');
  assert.deepEqual(scan(home).map(s => s.id).sort(), [two, stale]);
  assert.deepEqual(query(home, state, 'SELECT id FROM threads'), [[two]]);
  assert.deepEqual(query(home, state, 'SELECT * FROM thread_attachments'), [[two]]);
  assert.deepEqual(query(home, state, 'SELECT * FROM thread_spawn_edges'), []);
  assert.deepEqual(query(home, state, 'SELECT * FROM projects'), [[one]]);
  assert.deepEqual(query(home, 'thread_history_1.sqlite', 'SELECT * FROM thread_items'), [[two]]);
  assert.deepEqual(query(home, 'turn_metadata_1.sqlite', 'SELECT * FROM facts'), [[2]]);
  assert.deepEqual(query(home, catalog, 'SELECT display_title FROM local_thread_catalog'), [['two'], ['cloud'], ['no file']]);
  assert.deepEqual(query(home, catalog, 'SELECT catalog_revision FROM local_thread_catalog_metadata'), [[6]]);
  assert.deepEqual(query(home, catalog, 'SELECT * FROM automations'), [[one]]);
  assert.deepEqual(query(home, globalDb, 'SELECT value FROM settings'), [[JSON.stringify([two])]]);
  assert.deepEqual(query(result.folder, state, 'SELECT count(*) FROM threads'), [[2]]);
  assert.deepEqual(query(result.folder, catalog, 'SELECT count(*) FROM local_thread_catalog'), [[4]]);
  assert.deepEqual(JSON.parse(readFileSync(file(json), 'utf8')), {
    'pinned-thread-ids': [two], 'pinned-project-ids': [one], 'thread-project-assignments': { [two]: 'keep' }, other: [one],
  });
  assert.equal(readFileSync(file('history.jsonl'), 'utf8'), JSON.stringify({ session_id: two, text: one }));
  assert.equal(readFileSync(file('session_index.jsonl'), 'utf8'), JSON.stringify({ id: two, thread_name: 'session ' + two }) + '\n');
  assert.equal(readFileSync(join(project, 'work.txt'), 'utf8'), 'unrelated work');
});

test('all includes archived and stale local app entries but preserves other files and remote entries', async t => {
  const { home, trash, file } = fixture(t);
  const result = await cleanup(home, trash, scan(home), idle);
  assert.ok(result.folder);
  assert.equal(result.files, 2);
  assert.equal(result.sessions, 3);
  assert.deepEqual(scan(home), []);
  assert.deepEqual(query(home, catalog, 'SELECT display_title FROM local_thread_catalog'), [['cloud']]);
  assert.equal(readFileSync(file('config.toml'), 'utf8'), 'keep me');
  assert.equal(readFileSync(file('sessions/other.jsonl'), 'utf8'), 'unrelated');
  assert.equal(readFileSync(join(result.folder, second), 'utf8'), 'archive');
  assert.equal(readFileSync(file('session_index.jsonl'), 'utf8'), '');
  assert.equal(readFileSync(file('history.jsonl'), 'utf8'), '');
});

test('permanent mode deletes only the chosen session and its temporary backup', async t => {
  const { home, trash, project, file } = fixture(t);
  const old = join(trash, 'Codex-Session-Cleanup-previous');
  mkdirSync(old);
  writeFileSync(join(old, 'manifest.json'), 'keep');
  const plan = preview(home, scan(home), new Set([one]));
  const result = await cleanup(home, trash, plan.selected, idle, 'permanent');
  assert.equal(result.mode, 'permanent');
  assert.equal(result.folder, undefined);
  assert.equal(result.files, 1);
  assert.equal(result.sessions, 1);
  assert.ok(!readdirSync(home).some(name => name.startsWith('.codex-session-cleanup')));
  assert.deepEqual(readdirSync(trash), ['Codex-Session-Cleanup-previous']);
  assert.equal(readFileSync(join(old, 'manifest.json'), 'utf8'), 'keep');
  assert.equal(existsSync(file(first)), false);
  assert.equal(readFileSync(file(second), 'utf8'), 'archive');
  assert.equal(readFileSync(join(project, 'work.txt'), 'utf8'), 'unrelated work');
  assert.deepEqual(scan(home).map(s => s.id).sort(), [two, stale]);
  assert.deepEqual(query(home, state, 'SELECT id FROM threads'), [[two]]);
  assert.deepEqual(query(home, catalog, 'SELECT display_title FROM local_thread_catalog'), [['two'], ['cloud'], ['no file']]);
});

test('permanent mode also handles all sessions without access to the Trash', async t => {
  const { home, trash, file } = fixture(t);
  const missing = join(trash, 'not-created');
  await assert.rejects(cleanup(home, missing, scan(home), idle), /휴지통/);
  const result = await cleanup(home, missing, scan(home), idle, 'permanent');
  assert.equal(result.sessions, 3);
  assert.equal(result.files, 2);
  assert.equal(result.folder, undefined);
  assert.deepEqual(scan(home), []);
  assert.deepEqual(readdirSync(trash), []);
  assert.ok(!readdirSync(home).some(name => name.startsWith('.codex-session-cleanup')));
  assert.equal(readFileSync(file('session_index.jsonl'), 'utf8'), '');
  assert.equal(readFileSync(file('sessions/other.jsonl'), 'utf8'), 'unrelated');
  assert.deepEqual(query(home, catalog, 'SELECT display_title FROM local_thread_catalog'), [['cloud']]);
});

test('permanent mode restores files when a writer returns before commit', async t => {
  const { home, trash, file } = fixture(t);
  const before = scan(home);
  const original = readFileSync(file(first));
  let calls = 0;
  await assert.rejects(cleanup(home, trash, before, () => {
    if (++calls === 3) {
      assert.equal(existsSync(file(first)), false);
      throw new Error('writer restarted');
    }
  }, 'permanent'), /writer restarted/);
  assert.deepEqual(scan(home), before);
  assert.deepEqual(readFileSync(file(first)), original);
  assert.equal(readFileSync(file(second), 'utf8'), 'archive');
  assert.deepEqual(readdirSync(trash), []);
  assert.ok(!readdirSync(home).some(name => name.startsWith('.codex-session-cleanup')));
});

test('permanent mode retains recovery data when rollback would overwrite a new file', async t => {
  const { home, trash, file } = fixture(t);
  const original = readFileSync(file(first));
  let calls = 0;
  await assert.rejects(cleanup(home, trash, scan(home), () => {
    if (++calls === 3) {
      writeFileSync(file(first), 'new session data');
      throw new Error('writer restarted');
    }
  }, 'permanent'), /백업.*\.codex-session-cleanup-tmp-/);
  const folder = readdirSync(home).find(name => name.startsWith('.codex-session-cleanup-tmp-'));
  assert.ok(folder);
  assert.deepEqual(readFileSync(join(home, folder, first)), original);
  assert.equal(readFileSync(file(first), 'utf8'), 'new session data');
  assert.equal(existsSync(join(home, folder, 'manifest.json')), true);
  assert.equal(existsSync(file('.codex-session-cleanup.lock')), false);
  assert.deepEqual(readdirSync(trash), []);
});

test('permanent mode keeps the recovery folder if an unrecognized file appears', async t => {
  const { home, trash, file } = fixture(t);
  const original = readFileSync(file(first));
  let backup = '';
  let calls = 0;
  await assert.rejects(cleanup(home, trash, scan(home), () => {
    if (++calls === 3) {
      const folder = readdirSync(home).find(name => name.startsWith('.codex-session-cleanup-tmp-'));
      assert.ok(folder);
      backup = join(home, folder);
      writeFileSync(join(backup, 'sessions', 'keep.txt'), 'unrelated');
    }
  }, 'permanent'), /영구 삭제가 완료되지 않았습니다/);
  assert.equal(readFileSync(join(backup, 'sessions', 'keep.txt'), 'utf8'), 'unrelated');
  assert.deepEqual(readFileSync(join(backup, first)), original);
  assert.equal(existsSync(file('.codex-session-cleanup.lock')), false);
  assert.deepEqual(readdirSync(trash), []);
});

test('only user chats can be selected, even when names and storage sources overlap', async t => {
  const { home, trash, file, init } = fixture(t);
  init(state, `
    ALTER TABLE threads ADD COLUMN thread_source TEXT;
    ALTER TABLE threads ADD COLUMN source TEXT;
    UPDATE threads SET thread_source='user' WHERE id='${one}';
    UPDATE threads SET thread_source='subagent' WHERE id='${two}';
    INSERT INTO threads (id,source) VALUES ('${stale}','{"subagent":{"other":"guardian_review"}}');
  `);
  init(catalog, `UPDATE local_thread_catalog SET display_title='Guardian review' WHERE thread_id='${one}'`);
  const sessions = scan(home);
  const ids = sessions.filter(s => !s.internal).map(s => s.id);
  assert.deepEqual(ids, [one]);
  assert.throws(() => preview(home, sessions, new Set([two])), /찾을 수 없습니다/);
  const plan = preview(home, sessions, new Set(ids));
  assert.equal(plan.selected[0].title, 'Guardian review');
  const result = await cleanup(home, trash, plan.selected, idle);
  assert.equal(result.sessions, 1);
  assert.equal(result.files, 1);
  assert.equal(existsSync(file(first)), false);
  assert.equal(readFileSync(file(second), 'utf8'), 'archive');
  assert.deepEqual(query(home, state, 'SELECT id FROM threads ORDER BY id'), [[two], [stale]]);
  assert.deepEqual(query(home, catalog, "SELECT thread_id FROM local_thread_catalog WHERE host_id='local' ORDER BY thread_id"), [[two], [stale]]);
  assert.deepEqual(scan(home).filter(s => !s.internal), []);
});

test('rejects a session reclassified as internal after confirmation', async t => {
  const { home, trash, file, init } = fixture(t);
  const plan = preview(home, scan(home), new Set([one]));
  init(state, `ALTER TABLE threads ADD COLUMN thread_source TEXT;
    UPDATE threads SET thread_source='guardian_review' WHERE id='${one}'`);
  await assert.rejects(cleanup(home, trash, plan.selected, idle), /찾을 수 없습니다/);
  assert.equal(existsSync(file(first)), true);
  assert.deepEqual(readdirSync(trash), []);
});

test('rolls back files, settings and transactions on an interrupted cleanup before commit', async t => {
  const { home, trash, file } = fixture(t);
  const before = scan(home);
  const oldJson = readFileSync(file(json));
  let calls = 0;
  await assert.rejects(cleanup(home, trash, before, () => {
    if (++calls === 3) {
      assert.equal(existsSync(file(first)), false);
      throw new Error('writer restarted');
    }
  }), /writer restarted/);
  assert.deepEqual(scan(home), before);
  assert.deepEqual(readFileSync(file(json)), oldJson);
  assert.deepEqual(query(home, globalDb, 'SELECT value FROM settings'), [[JSON.stringify([one, two])]]);
  assert.deepEqual(query(home, 'turn_metadata_1.sqlite', 'SELECT * FROM facts'), [[1], [2]]);
  assert.equal(existsSync(file('.codex-session-cleanup.lock')), false);
});

test('rejects active writers, stale selection, external paths, unknown schemas and symlinks', async t => {
  const { home, trash, file, project, init } = fixture(t);
  const sessions = scan(home);
  await assert.rejects(cleanup(home, trash, sessions, () => { throw new Error('busy'); }), /busy/);
  appendFileSync(file(first), 'new data');
  await assert.rejects(cleanup(home, trash, sessions, idle), /변경/);
  init(state, `UPDATE threads SET rollout_path='../project/work.txt' WHERE id='${one}'`);
  assert.throws(() => preview(home, scan(home), new Set([one])), /경로/);
  symlinkSync(join(project, 'work.txt'), file('sessions/rollout-2026-01-01T00-00-00-' + stale + '.jsonl'));
  assert.throws(() => scan(home), /링크/);
  writeFileSync(file('state_6.sqlite'), '');
  assert.throws(() => scan(home), /버전/);
  assert.equal(readFileSync(join(project, 'work.txt'), 'utf8'), 'unrelated work');
  assert.deepEqual(readdirSync(trash), []);
});

test('fails closed on malformed metadata or unrecognized cascading data', async t => {
  const { home, trash, file, init } = fixture(t);
  const sessions = scan(home);
  writeFileSync(file('history.jsonl'), '{bad');
  await assert.rejects(cleanup(home, trash, sessions, idle), /형식 오류/);
  writeFileSync(file('history.jsonl'), '');
  init(state, 'CREATE TABLE other(thread_id TEXT REFERENCES threads(id) ON DELETE CASCADE);');
  await assert.rejects(cleanup(home, trash, sessions, idle), /DB 참조/);
  assert.deepEqual(readdirSync(trash), []);
  assert.deepEqual(scan(home), sessions);
});

test('rollback leaves newer writes by a restarted app intact', async t => {
  const { home, trash, file } = fixture(t);
  const before = scan(home);
  let calls = 0;
  await assert.rejects(cleanup(home, trash, before, () => {
    if (++calls === 3) {
      writeFileSync(file(json), '{"other":"new"}');
      throw new Error('writer restarted');
    }
  }), /새로 변경된 파일/);
  assert.equal(readFileSync(file(json), 'utf8'), '{"other":"new"}');
  assert.deepEqual(scan(home), before);
});

test('a recent rollout cannot be aged out by an old database or index timestamp', t => {
  const { home, file } = fixture(t);
  writeFileSync(file('session_index.jsonl'), JSON.stringify({ id: one, updated_at: '2020-01-01T00:00:00Z' }));
  const s = scan(home).find(s => s.id === one)!;
  assert.ok(s.updatedAt > Date.now() - 60000);
});

test('committed WAL data is included in backups before a selective cleanup', async t => {
  const { home, trash, file } = fixture(t);
  const writer = new DatabaseSync(file(state));
  try {
    writer.exec('PRAGMA wal_autocheckpoint=0; UPDATE threads SET is_pinned=0');
    assert.ok(existsSync(file(state + '-wal')));
    const plan = preview(home, scan(home), new Set([one]));
    const { folder } = await cleanup(home, trash, plan.selected, idle);
    assert.ok(folder);
    assert.deepEqual(query(folder, state, 'SELECT is_pinned FROM threads'), [[0], [0]]);
    assert.deepEqual(query(home, state, 'SELECT id FROM threads'), [[two]]);
  } finally { writer.close(); }
});

test('a catalog without a host column cannot identify local sessions', t => {
  const { home, trash, init } = fixture(t);
  init(catalog, 'ALTER TABLE local_thread_catalog RENAME COLUMN host_id TO unknown_host');
  assert.throws(() => scan(home), /로컬 대화/);
  assert.deepEqual(readdirSync(trash), []);
});

test('the app database may have automations without a thread catalog', async t => {
  const { home, trash, init } = fixture(t);
  init(catalog, 'DROP TABLE local_thread_catalog');
  const selection = preview(home, scan(home), new Set([one]));
  assert.equal(selection.dbs.has(catalog), false);
  await cleanup(home, trash, selection.selected, idle);
  assert.deepEqual(scan(home).map(session => session.id), [two]);
  assert.deepEqual(query(home, catalog, 'SELECT * FROM automations'), [[one]]);
});
