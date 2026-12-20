// 로컬 Firebase Realtime Database 에뮬레이터 전용. 실제 프로젝트 주소와 계정은 받지 않는다.
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {seatId,seatPatch,leavePatch} from '../../room-access.js';

export async function check({open,sdk}) {
  const {ref,set,get,update,child}=sdk;
  const key='rooms/classic_auto_1234';
  const room = uid => ref(open(uid),key);
  const owner=room('host'), player=room('guest'), outsider=room('other'), anon=room(null), watcher=room('viewer');
  const inviteId='123456789abcdef123456789';
  const me=seatId('host'), id=seatId('guest'), spec=seatId('viewer');
  const otherKey='rooms/team_auto_2345';
  const other=child(outsider.root,otherKey);
  const base={gameState:'waiting',gameMode:'classic',tileSetting:'auto',inviteId,turnIndex:0};
  const create=(uid,mode='classic')=>({...base,gameMode:mode,hostId:seatId(uid),slots:{s0:seatId(uid)},
    players:{[seatId(uid)]:{name:uid,isHost:true,team:'A',slot:'s0',instance:inviteId,accountId:uid}}});
  const initial=create('host'), otherRoom=create('other','team');
  const member={name:'Guest',team:'B',isHost:false,accountId:'guest'};
  const enter=seatPatch(initial,id,member,false,()=>4);
  const view=seatPatch(initial,spec,{name:'Viewer',accountId:'viewer'},true,()=>4);
  const read=async target=>(await get(target)).val();
  let blocked=0;
  const deny=async (message,op)=>{
    await assert.rejects(op,/permission.denied/i,message);
    blocked++;
  };
  await deny('비로그인 방 생성',set(anon,initial));
  await deny('다른 계정을 방장으로 지정해 생성',set(player,initial));
  await set(owner,initial);
  await set(other,otherRoom);
  await deny('비로그인 읽기',get(anon));
  await deny('다른 방장도 방 삭제 불가',set(outsider,null));
  await deny('방 전체 교체',set(outsider,otherRoom));
  await deny('방장 가로채기',update(outsider,{hostId:'p_other'}));
  await deny('남의 자리 변경',update(outsider,{'players/p_host/name':'edited'}));
  await deny('다른 사람 대신 참가',update(outsider,enter));
  await deny('타인 계정 도용',update(player,{...enter,['players/'+id]:{...enter['players/'+id],accountId:'host'}}));
  await deny('수정된 초대',update(player,{...enter,['players/'+id]:{...enter['players/'+id],instance:'stale'}}));
  await deny('다른 방 수정이 섞인 요청',update(owner.root,{[key+'/lastLog']:'changed',[otherKey+'/turnIndex']:1}));
  assert.deepEqual(await read(owner),initial);
  await update(player,enter);
  await update(watcher,view);
  await deny('참가자도 방 종료 불가',set(player,null));
  await deny('참가자의 강퇴 요청',update(player,{'players/p_host':null,'slots/s0':null}));
  await deny('참가자가 게임 시작',update(player,{gameState:'playing'}));
  await deny('접속 중인 방장 교체',update(player,{hostId:id}));
  await deny('관전자가 다른 사용자 접속 정보 변경',update(watcher,{'connections/p_host':null}));
  await deny('관전자가 게임 진행',update(watcher,{turnIndex:1}));
  const msg={sender:'Guest',senderId:id,accountId:'guest',text:'안녕',type:'all',team:'B',isSpectator:false};
  await update(player,{'chats/m1':msg});
  await deny('남의 이름으로 채팅',update(watcher,{'chats/m2':msg}));
  await deny('참가자 채팅 삭제',update(player,{'chats/m1':null}));
  await update(player,{['connections/'+id]:{current:'live',live:true}});
  const old=await read(player);
  const switchToView=seatPatch(old,id,{name:'Guest',accountId:'guest'},true,()=>4);
  await update(player,{...switchToView,['players/'+id]:null,['slots/'+old.players[id].slot]:null});
  await update(player,{...enter,['spectators/'+id]:null});
  await update(watcher,leavePatch(await read(watcher),spec));
  await update(owner,{['kickedList/'+spec]:true});
  await deny('강퇴 후 재입장',update(watcher,view));
  await update(owner,{gameState:'playing',roundId:'test',dice:{step:1},['players/'+me+'/hand']:[{num:5,color:'black',revealed:false}]});
  const vote={roundId:'test',step:1,value:3};
  await deny('타인 주사위',update(player,{['diceVotes/'+me]:vote}));
  await update(player,{['diceVotes/'+id]:vote});
  await deny('주사위 덮어쓰기',update(player,{['diceVotes/'+id]:{...vote,value:1}}));
  await update(owner,{turnOrder:[me,id]});
  await deny('다른 사람 차례 진행',update(player,{turnIndex:1}));
  await deny('임의 승리 선언',update(player,{isGameOver:true,winningIds:[id]}));
  await update(owner,{turnIndex:1});
  await deny('상대 패 직접 공개',update(player,{'players/p_host/hand/0/revealed':true}));
  await deny('상대 숫자 변경',update(player,{'players/p_host/hand/0/num':11}));
  const hit={by:id,target:me,idx:0,num:5,color:'black',right:true,at:Date.now()};
  await deny('오답으로 상대 패 공개',update(player,{'players/p_host/hand/0/revealed':true,lastGuess:{...hit,num:6}}));
  await deny('다른 위치의 패 공개',update(player,{'players/p_host/hand/0/revealed':true,lastGuess:{...hit,idx:1}}));
  await update(player,{'players/p_host/hand/0/revealed':true,lastGuess:hit});
  await deny('다른 사용자의 프로필',set(child(player.root,'users/host'),{name:'X'}));
  await set(child(owner.root,'users/host'),{name:'host'});
  await deny('전체 계정 목록',get(child(player.root,'users')));
  await update(owner,{'connections/p_host':{current:'old',old:Date.now()}});
  await deny('재접속 유예 중 방장 교체',update(player,{hostId:id}));
  await update(owner,{'connections/p_host':{current:'old',old:Date.now()-181000}});
  await update(player,{hostId:id});
  await deny('이전 방장이 방 삭제',set(owner,null));
  await set(player,null);
  assert.deepEqual(await read(other),otherRoom);
  const team=child(player.root,otherKey), teamHost=seatId('other');
  await update(team,seatPatch(otherRoom,id,member,false,()=>4));
  await update(team,{['players/'+id+'/team']:'A'});
  await deny('다른 사람의 팀 변경',update(team,{['players/'+teamHost+'/team']:'B'}));
  await update(other,{gameState:'playing',roundId:'team-test',turnOrder:[id,teamHost],
    ['players/'+teamHost+'/hand']:[{num:5,color:'black',revealed:false}],
    ['players/'+id+'/hand']:[{num:2,color:'white',revealed:false}]});
  await deny('아군 타일 공개',update(team,{['players/'+teamHost+'/hand/0/revealed']:true,lastGuess:{...hit,target:teamHost}}));
  await deny('시작 후 팀 변경',update(team,{['players/'+id+'/team']:'B'}));
  await update(team,leavePatch(await read(team),id));
  assert.equal((await read(other)).players[id].left,true);
  await deny('나간 뒤 게임 상태 수정',update(team,{turnIndex:1}));
  await set(other,null);
  console.log('권한 검증 통과 · 금지 동작 '+blocked+'건 차단');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const address=process.env.FIREBASE_DATABASE_EMULATOR_HOST || '';
  assert.match(address,/^127\.0\.0\.1:\d{1,5}$/, '로컬 에뮬레이터 주소가 필요합니다.');
  const port=Number(address.split(':')[1]);
  assert(port>0 && port<65536);
  const {initializeApp,deleteApp}=await import('firebase/app');
  const sdk=await import('firebase/database');
  const apps=[];
  function open(uid) {
    const app=initializeApp({projectId:'demo-davinci',databaseURL:'https://demo-davinci-default-rtdb.firebaseio.com'},uid || 'anon');
    apps.push(app);
    const db=sdk.getDatabase(app);
    sdk.connectDatabaseEmulator(db,'127.0.0.1',port,uid ? {mockUserToken:{sub:uid,user_id:uid,firebase:{sign_in_provider:'password'}}} : {});
    return db;
  }
  try { await check({open,sdk}); }
  finally { await Promise.all(apps.map(deleteApp)); }
}
