import test from 'node:test';
import assert from 'node:assert/strict';
import {flagged} from '../../scripts/check-keys.mjs';

const detected = (text, path='index.html') => flagged(path, Buffer.from(text));
test('Firebase 웹 키도 운영 파일과 모의 화면 모두에서 차단한다', () => {
  const value = 'AIza' + 'x'.repeat(35);
  for (const file of ['index.html', 'prototype/sim/versions/before.html', 'script.js']) {
    assert.ok(detected('const firebaseConfig = {apiKey: "'+value+'"}',file));
    assert.ok(detected(value,file));
  }
  assert.ok(flagged('index.html',Buffer.from('\ufeff'+value,'utf16le')));
});
test('음성 및 AI 토큰, 헤더, 개인 키와 로컬 설정 파일을 차단한다', () => {
  for (const prefix of ['sk-proj-', 'sk_', 'hf_', 'ghp_', 'Bearer ', 'xi-api-key: ', 'CLIENT_SECRET=', 'FIREBASE_API_KEY=', '"apiKey":"']) {
    assert.ok(detected(prefix+'x'.repeat(42)));
  }
  assert.ok(detected('-----BEGIN '+'PRIVATE KEY-----'));
  for (const name of ['.env','.env.production','test/.env.local','firebase-adminsdk-fixture.json','id.pem','serviceAccount.json','a.pfx']) {
    assert.ok(detected('',name));
  }
  assert.ok(detected('API_KEY=' + 'a'.repeat(23),'.env.example'));
});
test('빈 설정 예시와 음성 파일 경로를 허용한다', () => {
  assert.equal(detected('API_KEY=','.env.example'),false);
  assert.equal(detected('audio/dash/guide/dot/notes.mp3'),false);
  assert.equal(detected('const firebaseConfig = {};'),false);
});

import {makeIndex,publicAsset} from '../../scripts/build-pages.mjs';

test('배포할 때 빈 키와 다른 프로젝트 키를 거절하고 오류에 원문을 넣지 않는다', () => {
  const src = 'const firebaseConfig = {\n};';
  for (const value of ['',undefined,'sk-'+ '0'.repeat(27),'AIza'+'0'.repeat(35)]) {
    assert.throws(()=>makeIndex(src,value), error => error.message === '등록된 Firebase 웹 키만 사용할 수 있습니다.');
  }
});
test('공개 사이트에서 테스트 페이지, 설정과 키 파일을 제외한다', () => {
  for (const name of ['index.html','audio/dash/guide/dot/notes.mp3','icons/dot.glb','vendor/three.r128.min.js','guide.js']) {
    assert.ok(publicAsset(name));
  }
  for (const name of ['prototype.html','prototype/sim/versions/before.html','scripts/check-keys.mjs','.env','icons/service-account.json','audio/tmp.key']) {
    assert.equal(publicAsset(name),false);
  }
});
