// 같은 자리라도 휴대폰의 이전 연결과 새 연결은 별개다. 늦게 도착한 종료 알림은
// 그 연결만 마감하며, 손패·차례·관전 여부를 직접 수정하지 않는다.
export const GRACE_MS = 180000;

// 같은 코드로 방이 다시 만들어지거나 확인 창을 열어 둔 사이 참가자가
// 바뀌어도, 최신 방의 내 자리만 지운다. Firebase가 재시도할 수 있다.
export function roomAfterExit(room, id, inviteId) {
  if (!room || (inviteId && room.inviteId !== inviteId)) return;
  const player = room.players?.[id];
  if ((!player || player.left) && !room.spectators?.[id]) return;

  if (room.hostId === id) {
    const next = Object.keys(room.players || {}).find(pid => pid !== id && !room.players[pid].left);
    if (!next) return null;
    room.hostId = next;
    room.lastLog = '방장이 나가서 새로운 방장에게 권한이 위임되었습니다.';
  }
  dropSeat(room, id);
  return room;
}

// 진행 중인 판은 자리 순서와 손패를 지킨다. 아직 놓지 않은 패가 진행을 막지는 않게 한다.
function dropSeat(room, id) {
  const player = room.players?.[id];
  delete room.connections?.[id];
  delete room.spectators?.[id];
  if (player && room.gameState === 'playing') {
    player.left = true;
    player.hand = (player.hand || []).map(t => ({ ...t, revealed: true }));
    delete player.turn;
    delete player.unplacedPool;
  } else {
    if (player?.slot && room.slots?.[player.slot] === id) delete room.slots[player.slot];
    delete room.players?.[id];
  }
}

export function offlineSince(room, id) {
  const states = Object.values(room.connections?.[id] || {});
  if (!states.length || states.includes(true)) return 0;
  return Math.max(0, ...states.filter(Number.isFinite));
}

function members(room) {
  return Object.keys(room.connections || {}).filter(id =>
    (room.players?.[id] && !room.players[id].left) || room.spectators?.[id]);
}

// 트랜잭션이 재시도될 때마다 최신 상태로 판정한다. 도중에 돌아온 자리는 건드리지 않는다.
export function expireMembers(room, now) {
  if (!room) return;
  let changed = false;
  for (const id of members(room)) {
    const since = offlineSince(room, id);
    if (!since || now - since < GRACE_MS) continue;
    changed = true;
    const player = room.players?.[id];
    dropSeat(room, id);
    if (!player) continue;
    room.lastLog = (player.name || '참가자') + ' 님의 재접속 대기 시간이 끝났어요.';
  }
  if (!changed) return;
  if (!Object.values(room.players || {}).some(p => !p.left) && !Object.keys(room.spectators || {}).length) return null;
  return room;
}

export function createPresence({db, ref, onValue, onDisconnect, push, set, serverTimestamp, runTransaction}) {
  let online = false, offset = 0, seat, generation = 0, connecting = false;
  let rooms = {}, timer, retry, disconnect, profilePending = false, scheduledAt = Infinity;
  const status = document.getElementById('connection-status');
  const blocker = document.getElementById('connection-wait');
  blocker.addEventListener('cancel', event => event.preventDefault());
  const now = () => Date.now() + offset;

  function display() {
    const blocked = profilePending || (seat && (!online || connecting));
    if (blocked && !blocker.open) blocker.showModal();
    if (!blocked && blocker.open) blocker.close();
    const room = seat && rooms[seat.room];
    const away = room && Object.keys(room.players || {}).filter(id =>
      id !== seat.id && !room.players[id].left && offlineSince(room,id));
    status.hidden = !away?.length || !!blocked || room.isGameOver;
    if (!status.hidden) {
      const name = room.players[away[0]].name || '상대';
      status.textContent = (away.length === 1 ? name + ' 님' : away.length + '명') + ' 재접속 대기 중';
    }
  }

  function schedule() {
    const current = seat;
    const room = current && rooms[current.room];
    if (!online || !room) { clearTimeout(timer); scheduledAt = Infinity; return; }
    let next = Infinity;
    const host = room.hostId===current.id;
    const candidate = !host && room.players?.[current.id] && !room.players[current.id].left;
    for (const id of host ? members(room) : candidate ? [room.hostId] : []) {
      if (id === current.id) continue;
      const since=offlineSince(room,id);
      if (since) next=Math.min(next,since + GRACE_MS - now());
    }
    if (next === Infinity) { clearTimeout(timer); scheduledAt = Infinity; return; }
    const delay = next <= 0 ? 1200 : next + 50;
    if (scheduledAt <= Date.now() + delay) return;
    clearTimeout(timer);
    scheduledAt = Date.now() + delay;
    timer = setTimeout(async () => {
      scheduledAt = Infinity;
      if (!online || current!==seat) return;
      const latest=rooms[current.room];
      if (latest && latest.inviteId===room.inviteId) {
        const path='rooms/'+current.room;
        if (latest.hostId===current.id) {
          await runTransaction(ref(db,path), data => {
            if (online && current===seat && data?.hostId===current.id && data.inviteId===room.inviteId) {
              return expireMembers(data,now());
            }
          },{applyLocally:false}).catch(()=>{});
        } else if (candidate && latest.hostId===room.hostId) {
          // 서버가 이전 방장의 연결 종료 시각과 유예 시간을 다시 확인한다.
          const since=offlineSince(latest,latest.hostId);
          if (since && now()-since>=GRACE_MS) {
            await set(ref(db,path+'/hostId'),current.id).catch(()=>{});
          }
        }
      }
      schedule();
    }, Math.min(delay,2147483647));
  }

  async function register() {
    if (!online || !seat) return;
    const epoch = ++generation;
    const path = 'rooms/' + seat.room + '/connections/' + seat.id;
    const parent = ref(db,path);
    const key = push(parent).key;
    const hook = onDisconnect(ref(db,path + '/' + key));
    disconnect = hook;
    try {
      await hook.set(serverTimestamp());
      if (epoch !== generation) return;
      // 이전 탭이 뒤늦게 끊겨도 새 연결의 true는 유지된다.
      await set(parent,{[key]:true,current:key});
      if (epoch !== generation) return;
      connecting = false;
      display();
    } catch (error) {
      if (epoch !== generation) return;
      console.warn('재접속 등록 실패',error.code);
      connecting = false;
      display();
      retry = setTimeout(register,10000);
    }
  }

  onValue(ref(db,'.info/serverTimeOffset'), snap => { offset = Number(snap.val()) || 0; schedule(); });
  onValue(ref(db,'.info/connected'), snap => {
    online = snap.val() === true;
    generation++;
    clearTimeout(retry);
    if (!online && seat) connecting = true;
    if (online) register();
    display();
    schedule();
  });
  const resume = () => {
    if (document.hidden) return;
    display();
    schedule();
  };
  window.addEventListener('pageshow',resume);
  document.addEventListener('visibilitychange',resume);
  return {
    now,
    sync(all) {
      rooms = all;
      if (!Object.keys(all).length) { clearTimeout(timer); scheduledAt = Infinity; }
      display();
      schedule();
    },
    waitForProfile(wait) { profilePending = wait; display(); },
    enter(room,id) {
      if (seat?.room === room && seat.id === id) return;
      seat = {room,id};
      connecting = !online;
      display();
      schedule();
      register();
    },
    leave() {
      generation++;
      clearTimeout(retry);
      disconnect?.cancel().catch(() => {});
      disconnect = seat = null;
      clearTimeout(timer);
      scheduledAt = Infinity;
      connecting = false;
      display();
    }
  };
}
