const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createMatchCommentary}=require('../../match-commentary.js');
function demo(){
  const control=createMatchCommentary();
  const room={roundId:'demo',gameState:'playing',players:{me:{hand:[{},{}]},other:{hand:[{},{}]}}};
  const run=(at,right=true,options={})=>{
    room.lastGuess={by:'me',target:'other',at,right};
    return control.observe(room,'me',{now:at,...options});
  };
  control.observe(room,'me');
  return {control,room,run};
}
test('중복과 재접속, 관전, 종료 화면에서는 끼어들지 않는다',()=>{
  const {room,run}=demo();
  assert.equal(run(10).pose,'win');
  assert.equal(run(10),null);
  room.roundId='new';
  assert.equal(run(20),null);
  assert.equal(run(30,true,{spectator:true}),null);
  assert.equal(run(40,true,{blocked:true}),null);
  room.isGameOver=true;
  assert.equal(run(50),null);
});
test('쿨다운 중엔 표정만, 세 번 연속 맞히면 안경 농담은 한 번만 한다',()=>{
  const {room,run}=demo();
  assert.deepEqual(run(1).lines,['hit']);
  assert.deepEqual(run(50,false),{lines:[],pose:'lose'});
  room.players.me.correctStreak=3;
  assert.deepEqual(run(8000).lines,['glasses','dot']);
  assert.deepEqual(run(29000).lines,['read']);
  assert.deepEqual(run(50000).lines,['quiet']);
  assert.deepEqual(run(150000).lines,[]);
});
test('접전은 각자 한 장인 순간만, 표정 전용과 끄기를 존중한다',()=>{
  const {run,control,room}=demo();
  for(const player of Object.values(room.players))player.hand[0].revealed=true;
  assert.deepEqual(run(100).lines,['tight']);
  control.setMode('motion');
  assert.deepEqual(run(50000),{pose:'win',lines:[]});
  control.setMode('off');
  assert.equal(run(95000),null);
});

test('상대 차례엔 접전 한마디만 나온다. 숨은 숫자와 색은 읽지 않는다',()=>{
  const {control,room}=demo();
  const hidden={revealed:false, get num(){throw Error('비공개 숫자')}, get color(){throw Error('비공개 색')}};
  room.players.me.hand=[hidden,hidden];
  room.players.other.hand=[hidden];
  room.lastGuess={by:'other',target:'me',right:true,at:1};
  assert.equal(control.observe(room,'me',{now:1}),null);
  room.players.me.hand=[hidden];
  room.lastGuess.at=2;
  assert.deepEqual(control.observe(room,'me',{now:2}),{pose:'watch',lines:['tight']});
  room.lastGuess.at=3;
  assert.equal(control.observe(room,'me',{now:30000}),null);
});
test('팀전 승패가 결정됐거나 내가 탈락한 뒤엔 일반 해설을 하지 않는다',()=>{
  const {room,run}=demo();
  room.gameMode='team';
  room.players.me.team=room.players.other.team='A';
  room.players.opp={team:'B',hand:[{revealed:true}]};
  assert.equal(run(100),null);
  room.players.opp.hand=[{}];
  room.players.me.hand=[{revealed:true}];
  assert.equal(run(200),null);
  room.players.me.hand=[{}];
  room.winningIds=['opp'];
  assert.equal(run(300),null);
});
test('네 번째 해설은 쉿으로 끝내고 재대결을 시작할 때만 횟수를 초기화한다',()=>{
  const {control,room,run}=demo();
  for(const t of [1,21000,42000])assert.equal(run(t).lines.length,1);
  room.players.me.correctStreak=4;
  assert.deepEqual(run(65000).lines,['quiet']);
  assert.deepEqual(run(999999).lines,[]);
  room.roundId='new';
  room.lastGuess=null;
  room.players.me.correctStreak=1;
  control.observe(room,'me');
  assert.deepEqual(run(1000001).lines,['hit']);
});
test('도트의 답변은 한 판에 한 번만 나오고 중복 수신과 동작 전용에서는 건너뛴다',()=>{
  const {control,room,run}=demo();
  room.players.me.correctStreak=3;
  control.setMode('motion');
  assert.deepEqual(run(1).lines,[]);
  control.setMode('talk');
  assert.deepEqual(run(2).lines,['glasses','dot']);
  assert.equal(run(2),null);
  assert.deepEqual(run(25000).lines,['read']);
  room.roundId='next';
  room.lastGuess=null;
  control.observe(room,'me');
  assert.deepEqual(run(26000).lines,['glasses','dot']);
});
