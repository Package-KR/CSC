import { isAbsolute, join, resolve, relative } from 'node:path';

import { storageText } from '../i18n/storage.ts';
import { catalog, connect, readThreads, settings, state, stores } from '../storage/database.ts';
import { filterLines, readText, safeStat, uuid, walkRollouts } from '../storage/files.ts';
import { assignedProjects } from '../storage/settings.ts';

import type { Rollout } from '../storage/files.ts';
import type { AppProject } from '../storage/settings.ts';

const labelLimit = 512;

export interface SessionSummary {
  id: string;
  title: string;
  cwd: string;
  project?: AppProject;
  updatedAt: number;
  archived: boolean;
}

export interface Session extends SessionSummary {
  files: Rollout[];
  storedPath?: string;
  internal?: boolean;
}

// 날짜 문자열과 초 단위 시각을 밀리초로 변환
function timestamp(value: unknown): number {
  if (typeof value === 'string') return Date.parse(value) || 0;
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return value < 1e11 ? value * 1000 : value;
}

// 비어 있지 않은 첫 번째 제목이나 경로 선택
function label(...values: unknown[]): string {
  for (const v of values) if (typeof v === 'string' && v.trim()) return v.slice(0, labelLimit);
  return '';
}

// Codex 내부 작업과 사용자 대화를 구분하는 저장소 메타데이터
function isInternal(row: Record<string, unknown>): boolean {
  if (row.thread_source === 'user') return false;
  if (row.thread_source === 'subagent' || row.thread_source === 'guardian_review') return true;
  if (row.source === 'subagent' || row.source === 'guardian_review') return true;
  if (typeof row.source !== 'string' || !row.source.trimStart().startsWith('{')) return false;
  try {
    const source = JSON.parse(row.source);
    return Object.hasOwn(source, 'subagent') || Object.hasOwn(source, 'guardian_review');
  } catch {
    return false;
  }
}

// 현재 설정 DB가 없는 버전에서만 이전 JSON 설정 사용
function sessionProjects(home: string, hasSettingsDb: boolean) {
  if (!hasSettingsDb) {
    const file = join(home, '.codex-global-state.json');
    return safeStat(file) ? assignedProjects(readText(file)) : undefined;
  }
  const db = connect(home, settings);
  try {
    return assignedProjects(db);
  } finally {
    db.close();
  }
}

// 잘렸을 수 있는 경로와 상대 경로, 루트 폴더는 이름 추정에서 제외
function projectPath(cwd: string) {
  return isAbsolute(cwd) && cwd.length < labelLimit ? cwd.replace(/\/+$/, '') : '';
}

// 일반 대화의 프로젝트 중 다른 프로젝트와 경로를 공유하지 않는 항목만 사용
function activeProjects(sessions: Map<string, Session>, links: NonNullable<ReturnType<typeof assignedProjects>>) {
  const folders = new Map<string, AppProject>();
  for (const [id, project] of links.byThread) {
    const s = sessions.get(id);
    if (!s || s.internal || s.archived) continue;
    const path = projectPath(s.cwd);
    if (path) folders.set(path, project);
  }
  for (const [id, project] of links.byThread) {
    const s = sessions.get(id);
    if (!s || s.internal) continue;
    const path = projectPath(s.cwd);
    if (folders.get(path)?.id !== project.id) folders.delete(path);
  }
  for (const root of links.roots) {
    const path = projectPath(root.path);
    if (folders.get(path)?.id !== root.projectId) folders.delete(path);
  }
  return folders;
}

// 로컬 파일과 색인, 앱 목록을 세션 ID로 통합
export function scan(home: string): Session[] {
  const available = stores(home);
  const sessions = new Map<string, Session>();

  // 세션별 메타데이터 조회 또는 초기화
  function get(id: unknown) {
    if (typeof id !== 'string' || !uuid.test(id)) throw new Error(storageText('unsupportedId'));
    const existing = sessions.get(id);
    if (existing) return existing;
    const session: Session = {
      id, title: '', cwd: '', updatedAt: 0, archived: false, files: [],
    };
    sessions.set(id, session);
    return session;
  }

  walkRollouts(home, (id, file, archived) => {
    const session = get(id);
    session.archived ||= archived;
    session.files.push(file);
    session.updatedAt = Math.max(session.updatedAt, file.mtimeMs);
  });

  const index = join(home, 'session_index.jsonl');
  if (safeStat(index)) {
    filterLines(readText(index), 'session_index.jsonl', row => {
      const s = get(row.id);
      s.title = label(row.thread_name, s.title);
      s.updatedAt = Math.max(s.updatedAt, timestamp(row.updated_at));
      return false;
    });
  }

  if (available.includes(state)) {
    readThreads(home, state, row => {
      const s = get(row.id);
      s.internal = isInternal(row);
      s.title = label(row.name, s.title, row.title, row.agent_nickname);
      s.cwd = label(row.cwd);
      s.updatedAt = Math.max(s.updatedAt, timestamp(row.updated_at_ms ?? row.updated_at));
      s.archived = Boolean(row.archived ?? s.archived);
      if (row.rollout_path) s.storedPath = relative(home, resolve(home, String(row.rollout_path)));
    });
  }

  if (available.includes(catalog)) {
    readThreads(home, catalog, row => {
      const s = get(row.thread_id);
      s.title = label(row.display_title, s.title);
      s.cwd ||= label(row.cwd);
      s.updatedAt = Math.max(s.updatedAt, timestamp(row.source_updated_at));
    });
  }

  const links = sessionProjects(home, available.includes(settings));
  const folders = links && activeProjects(sessions, links);
  for (const s of sessions.values()) {
    let project = links?.byThread.get(s.id);
    if (links && s.archived && !s.internal && !links.excluded.has(s.id)) {
      project = folders?.get(projectPath(s.cwd));
    }
    if (project) s.project = project;
    if (!s.files.length) s.title = storageText('listOnly') + ' ' + (s.title || s.id);
  }
  return [...sessions.values()].sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id));
}

// 선택한 세션의 존재 여부와 저장 경로 검증
export function selectedSessions(sessions: Session[], ids: ReadonlySet<string>) {
  const chosen = sessions.filter(s => !s.internal && ids.has(s.id));
  if (!chosen.length || chosen.length !== ids.size) throw new Error(storageText('notFound'));
  for (const s of sessions) {
    if (!s.storedPath) continue;
    const matches = /^((?:archived_)?sessions)\/(?:.*\/)?rollout-.*?([a-f0-9-]{36})\.jsonl(?:\.zst)?$/i.exec(s.storedPath);
    if ((!matches || matches[2] !== s.id) && (ids.has(s.id) || (matches && ids.has(matches[2])))) {
      throw new Error(storageText('pathMismatch') + ' — ' + s.id);
    }
  }
  return chosen;
}
