// 한 판의 주사위 기록은 방에 보관한다. 같은 눈이 나온 그룹 안에서만 다음 눈을 비교한다.
export function rollDie() {
  const byte = new Uint8Array(1);
  do { crypto.getRandomValues(byte); } while (byte[0] >= 252);
  return 1 + byte[0] % 6;
}

export const ROLL_MS = 1450;
export function beginDice(dealt, now) {
  return {...dealt, turnOrder:null, dice:{step:1, deadline:now+12000}};
}

function compare(a,b) {
  for (let i=0; i<Math.min(a.length,b.length); i++) {
    if (a[i] !== b[i]) return a[i]-b[i];
  }
  return a.length-b.length;
}

export function standings(room) {
  const {step, rolls={}} = room.dice;
  const ids = Object.keys(room.players).filter(id=>!room.players[id].left);
  const scores = id => rolls[id] || [];
  const same = (id,depth) => ids.some(other=>other!==id &&
    !compare(scores(id).slice(0,depth),scores(other).slice(0,depth)));
  const pending = ids.filter(id=>scores(id).length < step && same(id,step-1));
  ids.sort((a,b)=>compare(scores(a),scores(b)));
  return {ids, pending, tied:ids.filter(id=>same(id,step))};
}

// 재전송/동시 탭/방장 교체에서도 판과 차수가 맞는 최초의 입력만 반영한다.
// 트랜잭션 재시도 시에는 최초에 굴린 값을 그대로 사용한다.
export function applyDice(room, {roundId, step, by, values, now, automatic=false}) {
  if (!room || room.gameState!=='playing' || room.isGameOver || room.turnOrder ||
      room.roundId!==roundId || room.dice?.step!==step || !room.players?.[by] || room.players[by].left) return;
  if (room.dice.againAt>now) return;
  const {pending,ids} = standings(room);
  const dice = {...room.dice, rolls:{...room.dice.rolls}};
  if (automatic && now < dice.deadline && pending.length && ids.length>1) return;
  let changed = false;
  for (const id of pending) {
    if (!automatic && id!==by && !(room.level && by==='human' && /^bot\d*$/.test(id))) continue;
    const n = values[id];
    if (!Number.isInteger(n) || n<1 || n>6) continue;
    dice.rolls[id]=[...(dice.rolls[id]||[]),n];
    changed = true;
  }
  if (!changed && pending.length && ids.length>1) return;
  const next = {...room,dice};
  const result = standings(next);
  if (result.pending.length && ids.length>1) return next;
  if (result.tied.length) {
    dice.step++;
    dice.deadline=now+ROLL_MS+8000;
    dice.againAt=now+ROLL_MS+350;
  } else {
    // Firebase에 저장된 객체 키의 순서와 상관없이 모든 기기가 같은 좌석 순서를 쓴다.
    next.turnOrder=[...result.ids,...Object.keys(room.players).filter(id=>room.players[id].left)];
    next.turnIndex=0;
    dice.endsAt=now+ROLL_MS+3000;
  }
  return next;
}
