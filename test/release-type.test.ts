import { test } from 'node:test';
import { strict as assert } from 'node:assert';

import { releaseType } from '../.github/scripts/release-type.js';

test('breaking changes take priority regardless of the commit type', () => {
  for (const message of [
    'feat!: remove a flag',
    'refactor!: change the API',
    'fix(cli)!: change the output',
    'chore: migrate configuration\n\nBREAKING CHANGE: remove old keys',
    'feat: replace an option\n\nBREAKING-CHANGE: remove the old option',
  ]) {
    assert.equal(releaseType(['feat: add a command', message, 'fix: handle empty input']), 'major');
  }
});

test('features outrank fixes regardless of commit order', () => {
  assert.equal(releaseType(['feat: add a command', 'fix: typo']), 'minor');
  assert.equal(releaseType(['fix: typo', 'feat(cli): add a command', 'docs: update usage']), 'minor');
  assert.equal(releaseType(['fix: typo', 'fix: handle empty input']), 'patch');
});

test('maintenance commits and examples in the body do not trigger a release', () => {
  assert.equal(releaseType([]), 'none');
  assert.equal(releaseType([
    'docs: update README\n\nfeat!: example\nfix: example',
    'style: align labels', 'chore: update workflow', 'refactor: simplify parsing', 'test: add coverage',
    'Merge pull request #7', 'An example of BREAKING CHANGE: in prose',
  ]), 'none');
});
