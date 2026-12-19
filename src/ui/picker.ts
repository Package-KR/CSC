import { basename } from 'node:path';
import { emitKeypressEvents } from 'node:readline';

import { terminalText } from './terminal.ts';
import { pickerText } from '../i18n/picker.ts';

import type { Key } from 'node:readline';
import type { SessionSummary } from '../sessions/inventory.ts';

const glyphs = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

// 한글과 이모지 너비를 고려한 열 맞춤
function fit(text: string, width: number): string {
  let result = '';
  let left = width;
  for (const { segment, index } of glyphs.segment(text)) {
    const cells = /[\p{Script=Hangul}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Emoji_Presentation}\u3000-\u303f\uff01-\uff60\ufe0f]/u.test(segment) ? 2 : 1;
    if (left < cells || (left === cells && index + segment.length < text.length)) {
      return result + '…' + ' '.repeat(left - 1);
    }
    result += segment;
    left -= cells;
  }
  return result + ' '.repeat(left);
}

// 세션 수정 시각 표시
function stamp(ms: number): string {
  const d = new Date(ms);
  if (!Number.isFinite(d.getTime())) return '---- -- -- --:--';

  // 날짜와 시간의 자릿수 맞춤
  const two = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
}

// 파일 크기 단위 변환
function size(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
}

// 안내 영역을 제외한 표시 행 수 계산
const pageRows = (height: number) => Math.max(1, height - 6);

export class Picker {
  private readonly sessions: SessionSummary[];
  private visible: SessionSummary[];
  private readonly selected = new Set<string>();
  private cursor = 0;
  private query = '';
  private searching = false;

  // 선택 화면의 초기 목록 준비
  constructor(sessions: readonly SessionSummary[]) {
    this.sessions = sessions.map(s => ({
      ...s, title: terminalText(s.title), cwd: terminalText(s.cwd),
    }));
    this.visible = this.sessions;
  }

  // 제목과 경로, ID 검색
  private filter(): void {
    const term = terminalText(this.query).toLowerCase();
    this.visible = term ? this.sessions.filter(s =>
      [s.title, s.cwd, s.id].some(field => field.toLowerCase().includes(term))) : this.sessions;
    this.cursor = 0;
  }

  // 키 입력에 따른 검색과 선택 상태 갱신
  press(key: Key, height: number): string[] | undefined {
    const { name, sequence, ctrl, meta } = key;
    if (ctrl && name === 'c') return [];
    if (name === 'escape') {
      if (!this.searching && !this.query) return [];
      this.query = '';
      this.searching = false;
      this.filter();
      return;
    }
    const enter = name === 'return' || name === 'enter';
    if (this.searching) {
      if (enter) this.searching = false;
      else if (name === 'backspace') this.query = this.query.slice(0, [...glyphs.segment(this.query)].at(-1)?.index ?? 0);
      else if (ctrl && name === 'u') this.query = '';
      else if (!ctrl && !meta && sequence && !/\p{Cc}/u.test(sequence) && this.query.length < 256) this.query += sequence;
      this.filter();
      return;
    }
    if (ctrl || meta) return;
    const current = this.visible[this.cursor];
    if (name === 'q') return [];
    if (sequence === '/') this.searching = true;
    if (enter && this.selected.size) return [...this.selected];
    if (name === 'space' && current) {
      if (!this.selected.delete(current.id)) this.selected.add(current.id);
    }
    if (name === 'a') {
      const clear = this.visible.every(s => this.selected.has(s.id));
      for (const { id } of this.visible) {
        if (clear) this.selected.delete(id);
        else this.selected.add(id);
      }
    }
    if (name === 'down' || name === 'j') this.cursor++;
    if (name === 'up' || name === 'k') this.cursor--;
    if (name === 'pagedown') this.cursor += pageRows(height);
    if (name === 'pageup') this.cursor -= pageRows(height);
    if (name === 'home') this.cursor = 0;
    if (name === 'end') this.cursor = this.visible.length - 1;
    this.cursor = Math.max(0, Math.min(this.cursor, this.visible.length - 1));
  }

  // 터미널 크기에 맞는 화면 구성
  lines(columns: number, height: number): string[] {
    const t = pickerText();
    const width = Math.max(1, columns - 1);
    const count = pageRows(height);
    const first = Math.max(0, Math.min(this.cursor - Math.floor(count / 2), this.visible.length - count));
    const current = this.visible[this.cursor];
    const bytes = this.sessions.reduce((n, s) => n + (this.selected.has(s.id) ? s.bytes : 0), 0);
    const hidden = this.selected.size - this.visible.filter(s => this.selected.has(s.id)).length;
    const results = `${current ? this.cursor + 1 : 0}/${this.visible.length}`;
    const projectWidth = Math.min(24, Math.floor(width / 4));
    const lines = [
      `  ${t.selected(this.selected.size)} (${size(bytes)})  |  ${t.total(this.sessions.length)}  |  Codex Session Cleanup`,
      `  ${results}  ${hidden ? t.hidden(hidden) + '  ' : ''}${this.searching || this.query ? t.search + ' ' + terminalText(this.query) + (this.searching ? '_' : '') : ''}`,
    ];
    if (!current) lines.push('  ' + t.empty);
    for (const s of this.visible.slice(first, first + count)) {
      const check = this.selected.has(s.id) ? '[x]' : '[ ]';
      const date = width >= 72 ? stamp(s.updatedAt) + '  ' : '';
      const project = width >= 48 ? fit(basename(s.cwd) || '-', projectWidth) + '  ' : '';
      lines.push(`${s === current ? '>' : ' '} ${check} ${date}${project}${s.archived ? '[' + t.archived + '] ' : ''}${s.title || terminalText(s.id)}`);
    }
    lines.push(current ? `  ${terminalText(current.id)}  ${size(current.bytes)}  ${current.cwd}` : '');
    if (this.searching) {
      lines.push(`  Enter ${t.apply}   Esc ${t.reset}`, `  Ctrl+U ${t.clear}   Ctrl+C ${t.cancel}`);
    } else if (width < 58) {
      lines.push(`  ↑↓ Space A ${this.query ? t.matches : t.all}`, `  / ${this.query ? 'Esc ' : ''}Enter ${t.review}  Q ${t.cancel}`);
    } else {
      lines.push(`  ↑↓ ${t.move}   Space ${t.toggle}   A ${this.query ? t.matches : t.all}`,
        `  / ${t.search}   Enter ${t.review}   ${this.query ? 'Esc ' + t.reset + '   ' : ''}Q ${t.cancel}`);
    }
    return lines.map(line => fit(line, width).trimEnd());
  }
}

// 대화형 세션 선택과 터미널 복원
export async function pick(sessions: readonly SessionSummary[]): Promise<string[]> {
  if (!sessions.length) return [];
  const { stdin, stdout } = process;
  if (!stdin.isTTY || !stdout.isTTY) {
    throw new Error(pickerText().tty);
  }
  const picker = new Picker(sessions);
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
    const lines = picker.lines(stdout.columns || 80, stdout.rows || 24);
    if (process.env.NO_COLOR === undefined) {
      for (const [i, line] of lines.entries()) {
        if (i === 0 || line.startsWith('>')) lines[i] = `\x1b[1;36m${line}\x1b[0m`;
      }
    }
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
        const result = picker.press(key, stdout.rows || 24);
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
