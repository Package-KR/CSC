import { storageText } from '../i18n/storage.ts';

import type { DatabaseSync } from 'node:sqlite';

type Fields = Record<string, unknown>;

export interface AppProject {
  id: string;
  name: string;
}

const globalKeys = [
  "pinned-thread-ids", "projectless-thread-ids", "thread-project-assignments",
  "thread-project-membership-host-ids", "sidebar-project-thread-orders", "thread-titles",
];
const atomKeys = [
  "app-server-pinned-thread-order-v1", "unified-sidebar-pinned-order-v1",
  "thread-descriptions-v1", "thread-user-activity-times-v1", "desktop-last-route-v1",
];

// 설정 값의 객체 여부 확인
function object(value: unknown): value is Fields {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

// 민감한 원문을 노출하지 않는 설정 파싱
function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(storageText('settingsJson'));
  }
}

// 정수 정밀도 손실을 방지하는 설정 직렬화
function encode(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) => {
    if (typeof item === "number" && (!Number.isFinite(item) ||
        (Number.isInteger(item) && !Number.isSafeInteger(item)))) {
      throw new Error(storageText('settingsPrecision'));
    }
    return item;
  });
}

// 원격 호스트에 속한 대화 제외
function localIds(global: Fields, ids: ReadonlySet<string>): ReadonlySet<string> {
  const hosts = global["thread-project-membership-host-ids"];
  if (!object(hosts)) return ids;
  return new Set([...ids].filter(id => !Object.hasOwn(hosts, id) || hosts[id] === "local"));
}

// 앱 프로젝트 표시에 필요한 전역 설정만 조회
function projectSettings(source: DatabaseSync | string): Fields {
  if (typeof source === 'string') {
    const root = parse(source);
    return object(root) ? root : {};
  }
  const fields: Fields = {};
  const rows = source.prepare(`SELECT key, value FROM main.settings
    WHERE scope = 'global' AND key IN ('local-projects', 'thread-project-assignments',
      'thread-project-membership-host-ids', 'projectless-thread-ids')`);
  for (const { key, value } of rows.iterate()) {
    if (typeof key !== 'string' || typeof value !== 'string' || Object.hasOwn(fields, key)) return {};
    fields[key] = parse(value);
  }
  return fields;
}

// 대화별 프로젝트와 보관함에서 경로로 추정하면 안 되는 연결 정보 구분
export function assignedProjects(source: DatabaseSync | string) {
  const fields = projectSettings(source);
  const projects = fields['local-projects'];
  const assignments = fields['thread-project-assignments'];
  if (!object(projects) || !object(assignments)) return;
  const byThread = new Map<string, AppProject>();
  const roots: { path: string; projectId: string }[] = [];
  for (const [projectId, project] of Object.entries(projects)) {
    if (!object(project) || !Array.isArray(project.rootPaths)) continue;
    for (const path of project.rootPaths) {
      if (typeof path === 'string') roots.push({ path, projectId });
    }
  }
  const projectless = fields['projectless-thread-ids'];
  const excluded = new Set<string>();
  if (Array.isArray(projectless)) {
    for (const item of projectless) {
      if (typeof item === 'string') excluded.add(item.replace(/^local:/, ''));
      else if (object(item) && item.hostId === 'local' && typeof item.threadId === 'string') excluded.add(item.threadId);
    }
  }
  const hosts = fields['thread-project-membership-host-ids'];
  if (object(hosts)) {
    for (const [id, host] of Object.entries(hosts)) if (host !== 'local') excluded.add(id);
  }
  for (const [id, link] of Object.entries(assignments)) {
    if (excluded.has(id)) continue;
    excluded.add(id);
    if (object(link) && link.projectKind !== 'local') continue;
    const key = object(link) ? link.projectId : link;
    if (typeof key !== 'string' || !key || !Object.hasOwn(projects, key)) continue;
    const project = projects[key];
    if (!object(project) || (project.id !== undefined && project.id !== key)) continue;
    const name = typeof project.name === 'string' ? project.name.trim().normalize('NFC') : '';
    if (name) byThread.set(id, { id: key, name });
  }
  return { byThread, excluded, roots };
}

// 영역별 로컬 참조 정리와 변경된 키 수집
function prune(fields: Fields, global: boolean, ids: ReadonlySet<string>): string[] {
  const changed: string[] = [];

  // 배열에서 선택한 로컬 대화 참조 제거
  function trimList(parent: Fields, key: string): boolean {
    const list = parent[key];
    if (!Array.isArray(list)) return false;
    const keep = list.filter((item: unknown) => {
      if (typeof item === "string") {
        return !(ids.has(item) || (item.startsWith("local:") && ids.has(item.slice(6))));
      }
      return !(object(item) && item.hostId === "local" &&
        typeof item.threadId === "string" && ids.has(item.threadId));
    });
    if (keep.length === list.length) return false;
    parent[key] = keep;
    return true;
  }

  // ID 또는 호스트와 ID 조합으로 저장된 설정 제거
  function trimMap(value: unknown, activity = false): boolean {
    if (!object(value)) return false;
    let removed = false;
    for (const id of ids) {
      const key = activity ? JSON.stringify(["local", id]) : id;
      if (!Object.hasOwn(value, key)) continue;
      delete value[key];
      removed = true;
    }
    return removed;
  }

  for (const key of global ? globalKeys : atomKeys) {
    const value = fields[key];
    let dirty = false;
    switch (key) {
      case "pinned-thread-ids":
      case "projectless-thread-ids":
      case "app-server-pinned-thread-order-v1":
      case "unified-sidebar-pinned-order-v1":
        dirty = trimList(fields, key);
        break;
      case "sidebar-project-thread-orders":
        if (object(value)) {
          for (const project of Object.keys(value)) {
            if (trimList(value, project)) dirty = true;
          }
        }
        break;
      case "thread-titles":
        if (object(value)) {
          dirty = trimMap(value.titles);
          if (trimList(value, "order")) dirty = true;
        }
        break;
      case "desktop-last-route-v1":
        if (typeof value === "string" && value.startsWith("/local/") && ids.has(value.slice(7))) {
          delete fields[key];
          dirty = true;
        }
        break;
      default:
        dirty = trimMap(value, key === "thread-user-activity-times-v1");
    }
    if (dirty) changed.push(key);
  }
  return changed;
}

// 레거시 설정의 로컬 참조 정리
export function pruneSettingsJson(text: string, ids: ReadonlySet<string>): string {
  const root = parse(text);
  if (!object(root)) throw new Error(storageText('settingsFormat'));
  const selected = localIds(root, ids);
  let count = prune(root, true, selected).length;
  for (const [key, value] of Object.entries(root)) {
    if ((key === "electron-persisted-atom-state" || key.startsWith("electron-owner-atoms:")) &&
        object(value)) {
      count += prune(value, false, selected).length;
    }
  }
  return count ? encode(root) : text;
}

// SQLite 설정에서 변경할 행 확인 또는 반영
export function pruneSettingsDb(db: DatabaseSync, ids: ReadonlySet<string>, apply: boolean): number {
  const columns = db.prepare("PRAGMA main.table_info(settings)").all().map(row => row.name);
  if (!["scope", "key", "value"].every(key => columns.includes(key)) ||
      db.prepare("SELECT 1 FROM main.sqlite_schema WHERE tbl_name='settings' AND type IN ('view','trigger')").get()) {
    throw new Error(storageText('settingsSchema'));
  }
  const keys = [...globalKeys, ...atomKeys];
  const rows = db.prepare(`SELECT scope, key, value FROM main.settings
    WHERE (scope IN ('global','atom') OR scope GLOB 'electron-owner-atoms:*')
      AND key IN (${keys.map(() => "?").join(",")})`).all(...keys);
  const scopes = new Map<string, Fields>();
  const originals = new Map<string, Map<string, string>>();
  for (const { scope, key, value } of rows) {
    if (typeof scope !== "string" || typeof key !== "string" || typeof value !== "string") {
      throw new Error(storageText('settingsValue'));
    }
    const fields = scopes.get(scope) ?? {};
    if (Object.hasOwn(fields, key)) throw new Error(storageText('settingsDuplicate'));
    fields[key] = parse(value);
    scopes.set(scope, fields);
    const before = originals.get(scope) ?? new Map<string, string>();
    before.set(key, value);
    originals.set(scope, before);
  }
  const selected = localIds(scopes.get("global") ?? {}, ids);
  let count = 0;
  for (const [scope, fields] of scopes) {
    for (const key of prune(fields, scope === "global", selected)) {
      const next = Object.hasOwn(fields, key) ? encode(fields[key]) : undefined;
      if (apply) {
        const where = "WHERE scope = ? AND key = ? AND value = ?";
        const args = [scope, key, originals.get(scope)!.get(key)!];
        const result = next === undefined
          ? db.prepare("DELETE FROM main.settings " + where).run(...args)
          : db.prepare("UPDATE main.settings SET value = ? " + where).run(next, ...args);
        if (result.changes !== 1) throw new Error(storageText('settingsChanged'));
      }
      count++;
    }
  }
  return count;
}
