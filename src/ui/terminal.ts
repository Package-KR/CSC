import { stripVTControlCharacters } from 'node:util';
import { basename } from 'node:path';
import { createInterface } from 'node:readline/promises';

import { cliText } from '../i18n/cli.ts';
import { language } from '../i18n/locale.ts';

import type { CleanupPlan, DeletionMode } from '../sessions/cleanup.ts';
import type { SessionSummary } from '../sessions/inventory.ts';

// 제목과 경로에서 터미널 제어 문자 제거
export function terminalText(value: string): string {
  return stripVTControlCharacters(value).normalize('NFC')
    .replace(/(?!\u200d)[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ')
    .replace(/\s+/gu, ' ').trim();
}

// 세션 목록과 프로젝트 경로 출력
export function showSessions(sessions: readonly SessionSummary[]) {
  const t = cliText();
  const format = new Intl.DateTimeFormat(language(), { year: 'numeric', month: '2-digit', day: '2-digit' });
  for (const s of sessions) {
    const date = new Date(s.updatedAt);
    const day = s.updatedAt && Number.isFinite(date.getTime()) ? format.format(date) : t.noDate;
    console.log(s.id, day, s.archived ? t.archived : t.active, terminalText(s.title).slice(0, 90) || t.untitled);
    if (s.cwd) console.log('  ' + terminalText(s.cwd));
  }
}

// 삭제 방식 선택과 방식별 최종 확인
export async function chooseDeletion(
  count: number, ask: (message: string) => Promise<string>,
): Promise<DeletionMode | undefined> {
  const t = cliText();
  const choice = (await ask(t.chooseMode + ' [1] › ')).trim();
  if (choice === '2') {
    const answer = await ask(t.confirmPermanent(count) + ' › ');
    return answer === 'DELETE' ? 'permanent' : undefined;
  }
  if (choice && choice !== '1') return;
  const answer = await ask(t.confirm(count) + ' [y/N] ');
  return /^(y|yes)$/i.test(answer.trim()) ? 'trash' : undefined;
}

// 관련 앱 종료 확인과 사용자 동의 요청
export async function confirm(count: number, running: () => boolean): Promise<DeletionMode | undefined> {
  const t = cliText();
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error(t.noTty);
  if (process.env.CODEX_THREAD_ID || process.env.CODEX_SESSION_ID) throw new Error(t.insideCodex);
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  prompt.on('SIGINT', () => prompt.close());
  try {
    while (running()) {
      const input = await prompt.question(t.quit + ' › ');
      if (input.trim()) return;
    }
    return await chooseDeletion(count, message => prompt.question(message));
  } finally { prompt.close(); }
}

// 변경 대상과 데이터 손실 범위 안내
export function showPreview(home: string, plan: CleanupPlan, dryRun: boolean) {
  const t = cliText();
  if (dryRun) {
    console.log('\n' + t.preview + '  ' + terminalText(home));
    showSessions(plan.selected);
  } else {
    console.log('\n' + t.selected);
    for (const s of plan.selected) {
      const project = s.cwd ? ' (' + terminalText(basename(s.cwd)) + ')' : '';
      console.log('  ' + (s.archived ? t.archived + ' ' : '') + (terminalText(s.title) || t.untitled) + project);
    }
  }
  const size = (plan.files.reduce((n, file) => n + file.size, 0) / 1024 ** 2).toFixed(2);
  console.log('\n' + t.count(plan.selected.length) + ' / ' + t.archivedCount(plan.selected.filter(s => s.archived).length));
  console.log(t.files(plan.files.length) + ' (' + size + ' MiB)');
  if (dryRun) console.log(t.stores + ' — ' + ([...plan.dbs.keys(), ...plan.texts].join(', ') || t.none));
  console.log(t.impact);
  console.log(t.preserve);
}
