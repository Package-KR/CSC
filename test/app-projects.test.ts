import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { strict as assert } from 'node:assert';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';

import { scan } from '../src/sessions/inventory.js';
import { projectTabs } from '../src/ui/projects.js';

import type { TestContext } from 'node:test';

const atlasId = randomUUID();
const assignment = { projectKind: 'local', projectId: atlasId };
const projects = { [atlasId]: { id: atlasId, name: 'Atlas', rootPaths: [] } };

// 임시 Codex 홈에 대화별 작업 폴더와 보관 상태 기록
function fixture(t: TestContext, threads: [string, string, number?][]) {
  const home = mkdtempSync(join(tmpdir(), 'csc-projects-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const db = new DatabaseSync(join(home, 'state_5.sqlite'));
  try {
    db.exec('CREATE TABLE threads(id TEXT PRIMARY KEY, cwd TEXT, archived INTEGER, updated_at INTEGER, rollout_path TEXT)');
    const insert = db.prepare('INSERT INTO threads VALUES (?, ?, ?, ?, NULL)');
    threads.forEach(([id, cwd, archived = 0], i) => insert.run(id, cwd, archived, i + 1));
  } finally { db.close(); }
  return home;
}

// 앱의 프로젝트 정보와 대화 연결을 전역 설정으로 저장
function settings(home: string, entries: Record<string, unknown>) {
  const db = new DatabaseSync(join(home, '.codex-global-state.sqlite'));
  try {
    db.exec('CREATE TABLE settings(scope TEXT, key TEXT, value TEXT, PRIMARY KEY(scope, key))');
    const insert = db.prepare("INSERT INTO settings VALUES ('global', ?, ?)");
    for (const [key, value] of Object.entries(entries)) insert.run(key, JSON.stringify(value));
  } finally { db.close(); }
}

test('a local project without root paths groups assigned chats across folders and tabs', t => {
  const main = randomUUID(), newer = randomUUID(), saved = randomUUID(), loose = randomUUID();
  const home = fixture(t, [[main, '/work/d'], [newer, '/work/other'], [saved, '/old/z', 1], [loose, '/work/d']]);
  settings(home, {
    'local-projects': projects,
    'thread-project-assignments': { [main]: assignment, [newer]: assignment, [saved]: assignment },
    'thread-project-membership-host-ids': { [main]: 'local', [newer]: 'local', [saved]: 'local' },
  });
  const sessions = scan(home);
  const [active, archived] = projectTabs(sessions);
  assert.deepEqual(active.map(p => p.name), ['Atlas', 'd']);
  assert.deepEqual(active[0].sessions.map(s => s.id), [newer, main]);
  assert.deepEqual(active[1].sessions.map(s => s.id), [loose]);
  assert.deepEqual(archived.map(p => p.name), ['Atlas']);
  assert.equal(archived[0].sessions[0].id, saved);
  assert.equal(sessions.find(s => s.id === main)?.cwd, '/work/d');
});

test('missing, unnamed and remote project assignments keep the local folder names', t => {
  const missing = randomUUID(), unnamed = randomUUID(), remote = randomUUID(), blank = randomUUID();
  const home = fixture(t, [[missing, '/work/a'], [unnamed, '/work/b'], [remote, '/work/c']]);
  settings(home, {
    'local-projects': { ...projects, [blank]: { id: blank, name: '  ', rootPaths: [] } },
    'thread-project-assignments': {
      [missing]: { ...assignment, projectId: randomUUID() },
      [unnamed]: { ...assignment, projectId: blank },
      [remote]: assignment,
    },
    'thread-project-membership-host-ids': { [missing]: 'local', [unnamed]: 'local', [remote]: 'remote' },
  });
  assert.deepEqual(projectTabs(scan(home))[0].map(p => p.name), ['a', 'b', 'c']);
});

test('legacy JSON settings can supply a registered project name on their own', t => {
  const id = randomUUID();
  const home = fixture(t, [[id, '/work/d']]);
  writeFileSync(join(home, '.codex-global-state.json'), JSON.stringify({
    'local-projects': projects,
    'thread-project-assignments': { [id]: assignment },
    'thread-project-membership-host-ids': { [id]: 'local' },
  }));
  assert.equal(projectTabs(scan(home))[0][0].name, 'Atlas');
});

test('projectless threads and non-local project links cannot inherit the registered name', t => {
  const a = randomUUID(), b = randomUUID(), c = randomUUID(), d = randomUUID();
  const home = fixture(t, [[a, '/a'], [b, '/b'], [c, '/c'], [d, '/d']]);
  settings(home, {
    'local-projects': projects,
    'thread-project-assignments': {
      [a]: assignment, [b]: assignment, [c]: assignment, [d]: { ...assignment, projectKind: 'remote' },
    },
    'projectless-thread-ids': [a, 'local:' + b, { hostId: 'local', threadId: c }],
  });
  assert.deepEqual(projectTabs(scan(home))[0].map(p => p.name), ['a', 'b', 'c', 'd']);
});

test('current project IDs keep equally named projects distinct and override stale JSON', t => {
  const first = randomUUID(), second = randomUUID(), loose = randomUUID(), other = randomUUID();
  const home = fixture(t, [[first, '/work/d'], [second, '/work/d'], [loose, '/work/d']]);
  writeFileSync(join(home, '.codex-global-state.json'), JSON.stringify({
    'local-projects': { [atlasId]: { id: atlasId, name: 'Old' } },
    'thread-project-assignments': { [first]: assignment, [loose]: assignment },
  }));
  settings(home, {
    'local-projects': { ...projects, [other]: { id: other, name: 'Atlas' } },
    'thread-project-assignments': { [first]: assignment, [second]: { ...assignment, projectId: other } },
  });
  const [groups] = projectTabs(scan(home));
  assert.deepEqual(groups.map(group => group.name), ['Atlas', 'Atlas', 'd']);
  assert.ok(groups.every(group => group.sessions.length === 1));
  assert.equal(groups[2].sessions[0].id, loose);
});

test('an archive can use a unique live project on the exact same path, including in a selection', t => {
  const main = randomUUID(), other = randomUUID(), loose = randomUUID();
  const archived = Array.from({ length: 9 }, () => randomUUID());
  const dir = '/projects/example/work';
  const home = fixture(t, [
    [main, dir], [loose, dir], [other, '/other/work', 1],
    ...archived.map((id): [string, string, number] => [id, dir, 1]),
  ]);
  settings(home, { 'local-projects': projects, 'thread-project-assignments': { [main]: assignment } });
  const sessions = scan(home);
  const [active, saved] = projectTabs(sessions);
  assert.deepEqual(active.map(p => p.name), ['Atlas', 'example/work']);
  assert.deepEqual(saved.map(p => [p.name, p.sessions.length]), [['Atlas', 9], ['other/work', 1]]);
  assert.deepEqual(saved[0].sessions.map(s => s.id), archived.slice().reverse());
  const selected = sessions.filter(s => s.id === archived[0]);
  assert.equal(selected[0].cwd, dir);
  assert.equal(projectTabs(selected)[1][0].name, 'Atlas');
});

test('ambiguous paths and explicit non-membership keep archived chats out of inferred projects', t => {
  const [a, b, c, shared, loose, remote, stale, direct] = Array.from({ length: 8 }, () => randomUUID());
  const other = randomUUID();
  const home = fixture(t, [
    [a, '/shared'], [b, '/shared'], [c, '/work/d'], [shared, '/shared', 1],
    [loose, '/work/d', 1], [remote, '/work/d', 1], [stale, '/work/d', 1], [direct, '/work/d', 1],
  ]);
  const second = { ...assignment, projectId: other };
  settings(home, {
    'local-projects': { ...projects, [other]: { id: other, name: 'Other' } },
    'thread-project-assignments': {
      [a]: assignment, [b]: second, [c]: assignment, [stale]: { ...assignment, projectId: 'missing' }, [direct]: second,
    },
    'thread-project-membership-host-ids': { [remote]: 'remote' },
    'projectless-thread-ids': [loose],
  });
  const saved = projectTabs(scan(home))[1];
  assert.deepEqual(saved.find(p => p.name === 'Other')?.sessions.map(s => s.id), [direct]);
  assert.deepEqual(saved.find(p => p.name === 'shared')?.sessions.map(s => s.id), [shared]);
  assert.deepEqual(saved.find(p => p.name === 'd')?.sessions.map(s => s.id), [stale, remote, loose]);
});

test('conflicting registered roots and archived assignments prevent a folder match', t => {
  const [a, b, assigned, first, second, other] = Array.from({ length: 6 }, () => randomUUID());
  const home = fixture(t, [
    [a, '/shared/a'], [b, '/shared/b'], [assigned, '/shared/b', 1],
    [first, '/shared/a', 1], [second, '/shared/b', 1],
  ]);
  settings(home, {
    'local-projects': { ...projects, [other]: { id: other, name: 'Other', rootPaths: ['/shared/a/'] } },
    'thread-project-assignments': {
      [a]: assignment, [b]: assignment, [assigned]: { ...assignment, projectId: other },
    },
  });
  const saved = projectTabs(scan(home))[1];
  assert.deepEqual(saved.map(p => p.name), ['a', 'b', 'Other']);
});
