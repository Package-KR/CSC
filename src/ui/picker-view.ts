import { cliText } from '../i18n/cli.ts';
import { pickerText } from '../i18n/picker.ts';
import { terminalText } from './terminal.ts';

import type { PickerTab } from './picker.ts';

const glyphs = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const wordmark = [
  ['█▀▀ █▀█ █▀▄ █▀▀ █ █', '█▀▀ █▀▀ █▀▀ █▀▀ █ █▀█ █▄ █', '█▀▀ █   █▀▀ █▀█ █▄ █ █ █ █▀█'],
  ['█   █ █ █ █ █▀▀ ▄▀▄', '▀▀█ █▀▀ ▀▀█ ▀▀█ █ █ █ █ ▀█', '█   █   █▀▀ █▀█ █ ▀█ █ █ █▀▀'],
  ['▀▀▀ ▀▀▀ ▀▀  ▀▀▀ ▀ ▀', '▀▀▀ ▀▀▀ ▀▀▀ ▀▀▀ ▀ ▀▀▀ ▀  ▀', '▀▀▀ ▀▀▀ ▀▀▀ ▀ ▀ ▀  ▀ ▀▀▀ ▀'],
];

// 한글과 이모지의 터미널 표시 너비 계산
function cells(segment: string) {
  return /[\p{Script=Hangul}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Emoji_Presentation}\u3000-\u303f\uff01-\uff60\ufe0f]/u.test(segment) ? 2 : 1;
}

// 화면에 표시되는 문자 단위의 문자열 너비 계산
function widthOf(text: string) {
  let width = 0;
  for (const { segment } of glyphs.segment(text)) width += cells(segment);
  return width;
}

// 긴 제목을 글자 경계에서 줄이고 남은 열 채우기
function fit(text: string, width: number): string {
  if (width < 1) return '';
  let result = '';
  let left = width;
  for (const { segment, index } of glyphs.segment(text)) {
    const size = cells(segment);
    if (left < size || (left === size && index + segment.length < text.length)) {
      return result + '…' + ' '.repeat(left - 1);
    }
    result += segment;
    left -= size;
  }
  return result + ' '.repeat(left);
}

// 오늘과 어제는 상대 날짜로, 이전 대화는 날짜와 시각으로 표시
function stamp(ms: number, now: Date): string {
  const d = new Date(ms);
  if (!ms || !Number.isFinite(d.getTime())) return cliText().noDate;
  const t = pickerText();
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);

  // 날짜와 시간의 자릿수 맞춤
  const two = (n: number) => String(n).padStart(2, '0');
  const date = two(d.getMonth() + 1) + '/' + two(d.getDate());
  const time = two(d.getHours()) + ':' + two(d.getMinutes());
  if (d.toDateString() === now.toDateString()) return t.today + ' ' + time;
  if (d.toDateString() === yesterday.toDateString()) return t.yesterday + ' ' + time;
  return d.getFullYear() === now.getFullYear() ? date + ' ' + time : d.getFullYear() + '/' + date;
}

// 동작별로 묶은 하단 단축키
function shortcuts(tab: string, toggle: string, clear: boolean) {
  const t = pickerText();
  return [
    '←→ ' + t.switchTab, '↑↓ ' + t.move, 'Space ' + toggle,
    'A ' + t.all(tab, clear), 'Enter ' + t.review, 'Q ' + t.cancel,
  ];
}

// 제목, 목록 양쪽의 동일한 여백과 단축키를 제외한 대화 영역 계산
function layout(columns: number, height: number) {
  const t = pickerText();
  const keyWidth = 2 + widthOf(shortcuts(t.archived, t.uncheck, true).join('  '));
  const keyRows = height < 5 ? 0 : height < 8 || columns > keyWidth ? 1 : columns >= 56 ? 2 : 3;
  const full = height >= 13;
  const largeTitle = columns >= 80 && height >= 21;
  const titleGap = largeTitle ? height >= 22 : height >= 16;
  const listGap = height >= 24;
  const titleRows = largeTitle ? wordmark.length : Number(full);
  const header = titleRows + Number(titleGap) + Number(height >= 2);
  const footer = Number(height >= 3) + keyRows;
  const borders = 2 * (Number(full) + Number(listGap));
  const budget = Math.max(1, height - header - footer - borders);
  return { keyRows, keyWidth, full, largeTitle, titleGap, listGap, budget };
}

// 페이지 이동과 화면 출력에 공통으로 적용하는 목록 높이
export function rowBudget(columns: number, height: number) {
  return layout(columns, height).budget;
}

// 화면에 표시할 프로젝트 사이의 빈 줄 수
export function projectGap(budget: number) {
  return budget >= 8 ? 1 : 0;
}

// 탭과 프로젝트별 대화, 양쪽 선택 수와 단축키 표시
export function pickerLines(tabs: PickerTab[], active: number, columns: number, height: number, color: boolean) {
  const t = pickerText();
  const tab = tabs[active];
  const { keyRows, keyWidth, full, largeTitle, titleGap, listGap, budget } = layout(columns, height);
  const width = Math.max(1, columns - 1);
  const lines: string[] = [];
  const tone = active ? '35' : '36';
  const accent = '1;' + tone;

  // 터미널 기본 색상과 무색 모드 보존
  function paint(text: string, style: string) {
    return color && text && style ? '\x1b[' + style + 'm' + text + '\x1b[0m' : text;
  }

  // 너비 계산 후 탭 이름, 건수, 날짜에 별도 강조 적용
  function line(text: string, style = '', detail?: string, detailStyle = '2') {
    const content = fit(text, width).trimEnd();
    const at = detail ? content.lastIndexOf(detail) : -1;
    if (!detail || at < 0) lines.push(paint(content, style));
    else lines.push(paint(content.slice(0, at), style) + paint(detail, detailStyle)
      + paint(content.slice(at + detail.length), style));
  }

  const now = new Date();
  const indent = width >= 32 ? '  ' : '';
  const visible = tab.visible(budget);
  const rows = visible.map(row => {
    const current = row === tab.rows[tab.cursor];
    const selected = tab.selected.has(row.session.id);
    const check = selected ? '[✓]' : '[ ]';
    const prefix = (current ? '> ' : '  ') + indent + check + ' ';
    const title = prefix + (terminalText(row.session.title) || cliText().untitled);
    const date = width >= 44 ? stamp(row.session.updatedAt, now) : '';
    return { project: row.project, title, date, style: current ? accent : selected ? tone : '' };
  });
  const dateWidth = Math.max(0, ...rows.map(row => widthOf(row.date)));
  const titleWidth = Math.min(width - dateWidth - 4, Math.max(34, ...rows.map(row => widthOf(row.title))));
  const ruleWidth = Math.min(width, Math.max(85, keyWidth, titleWidth + 4 + dateWidth));
  const rule = '  ' + '─'.repeat(Math.max(0, ruleWidth - 2));

  // 현재 화면의 가장 긴 제목에 맞춰 활동 시각을 같은 열에 정렬
  function columnsText(title: string, date: string) {
    return date && width >= 44 ? fit(title, titleWidth) + '    ' + date : title;
  }

  if (largeTitle) {
    const space = width >= 85 ? '     ' : '  ';
    for (const words of wordmark) line('  ' + words.join(space), '', words[0], accent);
  } else if (full) {
    if (width >= 45) line('  C O D E X   S E S S I O N   C L E A N U P', '1', 'C O D E X', accent);
    else line('  Codex Session Cleanup', '1', 'Codex', accent);
  }
  if (titleGap) lines.push('');
  if (height >= 2) {
    const names = [width < 45 ? t.short : t.active, t.archived];
    const labels = tabs.map((item, i) => {
      const label = names[i] + ' ' + item.rows.length;
      return i === active ? '[' + label + ']' : label;
    });
    const nav = (keyRows ? '  ' : '←→ ') + labels.join('    ');
    const order = t.project + ' ↑   ' + t.recent + ' ↓';
    const space = ruleWidth - widthOf(nav) - widthOf(order);
    line(nav, '', labels[active], accent);
    if (space >= 4) lines[lines.length - 1] += ' '.repeat(space) + paint(order, '2');
  }
  if (full) line(rule, '2');
  if (listGap) lines.push('');

  if (!rows.length) line('  ' + t.empty);
  for (const [i, row] of rows.entries()) {
    const { project, title, date, style } = row;
    if (budget > 1 && project !== rows[i - 1]?.project) {
      if (i && projectGap(budget)) lines.push('');
      const n = project.sessions.reduce((sum, s) => sum + Number(tab.selected.has(s.id)), 0);
      const counts = t.count(project.sessions.length) + (n ? '  ' + t.selected(n) : '');
      const name = terminalText(project.name) || t.missing;
      const label = fit(name, Math.max(4, width - widthOf(counts) - 4)).trimEnd();
      line('  ' + label + '  ' + counts, accent, counts, n ? '1' : '2');
    }
    line(columnsText(title, date), style, date, '');
  }

  const [regular, archived] = tabs.map(item => item.selected.size);
  const total = regular + archived;
  const summary = t.selected(total);
  const counts = t.short + ' ' + regular + ' / ' + t.archived + ' ' + archived;
  if (listGap) lines.push('');
  if (full) line(rule, '2');
  if (height >= 3) {
    const status = '  ' + summary + '  |  ' + counts;
    line(widthOf(status) <= width ? status : summary, '', summary, total ? accent : '1');
  }
  if (keyRows) {
    const current = tab.rows[tab.cursor];
    const toggle = current && tab.selected.has(current.session.id) ? t.uncheck : t.toggle;
    const clear = tab.selected.size > 0 && tab.selected.size === tab.rows.length;
    const keys = shortcuts(active ? t.archived : t.short, toggle, clear);
    const review = 'Enter ' + t.review;
    const perRow = keys.length / keyRows;
    for (let i = 0; i < keys.length; i += perRow) {
      const group = keys.slice(i, i + perRow);
      const space = Math.floor((ruleWidth - widthOf(group.join('')) - 2) / (group.length - 1));
      const text = space > 0 ? '  ' + group.join(' '.repeat(Math.min(3, space)))
        : group.map(item => item.split(' ')[0]).join(' ');
      line(text, '', space > 0 ? review : 'Enter', total ? accent : '2');
    }
  }
  return lines;
}
