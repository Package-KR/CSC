import { readFileSync } from 'node:fs';

// 배포 대상 커밋에서 가장 큰 버전 변경을 선택
export function releaseType(messages: readonly string[]) {
  let bump: 'none' | 'patch' | 'minor' = 'none';
  for (const message of messages) {
    const header = /^([a-z][a-z0-9-]*)(?:\([^()\r\n]+\))?(!)?:[ \t]+\S/i.exec(message);
    if (header?.[2] || /^BREAKING[ -]CHANGE:/m.test(message)) return 'major';

    const type = header?.[1].toLowerCase();
    if (type === 'feat') bump = 'minor';
    if (type === 'fix' && bump === 'none') bump = 'patch';
  }
  return bump;
}

if (import.meta.main) {
  console.log(releaseType(readFileSync(0, 'utf8').split('\0')));
}
