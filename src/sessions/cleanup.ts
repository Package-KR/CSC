import { join } from 'node:path';
import { constants, copyFileSync, mkdtempSync, unlinkSync, writeFileSync } from 'node:fs';

import { storageText } from '../i18n/storage.ts';
import { scan, selectedSessions } from './inventory.ts';
import { connect, dbChanges, lockAndBackup, pruneDb } from '../storage/database.ts';
import { backupPath, moveRollout, safeStat, textChanges, updateText } from '../storage/files.ts';

import type { Session } from './inventory.ts';
import type { DatabaseSync } from 'node:sqlite';
import type { Store } from '../storage/database.ts';

export type CleanupPlan = ReturnType<typeof preview>;

// 저장소를 수정하지 않고 정리 대상 계산
export function preview(home: string, sessions: Session[], ids: ReadonlySet<string>) {
  const selected = selectedSessions(sessions, ids);
  return {
    selected,
    files: selected.flatMap(s => s.files),
    dbs: dbChanges(home, ids),
    texts: textChanges(home, ids).map(change => change.file),
  };
}

// 사용자 확인 이후 세션 변경 감지
function validateSelection(home: string, ids: Set<string>, selected: Session[]) {
  const fresh = selectedSessions(scan(home), ids);
  const original = new Map(selected.map(s => [s.id, s]));
  for (const s of fresh) {
    const old = original.get(s.id)!;
    if (s.updatedAt !== old.updatedAt || s.storedPath !== old.storedPath ||
        JSON.stringify(s.files) !== JSON.stringify(old.files)) {
      throw new Error(storageText('selectionChanged') + ' — ' + s.id);
    }
  }
  return fresh.flatMap(s => s.files);
}

// 잠금과 백업, 정리, 검증 및 실패 시 복구
export async function cleanup(
  home: string, trash: string, selected: Session[], assertIdle: () => void,
  onBackup: (path: string) => void = () => {},
) {
  assertIdle();
  const trashStat = safeStat(trash, true);
  if (!trashStat) throw new Error(storageText('trashMissing'));
  const ids = new Set(selected.map(s => s.id));
  const lock = join(home, '.codex-session-cleanup.lock');
  writeFileSync(lock, String(process.pid), { flag: 'wx', mode: 0o600 });
  const dbs = new Map<Store, DatabaseSync>();
  const undo: (() => void)[] = [];
  let committed = 0;
  let folder = '';
  try {
    const files = validateSelection(home, ids, selected);
    if (files.some(f => safeStat(join(home, f.file))!.dev !== trashStat.dev)) {
      throw new Error(storageText('trashVolume'));
    }
    const changes = dbChanges(home, ids);
    const texts = textChanges(home, ids);
    folder = mkdtempSync(join(trash, 'Codex-Session-Cleanup-' + new Date().toISOString().replaceAll(':', '-') + '-'));
    onBackup(folder);
    writeFileSync(join(folder, 'manifest.json'), JSON.stringify({
      home, ids: [...ids], rollouts: files.map(f => f.file), databases: [...changes.keys()],
      metadata: texts.map(t => t.file),
    }, null, 2), { mode: 0o600 });

    for (const [store, count] of changes) {
      const db = connect(home, store, true);
      dbs.set(store, db);
      await lockAndBackup(home, folder, store, db, ids, count);
    }
    for (const { file } of texts) {
      copyFileSync(join(home, file), backupPath(folder, file), constants.COPYFILE_EXCL);
    }
    assertIdle();
    for (const [store, db] of dbs) {
      pruneDb(db, store, ids, true);
      if (pruneDb(db, store, ids, false)) throw new Error(storageText('dbCheck') + ' — ' + store);
    }
    for (const change of texts) undo.push(updateText(home, folder, change));
    for (const file of files) undo.push(moveRollout(home, folder, file));
    assertIdle();
    for (const db of dbs.values()) {
      db.exec('COMMIT');
      committed++;
    }
    if (scan(home).some(s => ids.has(s.id)) || dbChanges(home, ids).size || textChanges(home, ids).length ||
        files.some(f => safeStat(join(folder, f.file))?.size !== f.size)) {
      throw new Error(storageText('cleanupCheck'));
    }
    return { folder, files: files.length, sessions: ids.size, dbs: changes.size, texts: texts.length };
  } catch (error) {
    const problems: unknown[] = [error];
    if (!committed) {
      for (const restore of undo.reverse()) {
        try { restore(); } catch (cause) { problems.push(cause); }
      }
    }
    if (committed || problems.length > 1) {
      throw new Error(storageText('partialCleanup') + ' — ' + folder +
        '\n' + problems.map(String).join('\n'));
    }
    throw error;
  } finally {
    for (const db of dbs.values()) db.close();
    unlinkSync(lock);
  }
}
