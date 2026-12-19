#!/usr/bin/env node
import { join } from 'node:path';
import { homedir } from 'node:os';
import { parseArgs } from 'node:util';
import { spawnSync } from 'node:child_process';

import { pick } from './ui/picker.ts';
import { scan } from './sessions/inventory.ts';
import { cliText, usage } from './i18n/cli.ts';
import { codexHome, uuid } from './storage/files.ts';
import { cleanup, preview } from './sessions/cleanup.ts';
import { detectLanguage, parseLanguage, setLanguage } from './i18n/locale.ts';
import { showSessions, showPreview, confirm, terminalText } from './ui/terminal.ts';

// 표시 언어 설정과 명령행 옵션 검증
function options(args: string[]) {
  const index = args.findLastIndex(value => value === '--lang' || value.startsWith('--lang='));
  const tag = index < 0 ? undefined : args[index] === '--lang' ? args[index + 1] : args[index].slice(7);
  const requested = tag && parseLanguage(tag);
  setLanguage(requested || detectLanguage());
  if (index >= 0 && !requested) throw new Error(cliText().invalidLanguage);

  let values;
  try {
    values = parseArgs({
      args,
      options: {
        help: { type: 'boolean', short: 'h' },
        list: { type: 'boolean' },
        all: { type: 'boolean' },
        id: { type: 'string', multiple: true },
        'older-than': { type: 'string' },
        'dry-run': { type: 'boolean' },
        lang: { type: 'string' },
      },
    }).values;
  } catch {
    throw new Error(cliText().invalidFlags);
  }

  if (values.help) return values;
  const t = cliText();
  const age = values['older-than'];
  if ([values.list, values.all, values.id, age !== undefined].filter(Boolean).length > 1) {
    throw new Error(t.conflict);
  }
  if (age !== undefined && !/^[1-9]\d{0,5}d$/.test(age)) throw new Error(t.invalidAge);
  if (values.id?.some(id => !uuid.test(id))) throw new Error(t.invalidId);
  return values;
}

// 현재 사용자의 Codex와 ChatGPT 실행 여부 확인
function running(): boolean {
  if (process.platform !== 'darwin') throw new Error(cliText().platform);
  const check = spawnSync('/usr/bin/pgrep',
    ['-u', String(process.getuid!()), '-ix', 'Codex|codex-cli|codex-app-server|ChatGPT'],
    { encoding: 'utf8' });
  if (check.error || check.stderr.trim() || (check.status !== 0 && check.status !== 1)) {
    throw new Error(cliText().processCheck);
  }
  return check.status === 0;
}

// 관련 프로세스 실행 중 변경 차단
function assertIdle() {
  if (running()) throw new Error(cliText().busy);
}

// 세션 조회부터 정리 결과 출력까지의 실행 흐름
async function main() {
  const values = options(process.argv.slice(2));
  const t = cliText();
  if (values.help) return console.log(usage());
  const age = values['older-than'];
  const home = codexHome();
  const inventory = scan(home);
  const sessions = inventory.filter(s => !s.internal);
  const dryRun = values['dry-run'] ?? false;
  if (values.list) {
    showSessions(sessions);
    return console.log(t.count(sessions.length));
  }
  if (!sessions.length && !values.id) return console.log(t.empty);

  let ids: string[];
  if (values.id) ids = values.id;
  else if (age) {
    const before = Date.now() - Number.parseInt(age) * 86400000;
    ids = sessions.filter(s => s.updatedAt > 0 && s.updatedAt < before).map(s => s.id);
    if (!ids.length) return console.log(t.noMatch);
  } else if (values.all || dryRun) ids = sessions.map(s => s.id);
  else ids = await pick(sessions);
  if (!ids.length) return console.log(t.canceled);

  const plan = preview(home, inventory, new Set(ids));
  showPreview(home, plan, dryRun);
  if (dryRun) return console.log(t.dryDone);
  if (!await confirm(plan.selected.length, running)) return console.log(t.canceled);
  const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const;

  // 정리 도중 종료 신호를 받았을 때의 안내
  const defer = () => console.error(t.defer);
  for (const signal of signals) process.on(signal, defer);
  const result = await cleanup(home, join(homedir(), '.Trash'), plan.selected, assertIdle,
    path => console.log(t.backup + ' — ' + terminalText(path)))
    .finally(() => {
      for (const signal of signals) process.off(signal, defer);
    });
  console.log(t.moved(result.files));
  console.log(t.verified(result.sessions));
  console.log(t.reopen);
}

main().catch(error => {
  console.error('[' + cliText().error + '] ' + terminalText(error instanceof Error ? error.message : String(error)));
  process.exitCode = 1;
});
