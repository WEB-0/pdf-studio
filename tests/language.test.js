import test from 'node:test';
import assert from 'node:assert/strict';
import messages from '../js/lang-en.js';

test('Korean default, explicit language links and remembered choice', async () => {
  const original = Object.getOwnPropertyDescriptors(globalThis);
  try {
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => null } });
    globalThis.location = { search: '' };
    assert.equal((await import('../js/lang.js?default')).english, false);
    globalThis.location.search = '?lang=en';
    const { uiText } = await import('../js/lang.js?english');
    assert.equal(uiText('내려받기'), 'Download');
    assert.equal(uiText`‘${'한글 @1'}’의 다른 도구`, 'More tools in 한글 @1');
    globalThis.localStorage.getItem = () => 'en';
    globalThis.location.search = '';
    assert.equal((await import('../js/lang.js?saved')).english, true);
    globalThis.location.search = '?lang=ko';
    assert.equal((await import('../js/lang.js?korean')).uiText('내려받기'), '내려받기');
  } finally {
    for (const key of ['localStorage', 'location']) {
      if (original[key]) Object.defineProperty(globalThis, key, original[key]);
      else delete globalThis[key];
    }
  }
});

test('translated messages preserve template arguments', () => {
  const parameters = text => [...new Set(text.match(/@\d+/g) ?? [])].sort();
  for (const [key, value] of Object.entries(messages)) {
    assert.deepEqual(parameters(value), parameters(key), key);
  }
});
