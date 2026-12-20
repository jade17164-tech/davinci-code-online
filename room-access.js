// Firebase UID로 자리 주인을 검증한다. 권한 판정은 database.rules.json에서 한다.
export function seatId(uid) {
  if (!/^[\w-]{1,128}$/.test(uid || '')) throw new Error('로그인 정보를 확인해 주세요.');
  return 'p_' + uid;
}

// 자리와 번호를 한 번에 등록한다. 동시에 같은 번호를 고르면 서버가 두 번째 요청을 거절한다.
export function seatPatch(room, id, record, watching, capacity) {
  if (!room.inviteId || room.kickedList?.[id]) return;
  const member = {...record, instance:room.inviteId};
  if (watching) return {['spectators/'+id]:member};
  if (room.gameState !== 'waiting') return;
  const occupied = new Set(Object.values(room.players || {}).map(p=>p.slot));
  const count=capacity(room);
  const start=Array.from(id).reduce((n,c)=>(31*n+c.charCodeAt(0))%count,0);
  for (let n=0;n<count;n++) {
    const slot='s'+((start+n)%count);
    if (!room.slots?.[slot] && !occupied.has(slot)) {
      return {['players/'+id]:{...member,slot},['slots/'+slot]:id};
    }
  }
}

// 퇴장할 때 본인 자리만 변경한다. 전체 방 쓰기는 방장에게만 허용된다.
export function leavePatch(room, id) {
  const member = room.players?.[id];
  const patch = {['connections/'+id]:null};
  if (!member) patch['spectators/'+id] = null;
  else if (room.gameState === 'playing') {
    const field = 'players/'+id+'/';
    patch[field+'left'] = true;
    if (room.isGameOver) return patch;
    patch[field+'turn'] = patch[field+'unplacedPool'] = null;
    patch[field+'hand'] = (member.hand || []).map(t => ({...t,revealed:true}));
  } else {
    patch['players/'+id] = null;
    if (member.slot) patch['slots/'+member.slot] = null;
  }
  return patch;
}

export async function claimSeat({target, id, invite, identity, watch, capacity, seat, get, update, current}) {
  for (let retry=0;retry<6;retry++) {
    const room=(await get(target)).val();
    if (!current() || !room || !room.inviteId || room.kickedList?.[id]) return 'expired';
    if (room.players?.[id] || room.spectators?.[id]) return 'duplicate';
    const result=seat(room,invite,id,identity,watch,capacity);
    if (result.status!=='joined') return result.status;
    const record=(watch ? result.data.spectators : result.data.players)[id];
    const patch=seatPatch(room,id,record,watch,capacity);
    if (!patch) return 'full';
    try {
      await update(target,patch);
      return 'joined';
    } catch (error) {
      if (watch || !/permission.denied/i.test(error.code || error.message)) throw error;
      // 동시 입장 시 거절 응답보다 상대의 자리 갱신 알림이 늦게 올 수 있다.
      await new Promise(done=>setTimeout(done,60*(retry+1)));
      const next=(await get(target)).val();
      if (!next || next.inviteId!==invite.token) return 'expired';
      if (next.players?.[id] || next.spectators?.[id]) return 'duplicate';
      if (retry===5 && !next.slots?.[patch['players/'+id].slot] && next.gameState==='waiting') throw error;
    }
  }
  return 'full';
}

// 각자 본인 주사위만 제출한다. 판과 차수가 맞는 응답을 방장이 한 번씩 반영한다.
export function resolveVotes(room, host, now, applyDice) {
  if (!room?.dice || room.hostId!==host || room.turnOrder || room.isGameOver) return;
  let next=room;
  for (const [id,vote] of Object.entries(room.diceVotes || {})) {
    if (vote.step!==room.dice.step || (room.dice.rolls?.[id]?.length || 0)>=vote.step) continue;
    next=applyDice(next,{roundId:vote.roundId,step:vote.step,by:id,values:{[id]:vote.value},now}) || next;
  }
  if (next!==room) return next;
}
