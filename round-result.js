// 한 판의 결과와 연출은 실시간 방 데이터가 갱신되어도 한 번만 보여 준다.
export function playRoundChord(ctx, outcome) {
  if (!ctx || ctx.state !== 'running' || !['win','loss'].includes(outcome)) return;
  const bus = ctx.createGain();
  bus.connect(ctx.destination);
  const start = ctx.currentTime;
  // 짧은 망치 소리와 높은 배음을 섞은 종소리. 패배는 부드럽게 두 음만 내려간다.
  const win = outcome === 'win';
  const notes = win ? [
    [0,196,.72,.105], [0,392,.43,.14], [.10,494,.42,.11], [.20,587,.46,.12],
    [.35,784,.5,.12], [.55,294,.84,.085], [.55,494,.76,.08], [.55,1175,.88,.10],
    [.79,1568,.65,.045]
  ] : [[0,392,.64,.085], [.24,294,.78,.085], [.24,196,.88,.055]];
  let last;
  for (const [at, frequency, duration, volume] of notes) {
    for (const [ratio, weight, length] of [[1,1,1],[2.004,.25,.48],[3.01,.08,.22]]) {
      const t = start + at, d = duration * length;
      const osc = ctx.createOscillator(), gain = ctx.createGain();
      osc.frequency.value = frequency * ratio;
      gain.gain.setValueAtTime(0,t);
      gain.gain.linearRampToValueAtTime(volume * weight,t + (win ? .009 : .035));
      gain.gain.exponentialRampToValueAtTime(.0001,t+d);
      osc.connect(gain).connect(bus);
      osc.start(t);
      osc.stop(t + d + .01);
      if (ratio === 1) last = osc;
    }
  }
  last.onended = () => bus.disconnect();
  return () => bus.gain.setTargetAtTime(0,ctx.currentTime,.012);
}

// 두 줄기에서 금박 조각이 솟아올랐다가 서로 다른 속도로 흩어진다.
function burst(container) {
  const size = container.clientWidth;
  for (let i=0; i<38; i++) {
    const flake = document.createElement('i');
    const side = i % 2 ? 1 : -1;
    const x = side * (.18 + Math.random() * .34);
    const rise = .48 + Math.random() * .48;
    const angle = 160 + Math.random() * 460;
    container.append(flake);
    const keys = Array.from({length:13}, (_,j) => {
      const t = j/12;
      const dx = x*(.34 + .68*t) + Math.sin(t*7+i)*.03;
      const dy = -4*rise*t*(1-t) + t*t*.28;
      return {transform:'translate('+dx*size+'px,'+dy*size+'px) rotate('+t*angle+'deg) rotateY('+t*angle*1.6+'deg)',
        opacity:Math.min(1,t*10,(1-t)*3)};
    });
    flake.animate(keys,{duration:1080+Math.random()*540,delay:Math.random()*160});
  }
}

function drawHands(container,data,me) {
  container.replaceChildren();
  const ids = Object.keys(data.players);
  ids.sort((a,b) => Number(b===me)-Number(a===me));
  for (const id of ids) {
    const p = data.players[id];
    const row = document.createElement('div'), name = document.createElement('strong');
    const team = data.gameMode==='team' ? '팀 '+p.team+' · ' : '';
    name.textContent = team+(p.name || '참가자')+(id===me && p.name!=='나'?' (나)':'');
    const won = data.winningIds?.includes(id) && !p.left;
    const tag = document.createElement('span');
    tag.textContent = p.left ? '나감' : won ? '승리' : '패배';
    if (won) tag.className = 'rr-winner';
    name.append(tag);
    row.append(name);
    for (const tile of p.hand || []) {
      const el = document.createElement('i');
      el.className = tile.color==='black' ? 'rr-black' : 'rr-white';
      el.textContent = tile.num===-1 ? '–' : tile.num;
      el.setAttribute('aria-label',(tile.color==='black'?'검은 ':'흰 ')+(tile.num===-1?'조커':tile.num));
      row.append(el);
    }
    container.append(row);
  }
}

export function createRoundResult({sound, act}) {
  const el = id => document.getElementById('rr-'+id);
  const dialog = document.getElementById('round-result');
  const skip = el('skip'), again = el('again'), back = el('return'), inspect = el('inspect');
  let current, dash, timeout, stopSound, busy = false;
  function settle() {
    clearTimeout(timeout);
    const focused = document.activeElement === skip;
    skip.hidden = true;
    dialog.classList.remove('rr-playing');
    el('sparks').replaceChildren();
    dash?.skip();
    stopSound?.();
    stopSound = null;
    if (focused) el('title').focus({preventScroll:true});
  }
  function clear() {
    if (!current) return;
    settle();
    dash?.dispose();
    dash = current = null;
    busy = false;
    again.disabled = back.disabled = false;
    dialog.close();
    el('players').replaceChildren();
  }
  function hands(show) {
    settle();
    dialog.classList.toggle('rr-review',show);
    el('hands').hidden = !show;
    el('summary').hidden = show;
    inspect.textContent = show ? '결과로 돌아가기' : '최종 패 보기';
    dialog.scrollTop = el('players').scrollTop = 0;
    if (show) el('hands').querySelector('h3').focus({preventScroll:true});
    else el('title').focus({preventScroll:true});
  }
  function sync(data,me) {
    if (!current || current.ai) return;
    const host = data.hostId === me;
    const requested = Object.keys(data.rematch || {}).filter(id=>data.players?.[id] && !data.players[id].left && data.rematch[id]===current.id);
    const waiting = data.gameState==='waiting';
    const sent = !host && requested.includes(me);
    again.hidden = current.observer || sent || (waiting && !host);
    again.textContent = host ? '한 판 더' : '한 판 더 요청';
    el('notice').textContent = sent ? '방장에게 한 판 더 요청했어요.' :
      host && requested.length ? requested.length+'명이 한 판 더 하고 싶어 해요.' : '';
  }
  function show(data,me,result,mode,ai) {
    if (!result) { clear(); return; }
    if (current?.id===result.roundId) { sync(data,me); return; }
    clear();
    const {outcome,winnerName,correct,wrong,rate,best} = result;
    const observer = outcome==='spectator', win = outcome==='win';
    current = {id:result.roundId,ai,observer};
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let seen = false;
    try {
      const key = 'davinci_result_seen';
      seen = sessionStorage.getItem(key)===current.id;
      sessionStorage.setItem(key,current.id);
    } catch { /* 저장소가 막혀도 현재 화면의 중복 재생은 막는다. */ }
    const animate = !observer && !reducedMotion && !seen && !document.hidden;
    dialog.dataset.outcome = outcome;
    dialog.classList.remove('rr-review');
    el('summary').hidden = false;
    el('hands').hidden = true;
    el('title').textContent = observer ? '관전 종료' : win ? '승리!' : '아쉬운 패배';
    const team = data.gameMode==='team';
    const winner = winnerName ? winnerName+' 승리' : '경기 종료';
    el('caption').textContent = ai ? mode+' · '+(win?'AI를 이겼어요!':'다시 도전해 볼까요?') :
      mode+' · '+(win && !team ? '마지막까지 살아남았어요!' : winner);
    el('stats-title').textContent = observer ? (team?'승리 팀 기록':'승자의 기록') : '이번 판 내 기록';
    el('correct').textContent = correct+'회';
    el('wrong').textContent = wrong+'회';
    el('rate').textContent = (correct+wrong) ? rate+'%' : '—';
    el('best').textContent = best+'회';
    drawHands(el('players'),data,me);
    el('notice').textContent = '';
    again.textContent = '한 판 더';
    again.hidden = false;
    back.textContent = ai ? '홈으로' : '대기실 복귀';
    inspect.textContent = '최종 패 보기';
    sync(data,me);
    skip.hidden = !animate;
    dialog.classList.toggle('rr-playing',animate);
    dialog.showModal();
    dialog.scrollTop = 0;
    el('title').focus({preventScroll:true});
    if (!observer) {
      if (!seen && !document.hidden) stopSound = sound(outcome);
      dash = window.mountResultDash?.(el('dash'),outcome,{reducedMotion:!animate});
    }
    if (animate) {
      timeout = setTimeout(settle,1850);
      if (win && Element.prototype.animate) burst(el('sparks'));
    }
  }
  async function perform(replay) {
    if (!current || busy) return;
    settle();
    const before = current;
    busy = again.disabled = back.disabled = true;
    try {
      const message = await act(replay,current.id);
      if (current===before) {
        if (message) el('notice').textContent = message;
        else clear();
      }
    } catch {
      if (current===before) el('notice').textContent = '연결을 확인한 후 다시 눌러 주세요.';
    } finally {
      if (current===before) busy = again.disabled = back.disabled = false;
    }
  }
  skip.onclick = settle;
  inspect.onclick = () => hands(el('hands').hidden);
  again.onclick = () => perform(true);
  back.onclick = () => perform(false);
  dialog.addEventListener('cancel',event=>{
    event.preventDefault();
    if (!skip.hidden) settle();
    else if (!el('hands').hidden) hands(false);
    else dialog.close();
  });
  window.addEventListener('davinci:room-exit',clear);
  return {show, clear, sync, reopen() {
    if (!current || dialog.open) return;
    dialog.showModal();
    hands(false);
  }};
}
