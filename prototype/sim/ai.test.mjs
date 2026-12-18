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
