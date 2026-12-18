import { test } from 'node:test';
import assert from 'node:assert/strict';
import { expireMembers, offlineSince, GRACE_MS } from '../../presence.js';

const dropped = 1000000;
const deadline = dropped + GRACE_MS;
function room() {
  return {
    gameState:'playing', hostId:'a', turnIndex:0,
    players:{
      a:{name:'A',hand:[{num:2,revealed:false}],turn:{drawnId:'b8'},unplacedPool:[{id:'b8'}]},
      b:{name:'B',hand:[{num:1,revealed:false}]}
    },
    connections:{a:{first:dropped},b:{other:true}}
  };
}

test('끊긴 동안 패, 배치 대기 타일, 차례, 방장 유지', () => {
  const data=room(), before=structuredClone(data);
  assert.equal(expireMembers(data,deadline-1),undefined);
  assert.deepEqual(data,before);
});
test('복귀 후 이전 연결 종료가 늦게 도착해도 새 연결을 보존', () => {
  const data=room();
  data.connections.a={newer:true,older:dropped};
  assert.equal(offlineSince(data,'a'),0);
  assert.equal(expireMembers(data,deadline+1),undefined);
  assert.equal(data.players.a.hand[0].revealed,false);
});
test('마지막 연결 종료 시각을 기준으로 유예 시간이 지난 사람만 퇴장', () => {
  const data=room();
  data.connections.a.second=dropped+5000;
  assert.equal(expireMembers(data,deadline),undefined);
  const result=expireMembers(data,deadline+5000);
  assert.equal(result.players.a.left,true);
  assert.equal(result.players.a.hand[0].revealed,true);
  assert.equal(result.players.a.unplacedPool,undefined);
  assert.equal(result.players.b.hand[0].revealed,false);
  assert.equal(expireMembers(data,deadline+6000),undefined);
});
test('대기실과 관전 자리는 유예 후 정리하고 마지막 사람까지 나가면 방 정리', () => {
  const data=room();
  data.gameState='waiting';
  data.spectators={s:{name:'관전'}};
  data.connections.s={third:dropped};
  const result=expireMembers(data,deadline);
  assert.deepEqual(Object.keys(result.players),['b']);
  assert.deepEqual(result.spectators,{});
  result.connections.b.other=dropped;
  assert.equal(expireMembers(result,deadline),null);
});
test('기존 방의 연결 정보 없는 참가자를 임의로 퇴장시키지 않음', () => {
  const data=room();
  delete data.connections;
  assert.equal(expireMembers(data,deadline),undefined);
});
