import { stripVTControlCharacters } from 'node:util';
import { createInterface } from 'node:readline/promises';

import { cliText } from '../i18n/cli.ts';
import { language } from '../i18n/locale.ts';
import { pickerText } from '../i18n/picker.ts';
import { projectTabs } from './projects.ts';

import type { Key } from 'node:readline';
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
  for (const project of projectTabs(sessions).flat()) {
    const name = terminalText(project.name) || pickerText().missing;
    for (const s of project.sessions) {
      const date = new Date(s.updatedAt);
      const day = s.updatedAt && Number.isFinite(date.getTime()) ? format.format(date) : t.noDate;
      const title = terminalText(s.title).slice(0, 90) || t.untitled;
      console.log(s.id, day, s.archived ? t.archived : t.active, title + '  (' + name + ')');
      if (s.cwd) console.log('  ' + terminalText(s.cwd));
    }
  }
}

// 삭제 방식 선택과 방식별 최종 확인
export async function chooseDeletion(
  count: number, ask: (message: string) => Promise<string | null>,
): Promise<DeletionMode | 'back' | undefined> {
  const t = cliText();
  for (;;) {
    const input = await ask(t.chooseMode + ' [1] › ');
    if (input === null) return 'back';
    const choice = input.trim();
    if (choice && choice !== '1' && choice !== '2') return;
    const permanent = choice === '2';
    const answer = await ask(permanent ? t.confirmPermanent(count) + ' › ' : t.confirm(count) + ' [y/N] ');
    if (answer === null) continue;
    if (permanent) return answer === 'DELETE' ? 'permanent' : undefined;
    return /^(y|yes)$/i.test(answer.trim()) ? 'trash' : undefined;
  }
}

// 관련 앱 종료 확인과 사용자 동의 요청
export async function confirm(count: number, running: () => boolean, interactive: boolean) {
  const t = cliText();
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error(t.noTty);
  if (process.env.CODEX_THREAD_ID || process.env.CODEX_SESSION_ID) throw new Error(t.insideCodex);
  const prompt = createInterface({ input: process.stdin, output: process.stdout, escapeCodeTimeout: 80 });

  // Esc는 이전 화면으로 복귀하고 Q와 Ctrl+C는 정리 취소
  async function ask(message: string) {
    const controller = new AbortController();
    // 정리 취소 시 입력 중인 답변 폐기
    const cancel = () => controller.abort('cancel');
    // 방향키와 단독 Esc 입력 구분
    const onKey = (_: string, key: Key) => {
      if (key.name === 'escape') controller.abort('back');
      if (key.name === 'q' && !key.ctrl && !key.meta) cancel();
    };
    process.stdin.on('keypress', onKey);
    prompt.once('SIGINT', cancel);
    try {
      return await prompt.question(message, { signal: controller.signal });
    } catch (error) {
      if (controller.signal.aborted) return controller.signal.reason === 'back' ? null : 'q';
      throw error;
    } finally {
      process.stdin.off('keypress', onKey);
      prompt.off('SIGINT', cancel);
    }
  }

  try {
    if (interactive) console.log('Esc ' + pickerText().back);
    while (running()) {
      const input = await ask(t.quit + ' › ');
      if (input === null) return 'back';
      if (input.trim()) return;
    }
    return await chooseDeletion(count, ask);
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
    const labels = pickerText();
    for (const [index, projects] of projectTabs(plan.selected).entries()) {
      if (!projects.length) continue;
      const count = projects.reduce((sum, project) => sum + project.sessions.length, 0);
      console.log('  ' + (index ? labels.archived : labels.active) + ' ' + labels.count(count));
      for (const project of projects) {
        const name = terminalText(project.name) || labels.missing;
        for (const s of project.sessions) {
          console.log('    ' + (terminalText(s.title) || t.untitled) + '  (' + name + ')');
        }
      }
    }
  }
  const size = (plan.files.reduce((n, file) => n + file.size, 0) / 1024 ** 2).toFixed(2);
  console.log('\n' + t.count(plan.selected.length) + ' / ' + t.archivedCount(plan.selected.filter(s => s.archived).length));
  console.log(t.files(plan.files.length) + ' (' + size + ' MiB)');
  if (dryRun) console.log(t.stores + ' — ' + ([...plan.dbs.keys(), ...plan.texts].join(', ') || t.none));
  console.log(t.impact);
  console.log(t.preserve);
}
