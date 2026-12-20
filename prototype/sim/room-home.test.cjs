// node --test prototype/sim/room-home.test.cjs
// 방·인증 서비스에 연결하지 않고 실제 퇴장 처리와 늦게 도착하는 알림을 검증한다.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const { roomAfterExit, createPresence } = require('../../presence.js');
const { leavePatch } = require('../../room-access.js');
const { createRoomInvite } = require('../../invite.js');
const html = fs.readFileSync(path.join(__dirname,'../../index.html'),'utf8');
function section(from,to) {
  const start = html.indexOf(from), end = html.indexOf(to,start);
  assert.ok(start >= 0 && end > start, from);
  return html.slice(start,end);
}

const room = () => ({
  gameState:'waiting', inviteId:'first', hostId:'host',
  players:{host:{name:'방장'}, friend:{name:'친구'}}, spectators:{watch:{name:'관전자'}},
  connections:{host:{a:true}, friend:{b:true}, watch:{c:true}}
});

test('방장 위임은 남아 있는 사람에게만, 마지막 방장의 퇴장은 방 종료', () => {
  const data = room();
  data.players = {host:data.players.host, old:{left:true}, friend:data.players.friend};
  const next = roomAfterExit(data,'host','first');
  assert.equal(next.hostId,'friend');
  assert.equal(next.players.host,undefined);
  assert.equal(next.connections.host,undefined);
  assert.equal(roomAfterExit(next,'friend','first'),null);
});

test('플레이 도중 나가면 자리는 남고 패 공개, 차례·배치·연결 정리', () => {
  const data = room();
  data.gameState = 'playing';
  const me = data.players.friend;
  Object.assign(me,{hand:[{num:7}],turn:{drawnId:'t7'},unplacedPool:[{num:9}]});
  roomAfterExit(data,'friend','first');
  assert.equal(me.left,true);
  assert.equal(me.hand[0].revealed,true);
  assert.equal(me.turn,undefined);
  assert.equal(me.unplacedPool,undefined);
  assert.equal(data.connections.friend,undefined);
  assert.equal(data.hostId,'host');
  assert.equal(roomAfterExit(data,'friend','first'),undefined);
});

test('관전 종료는 다른 사람에게 영향을 주지 않고, 다시 만든 방에는 옛 퇴장을 적용하지 않음', () => {
  const data = room(), before = structuredClone(data);
  assert.equal(roomAfterExit(data,'watch','other'),undefined);
  assert.deepEqual(data,before);
  const next = roomAfterExit(data,'watch','first');
  assert.equal(next.spectators.watch,undefined);
  assert.equal(next.connections.watch,undefined);
  assert.deepEqual(next.players,before.players);
  assert.equal(roomAfterExit(next,'watch','first'),undefined);
  assert.equal(roomAfterExit(null,'watch','first'),undefined);
});

// 실제 경로에서 구독 해제와 홈 전환이 네트워크 응답보다 먼저 일어나는지 확인한다.
function harness() {
  const events = [];
  const node = {classList:{remove(){},add(){},contains:()=>false},close(){},focus(){},replaceChildren(){},style:{},querySelectorAll:()=>[]};
  const ctx = {
    roomRef:{key:'first'}, currentRoomKey:'first', rawRoomCode:'1720',
    myPlayerId:'friend', myAccountId:'uid', isHost:false, isSpectator:false, duel:null,
    stopCurrentRoom:()=>events.push('방 구독 해제'),
    presence:{leave:()=>events.push('연결 해제')},
    profileSubscriptions:new Map([['uid',()=>events.push('계정 해제')],['other',()=>events.push('상대 해제')]]),
    profileCache:{other:{}}, lastRoomSnapshotData:room(), roomAfterExit, leavePatch,
    confirmDialog:{open:false},
    showCustomConfirm:(text,msg,danger,ok)=>{ events.push(text); ctx.confirm=ok; },
    alert:msg=>events.push(msg),
    sessionStorage:{removeItem:key=>events.push('삭제 '+key)},
    botTimer:1, copyReset:2, clearTimeout:n=>events.push('타이머 '+n), clearTableFx(){},
    document:{body:node,getElementById:()=>node,querySelector:()=>node,querySelectorAll:()=>[]},
    window:{dispatchEvent:e=>events.push(e.type)}, Event, BASE_TITLE:'다빈치 코드',
    matchMedia:()=>({matches:false}), selectedLogMode:()=>'default', codeBoxRender:{},
    roomInvite:{close(){},openPending:()=>false}, cancelConfirmation(){}, closeGuess(){},
    resetLogTracking(){},setFeed(){}, gameScreenEl:node,waitingScreenEl:node,
    lobbyScreenEl:{classList:{remove:()=>events.push('홈')}},
    events
  };
  vm.runInNewContext([
    section('function clearSession()', 'function tryResumeSession()'),
    section('function listenToRoom(', 'function resetLogTracking()'),
    section('function exitLabel(', 'function updateWaitingRoomUI('),
    section('function withRoom(', 'function dealGame(')
  ].join('\n'),ctx);
  return ctx;
}

test('방 나가기 확인 즉시 로그인 유지, 방 구독·재접속 정보만 정리하고 홈으로 이동', async () => {
  const ctx = harness();
  const tx = Promise.withResolvers();
  let result;
  ctx.update = (ref,patch) => {
    result = patch;
    ctx.events.push('서버 요청');
    return tx.promise;
  };
  ctx.handleExitOrDestroyRoom();
  assert.deepEqual(ctx.events,['방 나가기']);
  const done = ctx.confirm();
  assert.deepEqual(result,{'players/friend':null,'connections/friend':null});
  assert.equal(ctx.roomRef,null);
  assert.equal(ctx.myPlayerId,'');
  assert.equal(ctx.myAccountId,'uid');
  assert.equal(ctx.lastRoomSnapshotData,null);
  assert.deepEqual([...ctx.profileSubscriptions.keys()],['uid']);
  for (const e of ['방 구독 해제','연결 해제','삭제 davinci_session','상대 해제','타이머 1','타이머 2','홈']) {
    assert.equal(ctx.events.filter(v=>v===e).length,1,e);
  }
  assert.equal(ctx.events.includes('계정 해제'),false);
  tx.resolve();
  await done;
});

test('이미 닫힌 방 재접속은 한 번만 안내한 뒤 홈으로 이동하고 동기 구독도 해제', () => {
  const ctx = harness();
  ctx.stopCurrentRoom = null;
  ctx.saveSession = () => {};
  ctx.onValue = (_,cb) => {
    cb({val:()=>null});
    cb({val:()=>null});
    return () => ctx.events.push('방 구독 해제');
  };
  ctx.listenToRoom(true);
  assert.deepEqual(ctx.events.filter(e=>/종료했어요|^홈$|방 구독 해제/.test(e)),
                   ['방장이 방을 종료했어요. 홈으로 돌아가요.','홈','방 구독 해제']);
  assert.equal(ctx.stopCurrentRoom,null);
});

test('같은 코드로 재입장해도 옛 방의 읽기 결과와 퇴장 실패는 새 방을 덮어쓰지 않음', async () => {
  const ctx = harness();
  const tx = Promise.withResolvers(), read = Promise.withResolvers();
  ctx.get = () => read.promise;
  ctx.update = () => tx.promise;
  const pending = ctx.withRoom(()=>assert.fail('이전 방 콜백 실행'));
  ctx.handleExitOrDestroyRoom();
  const done = ctx.confirm();
  const second = ctx.roomRef = {key:'first'};
  read.resolve({});
  tx.reject(new Error('퇴장 요청 실패'));
  await Promise.all([pending,done]);
  assert.equal(ctx.roomRef,second);
  assert.equal(ctx.events.some(e=>e.includes('연결 문제')),false);
});

test('이전 방 onDisconnect 등록이 늦게 끝나도 새 방에만 연결 상태를 기록', async t => {
  const status = {addEventListener(){}};
  const browser = {getElementById:()=>status, addEventListener(){}};
  for (const key of ['document','window']) {
    const old = Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{value:browser,configurable:true});
    t.after(()=>old ? Object.defineProperty(globalThis,key,old) : delete globalThis[key]);
  }
  const pending = Promise.withResolvers();
  const cancelled = [], writes = [];
  const p = createPresence({
    ref:(_,path)=>path, push:()=>({key:'hook'}), serverTimestamp:()=>123,
    onValue:(path,cb)=>cb({val:()=>path.endsWith('connected')}),
    onDisconnect:path=>({
      set:()=>path.includes('/old/') ? pending.promise : Promise.resolve(),
      cancel:async()=>cancelled.push(path)
    }),
    set:async path=>writes.push(path)
  });
  p.enter('old','a');
  p.leave();
  p.enter('new','b');
  pending.resolve();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(cancelled,['rooms/old/connections/a/hook']);
  assert.deepEqual(writes,['rooms/new/connections/b']);
  p.leave();
});

test('방 종료 후 늦게 만들어진 초대 링크는 새 방의 공유 화면을 덮지 않음', async t => {
  const elements = new Map();
  const document = {baseURI:'http://localhost/game/',getElementById(id) {
    if (!elements.has(id)) elements.set(id,{
      addEventListener(){}, showModal(){ this.open = true; }, close(){ this.open = false; }
    });
    return elements.get(id);
  }};
  for (const [key,value] of Object.entries({document,location:{hash:''},sessionStorage:{getItem(){}}})) {
    const old = Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{value,configurable:true});
    t.after(()=>old ? Object.defineProperty(globalThis,key,old) : delete globalThis[key]);
  }
  const delayed = Promise.withResolvers();
  let old = true;
  const invite = createRoomInvite({prepare:()=>old ? delayed.promise : {code:'2222',mode:'개인전'}});
  const share = invite.share();
  invite.close();
  old = false;
  await invite.share();
  delayed.resolve({code:'1111',mode:'개인전'});
  await share;
  assert.match(document.getElementById('invite-description').textContent,/2222/);
  invite.close();
  assert.equal(document.getElementById('invite-modal').open,false);
});
