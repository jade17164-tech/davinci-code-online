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

const lines = {
  dash: {name:'대시', win:'와, 이겼어요! 멋진 추리였어요!', loss:'아깝다! 다음 판엔 해낼 수 있어요.'},
  dot: {name:'도트', win:'해냈어요! 추리가 딱 맞았네요!', loss:'아쉬워요. 우리, 한 판 더 해 볼까요?'}
};

function preference(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}

export function createRoundResult({sound, act, viewHands, audible}) {
  const el = id => document.getElementById('rr-'+id);
  const dialog = document.getElementById('round-result');
  const skip = el('skip'), again = el('again'), back = el('return'), inspect = el('inspect');
  let current, last, dash, timeout, stopSound, voice, voiceTimer, busy = false;
  function updateSkip() {
    const focused = document.activeElement === skip;
    skip.hidden = !timeout && !voice;
    if (skip.hidden && focused) el('title').focus({preventScroll:true});
  }
  function finishMotion() {
    clearTimeout(timeout);
    timeout = null;
    dialog.classList.remove('rr-playing');
    el('sparks').replaceChildren();
    dash?.skip();
    stopSound?.();
    stopSound = null;
    updateSkip();
  }
  function stopVoice() {
    clearTimeout(voiceTimer);
    if (!voice) return;
    voice.onended = voice.onerror = null;
    voice.pause();
    voice = null;
    updateSkip();
  }
  function settle() {
    finishMotion();
    stopVoice();
  }
  function speak(character,outcome) {
    if (typeof Audio === 'undefined' || preference('davinci_dash_mute')==='yes') return;
    const clip = voice = new Audio('audio/dash/result/'+character+'-'+outcome+'.mp3');
    clip.volume = .85;
    clip.onended = clip.onerror = stopVoice;
    // 종소리가 끝나면 말한다. 동작이 먼저 끝나도 대사는 끝까지 들려준다.
    voiceTimer = setTimeout(() => {
      if (clip !== voice) return;
      if (document.hidden || !dialog.open || !canHear() || preference('davinci_dash_mute')==='yes') return stopVoice();
      // 로딩이 지연되면 자막만 남겨 이미 지난 장면의 목소리가 나오지 않게 한다.
      voiceTimer = setTimeout(stopVoice,1800);
      clip.play().then(() => {
        if (clip===voice) clearTimeout(voiceTimer);
      }, () => {
        if (clip===voice) stopVoice();
      });
    },stopSound ? (outcome==='win' ? 1460 : 1140) : 0);
  }
  function canHear() {
    return audible?.() !== false && preference('davinci_sfx') !== 'off';
  }
  function clear() {
    if (!current) return;
    settle();
    dash?.dispose();
    if (current.review) viewHands(false);
    dash = current = null;
    busy = false;
    inspect.disabled = again.disabled = back.disabled = false;
    dialog.close();
  }
  function hands() {
    if (!current || busy || current.review) return;
    settle();
    current.review = true;
    dialog.close();
    viewHands(true);
  }
  function reopen() {
    if (!current || dialog.open) return;
    if (current.review) {
      current.review = false;
      viewHands(false);
    }
    dialog.showModal();
    dialog.scrollTop = 0;
    el('title').focus({preventScroll:true});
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
    let seen = last?.id === current.id;
    let character = seen ? last.character : null;
    try {
      if (!seen && sessionStorage.getItem('davinci_result_seen')===current.id) {
        seen = true;
        character = sessionStorage.getItem('davinci_result_character');
      }
    } catch { /* 저장소를 쓸 수 없을 때는 마지막 판만 기억한다. */ }
    if (!observer && character!=='dash' && character!=='dot') {
      character = Math.random() < .5 ? 'dash' : 'dot';
    }
    last = {id:current.id,character};
    try {
      sessionStorage.setItem('davinci_result_seen',current.id);
      sessionStorage.setItem('davinci_result_character',character || '');
    } catch {}
    const first = !observer && !seen && !document.hidden;
    const animate = first && !reducedMotion;
    const talk = !observer && !['motion','off'].includes(preference('davinci_match_dash_v1'));
    dialog.dataset.outcome = outcome;
    dialog.dataset.character = observer ? '' : character;
    const line = el('line');
    line.hidden = !talk;
    line.replaceChildren();
    if (talk) {
      const name = document.createElement('strong');
      name.textContent = lines[character].name;
      line.append(name,' '+lines[character][outcome]);
    }
    el('title').textContent = observer ? '관전 종료' : win ? '승리!' : '아쉬운 패배';
    const team = data.gameMode==='team';
    const winner = winnerName ? winnerName+' 승리' : '경기 종료';
    el('caption').textContent = ai ? mode+' · '+(win?'AI를 이겼어요!':winner) :
      mode+' · '+(win && !team ? '마지막까지 살아남았어요!' : winner);
    el('stats-title').textContent = observer ? (team?'승리 팀 기록':'승자의 기록') : '이번 판 내 기록';
    el('correct').textContent = correct+'회';
    el('wrong').textContent = wrong+'회';
    el('rate').textContent = (correct+wrong) ? rate+'%' : '—';
    el('best').textContent = best+'회';
    el('notice').textContent = '';
    again.textContent = '한 판 더';
    again.hidden = false;
    back.textContent = ai ? '홈으로' : '대기실 복귀';
    sync(data,me);
    dialog.classList.toggle('rr-playing',animate);
    reopen();
    if (first && canHear()) {
      stopSound = sound(outcome);
      if (talk) speak(character,outcome);
    }
    if (!observer) dash = window.mountResultDash?.(el('dash'),outcome,{reducedMotion:!animate,character});
    if (animate) {
      timeout = setTimeout(finishMotion,1850);
      if (win && Element.prototype.animate) burst(el('sparks'));
    }
    updateSkip();
  }
  async function perform(replay) {
    if (!current || busy) return;
    settle();
    const before = current;
    busy = inspect.disabled = again.disabled = back.disabled = true;
    try {
      const message = await act(replay,current.id);
      if (current===before) {
        if (message) el('notice').textContent = message;
        else clear();
      }
    } catch {
      if (current===before) el('notice').textContent = '연결을 확인한 후 다시 눌러 주세요.';
    } finally {
      if (current===before) busy = inspect.disabled = again.disabled = back.disabled = false;
    }
  }
  skip.onclick = settle;
  inspect.onclick = hands;
  again.onclick = () => perform(true);
  back.onclick = () => perform(false);
  dialog.addEventListener('cancel',event=>{
    event.preventDefault();
    if (!skip.hidden) settle();
    else hands();
  });
  window.addEventListener('davinci:room-exit',clear);
  window.addEventListener('pagehide',settle);
  document.addEventListener('visibilitychange',() => { if (document.hidden) settle(); });
  return {show, clear, sync, reopen};
}
