import { dirname, join } from 'node:path';
import { constants, copyFileSync, mkdtempSync, readdirSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';

import { storageText } from '../i18n/storage.ts';
import { scan, selectedSessions } from './inventory.ts';
import { connect, dbChanges, lockAndBackup, pruneDb } from '../storage/database.ts';
import { backupPath, moveRollout, safeStat, textChanges, updateText } from '../storage/files.ts';

import type { Session } from './inventory.ts';
import type { DatabaseSync } from 'node:sqlite';
import type { Store } from '../storage/database.ts';

export type CleanupPlan = ReturnType<typeof preview>;
export type DeletionMode = 'trash' | 'permanent';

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

// 이번 작업의 파일과 상위 폴더만 삭제 대상으로 등록
function prepareDiscard(folder: string, files: string[]) {
  const original = safeStat(folder, true)!;
  const allowed = new Set(files.map(file => join(folder, file)));
  const parents = new Set<string>();
  for (const file of allowed) {
    for (let dir = dirname(file); dir.startsWith(folder + '/'); dir = dirname(dir)) parents.add(dir);
  }

  // 예상하지 못한 항목이 있으면 복구 자료를 그대로 보존
  return () => {
    try {
      const current = safeStat(folder, true);
      if (current?.ino !== original.ino || current.dev !== original.dev) throw new Error(storageText('fileChanged'));
      const dirs = [folder];
      const targets: string[] = [];
      for (const dir of dirs) {
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
          const path = join(dir, entry.name);
          if (entry.isDirectory() && parents.has(path)) dirs.push(path);
          else if (entry.isFile() && allowed.has(path)) targets.push(path);
          else throw new Error(storageText('fileChanged') + ' — ' + path);
        }
      }
      for (const path of targets) unlinkSync(path);
      for (const dir of dirs.reverse()) rmdirSync(dir);
    } catch (error) {
      throw new Error(storageText('temporaryCleanup') + ' — ' + folder + '\n' + String(error));
    }
  };
}

// 잠금과 백업, 정리, 검증 및 실패 시 복구
export async function cleanup(
  home: string, trash: string, selected: Session[], assertIdle: () => void,
  mode: DeletionMode = 'trash',
) {
  assertIdle();
  const permanent = mode === 'permanent';
  const parent = permanent ? home : trash;
  const destination = safeStat(parent, true);
  if (!destination) throw new Error(storageText(permanent ? 'homeMissing' : 'trashMissing'));
  const ids = new Set(selected.map(s => s.id));
  const lock = join(home, '.codex-session-cleanup.lock');
  writeFileSync(lock, String(process.pid), { flag: 'wx', mode: 0o600 });
  const dbs = new Map<Store, DatabaseSync>();
  const undo: (() => void)[] = [];
  let committed = 0;
  let folder = '';
  let discardTemporary: (() => void) | undefined;
  let canDiscard = false;
  try {
    const files = validateSelection(home, ids, selected);
    if (files.some(f => safeStat(join(home, f.file))!.dev !== destination.dev)) {
      throw new Error(storageText('differentVolume'));
    }
    const changes = dbChanges(home, ids);
    const texts = textChanges(home, ids);
    const prefix = permanent ? '.codex-session-cleanup-tmp-' :
      'Codex-Session-Cleanup-' + new Date().toISOString().replaceAll(':', '-') + '-';
    folder = mkdtempSync(join(parent, prefix));
    const manifest = {
      home, ids: [...ids], rollouts: files.map(f => f.file), databases: [...changes.keys()],
      metadata: texts.map(t => t.file),
    };
    if (permanent) {
      discardTemporary = prepareDiscard(folder, [
        'manifest.json', ...manifest.rollouts, ...manifest.databases, ...manifest.metadata,
      ]);
    }
    writeFileSync(join(folder, 'manifest.json'), JSON.stringify(manifest, null, 2), { flag: 'wx', mode: 0o600 });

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
        files.some(f => {
          const moved = safeStat(join(folder, f.file));
          return !moved || moved.ino !== f.ino || moved.size !== f.size || moved.mtimeMs !== f.mtimeMs;
        })) {
      throw new Error(storageText('cleanupCheck'));
    }
    canDiscard = true;
    return { mode, folder: permanent ? undefined : folder, files: files.length, sessions: ids.size, dbs: changes.size, texts: texts.length };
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
    canDiscard = true;
    throw error;
  } finally {
    try {
      for (const db of dbs.values()) db.close();
      if (canDiscard) discardTemporary?.();
    } finally {
      unlinkSync(lock);
    }
  }
}
