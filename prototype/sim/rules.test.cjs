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
  section('function handleStartGame()', 'function updateGameUI('),
  section('window.insertTileAt =', 'function evaluateTitles('),
  section('function revealAllHandsAndTriggerGameOver(', 'function forceReturnToWaitingRoom(')
].join('\n');
const tick = () => new Promise(resolve => setImmediate(resolve));
const tile = (num, revealed = false) => ({num, color:'black', id:'b_tile_' + num, revealed});

function setup(n = 2, tileSetting = 'auto', gameMode = n >= 5 ? 'expanded' : 'classic') {
  const players = {};
  for (let i = 0; i < n; i++) players['p'+i] = {name:'P'+i, team:i%2 ? 'B':'A', hand:[tile(i)]};
  const room = {gameState:'playing', hostId:'p0', turnIndex:0, gameMode, tileSetting, players};
  const alerts = [];
  const ctx = {
    room, alerts, duel:null, roomRef:'rooms/test', currentRoomKey:'test', myPlayerId:'p0', myNickname:'P0',
    isHost:true, isSpectator:false, isGameOverHandled:false, hasDrawnThisTurn:false,
    hasGuessedSuccessThisTurn:false, pendingPlacementTile:null, lastDrawnTileId:null,
    db:{}, ref:()=>'', alert:m=>alerts.push(m), performance,
    document:{getElementById:()=>({style:{},classList:{add(){},remove(){}}})},
    get:async () => {
      const copy = structuredClone(room);
      return {val:()=>copy, exists:()=>true};
    },
    set:async (_, data) => Object.assign(room, structuredClone(data)),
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
  Object.assign(g.room, {gameState:'waiting',lastGuess:{at:10},winningIds:['p0'],titleFacts:{p0:{}}});
  g.handleStartGame();
  await tick();
  assert.equal(g.room.gameState,'playing');
  for (const key of ['lastGuess','winningIds','titleFacts']) assert.equal(g.room[key],null);
});
