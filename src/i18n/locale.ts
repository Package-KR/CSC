import { spawnSync } from 'node:child_process';

export type Language = 'ko' | 'en' | 'ja' | 'zh' | 'zh-Hant';

let current: Language = 'en';

// 현재 표시 언어 조회
export function language(): Language { return current; }

// 표시 언어 지정
export function setLanguage(lang: Language): void { current = lang; }

// 언어 코드와 중국어 표기 방식 판별
export function parseLanguage(tag: string): Language | undefined {
  const normalized = tag.trim().replace(/[.@].*$/, '').replaceAll('_', '-');
  let locale: Intl.Locale;
  try { locale = new Intl.Locale(normalized); } catch { return; }
  switch (locale.language) {
    case 'ko':
    case 'en':
    case 'ja':
      return locale.language;
    case 'zh':
      if (locale.script) return locale.script === 'Hant' ? 'zh-Hant' : 'zh';
      return ['TW', 'HK', 'MO'].includes(locale.region ?? '') ? 'zh-Hant' : 'zh';
  }
}

// macOS의 첫 번째 선호 언어 추출
export function firstAppleLanguage(output: string): string | undefined {
  return /^\s*\(\s*"?([a-zA-Z][\w-]*)"?\s*[,)]/.exec(output)?.[1];
}

// macOS 언어 설정 조회
function macLanguage(): string | undefined {
  if (process.platform !== 'darwin') return;
  const result = spawnSync('/usr/bin/defaults', ['read', '-g', 'AppleLanguages'], {
    encoding: 'utf8', timeout: 1000, maxBuffer: 16384,
  });
  if (result.status === 0) return firstAppleLanguage(result.stdout);
}

// 시스템과 터미널 설정에 따른 언어 선택
export function detectLanguage(
  readSystem: () => string | undefined = macLanguage,
  env: NodeJS.ProcessEnv = process.env,
): Language {
  const tag = readSystem() || env.LC_ALL || env.LC_MESSAGES || env.LANG ||
    Intl.DateTimeFormat().resolvedOptions().locale;
  return parseLanguage(tag) ?? 'en';
}
