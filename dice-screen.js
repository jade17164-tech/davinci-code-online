import {rollDie, standings, ROLL_MS} from './dice-order.js';
import {makeTable} from './dice-scene.js';

export function createDiceScreen({clock, submit, resume, sound, toggle, exit}) {
  const screen=document.createElement('section');
  screen.id='dice-screen';
  screen.hidden=true;
  screen.setAttribute('aria-label','순서 정하기');
  screen.innerHTML=`
    <div class="ds-layout">
      <div class="ds-bar"><button class="ds-exit">나가기</button><b>순서 정하기</b><button class="ds-sound" role="switch">효과음</button></div>
      <div class="ds-title"><div class="ds-dash"><img src="icons/joker-guide.png" alt="대시"></div>
        <div aria-live="polite"><span>대시</span><h2></h2><p></p></div></div>
      <div class="ds-stage"><div class="ds-dial"><div class="ds-inlay"></div><canvas aria-hidden="true"></canvas><div class="ds-tags"></div></div></div>
      <div class="ds-bottom"><div class="ds-list"></div><button class="ds-throw"></button><div class="ds-timer"></div></div>
    </div>`;
  document.body.append(screen);
  const find=sel=>screen.querySelector(sel);
  const button=find('.ds-throw'), mute=find('.ds-sound'), mascot=find('.ds-dash');
  const lower=find('.ds-list'), timer=find('.ds-timer');
  const board=document.getElementById('game-screen');
  let room,me,table,loop,shown,displayKey,lastView,animUntil=0,submitting=false,failed=false;
  let seats=[],tags={},seen={},epoch=0,botAt=0,lastCue;
  const label=id=>id===me?'나':room.players[id].name;
  const syncSound=()=>{
    mute.setAttribute('aria-checked',String(sound.enabled));
    mute.textContent=sound.enabled?'소리 켬':'소리 끔';
  };
  mute.onclick=()=>{
    toggle();syncSound();
    if(!sound.enabled) window.gameGuide?.quiet();
  };
  find('.ds-exit').onclick=exit;
  function close(){
    if(screen.hidden) return;
    epoch++;
    screen.hidden=true;
    board.inert=false;
    clearInterval(loop);
    table?.dispose();
    table=null;
    window.gameGuide?.stopDice();
    room=null;
    submitting=false;
  }
  function finish(){
    const data=room;
    shown=data.roundId;
    close();
    resume(data);
  }
  function renderTable(ids){
    const order=[...ids.filter(id=>id!==me).sort(),...ids.filter(id=>id===me)];
    if(seats.join('|')===order.join('|')) return;
    table?.dispose();
    seats=order;
    seen={};tags={};
    const surface=find('.ds-dial');
    find('.ds-tags').replaceChildren();
    try {table=makeTable(surface,sound.dice);}
    catch {table=null;}
    surface.classList.toggle('flat',!table);
    seats.forEach((id,i)=>{
      const tag=tags[id]=document.createElement('div');
      if(id===me) tag.classList.add('self');
      const name=document.createElement('span');
      name.textContent=label(id);
      tag.append(name,document.createElement('b'));
      find('.ds-tags').append(tag);
    });
  }

  async function cast(automatic=false){
    if(!room || submitting || room.turnOrder || !room.players[me] || room.players[me].left) return;
    const {dice,roundId}=room;
    const current=epoch;
    submitting=true;
    failed=false;
    button.disabled=true;
    const values={};
    for(const id of standings(room).pending){
      if(automatic || me===id || room.level) values[id]=rollDie();
    }
    try {
      await submit({roundId,step:dice.step,by:me,values,automatic,now:clock()});
    } catch {
      if(current===epoch) {
        failed=true;
        setTimeout(()=>{if(current===epoch) failed=false;},2400);
      }
    } finally {
      if(current===epoch) {submitting=false;tick();}
    }
  }
  button.onclick=()=>room?.turnOrder ? finish() : cast();
  function tick(){
    if(!room) return;
    const {dice,turnOrder}=room;
    const {pending,ids}=standings(room);
    const now=clock(),remaining=Math.max(0,Math.ceil((dice.deadline-now)/1000));
    const moving=animUntil>performance.now() || (!turnOrder && dice.againAt>now);
    const done=turnOrder && !moving;
    const participant=ids.includes(me);
    const mine=pending.includes(me);
    const step=turnOrder?'ready':dice.step>1?'again':'intro';
    const view=moving?'rolling':step+'-'+dice.step;
    if(done && now>=dice.endsAt) return finish();
    if(lastView!==view) {
      lastView=view;
      const title=done ? (ids[0]===me?'내가 첫 번째예요!':label(ids[0])+' 먼저 시작!')
        : moving?'주사위가 굴러가요':dice.step>1?'동점이에요!':'작은 눈부터 시작!';
      find('h2').textContent=title;
      find('p').textContent=done?'이 순서로 돌아가며 추리해요.':moving?'어떤 눈이 나올까요?':
        dice.step>1?'동점인 사람만 다시 굴려요.':'같은 눈이 나오면 다시 굴려요.';
      if(!moving && lastCue!==view) {
        lastCue=view;
        if (step==='again') botAt=now+1650;
        window.gameGuide?.dice(mascot,step,sound.enabled && !document.hidden);
      }
    }
    const key=[view,...ids.map(id=>id+':'+(dice.rolls?.[id]||[]).join('.'))].join('/');
    if(key!==displayKey){
      displayKey=key;
      lower.replaceChildren();
      const list=done?ids:seats;
      list.forEach((id,i)=>{
        const scores=dice.rolls?.[id]||[];
        const tag=tags[id];
        tag.lastChild.textContent=moving?'':scores.at(-1)||'';
        tag.classList.toggle('first',!!done && !i);
        const row=document.createElement('div');
        const num=document.createElement('b');
        num.textContent=done?(i+1)+'':'';
        const who=document.createElement('span');who.textContent=label(id);
        const score=document.createElement('strong');
        score.textContent=moving?'⋯':pending.includes(id)?(scores.length?'다시':'대기'):scores.slice(-3).join(' › ');
        row.append(num,who,score);
        row.className=(done&&!i?'first ':'')+(id===me?'mine':'');
        lower.append(row);
      });
    }
    const sent=room.diceVotes?.[me]?.step===dice.step;
    const canRoll=mine && !sent && !turnOrder && !(dice.againAt>now);
    button.disabled=submitting || (!done && !canRoll);
    button.textContent=done?'게임 시작':moving && !canRoll?'굴리는 중…':submitting?'확인 중…':!participant?'관전 중':
      sent && mine?'확인 중…':!mine?'다른 참가자를 기다려요':dice.step>1?'다시 굴리기':'주사위 굴리기';
    timer.textContent=failed?'연결을 확인하고 다시 시도해 주세요.':done?'잠시 후 자동으로 시작해요':
      moving && !canRoll?'':remaining+'초 후 자동으로 굴려요';
    if(!moving && !turnOrder && participant && !submitting && !failed) {
      if((room.level || room.hostId===me) && (!remaining || !pending.length || ids.length===1)) cast(true);
      else if(room.level && !mine && now>=botAt) cast();
    }
  }
  const wake=()=>{failed=false;tick();};
  window.addEventListener('online',wake);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden) wake();});
  function update(data,player){
    if(!data.dice || data.isGameOver || data.roundId===shown ||
      (data.turnOrder && data.dice.endsAt<=clock())) {close();return false;}
    if(room?.roundId!==data.roundId) {
      close();
      board.inert=true;
      screen.hidden=false;
      seats=[];lastCue=lastView=displayKey=null;failed=false;animUntil=0;
      syncSound();
      loop=setInterval(tick,120);
    }
    room=data;
    me=player;
    renderTable(standings(room).ids);
    seats.forEach((id,i)=>{
      const rolls=room.dice.rolls?.[id]||[];
      if(seen[id]===rolls.length) return;
      const animate=rolls.length>0 && (seen[id]!=null || !!room.turnOrder);
      seen[id]=rolls.length;
      const n=rolls.at(-1);
      if(animate) animUntil=performance.now()+(matchMedia('(prefers-reduced-motion: reduce)').matches?120:ROLL_MS+150);
      if(table) table.put(id,i,seats.length,id===me,n,animate,tags[id]);
      else tags[id].dataset.face=n?String.fromCodePoint(9855+n):'?';
    });
    tick();
    if(!screen.hidden && !screen.contains(document.activeElement) && !button.disabled) button.focus({preventScroll:true});
    return true;
  }
  window.addEventListener('davinci:room-exit',close);
  return {update,close,get active(){return !screen.hidden;}};
}
