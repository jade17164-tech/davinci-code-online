// 대시의 연습 대국은 실전과 같은 렌더러를 사용하되 실제 방에는 접속하지 않는다.
(() => {
  const id = name => document.getElementById(name);
  const dialog = id('rules-modal');
  const stage = id('guide-stage');
  const board = id('guide-board');
  const shell = dialog.querySelector('.guide-shell');
  const title = id('guide-title');
  const line = id('guide-line');
  const scene = id('guide-scene');
  const actions = id('guide-actions');
  const voice = id('guide-voice');
  const skip = id('guide-skip');
  const progress = id('guide-progress');
  const player = new Audio();
  const dash = window.createDash?.(player);
  const mascot = shell.querySelector('.guide-mascot');
  const hello = id('dash-hello');
  hello.onclick = () => dash?.wave();
  const loginDash = id('auth-dash');
  const secret = id('auth-secret');
  loginDash.onclick = () => dash?.wave();
  secret.onclick = () => {
    const reveal = secret.getAttribute('aria-pressed') !== 'true';
    secret.textContent = reveal ? '7' : '?';
    secret.setAttribute('aria-pressed', String(reveal));
    secret.setAttribute('aria-label', reveal ? '7 다시 숨기기' : '숨은 숫자 보기');
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      secret.animate([{scale:'1'}, {scale:'1.13'}, {scale:'1'}], {duration:340});
    }
    dash?.wave();
  };

  // 설명창과 연습판이 닫히면 같은 대시를 다시 로그인 화면에 놓는다.
  function showLoginDash() {
    if (!dialog.open && stage.hidden && !id('auth-screen').classList.contains('hidden')) {
      dash?.show(loginDash);
    }
  }
  new MutationObserver(showLoginDash).observe(id('auth-screen'), {attributes:true, attributeFilter:['class']});
  dialog.addEventListener('close', showLoginDash);
  showLoginDash();
  const heard = new Set();
  let table, welcomeKey, coaching, beforeLogin, lastFocus;
  let current = -1, frame, elapsed, lastTime, marker, cue, choices, state;
  let guessing = false, reminder = '', soundPlaying, resumeAudio;
  const pad = document.createElement('div');
  pad.id = 'guide-guess';
  pad.hidden = true;
  stage.append(pad);
  const prompt = document.createElement('p');
  prompt.setAttribute('aria-live','polite');
  const keys = document.createElement('div');
  pad.append(prompt,keys);
  for (const num of [0,1,2,3,4,5,6,7,8,9,10,11,-1]) {
    const key = document.createElement('button');
    key.type = 'button';
    key.textContent = num < 0 ? '조커 −' : num;
    key.onclick = () => guess(num);
    keys.append(key);
  }

  // 음성 번호, 제목, 대사, 지금 할 일, 강조할 대상, 막혔을 때의 도움말.
  const scenes = [
    [1, '목표', '안녕! 난 조커 탐정 대시예요. 내 패가 다 들키기 전에 상대 패를 전부 맞히면 승리!', '첫 장 받기를 눌러 시작해요', null, '아래 금색 첫 장 받기를 눌러요. 두 사람에게 4장씩 나눠 줄게요.'],
    [11, '시작 패', '자, 처음 받은 타일을 순서대로 놓아 봐요.', '2 / 4　흰 6 왼쪽의 + 를 눌러요', 'slot', '2는 6보다 작아요. 내 패의 흰 6 왼쪽에 있는 + 를 눌러요.'],
    [2, '타일 순서', '검은색과 흰색에 0부터 11까지 하나씩! 내 패는 왼쪽부터 작은 수대로 놓아요.', '3 / 4　흰 6 오른쪽의 + 를 눌러요', 'slot', '10이 가장 크니까 내 패 맨 오른쪽의 + 를 눌러요.'],
    [3, '조커', '줄이 그어진 이 녀석, 저랑 똑같죠? 조커는 어디에 둬도 돼요.', '4 / 4　원하는 + 자리를 눌러요', 'slot', '조커는 숫자가 없어요. 아래 + 네 곳 중 마음에 드는 곳을 눌러요.'],
    [12, '첫 차례', '우리 차례예요! 검은 더미나 흰 더미를 눌러 한 장 뽑아요.', '가운데 더미 두 개 중 하나를 눌러요', 'deck', '게임판 가운데 쌓여 있는 검은 더미와 흰 더미 중 하나를 눌러요.'],
    [13, '첫 배치', '자리가 보이죠? 더하기를 눌러서 쏙, 끼워 넣어요.', '6과 10 사이의 + 를 눌러요', 'slot', '8은 6보다 크고 10보다 작아요. 두 숫자 사이의 + 를 눌러요.'],
    [14, '첫 추리', '이번엔 상대의 숨은 타일을 눌러서, 숫자를 맞혀 봐요.', '상대 패 맨 오른쪽 흰 타일을 눌러요', 'four', '위쪽이 상대 패예요. 맨 오른쪽에 서 있는 흰 타일을 눌러요.'],
    [15, '정답! 흰 4', '정답! 한 번 더 도전할까요? 자신 없으면 턴을 넘겨도 돼요.', '이번엔 턴 넘기기를 눌러요', 'four', '맞힌 타일은 누워요. 아래 금색 턴 넘기기를 눌러 상대에게 기회를 줘요.'],
    [4, '뽑기', '자, 우리 차례예요. 두 더미 중에서… 이번엔 검은색을 한 장 뽑아 볼까요?', '가운데 검은 더미를 눌러요', 'deck', '같은 숫자를 놓는 연습이에요. 가운데 왼쪽의 검은 더미를 눌러요.'],
    [5, '배치', '검은 6이네요! 숫자가 같으면 검은색 먼저. 흰 6 앞의 더하기를 톡!', '흰 6 앞의 + 를 눌러요', 'slot', '숫자가 같으면 검은색이 왼쪽이에요. 흰 6 앞의 + 를 눌러요.'],
    [6, '마지막 추리', '잠깐! 아까 상대가 제 조커를 보고 검은 5냐고 물었죠? 흠… 속임수일 수도 있어요.', '상대 7과 4 사이의 검은 타일을 눌러요', 'other', '상대의 누운 7과 4 사이에 서 있는 검은 타일을 눌러요.']
  ].map(([sound, heading, message, hint, target, help]) =>
    ({sound, heading, message, hint, target, help}));
  const clip = () => scenes[current]?.sound ?? 0;
  function reached(sound, beat = 1) {
    const index = scenes.findIndex(s => s.sound === sound);
    return current > index || (current === index && cue >= beat);
  }

  function read(key) {
    try { return localStorage.getItem(key); } catch { return null; }
  }
  function save(key, value) {
    try { localStorage.setItem(key, value); } catch {}
  }

  player.muted = read('davinci_dash_mute') === 'yes';
  function labelVoice() {
    voice.textContent = player.muted ? '음성 켜기' : '음성 끄기';
  }
  voice.onclick = () => {
    if (player.error || voice.textContent === '음성 다시 시도') {
      labelVoice();
      return speak(soundPlaying);
    }
    player.muted = !player.muted;
    save('davinci_dash_mute', player.muted ? 'yes' : 'no');
    labelVoice();
    if (!player.muted && player.paused && (!cue || current < 0)) speak(soundPlaying);
  };
  function speak(n) {
    soundPlaying = n;
    player.pause();
    player.src = 'audio/dash/' + String(n).padStart(2, '0') + '.mp3';
    player.play().catch(error => {
      if (error.name !== 'AbortError') voice.textContent = '음성 다시 시도';
    });
  }
  function speaking() {
    stage.classList.toggle('speaking', !player.paused && !player.muted && !player.ended);
  }
  for (const event of ['playing', 'pause', 'ended', 'volumechange']) player.addEventListener(event, speaking);

  function button(text, run, style = '') {
    const el = document.createElement('button');
    el.type = 'button';
    el.textContent = text;
    el.className = style;
    el.onclick = run;
    actions.append(el);
    return el;
  }

  function close() {
    cancelAnimationFrame(frame);
    player.pause();
    current = -1;
    guessing = false;
    pad.hidden = true;
    clearReminder();
    stage.classList.remove('guessing');
    if (!stage.hidden) {
      dash?.leave();
      board.hidden = stage.hidden = true;
      document.querySelector('.game-container').inert = false;
      dialog.append(shell);
      skip.hidden = voice.hidden = progress.hidden = true;
      lastFocus?.focus({preventScroll:true});
      showLoginDash();
    }
    dialog.close();
  }
  id('close-rules-btn').onclick = close;
  skip.onclick = () => {
    if (current < 0) return;
    coaching = false;
    heard.clear();
    if (!id('auth-screen').classList.contains('hidden')) beforeLogin = 'skip';
    else if (welcomeKey) save(welcomeKey, 'skip');
    close();
  };
  document.addEventListener('keydown', event => {
    if (stage.hidden) return;
    if (event.key === 'Escape') guessing ? selectNumber(false) : close();
  });

  function show(heading, message, label) {
    player.pause();
    title.textContent = heading;
    line.textContent = message;
    id('guide-step').textContent = label;
    scene.replaceChildren();
    actions.replaceChildren();
    if (!dialog.open) {
      lastFocus = document.activeElement;
      dialog.showModal();
    }
    title.focus({preventScroll:true});
    dialog.scrollTop = 0;
    dash?.show(mascot);
  }

  function openTable() {
    dialog.close();
    stage.append(shell);
    document.querySelector('.game-container').inert = true;
    stage.hidden = board.hidden = progress.hidden = voice.hidden = false;
    actions.replaceChildren();
    title.focus({preventScroll:true});
    if (table === undefined) {
      try {
        table = createBoard3D('dash-');
        table.mount({canvas:id('guide-gl'), app:board, labels:id('guide-labels')});
        table.onPick(choose);
        table.setGlyph(.84);
        table.setFit(.95);
        id('guide-gl').addEventListener('webglcontextlost', useFlatTable, {once:true});
      } catch {
        useFlatTable();
      }
    }
  }

  function useFlatTable() {
    dash?.leave();
    table = null;
    id('guide-gl').hidden = id('guide-labels').hidden = true;
    id('guide-flat').hidden = false;
    if (stage.hidden) return;
    dash?.show(mascot, clip());
    if (current >= 0) deal();
    else if (stage.classList.contains('complete')) {
      // 마지막 장면 이후 그래픽 기능이 꺼져도 빈 연습판이 남지 않게 한다.
      id('guide-flat').textContent = '연습 완료';
    }
  }

  // 3D를 지원하지 않는 기기에서도 같은 패와 단서를 보여 준다.
  function flatTable({players:[me, other], decks, slots, canDraw, targets}) {
    const row = (tiles, mine) => tiles.map(t => {
      const face = t.revealed || mine ? (t.num === -1 ? '−' : t.num) : '?';
      const idx = other.hand.indexOf(t);
      if (!mine && targets.some(target => target.idx === idx)) {
        return `<button class="${t.color} mark" data-target="${idx}" aria-label="상대의 강조된 타일">?</button>`;
      }
      return `<span class="${t.color} ${t.revealed ? 'revealed' : ''} ${t.id === marker ? 'mark' : ''}">${face}</span>`;
    }).join('');
    const rack = [];
    for (let i = 0; i <= me.hand.length; i++) {
      if (slots.includes(i)) rack.push(`<button data-slot="${i}" aria-label="${i+1}번째 자리에 놓기">+</button>`);
      if (me.hand[i]) rack.push(row([me.hand[i]],true));
    }
    const deck = (color, label) => {
      const text = label + ' ' + decks[color];
      return canDraw && (clip() === 12 || color === 'black')
        ? `<button data-color="${color}">${text}</button>` : text;
    };
    id('guide-flat').innerHTML = `<div>상대 패</div><div>${row([...other.hand].reverse(),false)}</div>
      <div>${me.pending ? '받은 타일 ' + row([me.pending],true) : deck('black','검은') + '　' + deck('white','흰')}</div>
      <div>${rack.join('')}</div><div>내 패</div>`;
  }

  id('guide-flat').onclick = event => {
    const {slot, color, target} = event.target.dataset;
    if (target != null) choose({type:'target', pi:1, idx:Number(target)});
    if (slot != null) choose({type:'slot', idx:Number(slot)});
    if (color) choose({type:'deck', color});
  };

  const numberHint = () => clip() === 14
    ? '첫 연습은 흰 4예요. 아래에서 4를 눌러요.'
    : '검은 4는 흰 4보다 앞에 와요. 5와 6 중 내 패에 없는 수를 골라요.';

  function clearReminder() {
    reminder = '';
    elapsed = 0;
    stage.classList.remove('nudge');
  }

  function help(message) {
    if (current < 0 || cue || document.hidden) return;
    const text = message || (guessing ? numberHint() : scenes[current].help);
    if (reminder === text) return;
    reminder = text;
    stage.classList.add('nudge');
    if (guessing) prompt.textContent = text;
    else line.textContent = text;
  }

  function controls() {
    actions.replaceChildren();
    const sound = clip();
    if (current) button('이전', () => guessing ? selectNumber(false) : play(current - 1));
    if (sound === 1 || sound === 15) {
      button(sound === 1 ? '첫 장 받기' : '턴 넘기기', accept, 'primary');
    } else {
      button('힌트 보기', () => help());
    }
    if (current) button('처음부터', () => play());
    else button('다시 듣기', () => speak(1));
  }

  function selectNumber(show) {
    clearReminder();
    guessing = show;
    pad.hidden = !show;
    stage.classList.toggle('guessing', show);
    board.classList.toggle('choosing', !show);
    line.textContent = scenes[current].message;
    scene.textContent = show ? (clip() === 14 ? '흰 타일의 숫자를 골라요' : '검은 7　←　?　←　흰 4') : scenes[current].hint;
    if (show) {
      prompt.textContent = clip() === 14 ? numberHint() : '가운데 검은 타일은 몇 번일까요?';
      for (const key of keys.children) key.disabled = false;
      keys.firstElementChild.focus({preventScroll:true});
    } else title.focus({preventScroll:true});
  }

  function guess(num) {
    if (!guessing || cue || current < 0) return;
    const answer = state.players[1].hand[state.targets[0].idx].num;
    if (num !== answer) {
      keys.children[num === -1 ? 12 : num].disabled = true;
      scene.textContent = '오답! 실전에선 뽑은 패를 공개해요';
      help('다시 골라요. ' + numberHint());
      return;
    }
    selectNumber(false);
    accept();
  }

  function choose(pick) {
    if (current < 0 || cue || guessing || document.hidden) return;
    if (pick.type === 'deck' && state.canDraw) {
      if (clip() === 12) choices.color = pick.color;
      else if (pick.color !== 'black') return help();
    } else if (pick.type === 'slot' && state.slots.includes(pick.idx)) {
      choices[clip()] = pick.idx;
    } else if (pick.type === 'target' && state.targets.some(t => t.idx === pick.idx && t.pi === pick.pi)) {
      return selectNumber(true);
    } else return help();
    accept();
  }

  // 올바른 입력은 보드의 pointerup 또는 2D 버튼의 click에서 먼저 처리된다.
  board.addEventListener('click', event => {
    if (!event.target.closest('#dash-hello') && !guessing) help();
  });
  board.addEventListener('pointerdown', event => {
    if (guessing && !event.target.closest('#dash-hello')) help();
  });
  function accept() {
    if (current < 0 || cue || guessing) return;
    clearReminder();
    cue = 1;
    player.pause();
    for (const el of actions.children) el.disabled = true;
    deal();
    point();
    if (clip() === 6) return finish();
    title.textContent = clip() === 15 ? '상대 차례' : '대시';
    line.textContent = {
      1:'두 명이서 4장씩 받아요. 첫 장은 자동으로 놓여요.',
      11:'잘했어요! 작은 수가 왼쪽에 왔어요.',
      2:'2, 6, 10 순서로 잘 놓았어요.',
      3:'시작 패 네 장이 완성됐어요!',
      12:'한 장을 뽑았어요. 이제 내 패에 넣어 볼게요.',
      13:'좋아요! 이제 상대의 숫자를 맞힐 차례예요.',
      14:'정답! 흰 4가 공개됐어요.',
      15:'상대가 검은 타일을 뽑았어요.',
      4:'검은 6이 나왔어요!',
      5:'좋아요! 검은 6을 흰 6 앞에 놓았어요.'
    }[clip()];
  }

  function deal() {
    const sound = clip();
    const tile = (id, color, num, revealed = false) => ({id, color, num, revealed});
    const hand = [], other = [];
    let pending = null, slots = [], turn = 0;
    marker = scenes[current].target;
    scene.textContent = scenes[current].hint;
    function highlight(target, hint) {
      marker = target;
      if (hint) scene.textContent = hint;
    }

    // 두 사람 모두 빈 거치대에서 시작한다. 첫 장만 자동으로 놓인다.
    if (reached(1)) {
      hand.push(tile('white6','white',6));
      other.push(tile('last','black',11));
      if (sound === 1) highlight('white6', '1 / 4　첫 장은 자동으로 놓여요');
    }
    // 정해진 예시 패에서 두 숫자 사이의 +를 모두 열어 둔다. 조커 양옆도 가능하다.
    function place(step, t, left, right) {
      const first = left ? hand.findIndex(x => x.id === left) + 1 : 0;
      const last = right ? hand.findIndex(x => x.id === right) : hand.length;
      if (reached(step)) {
        const chosen = choices[step];
        hand.splice(chosen >= first && chosen <= last ? chosen : first, 0, t);
        if (sound === step) {
          const result = {11:'2 / 4　작은 2가 왼쪽에 왔어요', 2:'3 / 4　2, 6, 10 순서예요', 3:'4 / 4　시작 패 완성!'};
          highlight(t.id, result[step]);
        }
      } else {
        pending = t;
        if (sound === step) for (let i = first; i <= last; i++) slots.push(i);
      }
    }
    if (reached(11,0)) {
      other.unshift(tile('four','white',4,reached(14)));
      place(11, tile('two','white',2), null, 'white6');
    }
    if (reached(2,0)) {
      other.splice(1,0,tile('nine','white',9));
      place(2, tile('ten','black',10), 'white6', null);
    }
    if (reached(3,0)) {
      other.splice(1,0,tile('other','black',5,sound === 6 && cue > 0));
      place(3, tile('joker','black',-1));
    }

    // 첫 추리에서 흰 4를 맞히고, 상대가 조커를 틀려 검은 7이 공개된다.
    if (reached(12)) {
      place(13, tile('eight',choices.color,8), 'white6', 'ten');
      if (sound === 12) highlight('eight', (choices.color === 'black' ? '검은' : '흰') + ' 8을 뽑았어요');
    }
    if (sound === 14 && cue) highlight('four', '정답!　흰 4 공개');
    if (reached(15)) {
      other.splice(2,0,tile('seven','black',7,reached(15,3)));
      if (sound === 15) {
        turn = 1;
        if (cue === 1) highlight('seven', '상대가 검은 타일을 뽑았어요');
        if (cue === 2) highlight('joker', '상대　“검은 5인가요?”');
        if (cue === 3) highlight('seven', '오답!　상대의 검은 7 공개');
      }
    }
    if (reached(4)) {
      place(5, tile('six','black',6), 'two', 'white6');
      if (sound === 4) highlight('six', '검은 6을 뽑았어요');
    }
    if (sound === 5 && cue) highlight('six', '같은 숫자는 검은색 먼저!');
    if (sound === 13 && cue) highlight('eight', '8은 6과 10 사이에!');
    const decks = {black:13, white:13};
    for (const t of [...hand, ...other, pending]) if (t) decks[t.color]--;
    const canDraw = (sound === 12 || sound === 4) && !cue;
    const targets = !cue && (sound === 14 || sound === 6)
      ? [{pi:1, idx:other.findIndex(t => t.id === marker)}] : [];
    state = {n:2, mode:'solo', turn, players:[{name:'나', hand, pending},{name:'상대',hand:other}],
      decks, slots, canDraw, targets};
    id('guide-pointer').hidden = !marker;
    board.classList.toggle('choosing', !guessing && (canDraw || slots.length > 0 || targets.length > 0));
    if (table) table.update(state);
    else flatTable(state);
  }

  function point() {
    if (!table || !marker) return;
    const pos = table.locate(marker);
    if (!pos) return;
    dash?.aim(pos);
    const pointer = id('guide-pointer');
    pointer.style.left = pos.x + 'px';
    pointer.style.top = pos.y + 'px';
  }
  function tick(now) {
    if (stage.hidden || current < 0) return;
    elapsed += Math.max(0, now - lastTime);
    lastTime = now;
    // 대기 중에는 도움말만 띄운다. 진행은 사용자의 입력이 끝난 뒤에만 가능하다.
    if (!cue) {
      if (elapsed >= 8000 && !reminder) help();
    } else if (clip() === 15) {
      if (elapsed >= 5800) return play(current + 1);
      if (elapsed >= 3600 && cue < 3) {
        cue = 3;
        line.textContent = '조커였죠! 틀린 상대는 방금 뽑은 검은 7을 공개하고 턴을 넘겨요.';
        deal();
      } else if (elapsed >= 1300 && cue < 2) {
        cue = 2;
        line.textContent = '상대가 우리 조커를 가리키며 물어요. “검은 5인가요?”';
        deal();
      }
    } else if (elapsed >= (clip() === 1 ? 1600 : 750)) {
      return play(current + 1);
    }
    point();
    frame = requestAnimationFrame(tick);
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      resumeAudio = current >= 0 && !player.paused;
      player.pause();
      cancelAnimationFrame(frame);
      if (current >= 0 && !cue) {
        clearReminder();
        line.textContent = scenes[current].message;
        if (guessing) prompt.textContent = clip() === 14 ? numberHint() : '가운데 검은 타일은 몇 번일까요?';
      }
    } else if (current >= 0) {
      lastTime = performance.now();
      if (resumeAudio) player.play().catch(() => {});
      frame = requestAnimationFrame(tick);
    }
  });

  function play(index = 0) {
    if (current < 0) openTable();
    cancelAnimationFrame(frame);
    current = index;
    if (!index) {
      choices = {};
      table?.resetCam?.();
    }
    clearReminder();
    cue = 0;
    guessing = false;
    pad.hidden = true;
    stage.classList.remove('guessing', 'complete');
    skip.hidden = voice.hidden = progress.hidden = false;
    labelVoice();
    controls();
    const {sound, heading, message} = scenes[index];
    id('guide-step').textContent = `연습 대국  ·  ${index + 1} / ${scenes.length}`;
    title.textContent = '대시  ·  ' + heading;
    line.textContent = message;
    title.focus({preventScroll:true});
    progress.style.setProperty('--done', index / scenes.length);
    lastTime = performance.now();
    dash?.show(mascot, sound, table, hello);
    speak(sound);
    deal();
    point();
    frame = requestAnimationFrame(tick);
  }

  function finish() {
    cancelAnimationFrame(frame);
    skip.hidden = true;
    if (!id('auth-screen').classList.contains('hidden')) beforeLogin = 'learn';
    current = -1;
    title.textContent = '대시  ·  정답!';
    line.textContent = '검은 5를 맞혔어요! 실전에서는 더 추리하거나 턴을 넘길 수 있어요.';
    id('guide-step').textContent = '연습 완료';
    scene.textContent = '검은 5 공개! 연습을 마쳤어요';
    board.classList.remove('choosing');
    stage.classList.add('complete');
    dash?.show(mascot, 9, table, hello);
    speak(9);
    progress.style.setProperty('--done', 1);
    actions.replaceChildren();
    button('다시 하기', () => play());
    button('돌아가기', close, 'primary').focus({preventScroll:true});
  }

  function summary() {
    show('게임 방법', '내 패를 지키면서 상대의 숨은 타일을 모두 맞히면 이겨요.', '한눈에 보는 규칙');
    scene.innerHTML = `<ol>
      <li><b>시작</b> 첫 장은 자동으로 놓여요. 나머지는 + 자리를 골라 놓아요.</li>
      <li><b>배치</b> 작은 수부터 놓아요. 같은 수는 검은색 먼저, 조커(−)는 어디든 놓아요.</li>
      <li><b>내 차례</b> 한 장 뽑아 +에 놓고 상대의 숨은 패를 한 번 이상 맞혀 봐요.</li>
      <li><b>정답</b> 상대 타일을 공개해요. 계속 맞히거나 턴을 넘겨요.</li>
      <li><b>오답</b> 뽑은 타일을 공개하고 차례가 끝나요. 더미가 비면 내 숨은 패 중 맨 오른쪽을 공개해요.</li>
    </ol>`;
    button('닫기', close);
    if (document.body.classList.contains('in-game') || !id('game-screen').classList.contains('hidden')) {
      button(coaching ? '대시 안내 끄기' : '대시 안내 켜기', () => {
        coaching = !coaching;
        if (coaching) {
          player.muted = false;
          save('davinci_dash_mute','no');
        }
        heard.clear();
        save(welcomeKey, coaching ? 'learn' : 'done');
        close();
        const hint = document.querySelector('#turn-steps .hint[data-dash]');
        if (coaching && hint) coach(hint, Number(hint.dataset.dash));
        if (!coaching) document.querySelector('.dash-coach')?.remove();
      }, 'primary');
    } else button('대시와 연습 대국', () => play(), 'primary');
  }

  document.querySelectorAll('[id^="open-rules-"]').forEach(el => el.addEventListener('click', summary));

  function welcome(uid, resuming = false) {
    const key = 'davinci_guide_' + uid;
    // 로그아웃한 동안 연습을 건너뛰었다면 같은 계정으로 돌아와도 선택을 반영한다.
    if (key === welcomeKey && !beforeLogin) return;
    welcomeKey = key;
    heard.clear();
    // 자동 로그인 응답보다 먼저 연습을 연 경우, 대사와 버튼이 이미 연습판으로 이동했다.
    // 그 위에 빈 첫 방문 창을 열지 않고 진행 중인 연습을 이어간다.
    const choice = stage.hidden ? beforeLogin : 'learn';
    if (choice) save(key, choice);
    beforeLogin = null;
    const preference = choice || read(key);
    coaching = preference === 'learn';
    if (resuming || preference || dialog.open) return;
    show('다빈치 코드를 해보셨나요?', '저는 조커 탐정 대시예요. 첫 타일부터 직접 놓고 상대 패를 맞혀 볼까요? 막히면 제가 도와드릴게요!', '첫 방문');
    button('아니요, 처음이에요', () => {
      coaching = true;
      save(key,'learn');
      play();
    }, 'primary');
    button('네, 해봤어요', () => { save(key,'skip'); close(); });
  }

  function coach(hint, n) {
    hint.dataset.dash = n;
    if (!coaching) return;
    const icon = document.createElement('button');
    icon.className = 'dash-coach';
    icon.setAttribute('aria-label','대시 안내 끄기');
    icon.title = '대시 안내 끄기';
    icon.onclick = () => { endRound(); icon.remove(); };
    hint.prepend(icon);
    dash?.show(icon, n);
    if (heard.has(n) || player.muted || document.hidden || dialog.open) return;
    heard.add(n);
    speak(n);
  }
  function endRound() {
    if (!coaching) return;
    coaching = false;
    player.pause();
    save(welcomeKey,'done');
  }
  window.gameGuide = {welcome, close, coach, endRound, quiet:() => player.pause()};
})();
