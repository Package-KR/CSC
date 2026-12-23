import { basename, dirname } from 'node:path';

import { language } from '../i18n/locale.ts';
import { pickerText } from '../i18n/picker.ts';

import type { SessionSummary } from '../sessions/inventory.ts';

export interface Project {
  name: string;
  sessions: SessionSummary[];
}

interface ProjectGroup {
  name: string;
  folder?: string;
  items: [SessionSummary[], SessionSummary[]];
}

// 같은 폴더명이 여러 개면 구별에 필요한 상위 폴더만 추가
function folderName(path: string, peers: string[]): string {
  if (!path) return pickerText().missing;
  let name = basename(path) || path;
  let parent = dirname(path);
  while (peers.some(other => other !== path && other.endsWith('/' + name)) && basename(parent)) {
    name = basename(parent) + '/' + name;
    parent = dirname(parent);
  }
  return name;
}

// 앱 프로젝트 ID를 우선하고 연결 정보가 없는 대화만 작업 경로로 구분
export function projectTabs(sessions: readonly SessionSummary[]): [Project[], Project[]] {
  const groups = new Map<string, ProjectGroup>();
  const names = new Map<string, string[]>();
  for (const session of sessions) {
    const { project, cwd } = session;
    const path = cwd.replace(/\/+$/, '') || (cwd ? '/' : '');
    const key = project ? 'project:' + project.id : 'folder:' + path;
    let group = groups.get(key);
    if (!group) {
      const name = project?.name ?? basename(path);
      group = { name, items: [[], []] };
      if (!project) {
        group.folder = path;
        if (!names.has(name)) names.set(name, []);
        names.get(name)!.push(path);
      }
      groups.set(key, group);
    }
    group.items[session.archived ? 1 : 0].push(session);
  }

  const collator = new Intl.Collator(language(), { numeric: true, sensitivity: 'base' });
  const sorted = [...groups.entries()].sort(([keyA, a], [keyB, b]) =>
    Number(a.folder === '') - Number(b.folder === '') ||
    collator.compare(a.name, b.name) || collator.compare(keyA, keyB));
  const tabs: [Project[], Project[]] = [[], []];
  for (const [, group] of sorted) {
    const name = group.folder === undefined ? group.name : folderName(group.folder, names.get(group.name)!);
    group.items.forEach((items, i) => {
      if (!items.length) return;
      items.sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id));
      tabs[i].push({ name, sessions: items });
    });
  }
  return tabs;
}
