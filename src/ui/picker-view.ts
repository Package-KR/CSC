import { cliText } from '../i18n/cli.ts';
import { pickerText } from '../i18n/picker.ts';
import { terminalText } from './terminal.ts';

import type { PickerTab } from './picker.ts';

const glyphs = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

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
function fit(text: string, width: number, fill = ' '): string {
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
  return result + fill.repeat(left);
}

// 좌우 항목 정렬
function pair(left: string, right: string, width: number) {
  const space = width - widthOf(right) - 2;
  return space > 0 ? fit(left, space) + '  ' + right : left;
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

// 좁은 터미널의 단축키 줄바꿈과 높이에 따른 고정 영역 크기
function layout(columns: number, height: number) {
  const wide = columns >= 66 || height < 8;
  const full = height >= 13;
  const sort = height >= 9;
  const header = Number(height >= 2) + Number(sort) + (full ? 2 : 0);
  const footer = Number(height >= 3) + Number(height >= 5) + Number(full) + (wide ? 0 : 2);
  return { wide, full, sort, budget: Math.max(1, height - header - footer) };
}

// 페이지 이동과 화면 출력에 공통으로 적용하는 목록 높이
export function rowBudget(columns: number, height: number) {
  return layout(columns, height).budget;
}

// 탭과 프로젝트별 대화, 양쪽 선택 수와 단축키 표시
export function pickerLines(tabs: PickerTab[], active: number, columns: number, height: number, color: boolean) {
  const t = pickerText();
  const tab = tabs[active];
  const { wide, full, sort, budget } = layout(columns, height);
  const width = Math.max(1, columns - 1);
  const lines: string[] = [];
  const accent = active ? '1;35' : '1;36';
  const rule = '─'.repeat(width);

  // 제어 문자를 제외한 표시 너비로 자른 뒤 색상 적용
  function line(text: string, style = '', highlight?: string) {
    const content = fit(text, width).trimEnd();
    if (color && style) {
      const marked = '\x1b[' + style + 'm' + (highlight ?? content) + '\x1b[0m';
      lines.push(highlight ? content.replace(highlight, marked) : marked);
    } else lines.push(content);
  }

  const names = [width < 45 ? t.short : t.active, t.archived];
  const labels = tabs.map(({ rows }, i) => {
    const label = names[i] + ' ' + rows.length;
    return i === active ? '[' + label + ']' : label;
  });
  if (full) line('  Codex Session Cleanup', '1');
  if (height >= 2) {
    const titles = labels.join('   ');
    const hint = '← →  ' + t.switchTab;
    const nav = widthOf(titles + hint) + 4 <= width ? pair('  ' + titles, hint, width) : '←→ ' + titles;
    line(nav, accent + ';4', labels[active]);
  }
  if (full) line(rule, '2');
  if (sort) line(width >= 44 ? pair('  ' + t.project + ' ↑', t.recent + ' ↓', width) : t.project + ' ↑', '2');

  const now = new Date();
  const visible = tab.visible(budget);
  if (!visible.length) line('  ' + t.empty);
  for (const [i, row] of visible.entries()) {
    const { project, session } = row;
    if (budget > 1 && project !== visible[i - 1]?.project) {
      const n = project.sessions.reduce((sum, s) => sum + Number(tab.selected.has(s.id)), 0);
      const counts = t.count(project.sessions.length) + (n ? '  ' + t.selected(n) : '');
      const name = terminalText(project.name) || t.missing;
      const label = fit(name, Math.max(4, width - widthOf(counts) - 6)).trimEnd();
      line(fit('  ' + label + '  ' + counts + '  ', width, '─'), '1');
    }
    const current = row === tab.rows[tab.cursor];
    const selected = tab.selected.has(session.id);
    const check = selected ? '[✓]' : '[ ]';
    const title = (current ? '> ' : '  ') + check + ' ' + (terminalText(session.title) || cliText().untitled);
    const text = width >= 44 ? pair(title, stamp(session.updatedAt, now), width) : title;
    line(text, current ? '1;7' : selected ? accent : '');
  }

  const [regular, archived] = tabs.map(item => item.selected.size);
  const summary = t.selected(regular + archived);
  const counts = t.short + ' ' + regular + ' / ' + t.archived + ' ' + archived;
  const review = widthOf(summary + t.review) + 8 <= width ? 'Enter ' + t.review : 'Enter';
  const current = tab.rows[tab.cursor];
  const toggle = current && tab.selected.has(current.session.id) ? t.uncheck : t.toggle;
  const clear = tab.selected.size > 0 && tab.selected.size === tab.rows.length;
  const move = '↑↓ ' + t.move + '   Space ' + toggle;
  const select = 'A ' + t.all(active ? t.archived : t.short, clear);
  const quit = 'Q ' + t.cancel;
  if (full) line(rule, '2');
  if (height >= 3) {
    if (wide) line(pair('  ' + summary + '  |  ' + counts, review, width), accent);
    else {
      line(counts, accent);
      line(pair(summary, review, width), '1');
    }
  }
  if (height >= 5) {
    if (wide) line(pair('  ' + move + '   ' + select, quit, width));
    else {
      line(move);
      line(pair(select, quit, width));
    }
  }
  return lines;
}
