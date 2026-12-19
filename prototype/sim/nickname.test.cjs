const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '../../index.html'), 'utf8');
const source = html.slice(html.indexOf('const NICKNAME_ADJECTIVES'), html.indexOf('// ---- 세션 저장/복구'));

function fixture() {
  const inputs = {};
  const cache = new Map();
  const math = Object.create(Math);
  const document = { getElementById(id) {
    return inputs[id] ??= {
      id, value: '', classList: { toggle() {} },
      setCustomValidity(message) { this.error = message; },
      get validity() { return { valid: !this.error }; },
      focus() {},
      setAttribute(key, value) { this[key] = value; },
      addEventListener(event, fn) { this[event] = fn; }
    };
  } };
  const sessionStorage = { getItem: key => cache.get(key), setItem: (key, value) => cache.set(key, value) };
  const api = vm.runInNewContext(source + '\n({newNickname, getSuggestedNickname, nicknameLength, NICKNAME_ADJECTIVES, NICKNAME_ANIMALS})',
    { document, sessionStorage, Math: math, roomFace: () => '<svg></svg>' });
  return { ...api, inputs, cache, math };
}

for (const id of ['auth-nickname-input', 'setup-nickname-input']) {
  test(id + ' 공백 포함 8자 제한과 한글·이모지 조합', () => {
    const { inputs, newNickname } = fixture();
    const input = inputs[id];
    input.value = '여행하는 고슴도치';
    input.input();
    const counter = inputs[id === 'auth-nickname-input' ? 'nickname-count' : 'setup-count'];
    assert.equal(counter.textContent, '9 / 8');
    assert.equal(newNickname(id), null);
    assert.match(input.error, /8자/);
    const error = inputs[id.replace('-input', '-error')];
    assert.match(error.textContent, /1자 줄여/);
    assert.equal(input['aria-invalid'], 'true');
    for (const name of ['여행하는 오징어', '가나다라마바사👩‍💻']) {
      input.value = ' ' + name.normalize('NFD') + ' ';
      input.input();
      assert.equal(input.error, '');
      assert.equal(error.textContent, '');
      assert.equal(input['aria-invalid'], 'false');
      assert.equal(newNickname(id), name);
      assert.equal(counter.textContent, '8 / 8');
    }
  });
}

test('빈 닉네임은 예전 9자 추천을 교체하고, 한 세션에서 같은 추천을 사용한다', () => {
  const { cache, newNickname, nicknameLength } = fixture();
  cache.set('davinci_suggested_nickname', '여행하는 고슴도치');
  const name = newNickname('auth-nickname-input');
  assert.ok(name && nicknameLength(name) <= 8);
  assert.equal(newNickname('setup-nickname-input'), name);
});

test('모든 수식어와 동물 조합을 8자 이내로 추천하고 동물 이름을 보존한다', () => {
  const { cache, math, getSuggestedNickname, nicknameLength, NICKNAME_ADJECTIVES: prefixes, NICKNAME_ANIMALS: animals } = fixture();
  prefixes.forEach((prefix, i) => animals.forEach((animal, j) => {
    cache.clear();
    const values = [(i + .5) / prefixes.length, (j + .5) / animals.length];
    math.random = () => values.shift();
    const name = getSuggestedNickname();
    assert.ok(nicknameLength(name) <= 8, name);
    assert.equal(name.replace(' ', ''), prefix + animal);
  }));
});
