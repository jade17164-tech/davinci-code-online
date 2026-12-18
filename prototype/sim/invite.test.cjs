// node --test prototype/sim/invite.test.cjs
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {newInviteId, parseInvite, seatInvitee} = require('../../invite.js');

const token = newInviteId();
const invite = parseInvite('#invite=classic_auto_0123.' + token);
const room = {gameMode:'classic',tileSetting:'auto',gameState:'waiting',inviteId:token,
  players:{a:{accountId:'host',team:'A'}}};
const join = (data, spectate=false, link=invite) =>
  seatInvitee(data,link,'new',{accountId:'friend'},spectate,()=>2);

test('초대는 게임 모드, 시작 타일, 앞자리 0을 포함한 방 코드와 방 식별자를 유지', () => {
  assert.equal(invite.code,'0123');
  assert.equal(invite.key,'classic_auto_0123');
  assert.equal(join(room).data.players.new.accountId,'friend');
  assert.equal(join({...room,inviteId:newInviteId()}).status,'expired');
  assert.equal(join({...room,tileSetting:'3'}).status,'expired');
  assert.equal(join({...room,gameMode:'expanded'}).status,'expired');
  assert.equal(join({...room,players:{}}).status,'expired');
  assert.equal(join(null).status,'expired');
});
test('형식이 맞지 않는 링크 거부', () => {
  for (const name of ['classic_auto_123','team_6_0123','other_3_0123','../classic_auto_0123']) {
    assert.equal(parseInvite('#invite=' + name + '.' + token),null);
  }
  assert.equal(parseInvite('#invite=classic_auto_0123'),null);
});
test('만석이거나 시작한 방은 동의한 경우만 관전, 동일 계정 중복 입장 거부', () => {
  const full = join(room).data;
  assert.equal(join(full).status,'duplicate');
  full.players.new.accountId = 'another';
  assert.equal(join(full).status,'full');
  assert.equal(join(full,true).data.spectators.new.accountId,'friend');
  assert.equal(join({...room,gameState:'playing'}).status,'playing');
  assert.equal(room.players.new, undefined);
});
test('팀전은 인원이 적은 팀에 참가', () => {
  const link = parseInvite('#invite=team_auto_0123.' + token);
  const result = join({...room,gameMode:'team'},false,link);
  assert.equal(result.data.players.new.team,'B');
});
