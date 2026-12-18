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
  const progress = id('guide-progress');
  const player = new Audio();
  const dash = window.createDash?.(player);
  const mascot = shell.querySelector('.guide-mascot');
  const hello = id('dash-hello');
  hello.onclick = () => dash?.wave();
  const heard = new Set();
  let table, welcomeKey, coaching, beforeLogin, paused, pauseButton, lastFocus;
  let current = -1, frame, elapsed, lastTime, marker, cuePlayed;
  const scenes = [
    ['목표', '안녕! 난 조커 탐정 대시예요. 내 패가 다 들키기 전에 상대 패를 전부 맞히면 승리!', '상대의 서 있는 타일을 찾아요', 'other', 6.6],
    ['타일 순서', '검은색과 흰색에 0부터 11까지 하나씩! 내 패는 왼쪽부터 작은 수대로 놓아요.', '작은 수부터 왼쪽에 놓기', 'two', 6.8],
    ['조커', '줄이 그어진 이 녀석, 저랑 똑같죠? 조커는 어디에 둬도 돼요.', '조커는 원하는 자리에', 'joker', 5.8],
    ['뽑기', '자, 우리 차례예요. 두 더미 중에서… 이번엔 검은색을 한 장 뽑아 볼까요?', '검은 더미에서 뽑기', 'deck', 6.4],
    ['배치', '검은 6이네요! 숫자가 같으면 검은색 먼저. 흰 6 앞의 더하기를 톡!', '검은 6을 흰 6 앞에', 'slot', 6.2],
    ['상대의 말', '잠깐! 아까 상대가 제 조커를 보고 검은 5냐고 물었죠? 흠… 속임수일 수도 있어요.', '상대의 추리  “검은 5인가요?”', 'joker', 7],
    ['추리', '상대 입장에서 작은 수가 왼쪽이에요. 검은 4라면 흰 4보다 먼저 와야 하니까, 4는 탈락!', '검은 7　←　?　←　흰 4', 'other', 7.7],
    ['단서', '검은 6은 이미 우리 손에 있죠? 검은 조커도요. 그럼 남은 건… 5!', '검은 4는 탈락!　5일까, 6일까?', 'six', 6.6],
    ['정답', '상대 타일을 누르고 5를 고르면… 딱 걸렸네요! 맞히면 더 추리하거나 턴을 넘겨요.', '숫자 선택　　4　【 5 】　6', 'other', 7.3],
    ['오답', '반대로 틀렸다면? 방금 뽑은 타일을 공개하고 차례를 넘겨요. 이제 직접 해 볼까요?', '틀리면 뽑은 타일 공개', 'six', 7.5]
  ];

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
    if (player.error || voice.textContent === '음성 다시 시도') return play(current);
    player.muted = !player.muted;
    save('davinci_dash_mute', player.muted ? 'yes' : 'no');
    labelVoice();
    if (!player.muted && player.paused && !paused) play(current);
  };
  function speak(n) {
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
    if (!stage.hidden) {
      dash?.leave();
      board.hidden = stage.hidden = true;
      document.querySelector('.game-container').inert = false;
      dialog.append(shell);
      voice.hidden = progress.hidden = true;
      lastFocus?.focus({preventScroll:true});
    }
    dialog.close();
  }
  id('close-rules-btn').onclick = close;
  document.addEventListener('keydown', event => {
    if (stage.hidden) return;
    if (event.key === 'Escape') close();
    if (event.code === 'Space' && event.target.tagName !== 'BUTTON') {
      event.preventDefault();
      if (!event.repeat) togglePause();
    }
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
    button('이전', () => play(Math.max(0, current - 1)));
    pauseButton = button('일시정지', togglePause, 'primary');
    button('다음', () => current + 1 === scenes.length ? finish() : play(current + 1));
    title.focus({preventScroll:true});
    if (table === undefined) {
      try {
        table = createBoard3D('dash-');
        table.mount({canvas:id('guide-gl'), app:board, labels:id('guide-labels')});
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
    dash?.show(mascot, current + 1);
    if (paused) dash?.pause(true);
    if (current >= 0) deal(cuePlayed);
    else if (stage.classList.contains('complete')) {
      // 마지막 장면 이후 그래픽 기능이 꺼져도 빈 연습판이 남지 않게 한다.
      id('guide-flat').textContent = '연습 완료';
    }
  }

  // 3D를 지원하지 않는 기기에서도 같은 패와 단서를 보여 준다.
  function flatTable(me, other) {
    const row = (tiles, mine) => tiles.map(t => {
      const face = t.revealed || mine ? (t.num === -1 ? '−' : t.num) : '?';
      return `<span class="${t.color} ${t.revealed ? 'revealed' : ''} ${t.id === marker ? 'mark' : ''}">${face}</span>`;
    }).join('');
    id('guide-flat').innerHTML = `<div>상대 패</div><div>${row([...other].reverse(),false)}</div>
      <div>${me.pending ? '뽑은 타일 ' + row([me.pending],true) : '검은 더미　흰 더미'}</div>
      <div>${row(me.hand.slice(0,2),true)}${me.pending ? '<span class="mark">+</span>' : ''}${row(me.hand.slice(2),true)}</div><div>내 패</div>`;
  }

  function deal(afterCue = false) {
    const tile = (id, color, num, revealed = false) => ({id, color, num, revealed});
    const draw = tile('six','black',6,current === 9 && afterCue);
    const hand = [tile('joker','black',-1), tile('two','white',2), tile('white6','white',6)];
    const other = [tile('four','white',4,true), tile('other','black',5,current === 8 && afterCue),
      tile('seven','black',7,true), tile('last','white',9)];
    const pending = (current === 3 && afterCue) || (current === 4 && !afterCue);
    const placed = current > 4 || (current === 4 && afterCue);
    if (placed) hand.splice(2,0,draw);
    const me = {name:'나', hand, pending:pending ? draw : null};
    marker = scenes[current][3];
    if ((current === 3 || current === 4) && afterCue) marker = 'six';
    if (current === 6 && afterCue) marker = 'four';
    if (current === 7 && afterCue) {
      marker = 'other';
      scene.textContent = '검은 6도 탈락!　남은 건 5';
    }
    if (current === 8 && afterCue) scene.textContent = '정답!  ·  한 번 더 추리하거나 턴 넘기기';
    if (current === 9 && afterCue) scene.textContent = '오답  ·  검은 6 공개 후 상대 차례';
    if (!table) return flatTable(me, other);
    table.update({
      n:2, mode:'solo', turn:current === 9 && afterCue ? 1 : 0,
      players:[me,{name:'상대',hand:other}],
      decks:{black:pending || placed ? 9 : 10,white:9},
      slots:pending ? [2] : [], canDraw:current === 3 && !afterCue, targets:[]
    });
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
  window.addEventListener('resize', () => {
    if (current >= 0 && paused) requestAnimationFrame(() => requestAnimationFrame(point));
  });

  function tick(now) {
    if (stage.hidden || current < 0 || paused) return;
    elapsed += Math.max(0, now - lastTime);
    lastTime = now;
    const audioSeconds = Number.isFinite(player.duration) ? player.duration : 0;
    const duration = Math.max(scenes[current][4], audioSeconds + .35) * 1000;
    const cue = [0,0,0,3800,3900,0,3600,4100,2400,2100][current];
    if (cue && elapsed >= cue && !cuePlayed) {
      cuePlayed = true;
      deal(true);
    }
    point();
    progress.style.setProperty('--done', Math.min(1, elapsed / duration));
    if (elapsed >= duration && (player.paused || player.ended || elapsed > duration + 4000)) {
      if (current + 1 === scenes.length) return finish();
      return play(current + 1);
    }
    frame = requestAnimationFrame(tick);
  }

  function togglePause() {
    if (current < 0) return;
    paused = !paused;
    dash?.pause(paused);
    stage.classList.toggle('paused', paused);
    pauseButton.textContent = paused ? '계속 보기' : '일시정지';
    if (paused) {
      cancelAnimationFrame(frame);
      player.pause();
    } else {
      if (!player.ended) player.play().catch(() => {});
      lastTime = performance.now();
      frame = requestAnimationFrame(tick);
    }
  }
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) return;
    if (current >= 0 && !paused) togglePause();
    else player.pause();
  });

  function play(index = 0) {
    if (current < 0) openTable();
    cancelAnimationFrame(frame);
    current = index;
    paused = cuePlayed = false;
    stage.classList.remove('paused', 'complete');
    voice.hidden = progress.hidden = false;
    labelVoice();
    pauseButton.textContent = '일시정지';
    actions.firstElementChild.textContent = index ? '이전' : '처음부터';
    actions.lastElementChild.textContent = index === scenes.length - 1 ? '마치기' : '다음';
    const [heading, message, hint] = scenes[index];
    id('guide-step').textContent = `연습 대국  ·  ${index + 1} / ${scenes.length}`;
    title.textContent = '대시  ·  ' + heading;
    line.textContent = message;
    scene.textContent = hint;
    progress.style.setProperty('--done', 0);
    elapsed = 0;
    lastTime = performance.now();
    dash?.show(mascot, index + 1, table, hello);
    speak(index + 1);
    deal();
    frame = requestAnimationFrame(tick);
  }

  function finish() {
    player.pause();
    cancelAnimationFrame(frame);
    if (!id('auth-screen').classList.contains('hidden')) beforeLogin = true;
    current = -1;
    title.textContent = '대시';
    line.textContent = '한 장 뽑고, 놓고, 상대 패 맞히기! 이제 직접 해 봐요.';
    id('guide-step').textContent = '연습 완료';
    scene.textContent = '실제 전적에는 기록되지 않아요';
    stage.classList.add('complete');
    dash?.show(mascot, 0, table);
    progress.hidden = voice.hidden = true;
    actions.replaceChildren();
    button('다시 보기', () => play());
    button('돌아가기', close, 'primary').focus({preventScroll:true});
  }

  function summary() {
    show('게임 방법', '내 패를 지키면서 상대의 숨은 타일을 모두 맞히면 이겨요.', '한눈에 보는 규칙');
    scene.innerHTML = `<ol>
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
    if (key === welcomeKey) return;
    welcomeKey = key;
    heard.clear();
    // 자동 로그인 응답보다 먼저 연습을 연 경우, 대사와 버튼이 이미 연습판으로 이동했다.
    // 그 위에 빈 첫 방문 창을 열지 않고 진행 중인 연습을 이어간다.
    const learning = beforeLogin || !stage.hidden;
    if (learning) save(key,'learn');
    coaching = learning || read(key) === 'learn';
    beforeLogin = false;
    if (resuming || coaching || read(key) || dialog.open) return;
    show('다빈치 코드를 해보셨나요?', '저는 조커 탐정 대시예요. 처음이라면 게임판에서 한 수 보여 드릴게요. 약 1분이면 돼요!', '첫 방문');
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
