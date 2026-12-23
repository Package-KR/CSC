import { basename, dirname } from 'node:path';

import { language } from '../i18n/locale.ts';
import { pickerText } from '../i18n/picker.ts';

import type { SessionSummary } from '../sessions/inventory.ts';

export interface Project {
  name: string;
  sessions: SessionSummary[];
}

// 같은 폴더명이 여러 개면 구별에 필요한 상위 폴더만 추가
function projectName(path: string, peers: string[]): string {
  if (!path) return pickerText().missing;
  let name = basename(path) || path;
  let parent = dirname(path);
  while (peers.some(other => other !== path && other.endsWith('/' + name)) && basename(parent)) {
    name = basename(parent) + '/' + name;
    parent = dirname(parent);
  }
  return name;
}

// 실제 폴더 경로로 구분한 후 프로젝트명과 최근 활동순으로 정렬
export function projectTabs(sessions: readonly SessionSummary[]): [Project[], Project[]] {
  const folders = new Map<string, [SessionSummary[], SessionSummary[]]>();
  const names = new Map<string, string[]>();
  for (const session of sessions) {
    const path = session.cwd.replace(/\/+$/, '') || (session.cwd ? '/' : '');
    if (!folders.has(path)) {
      folders.set(path, [[], []]);
      const name = basename(path);
      if (!names.has(name)) names.set(name, []);
      names.get(name)!.push(path);
    }
    folders.get(path)![session.archived ? 1 : 0].push(session);
  }

  const collator = new Intl.Collator(language(), { numeric: true, sensitivity: 'base' });
  const paths = [...folders.keys()].sort((a, b) =>
    Number(!a) - Number(!b) || collator.compare(basename(a), basename(b)) || collator.compare(a, b));
  const tabs: [Project[], Project[]] = [[], []];
  for (const path of paths) {
    const name = projectName(path, names.get(basename(path))!);
    folders.get(path)!.forEach((items, i) => {
      if (!items.length) return;
      items.sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id));
      tabs[i].push({ name, sessions: items });
    });
  }
  return tabs;
}
