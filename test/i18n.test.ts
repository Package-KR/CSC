import { test } from 'node:test';
import { strict as assert } from 'node:assert';

import { cliText } from '../src/i18n/cli.js';
import { detectLanguage, firstAppleLanguage, parseLanguage, setLanguage } from '../src/i18n/locale.js';

test('macOS language takes precedence even when the shell uses C or another language', () => {
  assert.equal(firstAppleLanguage('(\n    "ko-KR",\n    "en-US"\n)'), 'ko-KR');
  assert.equal(firstAppleLanguage('(ja, en)'), 'ja');
  assert.equal(firstAppleLanguage('(\n "zh-Hant-TW"\n)'), 'zh-Hant-TW');
  assert.equal(firstAppleLanguage('(\n)'), undefined);
  assert.equal(firstAppleLanguage('unavailable'), undefined);
  assert.equal(detectLanguage(() => 'ko-KR', { LC_ALL: 'C.UTF-8' }), 'ko');
  assert.equal(detectLanguage(() => 'ja-JP', { LANG: 'zh_CN' }), 'ja');
  assert.equal(detectLanguage(() => 'fr-FR', { LANG: 'ko_KR' }), 'en');
});

test('terminal locale fallback respects precedence, encoding and script variants', () => {
  // 시스템 언어를 조회하지 못한 상황 재현
  const missing = () => undefined;
  assert.equal(detectLanguage(missing, { LC_ALL: 'zh_HK.UTF-8', LC_MESSAGES: 'ja', LANG: 'ko' }), 'zh-Hant');
  assert.equal(detectLanguage(missing, { LC_MESSAGES: 'ja_JP.UTF-8', LANG: 'ko' }), 'ja');
  assert.equal(detectLanguage(missing, { LANG: 'ko_KR.UTF-8' }), 'ko');
  assert.equal(detectLanguage(missing, { LANG: 'C.UTF-8' }), 'en');
  assert.equal(detectLanguage(missing, { LANG: 'es_ES' }), 'en');
  for (const tag of ['zh', 'ZH_CN', 'zh-Hans', 'zh-SG', 'zh-Hans-TW']) assert.equal(parseLanguage(tag), 'zh');
  for (const tag of ['zh-Hant', 'zh_TW', 'zh-HK', 'zh_MO', 'zh-Hant-CN']) assert.equal(parseLanguage(tag), 'zh-Hant');
  assert.equal(parseLanguage('en_GB'), 'en');
  assert.equal(parseLanguage('not a locale'), undefined);
});

test('all locales provide confirmation, safety warnings and verification messages', () => {
  const variants = ['ko', 'en', 'ja', 'zh', 'zh-Hant'] as const;
  for (const lang of variants) {
    setLanguage(lang);
    const t = cliText();
    assert.match(t.chooseMode, /1 .+ 2 .+ Q /);
    assert.match(t.confirmPermanent(3), /DELETE/);
    assert.notEqual(t.deleted(1), t.moved(1));
    for (const value of Object.values(t)) {
      if (typeof value === 'function') {
        for (const count of [0, 1, 234]) assert.ok(value(count).includes(String(count)));
      } else assert.ok(value.trim());
    }
    if (lang === 'en') {
      assert.equal(t.count(1), '1 local session');
      assert.equal(t.count(2), '2 local sessions');
    }
  }
});
