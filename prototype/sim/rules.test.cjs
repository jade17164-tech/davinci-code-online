// node --test prototype/sim/rules.test.cjs
// 실제 게임의 함수만 불러오고 Firebase 대신 메모리에 기록한다.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const html = fs.readFileSync(path.join(__dirname, '../../index.html'), 'utf8');
function section(from, to) {
  const start = html.indexOf(from);
  const end = html.indexOf(to, start);
  assert.ok(start >= 0 && end > start, from);
  return html.slice(start, end);
}
const rules = [
  fs.readFileSync(path.join(__dirname, '../../dice-order.js'),'utf8').replaceAll('export ',''),
  section('function handleStartGame()', 'function updateGameUI('),
  section('window.insertTileAt =', '</script>')
].join('\n');
const tick = () => new Promise(resolve => setImmediate(resolve));
const tile = (num, revealed = false) => ({num, color:'black', id:'b_tile_' + num, revealed});

for (const logMode of ['default','beginner']) {
  test(logMode + ' 기록은 뽑기·배치와 추리·턴을 한 번씩 남기고 중요 안내만 설정에 따라 띄운다', () => {
    const popups = [], history = [];
    const ctx = {logMode, lastSeenLog:null, logHistoryList:history,
      renderLogHistory(){}, showLogModal:message => popups.push(message)};
    vm.runInNewContext(section('function initialPlacementPending(', 'function canAct(') +
      section('function resetLogTracking()', 'function renderLogHistory()'), ctx);
    const start = '게임이 시작되었습니다!';
    const hit = '달빛 곰 님이 [고래] 님의 1번째 타일을 [11](으)로 지목했습니다. 결과: 정답';
    const miss = hit.replace('정답','실패 (턴 종료)');
    const pass = '달빛 곰 님이 턴을 종료했습니다.';
    const placed = '달빛 곰 님이 뽑은 타일을 배치했습니다.';
    const room = {players:{bear:{}, whale:{unplacedPool:[tile(1)]}}};
    ctx.handleLogUpdate(start,room);
    ctx.handleLogUpdate('달빛 곰 님이 타일 배치 완료! 다음 타일을 배치하세요.',room);
    ctx.handleLogUpdate('달빛 곰 님이 모든 초기 타일 배치를 완료하고 게임에 참여했습니다!',room);
    assert.deepEqual(history,[start]);
    room.players.whale.unplacedPool = [];
    const logs = [
      '고래 님이 모든 초기 타일 배치를 완료하고 게임에 참여했습니다!',
      '달빛 곰 님이 모든 초기 타일 배치를 완료하고 게임에 참여했습니다!',
      '달빛 곰 님이 [검은색] 타일을 뽑았습니다. 패 사이의 [ + ] 버튼을 눌러 배치하세요.',
      placed, hit, pass, '달빛 곰 님이 [흰색] 타일을 뽑았습니다.', placed, miss
    ];
    for (const message of logs) {
      ctx.handleLogUpdate(message,room);
      ctx.handleLogUpdate(message,room); // 같은 방 상태가 다시 전달됨
    }
    assert.deepEqual(popups, logMode === 'default' ? [start] : []);
    assert.deepEqual(history, [
      start, '시작 패 배치 완료',
      '달빛 곰 · 검은 타일 뽑기', '달빛 곰 · 뽑은 타일 배치', hit, pass,
      '달빛 곰 · 흰 타일 뽑기', '달빛 곰 · 뽑은 타일 배치', miss
    ]);
  });
}

function setup(n = 2, tileSetting = 'auto', gameMode = n >= 5 ? 'expanded' : 'classic') {
  const players = {};
  for (let i = 0; i < n; i++) players['p'+i] = {name:'P'+i, team:i%2 ? 'B':'A', hand:[tile(i)]};
  const room = {gameState:'playing', roundId:'round-1', hostId:'p0', turnIndex:0, gameMode, tileSetting, players};
  const alerts = [];
  const ctx = {
    room, alerts, presence:{now:Date.now}, duel:null, roomRef:'rooms/test', currentRoomKey:'test', myPlayerId:'p0', myNickname:'P0',
    isHost:true, isSpectator:false, isGameOverHandled:false, hasDrawnThisTurn:false,
    lastRoomSnapshotData:room, isGuest:false, myAccountId:'u0', myStatsApplied:false,
    hasGuessedSuccessThisTurn:false, pendingPlacementTile:null, lastDrawnTileId:null,
    db:{}, ref:()=>'', alert:m=>alerts.push(m), performance,
    document:{getElementById:()=>({style:{},classList:{add(){},remove(){}}})},
    get:async () => {
      const copy = structuredClone(room);
      return {val:()=>copy, exists:()=>true};
    },
    set:async (_, data) => Object.assign(room, structuredClone(data)),
    runTransaction:async (target, fn) => {
      assert.equal(target,ctx.roomRef);
      const next = fn(structuredClone(room));
      if (next) Object.assign(room, structuredClone(next));
      return {committed:!!next};
    },
    update:async (_, updates) => {
      for (const [key, value] of Object.entries(updates)) {
        const parts = key.replace(/^rooms\/test\//,'').split('/');
        const leaf = parts.pop();
        let obj = room;
        for (const part of parts) obj = obj[part] ??= {};
        obj[leaf] = structuredClone(value);
      }
      ctx.pendingPlacementTile = room.players.p0.unplacedPool?.[0] ?? null;
    }
  };
  ctx.window = ctx;
  vm.runInNewContext(rules, ctx);
  return ctx;
}

for (const n of [2,3,4,5,6]) for (const size of ['auto','3','4','5']) {
  test(n + '인 개인전 시작 / ' + size, async () => {
    const g = setup(n, size);
    g.room.gameState = 'waiting';
    g.handleStartGame();
    await tick();
    if (n === 6 && size === '5') return assert.equal(g.room.gameState, 'waiting');
    assert.equal(g.room.gameState, 'playing');
    const all = [...g.room.blackDeck, ...g.room.whiteDeck];
    for (const p of Object.values(g.room.players)) {
      const dealt = [...p.hand, ...p.unplacedPool];
      assert.equal(dealt.length, size === 'auto' ? (n >= 5 ? 3 : 4) : Number(size));
      all.push(...dealt);
    }
    assert.equal(all.length, 26);
    assert.equal(new Set(all.map(t=>t.id)).size, 26);
  });
}
for (const [mode,min,max] of [['classic',2,4],['expanded',5,6],['team',4,4],['solo',2,6]]) {
  test(mode + ' 방의 최소·최대 인원과 시작 제한', async () => {
    for (let n = 1; n <= 7; n++) {
      const g = setup(n,'auto',mode);
      g.room.gameState = 'waiting';
      assert.equal(g.roomCapacity(g.room),max);
      assert.equal(g.minimumPlayers(mode),min);
      assert.equal(g.roomCapacity({...g.room,tileSetting:'5'}),Math.min(5,max));
      g.handleStartGame();
      await tick();
      assert.equal(g.room.gameState,n >= min && n <= max ? 'playing' : 'waiting',mode+' '+n+'명');
    }
  });
}
test('3대1 팀으로 시작 불가', async () => {
  const g = setup(4,'auto','team');
  g.room.gameState = 'waiting';
  g.room.players.p1.team = 'A';
  g.handleStartGame();
  await tick();
  assert.equal(g.room.gameState,'waiting');
});
test('아군 타일 추리 차단', async () => {
  const g = setup(4,'auto','team');
  g.executeGuess('p2',0,2);
  await tick();
  assert.equal(g.room.players.p2.hand[0].revealed,false);
});
test('연타로 다음 타일까지 배치하거나 경고하지 않음', async () => {
  for (const next of [3,9]) {
    const g = setup();
    const me = g.room.players.p0;
    me.unplacedPool = [tile(5),tile(next)];
    g.pendingPlacementTile = me.unplacedPool[0];
    g.insertTileAt(1);
    await new Promise(resolve => setTimeout(resolve, 50));
    g.insertTileAt(1);
    await tick();
    assert.equal(me.hand.length,2);
    assert.equal(g.alerts.length,0);
  }
});
test('다른 사람이 시작 패를 놓기 전에 뽑을 수 없음', async () => {
  const g = setup();
  g.room.players.p1.unplacedPool = [tile(6)];
  g.room.blackDeck = [tile(7)];
  g.handleDrawTile('black');
  await tick();
  assert.equal(g.room.blackDeck.length,1);
});
test('더미 소진 후 오답은 이미 보이는 패를 다시 공개하지 않음', async () => {
  const g = setup();
  g.room.players.p0.hand = [tile(3), tile(6,true)];
  g.executeGuess('p1',0,4);
  await tick();
  assert.equal(g.room.players.p0.hand[0].revealed,true);
});
test('화면에서 고른 패와 실제 공개한 패가 일치', async () => {
  const g = setup();
  g.room.players.p1.hand = [tile(8),tile(2)];
  g.executeGuess('p1',0,2);
  await tick();
  assert.equal(g.room.players.p1.hand[1].revealed,true);
});
test('온라인에서 주사위 결과 순서대로 차례를 넘기고 한 바퀴 돌면 선으로 돌아간다', async () => {
  const g=setup(6);
  const order=['p4','p2','p1','p5','p0','p3'];
  g.room.dice={step:2};
  assert.ok(!g.canAct(g.room));
  g.room.turnOrder=order;
  for (let i=0;i<6;i++) {
    g.myPlayerId=order[i];
    assert.equal(g.canAct(g.room),true);
    g.room.players[order[i]].turn={hit:true};
    g.handlePassTurn();
    await tick();
    assert.equal(g.room.turnIndex,(i+1)%6);
    assert.equal(g.canAct(g.room),false);
  }
  g.myPlayerId='p4';
  g.executeGuess('p1',0,5);
  await tick();
  assert.equal(g.room.turnIndex,1);
  g.myPlayerId='p2';
  assert.equal(g.canAct(g.room),true);
});
test('이미 턴을 넘긴 뒤 다시 눌러도 다음 사람을 건너뛰지 않음', async () => {
  const g = setup(3);
  g.room.players.p0.turn = {hit:true};
  g.handlePassTurn();
  await tick();
  g.handlePassTurn();
  await tick();
  assert.equal(g.room.turnIndex,1);
});
test('승리 시 전체 공개 전의 공개 장수를 기록', async () => {
  const g = setup();
  g.room.players.p1.hand = [tile(1,true)];
  g.checkWinner(g.room);
  await tick();
  assert.equal(g.room.titleFacts.p0.revealedCountAtWin,0);
  assert.equal(g.room.players.p0.hand[0].revealed,true);
});

test('같은 숫자는 검정 먼저, 조커는 어디든 배치', () => {
  const g = setup();
  const white = {...tile(4), id:'w_tile_4', color:'white'};
  const joker = {...tile(-1), id:'b_joker'};
  assert.deepEqual([...g.legalSlotsFor([white], tile(4))], [0]);
  assert.deepEqual([...g.legalSlotsFor([tile(4)], white)], [1]);
  assert.deepEqual([...g.legalSlotsFor([tile(4),white], joker)], [0,1,2]);
  assert.deepEqual([...g.legalSlotsFor([joker,white], tile(4))], [0,1]);
});
test('마지막 한 장을 뽑아 놓은 뒤 오답을 내면 방금 뽑은 타일만 공개', async () => {
  const g = setup();
  g.room.players.p0.hand = [tile(7)];
  g.room.blackDeck = [tile(4)];
  g.handleDrawTile('black');
  g.handleDrawTile('black');
  await tick();
  assert.equal(g.room.blackDeck.length,0);
  g.insertTileAt(0);
  await tick();
  g.executeGuess('p1',0,2);
  await tick();
  const me = g.room.players.p0;
  assert.deepEqual(me.hand.map(t=>[t.num,t.revealed]), [[4,true],[7,false]]);
  assert.equal(me.turn,null);
  assert.equal(g.room.turnIndex,1);
});
test('차례가 아니거나 관전 중이면 뽑기·추리·넘기기 불가', async () => {
  for (const spectator of [true,false]) {
    const g = setup();
    g.isSpectator = spectator;
    g.room.turnIndex = spectator ? 0 : 1;
    g.room.blackDeck = [tile(7)];
    const before = structuredClone(g.room);
    g.handleDrawTile('black');
    g.executeGuess('p1',0,1);
    g.handlePassTurn();
    await tick();
    assert.deepEqual(g.room,before);
  }
});
test('배치 중 나간 사람이 있어도 남은 사람은 진행 가능', async () => {
  const g = setup(3);
  g.room.players.p2.left = true;
  g.room.players.p2.unplacedPool = [tile(9)];
  g.room.blackDeck = [tile(7)];
  g.handleDrawTile('black');
  await tick();
  assert.equal(g.room.players.p0.turn.drawnId, 'b_tile_7');
});
test('팀전에서 상대 팀 마지막 타일을 맞히면 아군 모두 승리', async () => {
  const g = setup(4,'auto','team');
  g.room.players.p1.hand = [tile(1,true)];
  g.executeGuess('p3',0,3);
  await tick();
  assert.equal(g.room.isGameOver,true);
  assert.deepEqual(g.room.winningIds, ['p0','p2']);
  assert.equal(g.room.titleFacts.p0.correctGuessCount,1);
});
test('다음 판을 시작하면 이전 판의 정답·승리·칭호 기록 초기화', async () => {
  const g = setup(4,'auto','team');
  Object.assign(g.room, {gameState:'waiting',lastGuess:{at:10},roundGuesses:['이전 판'],winningIds:['p0'],titleFacts:{p0:{}}});
  g.handleStartGame();
  await tick();
  assert.equal(g.room.gameState,'playing');
  for (const key of ['lastGuess','roundGuesses','winningIds','titleFacts']) assert.equal(g.room[key],null);
  assert.ok(g.room.roundId && g.room.roundId !== 'round-1');
  assert.equal(g.getRoundResult(g.room),null);
});

test('마지막 정답을 포함해 결과를 집계하고, 탈락자는 패배·관전자는 승자 기록을 본다', async () => {
  const g = setup();
  Object.assign(g.room.players.p0, {correctGuessCount:1, wrongGuessCount:1, correctStreak:1, bestCorrectStreak:1});
  g.executeGuess('p1',0,1);
  await tick();
  const victory = {roundId:'round-1',outcome:'win',winnerName:'P0',correct:2,wrong:1,rate:67,best:2};
  assert.deepEqual({...g.getRoundResult(g.room)},victory);
  assert.deepEqual({...g.getRoundResult(g.room,'p1')},{...victory,outcome:'loss',correct:0,wrong:0,rate:0,best:0});
  assert.deepEqual({...g.getRoundResult(g.room,'watcher',true)},{...victory,outcome:'spectator'});
});

test('마지막 오답을 포함하고 정답 연속 기록의 최고치는 보존한다', async () => {
  const g = setup();
  Object.assign(g.room.players.p0,{correctGuessCount:3,correctStreak:3,bestCorrectStreak:3});
  g.executeGuess('p1',0,4);
  await tick();
  await g.checkWinner(g.room);
  assert.equal(g.room.players.p0.correctStreak,0);
  assert.deepEqual({...g.getRoundResult(g.room)},
    {roundId:'round-1',outcome:'loss',winnerName:'P1',correct:3,wrong:1,rate:75,best:3});
});

test('팀전은 탈락한 아군도 승리하고 관전자는 이긴 팀의 합계와 개인 최고 연속 수를 본다', async () => {
  const g = setup(4,'auto','team');
  for (const id of ['p0','p1','p2']) g.room.players[id].hand[0].revealed = true;
  Object.assign(g.room.players.p1,{correctGuessCount:2,wrongGuessCount:1,bestCorrectStreak:2});
  Object.assign(g.room.players.p3,{correctGuessCount:3,wrongGuessCount:2,bestCorrectStreak:1});
  await g.checkWinner(g.room);
  assert.equal(g.getRoundResult(g.room,'p1').outcome,'win');
  assert.equal(g.getRoundResult(g.room,'p1').correct,2);
  assert.equal(g.getRoundResult(g.room,'p2').outcome,'loss');
  assert.deepEqual({...g.getRoundResult(g.room,'watcher',true)},
    {roundId:'round-1',outcome:'spectator',winnerName:'팀 B',correct:5,wrong:3,rate:63,best:2});
});

test('관전자가 게임을 확정하지 않고 방을 떠난 사람은 생존자로 세지 않는다', async () => {
  const g = setup();
  g.room.players.p1.left = true;
  g.isSpectator = true;
  await g.checkWinner(g.room);
  assert.ok(!g.room.isGameOver);
  g.isSpectator = false;
  await g.checkWinner(g.room);
  assert.deepEqual(g.room.winningIds,['p0']);
});

test('늦은 승부 확정 요청이 이미 끝난 판이나 다른 판을 덮어쓰지 않는다', async () => {
  for (const change of [{isGameOver:true}, {roundId:'round-2'}, {gameState:'waiting'}]) {
    const g = setup();
    g.room.players.p1.hand[0].revealed = true;
    const stale = structuredClone(g.room);
    Object.assign(g.room, change);
    const before = structuredClone(g.room);
    await g.checkWinner(stale);
    assert.deepEqual(g.room,before);
    if (!g.room.isGameOver) assert.equal(g.isGameOverHandled,false);
  }
});

test('서버의 최신 패와 달라 취소된 승부 판정은 이후 입력을 막지 않는다', async () => {
  const g = setup();
  const stale = structuredClone(g.room);
  stale.players.p1.hand[0].revealed = true;
  await g.checkWinner(stale);
  assert.ok(!g.room.isGameOver && g.canAct(g.room));
  g.executeGuess('p1',0,1);
  await tick();
  assert.equal(g.getRoundResult(g.room).outcome,'win');
});

test('같은 계정의 두 기기, 방 갱신, 재접속에도 한 판의 승수·연승·칭호를 한 번만 반영한다', async () => {
  const g = setup();
  g.room.players.p0.accountId = 'u0';
  g.room.players.p1.hand[0].revealed = true;
  await g.checkWinner(g.room);
  let profile = {wins:2,totalGames:9,currentWinStreak:2};
  let calls = 0;
  g.ref = (_,path) => path;
  g.runTransaction = async (target, fn) => {
    assert.equal(target,'users/u0');
    calls++;
    const next = fn(structuredClone(profile));
    if (next) profile = structuredClone(next);
    return {committed:!!next};
  };
  for (const guard of [{isSpectator:true},{isGuest:true},{myAccountId:'u1'}]) {
    await Object.assign(g,{isSpectator:false,isGuest:false},guard).applyMyOwnStats(g.room);
  }
  assert.equal(calls,0);
  g.myAccountId = 'u0';
  await g.applyMyOwnStats(g.room);
  await g.applyMyOwnStats(g.room);
  assert.equal(calls,1);
  g.myStatsApplied = false;
  await g.applyMyOwnStats(g.room);
  assert.equal(calls,2);
  assert.equal(profile.totalGames,10);
  assert.equal(profile.wins,3);
  assert.equal(profile.currentWinStreak,3);
  assert.equal(profile.titles.win_streak_3,true);
  assert.equal(profile.titles.games_10,true);
  const next = setup();
  next.room.roundId = 'round-2';
  next.room.players.p0.accountId = 'u0';
  next.room.players.p0.hand[0].revealed = true;
  await next.checkWinner(next.room);
  await g.applyMyOwnStats(next.room);
  await g.applyMyOwnStats(g.room);
  assert.equal(profile.totalGames,11);
  assert.equal(profile.wins,3);
  assert.equal(profile.currentWinStreak,0);
  assert.equal(profile.currentLoseStreak,1);
});

test('재대결 요청은 중복 없이 방장에게만 전달되고 관전자는 요청할 수 없다', async () => {
  const g = setup();
  g.room.players.p1.hand[0].revealed = true;
  await g.checkWinner(g.room);
  g.myPlayerId = 'watch';
  g.isSpectator = true;
  await g.forceReturnToWaitingRoom(true,'round-1');
  assert.equal(g.room.rematch,undefined);
  g.myPlayerId = 'p1';
  g.isSpectator = false;
  await g.forceReturnToWaitingRoom(true,'round-1');
  await g.forceReturnToWaitingRoom(true,'round-1');
  assert.deepEqual(g.room.rematch,{p1:'round-1'});
  assert.equal(g.room.isGameOver,true);
  g.myPlayerId = 'p0';
  await g.forceReturnToWaitingRoom(true,'round-1');
  const {roundId,players} = g.room;
  assert.notEqual(roundId,'round-1');
  assert.equal(g.room.gameState,'playing');
  assert.equal(g.room.isGameOver,false);
  assert.equal(g.room.rematch,null);
  assert.equal(g.room.titleFacts,null);
  assert.equal(players.p0.hand.length,1);
  assert.equal(players.p0.unplacedPool.length,3);
  // 다음 판이 시작된 후에 온 이전 판 복귀/재시작도 무시한다.
  const active = structuredClone(g.room);
  await g.forceReturnToWaitingRoom(false,'round-1');
  await g.forceReturnToWaitingRoom(true,'round-1');
  assert.deepEqual(g.room,active);
});

test('한 명만 남았을 때 재시작 차단, 복귀하면 나간 사람과 이전 판의 패만 정리', async () => {
  const g = setup();
  g.room.players.p1.left = true;
  g.room.spectators = {watch:{name:'관전'}};
  g.room.inviteId = 'same-room';
  await g.checkWinner(g.room);
  assert.match(await g.forceReturnToWaitingRoom(true,'round-1'),/1명 더/);
  assert.equal(g.room.isGameOver,true);
  await g.forceReturnToWaitingRoom(false,'round-1');
  assert.equal(g.room.gameState,'waiting');
  assert.equal(g.room.players.p1,undefined);
  assert.equal(g.room.players.p0.hand,undefined);
  assert.equal(g.room.spectators.watch.name,'관전');
  assert.equal(g.room.inviteId,'same-room');
  assert.equal(g.room.roundId,null);
  assert.equal(g.room.winningIds,null);
});

for (const logMode of ['beginner','memory']) {
  test(logMode+' 온라인 정답과 오답은 한 번만 연출하고 선택한 방식으로만 복기한다', async () => {
    for (const num of [1,4]) {
      const g = setup();
      g.room.logMode=logMode;
      // 마지막 추리에서 별도 승리 메시지가 lastLog를 덮어쓰지 않도록 패를 더 둔다.
      g.room.players.p0.hand.push(tile(6));
      g.room.players.p1.hand.push(tile(7));
      g.executeGuess('p1',0,num);
      await tick();
      assert.equal(g.room.lastGuess.num,num);
      assert.equal(g.room.lastGuess.right,num===1);
      if (logMode==='memory') {
        assert.equal(g.room.lastLog,null);
        assert.equal(g.room.roundGuesses,undefined);
      } else {
        assert.equal(g.room.roundGuesses.length,1);
        assert.equal(g.room.roundGuesses[0],g.room.lastLog);
        assert.ok(g.room.lastLog.includes('['+num+']'));
      }
    }
  });
  test(logMode+' 재접속 및 중복 수신 시 추리 내역 복구 범위 유지', () => {
    const ctx={logMode,lastSeenLog:null,restoredGuesses:0,logHistoryList:[],renderLogHistory(){},
      showLogModal(){assert.fail('추리를 중복 안내함')}};
    vm.runInNewContext(section('function resetLogTracking()', 'function renderLogHistory()'),ctx);
    const roundGuesses=['첫 추리','두 번째','두 번째'];
    for(const count of [2,2,3,3]) ctx.handleLogUpdate(roundGuesses[count-1],{roundGuesses:roundGuesses.slice(0,count)});
    assert.deepEqual(ctx.logHistoryList,logMode==='memory'?[]:roundGuesses);
  });
}
