import { join } from 'node:path';
import { chmodSync, readdirSync } from 'node:fs';
import { backup, DatabaseSync } from 'node:sqlite';

import { pruneSettingsDb } from './settings.ts';
import { storageText } from '../i18n/storage.ts';
import { backupPath, safeStat } from './files.ts';

export const state = 'state_5.sqlite';
export const catalog = 'sqlite/codex.db';
export const settings = '.codex-global-state.sqlite';
const plans = {
  [state]: {
    thread_dynamic_tools: 'thread_id', thread_attachments: 'thread_id',
    guardian_review_feedback: 'thread_id', thread_read_receipts: 'thread_id',
    thread_spawn_edges: 'parent_thread_id|child_thread_id', session_model_ids: 'session_id',
    threads: 'id',
  },
  'thread_history_1.sqlite': {
    thread_items: 'thread_id', thread_turns: 'thread_id', thread_realtime_items: 'thread_id',
    thread_history_projection_state: 'thread_id',
  },
  'turn_metadata_1.sqlite': { turns: 'rollout' },
  'goals_1.sqlite': { thread_goal_continuation_deferrals: 'thread_id', thread_goals: 'thread_id' },
  'queue_1.sqlite': { queued_items: 'thread_id', queued_thread_revisions: 'thread_id' },
  [catalog]: {
    local_thread_catalog: 'thread_id', local_thread_catalog_scan_entries: 'thread_id',
    thread_timeline_ledger: 'thread_id', active_chat_turns: 'thread_id',
  },
  [settings]: {},
};
export type Store = keyof typeof plans;

// 지원하는 로컬 저장소와 SQLite 보조 파일 확인
export function stores(home: string): Store[] {
  for (const name of readdirSync(home)) {
    if (/^(state|thread_history|turn_metadata|goals|queue)_\d+\.sqlite$/.test(name) && !(name in plans)) {
      throw new Error(storageText('dbVersion') + ' — ' + name);
    }
  }
  safeStat(join(home, 'sqlite'), true);
  return (Object.keys(plans) as Store[]).filter((store) => {
    const path = join(home, store);
    for (const suffix of ['-wal', '-shm', '-journal']) safeStat(path + suffix);
    return !!safeStat(path);
  });
}

// 제한된 SQLite 연결 초기화
export function connect(home: string, store: Store, writable = false): DatabaseSync {
  const file = join(home, store);
  if (!safeStat(file)) throw new Error(storageText('dbMissing') + ' — ' + store);
  const db = new DatabaseSync(file, { readOnly: !writable, enableForeignKeyConstraints: true });
  db.exec('PRAGMA busy_timeout=1000; PRAGMA trusted_schema=OFF; PRAGMA temp_store=MEMORY');
  return db;
}

// 테이블의 열 이름 조회
function columns(db: DatabaseSync, table: string): string[] {
  return db.prepare('SELECT name FROM pragma_table_info(?)').all(table).map(r => String(r.name));
}

// 세션 DB와 앱 목록에서 지원하는 열과 로컬 행만 조회
export function readThreads(
  home: string, store: typeof state | typeof catalog, visit: (row: Record<string, unknown>) => void,
) {
  const db = connect(home, store);
  try {
    const app = store === catalog;
    const table = app ? 'local_thread_catalog' : 'threads';
    const cols = columns(db, table);
    if (app && !cols.length) return;
    if (app && (!cols.includes('host_id') || !cols.includes('thread_id'))) {
      throw new Error(storageText('catalogLocal'));
    }
    if (!app && (!cols.includes('id') || !cols.includes('rollout_path'))) {
      throw new Error(storageText('threadsSchema'));
    }

    const fields = app
      ? ['thread_id', 'display_title', 'source_updated_at', 'cwd']
      : ['id', 'rollout_path', 'title', 'name', 'cwd', 'archived', 'updated_at', 'updated_at_ms',
        'thread_source', 'source', 'agent_nickname'];
    const where = app ? " WHERE host_id='local'" : '';
    const projection = fields.filter(column => cols.includes(column)).join(',');
    const rows = db.prepare('SELECT ' + projection + ' FROM ' + table + where);
    for (const row of rows.iterate()) visit(row);
  } finally {
    db.close();
  }
}

// 현재 데이터베이스의 테이블 목록 조회
function knownTables(db: DatabaseSync): Set<string> {
  return new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(r => String(r.name)));
}

// 선택한 세션 ID를 연결별 임시 테이블에 저장
function selectIds(db: DatabaseSync, ids: ReadonlySet<string>) {
  db.exec('CREATE TEMP TABLE cleanup_ids(id TEXT PRIMARY KEY) WITHOUT ROWID');
  const insert = db.prepare('INSERT INTO temp.cleanup_ids VALUES (?)');
  for (const id of ids) insert.run(id);
}

// 알 수 없는 트리거와 연쇄 변경 차단
function checkRelations(db: DatabaseSync, targets: string[]) {
  for (const { name, sql, tbl_name } of db.prepare("SELECT name,sql,tbl_name FROM sqlite_master WHERE type='trigger'").all()) {
    if (!targets.includes(String(tbl_name))) continue;
    if (tbl_name === 'queued_items' && /^queued_items_revision_after_(insert|update|delete)$/.test(String(name))) continue;
    if (name === 'thread_realtime_items_projection_cleanup' && tbl_name === 'thread_history_projection_state') continue;
    if (tbl_name === 'threads' && /\bAFTER\s+(?:UPDATE|INSERT)\b/i.test(String(sql))) continue;
    throw new Error(storageText('dbTrigger') + ' — ' + name);
  }
  for (const row of db.prepare(
    'SELECT s.name AS child, f."table" AS parent, f."from" AS col, f.on_delete AS action ' +
    'FROM sqlite_master s JOIN pragma_foreign_key_list(s.name) f WHERE s.type = \'table\'',
  ).all()) {
    if (!targets.includes(String(row.parent)) || !['CASCADE', 'SET NULL', 'SET DEFAULT'].includes(String(row.action))) continue;
    if (row.parent === 'turns' && row.child === 'facts' && row.col === 'turn' && row.action === 'CASCADE') continue;
    if (targets.includes(String(row.child)) && row.col === 'thread_id' && row.action === 'CASCADE') continue;
    throw new Error(storageText('dbReference') + ' — ' + row.child);
  }
}

// 선택한 로컬 행의 변경 건수 조회 또는 삭제
export function pruneDb(db: DatabaseSync, store: Store, ids: ReadonlySet<string>, apply: boolean): number {
  const tables = knownTables(db);
  const targets = Object.keys(plans[store]).filter(t => tables.has(t));
  if (store === settings) {
    checkRelations(db, ['settings']);
    return pruneSettingsDb(db, ids, apply);
  }
  if ((store === state && !tables.has('threads')) || (!targets.length && store !== catalog)) {
    throw new Error(storageText('dbSchema') + ' — ' + store);
  }
  if (store === catalog && !tables.has('local_thread_catalog') && !tables.has('automations')) {
    throw new Error(storageText('catalogSchema') + ' — ' + store);
  }
  checkRelations(db, targets.concat(store === catalog ? ['local_thread_catalog_metadata'] : []));
  let count = 0;
  for (const [table, fields] of Object.entries(plans[store])) {
    if (!tables.has(table)) continue;
    const cols = columns(db, table);
    const keys = fields.split('|');
    if (keys.some((key: string) => !cols.includes(key))) throw new Error(storageText('dbColumns') + ' — ' + table);
    let where = keys.map((key: string) => key + ' IN (SELECT id FROM temp.cleanup_ids)').join(' OR ');
    if (store === catalog) {
      if (cols.includes('host_id')) where += " AND host_id = 'local'";
      else if (table !== 'active_chat_turns') throw new Error(storageText('localOrRemote') + ' — ' + table);
    }
    const changed = apply
      ? Number(db.prepare('DELETE FROM main.' + table + ' WHERE ' + where).run().changes)
      : Number(db.prepare('SELECT count(*) AS n FROM main.' + table + ' WHERE ' + where).get()!.n);
    if (apply && changed && table === 'local_thread_catalog' && tables.has('local_thread_catalog_metadata')) {
      db.exec('UPDATE local_thread_catalog_metadata SET catalog_revision = catalog_revision + 1 WHERE id = 1');
    }
    count += changed;
  }
  return count;
}

// 데이터베이스별 변경 대상 행 수 집계
export function dbChanges(home: string, ids: ReadonlySet<string>) {
  const result = new Map<Store, number>();
  for (const store of stores(home)) {
    const db = connect(home, store);
    try {
      selectIds(db, ids);
      const count = pruneDb(db, store, ids, false);
      if (count) result.set(store, count);
    } finally { db.close(); }
  }
  return result;
}

// 쓰기 잠금 후 WAL 변경분을 포함한 스냅샷 저장
export async function lockAndBackup(
  home: string, folder: string, store: Store, db: DatabaseSync, ids: ReadonlySet<string>, count: number,
) {
  db.exec('BEGIN IMMEDIATE');
  selectIds(db, ids);
  if (pruneDb(db, store, ids, false) !== count) throw new Error(storageText('dbChanged') + ' — ' + store);
  const source = connect(home, store);
  try {
    const dest = backupPath(folder, store);
    await backup(source, dest);
    chmodSync(dest, 0o600);
  } finally { source.close(); }
}
