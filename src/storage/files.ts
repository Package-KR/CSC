import { homedir } from 'node:os';
import { TextDecoder } from 'node:util';
import { randomUUID } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import {
  chmodSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync,
  unlinkSync, writeFileSync,
} from 'node:fs';

import { storageText } from '../i18n/storage.ts';
import { pruneSettingsJson } from './settings.ts';

import type { Stats } from 'node:fs';

export const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

// Codex 홈 경로와 데이터베이스 위치 검증
export function codexHome(): string {
  const home = resolve(process.env.CODEX_HOME || join(homedir(), '.codex'));
  if (!safeStat(home, true)) throw new Error(storageText('homeMissing') + ' — ' + home);
  const root = realpathSync(home);
  if (process.env.CODEX_SQLITE_HOME && realpathSync(process.env.CODEX_SQLITE_HOME) !== root) {
    throw new Error(storageText('customHome'));
  }
  const config = join(root, 'config.toml');
  if (lstatSync(config, { throwIfNoEntry: false }) && /^\s*sqlite_home\s*=/m.test(readFileSync(config, 'utf8'))) {
    throw new Error(storageText('configHome'));
  }
  return root;
}

// 링크와 예상하지 못한 파일 유형 차단
export function safeStat(path: string, directory = false): Stats | undefined {
  const st = lstatSync(path, { throwIfNoEntry: false });
  if (st && (directory ? !st.isDirectory() : !st.isFile() || st.nlink !== 1)) {
    throw new Error(storageText('fileType') + ' — ' + path);
  }
  return st;
}

// UTF-8 손상 여부를 확인하며 파일 읽기
export function readText(path: string): string {
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(readFileSync(path));
}

// 원본 줄바꿈을 보존하며 JSONL 항목 선별
export function filterLines(
  text: string, name: string, drop: (row: Record<string, unknown>) => boolean,
): string {
  let line = 0;
  return text.replace(/[^\n]+(?:\n|$)|\n/g, (raw) => {
    line++;
    if (!raw.trim()) return raw;
    let row;
    try { row = JSON.parse(raw); } catch { row = null; }
    if (!row || typeof row !== 'object' || Array.isArray(row)) {
      throw new Error(storageText('badLine').replace('{line}', String(line)).replace('{name}', () => name));
    }
    return drop(row) ? '' : raw;
  });
}

export interface Rollout {
  file: string;
  size: number;
  ino: number;
  mtimeMs: number;
}

// 일반 세션과 보관 세션의 기록 파일 탐색
export function walkRollouts(
  home: string, onFile: (id: string, item: Rollout, archived: boolean) => void,
): void {
  // 세션 폴더 내부의 파일 이름과 유형 검사
  function walk(folder: string, archived: boolean) {
    const dir = join(home, folder);
    if (!safeStat(dir, true)) return;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const file = join(folder, entry.name);
      if (entry.isSymbolicLink()) throw new Error(storageText('sessionLink') + ' — ' + file);
      if (entry.isDirectory()) {
        walk(file, archived);
        continue;
      }
      if (!/^rollout-.*\.jsonl(?:\.zst)?$/.test(entry.name)) continue;
      const id = entry.name.replace(/\.jsonl(?:\.zst)?$/, '').slice(-36);
      if (!uuid.test(id) || !entry.name.includes('-' + id + '.jsonl')) {
        throw new Error(storageText('unknownName') + ' — ' + file);
      }
      const { size, ino, mtimeMs } = safeStat(join(home, file))!;
      onFile(id, { file, size, ino, mtimeMs }, archived);
    }
  }
  walk('sessions', false);
  walk('archived_sessions', true);
}

interface TextChange {
  file: string;
  before: string;
  after: string;
}

// 선택한 세션에 영향받는 색인과 설정의 변경 전후 내용 수집
export function textChanges(home: string, ids: ReadonlySet<string>): TextChange[] {
  const changes = [];
  for (const file of ['session_index.jsonl', 'history.jsonl', '.codex-global-state.json', '.codex-global-state.json.bak']) {
    const path = join(home, file);
    if (!safeStat(path)) continue;
    const before = readText(path);
    const key = file === 'history.jsonl' ? 'session_id' : 'id';
    const after = file.endsWith('.jsonl')
      ? filterLines(before, file, row => typeof row[key] === 'string' && ids.has(row[key]))
      : pruneSettingsJson(before, ids);
    if (before !== after) changes.push({ file, before, after });
  }
  return changes;
}

// 기존 권한을 유지하는 원자적 파일 교체
function replace(path: string, bytes: string | Buffer) {
  const temp = path + '.cleanup-' + randomUUID();
  const mode = safeStat(path)!.mode & 0o777;
  writeFileSync(temp, bytes, { flag: 'wx', mode, flush: true });
  try {
    chmodSync(temp, mode);
    renameSync(temp, path);
  } catch (error) {
    unlinkSync(temp);
    throw error;
  }
}

// 원래 상대 경로에 맞춘 백업 위치 준비
export function backupPath(folder: string, file: string) {
  const target = join(folder, file);
  mkdirSync(dirname(target), { recursive: true, mode: 0o700 });
  return target;
}

// 색인과 설정 교체 후 복구 함수 반환
export function updateText(home: string, folder: string, { file, before, after }: TextChange) {
  const path = join(home, file);
  if (!safeStat(path) || readText(path) !== before) throw new Error(storageText('fileChanged') + ' — ' + file);
  replace(path, after);
  return () => {
    if (!safeStat(path) || readText(path) !== after) {
      throw new Error(storageText('filePreserved') + ' — ' + file);
    }
    replace(path, readFileSync(join(folder, file)));
  };
}

// 세션 파일을 작업 폴더로 옮기고 복구 함수 반환
export function moveRollout(home: string, folder: string, { file, ino, size, mtimeMs }: Rollout) {
  const path = join(home, file);
  const current = safeStat(path);
  if (!current || current.ino !== ino || current.size !== size || current.mtimeMs !== mtimeMs) {
    throw new Error(storageText('sessionChanged') + ' — ' + file);
  }
  const dest = backupPath(folder, file);
  renameSync(path, dest);
  return () => {
    if (safeStat(path)) throw new Error(storageText('restoreConflict') + ' — ' + file);
    renameSync(dest, path);
  };
}
