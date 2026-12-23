import { emitKeypressEvents } from 'node:readline';

import { pickerText } from '../i18n/picker.ts';
import { projectTabs } from './projects.ts';
import { pickerLines, projectGap, rowBudget } from './picker-view.ts';

import type { Key } from 'node:readline';
import type { SessionSummary } from '../sessions/inventory.ts';
import type { Project } from './projects.ts';

export class PickerTab {
  readonly rows: { project: Project; session: SessionSummary }[];
  readonly selected = new Set<string>();
  cursor = 0;
  private first = 0;

  // 제목 행을 제외한 대화에만 커서 인덱스 배정
  constructor(projects: Project[]) {
    this.rows = projects.flatMap(project => project.sessions.map(session => ({ project, session })));
  }

  // 프로젝트 제목과 그룹 사이 여백을 포함한 양방향 페이지 경계 계산
  private boundary(start: number, direction: 1 | -1, budget: number) {
    const gap = projectGap(budget);
    let i = start;
    while (this.rows[i]) {
      const newProject = i !== start && this.rows[i].project !== this.rows[i - direction].project;
      const cost = i === start ? 2 : newProject ? 2 + gap : 1;
      if (budget < cost && i !== start) break;
      budget -= cost;
      i += direction;
    }
    return i;
  }

  // 화면을 벗어난 커서에 맞춰 목록의 시작 위치 조정
  visible(budget: number) {
    this.first = Math.min(this.first, this.cursor);
    let end = this.boundary(this.first, 1, budget);
    if (this.cursor >= end || end === this.rows.length) {
      const last = end === this.rows.length ? end - 1 : this.cursor;
      this.first = this.boundary(last, -1, budget) + 1;
      end = this.boundary(this.first, 1, budget);
    }
    return this.rows.slice(this.first, end);
  }

  // 현재 탭의 대화만 이동하거나 선택
  press(name: string, budget: number) {
    const row = this.rows[this.cursor];
    if (!row) return;
    if (name === 'space') {
      if (!this.selected.delete(row.session.id)) this.selected.add(row.session.id);
    }
    if (name === 'a') {
      if (this.selected.size === this.rows.length) this.selected.clear();
      else for (const { session } of this.rows) this.selected.add(session.id);
    }
    if (name === 'down' || name === 'j') this.cursor++;
    if (name === 'up' || name === 'k') this.cursor--;
    if (name === 'pagedown') this.cursor = this.boundary(this.cursor, 1, budget);
    if (name === 'pageup') this.cursor = this.boundary(this.cursor, -1, budget);
    if (name === 'home') this.cursor = 0;
    if (name === 'end') this.cursor = this.rows.length - 1;
    this.cursor = Math.max(0, Math.min(this.cursor, this.rows.length - 1));
  }
}

export class Picker {
  private readonly tabs: PickerTab[];
  private active: number;

  // 일반 대화가 없으면 보관함에서 시작
  constructor(sessions: readonly SessionSummary[]) {
    this.tabs = projectTabs(sessions).map(projects => new PickerTab(projects));
    this.active = this.tabs[0].rows.length ? 0 : 1;
  }

  // 탭별 위치와 선택을 보존하고 검토 시 양쪽 대화 ID 반환
  press({ name, ctrl, meta }: Key, height: number, columns = 80): string[] | undefined {
    if (ctrl && name === 'c') return [];
    if (ctrl || meta || !name) return;
    if (name === 'escape' || name === 'q') return [];
    if (name === 'return' || name === 'enter') {
      const ids = this.tabs.flatMap(tab => [...tab.selected]);
      return ids.length ? ids : undefined;
    }
    if (name === 'left' || name === 'right') this.active = 1 - this.active;
    else this.tabs[this.active].press(name, rowBudget(columns, height));
  }

  // 터미널 크기와 색상 설정에 맞춘 선택 화면
  lines(columns: number, height: number, color = false): string[] {
    return pickerLines(this.tabs, this.active, columns, height, color);
  }
}

// 대화형 세션 선택과 터미널 복원
export async function pick(sessions: readonly SessionSummary[], picker = new Picker(sessions)): Promise<string[]> {
  if (!sessions.length) return [];
  const { stdin, stdout } = process;
  if (!stdin.isTTY || !stdout.isTTY) {
    throw new Error(pickerText().tty);
  }
  const wasRaw = stdin.isRaw;
  const wasFlowing = stdin.readableFlowing;
  const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const;

  // 입력 모드와 커서 복원
  const restore = () => {
    try {
      stdin.setRawMode(wasRaw);
      if (!wasFlowing) stdin.pause();
    } finally {
      stdout.write('\x1b[?25h\x1b[?1049l');
    }
  };

  // 목록과 단축키 다시 그리기
  const draw = () => {
    const lines = picker.lines(stdout.columns || 80, stdout.rows || 24, process.env.NO_COLOR === undefined);
    stdout.write('\x1b[H' + lines.join('\x1b[K\r\n') + '\x1b[J');
  };

  // 키 입력과 종료 신호 구독 해제
  let detach: (() => void) | undefined;
  try {
    emitKeypressEvents(stdin);
    stdin.setRawMode(true);
    process.once('exit', restore);
    stdout.write('\x1b[?1049h\x1b[?25l');
    draw();
    return await new Promise<string[]>((resolve, reject) => {
      // 선택 결과 반환 또는 화면 갱신
      const onKey = (_: string, key: Key) => {
        const result = picker.press(key, stdout.rows || 24, stdout.columns || 80);
        if (result) resolve(result);
        else draw();
      };

      // 저장 없이 선택 취소
      const cancel = () => resolve([]);
      detach = () => {
        stdin.off('keypress', onKey).off('error', reject).off('end', cancel);
        for (const signal of signals) process.off(signal, cancel);
        stdout.off('resize', draw);
      };
      for (const signal of signals) process.once(signal, cancel);
      stdin.once('end', cancel).once('error', reject).on('keypress', onKey);
      stdout.on('resize', draw);
      stdin.resume();
    });
  } finally {
    detach?.();
    process.off('exit', restore);
    restore();
  }
}
