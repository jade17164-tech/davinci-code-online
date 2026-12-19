import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {applyDice,beginDice,rollDie,standings} from '../../dice-order.js';
import {FACES,landing,travel} from '../../dice-scene.js';
import {newDuel,playMove,botAction,botView} from '../../ai.js';
import {roomAfterExit} from '../../presence.js';

function make(n=4){
  const players=Object.fromEntries(Array.from({length:n},(_,i)=>['p'+i,{name:String(i)}]));
  return beginDice({roundId:'a',gameState:'playing',hostId:'p0',players},0);
}
const cast=(room,by,n,step=room.dice.step)=>applyDice(room,{roundId:'a',step,by,values:{[by]:n},now:step*3000});
test('모든 2인 눈 조합의 선공 기회는 좌석과 입력 순서에 관계없이 같다',()=>{
  const wins=[0,0,0];
  for(let x=1;x<=6;x++) for(let y=1;y<=6;y++){
    const a=cast(cast(make(2),'p0',x),'p1',y);
    const b=cast(cast(make(2),'p1',y),'p0',x);
    assert.deepEqual(a,b);
    const first=a.turnOrder?.[0];
    wins[first?Number(first[1]):2]++;
  }
  assert.deepEqual(wins,[15,15,6]);
  for(let i=0;i<500;i++) assert.ok([1,2,3,4,5,6].includes(rollDie()));
});
test('팀전 동점 두 쌍과 재동점은 동점 그룹 안에서 해결한다',()=>{
  let room={...make(),gameMode:'team'};
  for(const [i,v] of [1,3,1,3].entries()) room=cast(room,'p'+i,v);
  for(const [i,v] of [6,1,6,2].entries()) room=cast(room,'p'+i,v);
  assert.deepEqual(standings(room).pending,['p0','p2']);
  assert.equal(cast(room,'p3',2),undefined);
  room=cast(cast(room,'p0',5),'p2',4);
  assert.deepEqual(room.turnOrder,['p2','p0','p1','p3']);
  assert.equal(cast(room,'p0',2),undefined);
  assert.deepEqual(beginDice(room,0).dice,{step:1,deadline:12000});
});
test('중복 입력과 이전 판, 관전, 잘못된 눈, 타인 대신 제출을 거부하고 제한 시간에만 대신 굴린다',()=>{
  let r=make(6);
  const req={by:'p1',now:0,step:1,values:{p1:1,p2:6},roundId:'a'};
  for(const bad of [{step:2},{by:'s'},{roundId:'old'},{automatic:true},{values:{p1:8}},{values:{p1:1.1}}])
    assert.equal(applyDice(r,{...req,...bad}),undefined);
  r=applyDice(r,req);
  assert.deepEqual(r.dice.rolls,{p1:[1]});
  assert.equal(applyDice(r,req),undefined);
  r=applyDice(r,{...req,now:12000,automatic:true,values:{p0:6,p1:3,p2:2,p3:3,p4:4,p5:5}});
  assert.deepEqual(r.turnOrder,['p1','p2','p3','p4','p5','p0']);
  assert.equal(r.dice.rolls.p1[0],1);
});
test('방장 퇴장 후 남은 사람의 결과로 진행한다',()=>{
  let r=cast(cast(make(3),'p1',6),'p2',2);
  r=roomAfterExit(r,'p0');
  r=applyDice(r,{by:'p1',now:400,step:1,values:{},roundId:'a',automatic:true});
  assert.deepEqual(r.turnOrder,['p2','p1','p0']);
});
test('6가지 실제 윗면 법선과 착지 높이, 회전 중 바닥 관통 검사',()=>{
  const context={};
  vm.runInNewContext(fs.readFileSync(new URL('../../vendor/three.r128.min.js',import.meta.url),'utf8'),context);
  const T=context.THREE;
  const axes=[[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]];
  for(const [idx,n] of FACES.entries()){
    const q=landing(T,n,-.16);
    assert.ok(new T.Vector3(...axes[idx]).applyQuaternion(q).y>.99999);
    const mesh=new T.Object3D(), shadow=new T.Object3D();
    shadow.material={};
    for(let k=0;k<=100;k++){
      travel(T,{mesh,shadow,x:0,z:0,sign:1,yaw:-.16,value:n},k/100);
      for(const x of [-.36,.36]) for(const y of [-.36,.36]) for(const z of [-.36,.36])
        assert.ok(new T.Vector3(x,y,z).applyQuaternion(mesh.quaternion).y+mesh.position.y>=.13999);
    }
    assert.ok(Math.abs(mesh.position.y-.5)<1e-6);
    assert.ok(mesh.quaternion.angleTo(q)<.00001);
  }
});
const html=fs.readFileSync(new URL('../../index.html',import.meta.url),'utf8');
const ctx={};
vm.runInNewContext(html.slice(html.indexOf('function handleStartGame()'),html.indexOf('function updateGameUI(')),ctx);
for(const n of [2,3,4]) test(n+'인 AI 대전 모든 자리가 선공할 때 시작 패와 탈락, 승패 처리',()=>{
  for(let first=0;first<n;first++){
    let r=newDuel('normal',d=>beginDice(ctx.dealGame(d),0),ctx.legalSlotsFor,n);
    const ids=Object.keys(r.players);
    const values=Object.fromEntries(ids.map((id,i)=>[id,1+(i-first+n)%n]));
    assert.equal(playMove(r,'human',{type:'place',idx:0},ctx.legalSlotsFor),false);
    r=applyDice(r,{by:'human',values,roundId:r.roundId,step:1,now:900});
    assert.equal(r.turnOrder[0],ids[first]);
    const human=r.players.human;
    while(human.unplacedPool.length){
      const idx=ctx.legalSlotsFor(human.hand,human.unplacedPool[0])[0];
      assert.ok(playMove(r,'human',{type:'place',idx},ctx.legalSlotsFor));
    }
    for(let i=0;i<500 && !r.isGameOver;i++){
      const who=r.turnOrder[r.turnIndex];
      const action=botAction(botView(r,who),ctx.legalSlotsFor);
      assert.ok(playMove(r,who,action,ctx.legalSlotsFor));
    }
    assert.ok(r.isGameOver);
    assert.equal(r.winningIds.length,1);
  }
});
