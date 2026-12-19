import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { botView, chooseGuess, botAction, playMove, newDuel } from '../../ai.js';

const html = readFileSync(new URL('../../index.html',import.meta.url),'utf8');
const rules = {};
runInNewContext(html.slice(html.indexOf('function handleStartGame()'),html.indexOf('function updateGameUI(')),rules);
const { dealGame, legalSlotsFor } = rules;
const tile = (num, color='black',revealed=false) => ({num,color,revealed,id:color+num});
const open = (n,c) => tile(n,c,true);

test('인원은 나를 포함해 2~4명이고 기존 대전은 둘이서 시작한다',()=>{
  assert.deepEqual(Object.keys(newDuel('easy',dealGame,legalSlotsFor).players),['human','bot']);
  for(const n of [1,5,2.5,'4']) assert.throws(()=>newDuel('hard',dealGame,legalSlotsFor,n));
  for(const n of [2,3,4]){
    const r=newDuel('normal',dealGame,legalSlotsFor,n);
    const people=Object.values(r.players);
    assert.equal(people.length,n);
    assert.equal(new Set(people.map(p=>p.name)).size,n);
    assert.equal(people[0].unplacedPool.length,3);
    assert.ok(people.slice(1).every(p=>!p.unplacedPool.length&&p.hand.length===4));
    assert.equal(r.blackDeck.length+r.whiteDeck.length,26-4*n);
  }
});

function endgame(){
  const r=newDuel('hard',dealGame,legalSlotsFor,4);
  r.whiteDeck=[];r.blackDeck=[];
  for(const [i,p] of Object.values(r.players).entries()){
    p.hand=[tile(i)];p.unplacedPool=[];
  }
  return r;
}
test('4인전은 선택한 상대만 공개하고 탈락자를 건너뛰어 마지막 1명까지 진행한다',()=>{
  const r=endgame();
  const guess=(who,target,num)=>playMove(r,who,{type:'guess',target,idx:0,num},legalSlotsFor);
  for(const id of [undefined,'human','bogus','constructor'])assert.equal(guess('human',id,0),false);
  assert.ok(guess('human','bot2',2));
  assert.equal(r.lastGuess.target,'bot2');
  assert.equal(r.players.bot.hand[0].revealed,false);
  assert.equal(r.isGameOver,false);
  assert.equal(guess('human','bot2',2),false);
  assert.ok(playMove(r,'human',{type:'pass'},legalSlotsFor));
  assert.ok(guess('bot','human',9));
  assert.equal(r.turnIndex,3);
  assert.equal(r.isGameOver,false);
  assert.ok(guess('bot3','human',0));
  assert.deepEqual(r.winningIds,['bot3']);
  assert.equal(r.players.bot3.correctGuessCount,1);
});
test('사람이 먼저 탈락하면 남은 AI가 끝까지 대전하고 한 명만 승리한다',()=>{
  const r=endgame();
  const guess=(who,target,num)=>playMove(r,who,{type:'guess',target,idx:0,num},legalSlotsFor);
  assert.ok(guess('human','bot3',9));
  assert.equal(r.isGameOver,false);
  assert.deepEqual(r.players.bot3.hand[0].misses,[9]);
  assert.ok(guess('bot','bot2',2));
  assert.ok(playMove(r,'bot',{type:'pass'},legalSlotsFor));
  assert.equal(r.turnIndex,3);
  assert.ok(guess('bot3','bot',9));
  assert.deepEqual(r.winningIds,['bot']);
});
test('AI끼리도 숨은 숫자나 ID를 공유하지 않고 모든 자리의 공개 단서를 사용한다',()=>{
  const r=endgame();
  r.players.bot.hand=[open(10),open(-1)];
  r.players.human.hand=[tile(1,'white')];
  r.players.bot3.hand=[open(9),tile(11)];
  const view=botView(r,'bot2');
  assert.equal(view.mine[0].num,2);
  for(const id of ['human','bot3']){
    const secret=r.players[id].hand.at(-1);
    secret.id='private';secret.num=5;
  }
  assert.deepEqual(botView(r,'bot2'),view);
  assert.deepEqual(botAction(view,legalSlotsFor,()=>0),{type:'guess',target:'bot3',idx:1,num:11});
});
test('고급은 한 색만 숨겨진 경우 단서를 얻을 수 있는 더미를 고른다',()=>{
  const view={level:'hard',mine:[],black:4,white:2,opponent:[open(3),{color:'white'}]};
  assert.deepEqual(botAction(view,legalSlotsFor,()=>0),{type:'draw',color:'white'});
});
test('고급은 연속 추리 후보가 셋이면 도전하고 넷으로 늘면 차례를 넘긴다',()=>{
  const view={level:'hard',mine:Array.from({length:10},(_,n)=>tile(n-1)),
    turn:{hit:true},black:2,white:3,opponent:[{color:'black'}]};
  assert.equal(botAction(view,legalSlotsFor,()=>0).type,'guess');
  view.mine.pop();
  assert.equal(botAction(view,legalSlotsFor,()=>0).type,'pass');
});

for(const n of [3,4]) for(const level of ['easy','normal','hard']){
  test(n+'인 '+level+' 매 수 복원 후 탈락·지목·타일 보존·최종 승자 확인',()=>{
    for(let game=0;game<30;game++){
      let room=newDuel(level,dealGame,legalSlotsFor,n);
      for(let step=0;step<180&&!room.isGameOver;step++){
        room=JSON.parse(JSON.stringify(room));
        const seats=Object.keys(room.players);
        const id=seats[room.turnIndex], me=room.players[id];
        assert.ok(me.hand.some(t=>!t.revealed));
        const action=botAction(botView(room,id),legalSlotsFor);
        if(action.type==='guess'){
          assert.notEqual(action.target,id);
          const target=room.players[action.target].hand[action.idx];
          assert.equal(target.revealed,false);
          assert.ok(!target.misses?.includes(action.num));
        }
        assert.ok(playMove(room,id,action,legalSlotsFor));
        const tiles=[...room.blackDeck,...room.whiteDeck];
        for(const p of Object.values(room.players)){
          tiles.push(...p.hand,...p.unplacedPool);
          const ranks=p.hand.filter(t=>t.num>=0).map(t=>2*t.num+Number(t.color==='white'));
          assert.ok(ranks.every((v,i)=>!i||ranks[i-1]<v));
        }
        assert.equal(tiles.length,26);
        assert.equal(new Set(tiles.map(t=>t.id)).size,26);
      }
      assert.equal(room.isGameOver,true);
      assert.equal(room.winningIds.length,1);
      assert.ok(Object.values(room.players).every(p=>p.hand.every(t=>t.revealed)));
    }
  });
}

test('봇에 전달하는 정보에서 상대의 숨은 숫자와 타일 ID, 더미 순서를 제외한다',()=>{
  const r = newDuel('hard',dealGame,legalSlotsFor);
  const a = botView(r);
  r.players.human.hand[0].id = 'secret';
  r.players.human.hand[0].num = 99;
  r.blackDeck.reverse();
  assert.deepEqual(botView(r),a);
  assert.deepEqual(Object.keys(a.opponent[0]).sort(),['color','misses']);
});
test('고급은 같은 숫자에서 검은색 우선, 조커와 앞선 오답까지 고려한다',()=>{
  const guess=(mine,opponent)=>chooseGuess('hard',mine,opponent,()=>0);
  assert.equal(guess([tile(-1)],[open(10),{color:'black'}]).num,11);
  assert.equal(guess([],[open(10),{color:'black',misses:[11]}]).num,-1);
  assert.equal(guess([tile(-1)],[open(4,'white'),{color:'black'},open(5,'white')]).num,5);
  assert.equal(guess([tile(-1)],[open(3),{color:'black'}, {color:'black'},open(6)]).num,4);
});
test('초급은 정답 후 넘기고 중급과 고급은 확실한 다음 타일을 맞힌다',()=>{
  const view={mine:[tile(-1)],opponent:[open(10),{color:'black'}],turn:{hit:true},black:4,white:5};
  assert.deepEqual(botAction({...view,level:'easy'},legalSlotsFor),{type:'pass'});
  for (const level of ['normal','hard']) {
    assert.deepEqual(botAction({...view,level},legalSlotsFor),{type:'guess',idx:1,num:11});
  }
});
test('더미가 비었을 때 오답이면 맨 오른쪽의 비공개 타일을 공개하고 승패를 확정한다',()=>{
  const r=newDuel('hard',dealGame,legalSlotsFor);
  r.blackDeck=r.whiteDeck=[];
  r.players.bot.hand=[tile(1),open(7)];
  r.players.human.hand=[tile(4,'white')];
  r.turnIndex=1;
  assert.ok(playMove(r,'bot',{type:'guess',idx:0,num:3},legalSlotsFor));
  assert.deepEqual(r.winningIds,['human']);
  assert.ok(r.isGameOver);
  assert.equal(playMove(r,'human',{type:'guess',idx:0,num:1},legalSlotsFor),false);
});
test('AI 대전에서도 뽑기와 배치를 구분하고 타일 숫자는 기록에 노출하지 않는다',()=>{
  const r=newDuel('normal',dealGame,legalSlotsFor);
  const h=r.players.human;
  while(h.unplacedPool.length) {
    assert.ok(playMove(r,'human',{type:'place',idx:legalSlotsFor(h.hand,h.unplacedPool[0])[0]},legalSlotsFor));
  }
  assert.equal(r.lastLog,'시작 패 배치 완료');
  r.turnIndex=1;
  const bot=r.players.bot;
  assert.ok(playMove(r,'bot',{type:'draw',color:'white'},legalSlotsFor));
  assert.equal(r.lastLog,'중급 AI · 흰 타일 뽑기');
  assert.ok(playMove(r,'bot',{type:'place',idx:legalSlotsFor(bot.hand,bot.unplacedPool[0])[0]},legalSlotsFor));
  assert.equal(r.lastLog,'중급 AI · 뽑은 타일 배치');
});
test('배치 전 뽑기, 두 번 뽑기, 정답 전 넘기기는 허용하지 않는다',()=>{
  const r = newDuel('normal',dealGame,legalSlotsFor);
  const move = a=>playMove(r,'human',a,legalSlotsFor);
  assert.equal(move({type:'draw',color:'white'}),false);
  const h=r.players.human;
  while(h.unplacedPool.length)assert.ok(move({type:'place',idx:legalSlotsFor(h.hand,h.unplacedPool[0])[0]}));
  assert.ok(move({type:'draw',color:'black'}));
  const id=h.turn.drawnId;
  assert.equal(move({type:'draw',color:'black'}),false);
  assert.ok(move({type:'place',idx:legalSlotsFor(h.hand,h.unplacedPool[0])[0]}));
  assert.equal(move({type:'pass'}),false);
  assert.ok(move({type:'guess',idx:0,num:r.players.bot.hand[0].num===0?1:0}));
  assert.equal(r.turnIndex,1);
  assert.deepEqual([...h.hand].filter(t=>t.revealed).map(t=>t.id),[id]);
  assert.equal(move({type:'draw',color:'black'}),false);
});
test('AI전의 정답·오답·연속 기록은 두 사람별로 남고 중복 입력이나 다음 판에 섞이지 않는다',()=>{
  const room = newDuel('normal',dealGame,legalSlotsFor);
  room.blackDeck = room.whiteDeck = [];
  const {human,bot} = room.players;
  human.unplacedPool = [];
  human.hand = [tile(1),tile(3)];
  bot.hand = [tile(0),tile(6),tile(7),tile(8)];
  const guess = (who,idx,num) => playMove(room,who,{type:'guess',idx,num},legalSlotsFor);
  assert.ok(guess('human',0,0));
  assert.equal(guess('human',0,0),false);
  assert.ok(guess('human',1,6));
  assert.ok(guess('human',2,5) && guess('bot',0,2));
  assert.ok(guess('human',2,7));
  assert.deepEqual(room.winningIds,['human']);
  assert.equal(guess('human',2,7),false);
  const counts = p => [p.correctGuessCount,p.wrongGuessCount,p.correctStreak,p.bestCorrectStreak];
  assert.deepEqual(counts(human),[3,1,1,2]);
  assert.deepEqual(counts(bot),[0,1,0,0]);
  const next = newDuel('normal',dealGame,legalSlotsFor);
  assert.notEqual(room.roundId,next.roundId);
  assert.deepEqual(counts(next.players.human),[0,0,0,0]);
});
for (const level of ['easy','normal','hard']) test(level+' 대국 복원·완주 및 26장 보존',()=>{
  for(let n=0;n<30;n++){
    let r=newDuel(level,dealGame,legalSlotsFor);
    for(let step=0;step<180 && !r.isGameOver;step++){
      r=JSON.parse(JSON.stringify(r));
      const {human,bot}=r.players;
      const all=[...r.blackDeck,...r.whiteDeck];
      for(const p of [human,bot]){
        all.push(...p.hand,...p.unplacedPool);
        const sorted=p.hand.filter(t=>t.num!==-1).map(t=>2*t.num+Number(t.color==='white'));
        assert.deepEqual(sorted,[...sorted].sort((a,b)=>a-b));
      }
      assert.equal(all.length,26);
      assert.equal(new Set(all.map(t=>t.id)).size,26);
      if(r.turnIndex===1){
        const action=botAction(botView(r),legalSlotsFor);
        assert.ok(playMove(r,'bot',action,legalSlotsFor),JSON.stringify(action));
      }else{
        const action=human.unplacedPool.length ? {type:'place',idx:legalSlotsFor(human.hand,human.unplacedPool[0])[0]}
          : !human.turn && r.blackDeck.length+r.whiteDeck.length ? {type:'draw',color:r.whiteDeck.length?'white':'black'}
          : human.turn?.hit ? {type:'pass'}
          : {type:'guess',idx:bot.hand.findIndex(t=>!t.revealed),num:step%12};
        assert.ok(playMove(r,'human',action,legalSlotsFor));
      }
    }
    assert.ok(r.isGameOver);
    assert.equal(r.winningIds.length,1);
    assert.ok(Object.values(r.players).every(p=>p.hand.every(t=>t.revealed)));
  }
});

test('AI 대전에서도 추리 방식에 따라 이번 판의 공개 추리만 복기한다', () => {
  for(const mode of ['beginner','memory']) {
    const r=newDuel('easy',dealGame,legalSlotsFor,2,mode);
    r.blackDeck=[]; r.whiteDeck=[];
    r.players.human.unplacedPool=[];
    r.players.human.hand=[tile(2),tile(6)];
    r.players.bot.hand=[tile(4),tile(7)];
    assert.ok(playMove(r,'human',{type:'guess',idx:0,num:5},legalSlotsFor));
    assert.equal(r.lastGuess.num,5);
    assert.equal(r.lastGuess.right,false);
    if(mode==='beginner') {
      assert.deepEqual(r.roundGuesses,[r.lastLog]);
      assert.match(r.lastLog,/5 · 실패/);
    } else {
      assert.equal(r.lastLog,null);
      assert.equal(r.roundGuesses,null);
    }
    assert.equal(r.players.human.wrongGuessCount,1);
  }
});
