import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {rules} from '../../scripts/room-rules.mjs';
import {seatId,seatPatch,leavePatch,claimSeat,resolveVotes} from '../../room-access.js';
import {roomAfterExit} from '../../presence.js';
import {seatInvitee} from '../../invite.js';
import {applyDice} from '../../dice-order.js';

const invite={token:'a'.repeat(24),gameMode:'classic',tileSetting:'auto'};
const identity={name:'참가자',accountId:'user'};
const make=()=>({
  gameState:'waiting',inviteId:invite.token,gameMode:'classic',tileSetting:'auto',
  hostId:'p_host',players:{p_host:{slot:'s0',name:'방장'}},slots:{s0:'p_host'}
});

test('배포 규칙과 원본 일치, 상위 경로 전체 쓰기 없음',()=>{
  const artifact=JSON.parse(readFileSync(new URL('../../database.rules.json',import.meta.url),'utf8'));
  assert.deepEqual(artifact,{rules});
  for (const node of [rules,rules.users,rules.rooms]) assert.equal(node['.write'],undefined);
  assert.equal(rules.users['.read'],undefined);
});

test('자리에는 인증 UID만 사용하며 경로 문자는 허용하지 않는다',()=>{
  assert.equal(seatId('a9-B_C'),'p_a9-B_C');
  for (const uid of [null,undefined,'','x.y','a/b','x#','!','a'.repeat(129)]) assert.throws(()=>seatId(uid));
});

test('일반 참가자의 입장과 퇴장 요청은 자기 자리만 포함한다',()=>{
  const room=make(), id=seatId(identity.accountId);
  const patch=seatPatch(room,id,identity,false,()=>4);
  const record=patch['players/'+id];
  assert.equal(record.instance,invite.token);
  assert.equal(patch['slots/'+record.slot],id);
  assert.equal(Object.keys(patch).length,2);
  room.players[id]=record;
  room.slots[record.slot]=id;
  assert.deepEqual(leavePatch(room,id),{['players/'+id]:null,['connections/'+id]:null,['slots/'+record.slot]:null});
  assert.deepEqual(roomAfterExit(room,'p_host',invite.token).slots,{[record.slot]:id});
  assert.equal(room.hostId,id);
});

test('동시 참가로 자리가 겹치면 비어 있는 다른 자리만 다시 요청한다',async()=>{
  const room=make(),id='p_user';
  let count=0;
  const status=await claimSeat({id,invite,identity,watch:false,capacity:()=>4,seat:seatInvitee,
    current:()=>true,get:async()=>({val:()=>structuredClone(room)}),update:async(_,patch)=>{
      const slot=patch['players/'+id].slot;
      assert(!room.slots[slot]);
      if (++count===1) {
        room.slots[slot]='p_rival';
        room.players.p_rival={slot};
        throw new Error('PERMISSION_DENIED');
      }
    }});
  assert.equal(status,'joined');
  assert.equal(count,2);
});

test('같은 코드로 재생성된 방, 강퇴, 계정 변경, 중복 참가를 거절한다',async()=>{
  const room=make();
  const join=async(current=true)=>claimSeat({id:'p_user',invite,identity,watch:false,capacity:()=>4,
    seat:seatInvitee,current:()=>current,get:async()=>({val:()=>room}),update:()=>assert.fail('쓰기 금지')});
  assert.equal(await join(false),'expired');
  room.inviteId='b'.repeat(24);
  assert.equal(await join(),'expired');
  room.inviteId=invite.token;
  room.kickedList={p_user:true};
  assert.equal(await join(),'expired');
  delete room.kickedList;
  room.spectators={p_user:identity};
  assert.equal(await join(),'duplicate');
});

test('방장만 현재 판의 유효한 주사위를 한 번 반영한다',()=>{
  const room=make();
  room.players.p_user=identity;
  Object.assign(room,{gameState:'playing',roundId:'first',dice:{step:1},diceVotes:{
    p_user:{roundId:'first',step:1,value:5},p_host:{roundId:'old',step:1,value:1}
  }});
  assert.equal(resolveVotes(room,'p_user',1,applyDice),undefined);
  const voted=resolveVotes(room,'p_host',1,applyDice);
  assert.deepEqual(voted.dice.rolls,{p_user:[5]});
  assert.equal(resolveVotes(voted,'p_host',2,applyDice),undefined);
  assert.equal(room.dice.rolls,undefined);
});
