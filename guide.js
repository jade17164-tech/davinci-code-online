// 대시의 튜토리얼은 실전과 같은 렌더러를 사용하되 실제 방에는 접속하지 않는다.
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
  // 실전에서는 같은 화면의 재렌더링만 걸러 낸다. 다음 차례에는 다시 안내한다.
  let lastCoachStep;
  let table, welcomeKey, coaching, beforeLogin, lastFocus;
  let current = -1, frame, elapsed, lastTime, marker, cue, choices, state;
  const pointers = [id('guide-pointer')];
  // 양수는 정답 뒤의 진행 순서다. 오답에서는 패를 공개한 채 재시도를 기다린다.
  const MISSED = -1;
  let guessing = false, reminder = '', soundPlaying, resumeAudio;
  let playback = 0;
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

  // 장면 번호(1~15는 기존 녹음 번호), 제목, 대사, 지금 할 일, 강조할 대상, 도움말.
  const scenes = [
    [1, '목표', '안녕! 난 조커 탐정 대시예요. 내 패가 다 들키기 전에 상대 패를 전부 맞히면 승리!', '검정과 흰색에 각각 0~11과 조커 1장', null, '아래 금색 첫 장 받기를 눌러요. 두 사람에게 4장씩 나눠 줄게요.'],
    [11, '시작 패', '내 숫자는 나만 볼 수 있어요. 작은 수가 왼쪽이니까 2는 6 앞에 놓아요.', '2 / 4　흰 6 왼쪽의 + 를 눌러요', 'slot', '2는 6보다 작아요. 내 패의 흰 6 왼쪽에 있는 + 를 눌러요.'],
    [2, '타일 순서', '검은색과 흰색에 0부터 11까지 하나씩! 내 패는 왼쪽부터 작은 수대로 놓아요.', '3 / 4　흰 6 오른쪽의 + 를 눌러요', 'slot', '10이 가장 크니까 내 패 맨 오른쪽의 +를 눌러요.'],
    [3, '조커', '줄이 그어진 이 녀석, 저랑 똑같죠? 조커는 어디에 둬도 돼요.', '4 / 4　원하는 + 자리를 눌러요', 'slot', '조커는 숫자가 없어요. 아래 + 네 곳 중 마음에 드는 곳을 눌러요.'],
    [12, '첫 차례', '우리 차례예요! 검은 더미나 흰 더미를 눌러 한 장 뽑아요.', '가운데 더미 두 개 중 하나를 눌러요', 'deck', '게임판 가운데 쌓여 있는 검은 더미와 흰 더미 중 하나를 눌러요.'],
    [13, '첫 배치', '자리가 보이죠? 더하기를 눌러서 쏙, 끼워 넣어요.', '6과 10 사이의 + 를 눌러요', 'slot', '8은 6보다 크고 10보다 작아요. 두 숫자 사이의 + 를 눌러요.'],
    [14, '첫 추리', '마주 앉아서 상대 숫자는 우리 눈에 오른쪽부터 커져요. 단서가 적으니 이번엔 흰 4로 추리해 볼까요?', '상대 패 맨 오른쪽 흰 타일을 눌러요', 'four', '위쪽이 상대 패예요. 맨 오른쪽에 서 있는 흰 타일을 눌러요.'],
    [15, '정답! 흰 4', '맞히면 상대 패가 누워요. 더 추리해도 되지만 이번엔 8을 숨긴 채 차례를 넘겨요.', '이번엔 턴 넘기기를 눌러요', 'four', '맞힌 타일은 누워요. 아래 금색 턴 넘기기를 눌러 상대에게 기회를 줘요.'],
    [4, '뽑기', '자, 우리 차례예요. 두 더미 중에서… 이번엔 검은색을 한 장 뽑아 볼까요?', '가운데 검은 더미를 눌러요', 'deck', '같은 숫자를 놓는 연습이에요. 가운데 왼쪽의 검은 더미를 눌러요.'],
    [5, '배치', '검은 6이네요! 숫자가 같으면 검은색 먼저. 흰 6 앞의 더하기를 톡!', '흰 6 앞의 + 를 눌러요', 'slot', '숫자가 같으면 검은색이 왼쪽이에요. 흰 6 앞의 + 를 눌러요.'],
    [6, '단서 모으기', '상대가 아까 검은 5라고 했죠? 그 말은 단서일 뿐이에요. 공개된 7과 4 사이를 볼까요?', '상대 7과 4 사이의 검은 타일을 눌러요', 'other', '상대의 누운 7과 4 사이에 서 있는 검은 타일을 눌러요.'],
    [16, '연속 추리', '한 번 더 추리할 땐 새 타일을 뽑지 않아요. 틀리면 아까 뽑은 검은 6을 공개해요.', '남은 흰 타일을 눌러요', 'nine', '검은 7 옆 흰 타일을 눌러요. 연습에서는 9를 골라 보세요.'],
    [17, '마지막 한 장', '흰 9 뒤의 검은 타일, 조커일 수도 있겠죠? 그런데 검은 조커와 검은 10이 다 내 손에 있어요. 그러니 11로 확정이에요!', '마지막 검은 타일을 눌러요', 'last', '맨 왼쪽에 남은 검은 타일을 눌러요. 10은 내 손에 있으니 11이에요.']
  ].map(([sound, heading, message, hint, target, help]) =>
    ({sound, heading, message, hint, target, help}));
  const clip = () => scenes[current]?.sound ?? 0;
  const mainSteps = scenes.findIndex(s => s.sound === 16);
  // 실전의 기존 녹음과 구분한다. 각 키는 audio/dash/guide 안의 파일 이름과 같다.
  const speech = {
    deal: '둘이서 4장씩 받아요. 첫 장은 자동으로 놓여요.',
    small: '잘했어요! 작은 2가 왼쪽에 왔어요.',
    sorted: '2, 6, 10! 작은 수부터 잘 놓았어요.',
    jokerLeft: '2 앞에 조커를 뒀네요! 상대는 0이나 1로 생각할 수도 있어요.',
    jokerMiddle: '숫자 사이에 조커를 숨겼네요. 상대는 진짜 숫자인지 조커인지 고민하겠죠?',
    jokerBefore: '어라, 검은 10 바로 앞에 조커를 뒀네요! 6과 10이 공개되면 상대는 7, 8, 9 중 하나라고 생각할 수도 있어요.',
    jokerRight: '어라! 검은 10 뒤에 조커를 뒀네요. 10이 공개되면 상대는 11을 의심하겠죠? 조커일 수도 있으니 확정은 아니에요.',
    eight: '8이네요! 이제 내 패에 넣어 볼게요.',
    placed: '좋아요! 이제 상대 패를 맞힐 차례예요.',
    correct: '정답! 상대의 흰 4가 공개됐어요.',
    opponent: '이번엔 상대가 검은 타일을 뽑았어요.',
    position: '어디에 끼웠는지 기억해 둬요. 자리도 단서예요.',
    ask: '상대가 내 조커를 가리키며 물어요. “검은 5인가요?”',
    memory: '초보자 모드에선 기록을 다시 볼 수 있어요. 기억 모드에선 직접 메모해 보세요!',
    wrong: '조커였죠! 틀린 상대는 방금 뽑은 검은 7을 공개하고 차례를 넘겨요.',
    six: '검은 6이 나왔어요!',
    same: '잘했어요! 검은 6을 흰 6 앞에 놓았어요.',
    risk: '더 추리하다 틀리면 검은 6이 공개돼요. 여기서 멈추면 숨긴 채 차례를 넘겨요.',
    missBlack: '이번에 뽑은 검은 8이 상대에게 보여요. 실전에선 내 차례가 끝나지만 연습이니 다시 해 봐요.',
    missWhite: '이번에 뽑은 흰 8이 상대에게 보여요. 실전에선 내 차례가 끝나지만 연습이니 다시 해 봐요.',
    missSix: '이번에 뽑은 검은 6이 상대에게 보여요. 실전에선 내 차례가 끝나지만 연습이니 다시 해 봐요.',
    win: '마지막 검은 11까지 맞혔어요! 이렇게 상대 패를 모두 공개하면 이겨요.',
    pass: '내 검은 6은 그대로 숨겼어요. 다음 차례에는 다시 한 장을 뽑고 추리해요.',
    hint14: '첫 연습은 흰 4예요. 아래에서 4를 눌러요.',
    hint6: '검은 6과 검은 조커는 내 패에 있어요. 남은 건 검은 5예요.',
    hint16: '아직 한 숫자로 좁힐 수 없어요. 이번엔 흰 9를 골라 봐요.',
    hint17: '검은 조커와 검은 10은 내가 갖고 있죠? 흰 9보다 큰 검은 타일은 11뿐이에요.',
    ask6: '검은 4는 흰 4 앞에 와야 해요. 그럼 5와 6 중 어느 쪽일까요?',
    ask16: '흰 타일은 몇 번일까요? 이번 연습에서는 9로 추리해 봐요.',
    ask17: '검은 10과 검은 조커가 내 손에 있어요. 흰 9보다 큰 검은 숫자는?',
  };
  for (const scene of scenes) {
    speech['help' + scene.sound] = scene.help;
    speech['scene' + scene.sound] = scene.message;
  }
  const sceneSound = n => [6,11,14,15,16,17].includes(n) ? 'scene' + n : n;
  const questionKey = () => clip() === 14 ? 'hint14' : 'ask' + clip();
  function say(key, target = line) {
    target.textContent = speech[key];
    speak(key);
  }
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
    if (!player.muted && soundPlaying && (player.error || voice.textContent === '음성 다시 시도')) {
      return speak(soundPlaying);
    }
    player.muted = !player.muted;
    save('davinci_dash_mute', player.muted ? 'yes' : 'no');
    labelVoice();
    if (player.muted) player.pause();
    else if (soundPlaying) speak(soundPlaying);
  };
  function speak(n) {
    const request = ++playback;
    soundPlaying = n;
    player.pause();
    labelVoice();
    if (!n || player.muted) return;
    const file = typeof n === 'number' ? String(n).padStart(2, '0') : 'guide/' + n;
    player.src = 'audio/dash/' + file + '.mp3' + (n === 'lobby1' ? '?v=hello1' : '');
    player.play().catch(error => {
      if (playback !== request || error.name === 'AbortError') return;
      dash?.finishCaption();
      voice.textContent = '음성 다시 시도';
      if (stage.hidden) lastCoachStep = null;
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

  // 튜토리얼을 끝낸 사람에게만 보여 준다. 로비 버튼은 설명 중에도 그대로 쓸 수 있다.
  const lobby = id('lobby-screen');
  const tour = id('lobby-tour');
  const tips = [
    // 인사하는 동안에는 버튼을 강조하지 않는다. 인사가 끝나면 자동으로 1/6부터 시작한다.
    [null, '조커 탐정 대시', '안녕! 대시예요. 저랑 로비 한 바퀴 돌아볼까요?', 3380, [0,750,1550,1800,2020,2110,2360]],
    ['btn-open-create', '개인전', '먼저, 방 만들기에서 개인전을 골라요. 2~4명은 기본, 5~6명은 확장 개인전이에요!', 6560, [0,660,810,1380,1890,2550,3550,3940,5230,5560]],
    ['btn-open-create', '2:2 팀전', '넷이서 두 명씩 한 팀! 상대 팀의 패를 먼저 다 밝히면 이겨요.', 4500, [0,460,635,965,1170,1870,2130,2350,2530,2770,2880,3310]],
    ['btn-open-create', '시작 타일', '3~5장 중에서 골라요. 자동은 4명까지 4장, 5명부터 3장이에요.', 5500, [0,965,1400,2100,2450,3060,3610,4200]],
    ['btn-open-create', '기록과 메모', '초보자 모드는 지난 추리를 다시 볼 수 있어요. 기억 모드에선 직접 쓴 메모만 보여요.', 5300, [0,390,820,1080,1390,1620,1760,1860,2600,2870,3280,3570,3820,4250]],
    ['btn-open-join', '친구와 함께', '친구가 준 코드는 여기에 입력해요. 관전으로 참가하면 구경도 할 수 있어요.', 4700, [0,370,550,890,1210,2070,2540,3050,3420,3570,3710]],
    ['open-ai', 'AI 대전', '혼자 연습할 땐 AI 대전! 인원과 난이도를 고르면 돼요. 그럼 원탁에서 봐요!', 5900, [0,300,750,1110,1450,2210,2610,3110,3550,4080,4340,4910]],
  ];
  let tourIndex = -1, tourTimer, tourTarget, pendingTour = false;
  function stopTour(animate = false) {
    if (tourIndex < 0) return;
    clearTimeout(tourTimer);
    tourIndex = -1;
    dash?.finishCaption();
    tourTarget?.classList.remove('tour-focus');
    player.pause();
    soundPlaying = null;
    if (tour.contains(document.activeElement)) (tourTarget || id('open-rules-lobby')).focus({preventScroll:true});
    if (animate && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      tour.classList.add('leaving');
      tourTimer = setTimeout(() => { tour.hidden = true; }, 340);
    } else tour.hidden = true;
  }

  function showTip(index) {
    clearTimeout(tourTimer);
    if (index >= tips.length) return stopTour(true);
    tourIndex = index;
    const [target, heading, message, duration, starts] = tips[index];
    tourTarget?.classList.remove('tour-focus');
    tourTarget = target ? id(target) : null;
    tourTarget?.classList.add('tour-focus');
    id('tour-step').textContent = index ? index + ' / ' + (tips.length - 1) : '';
    id('tour-topic').textContent = heading;
    id('tour-next').textContent = index === tips.length - 1 ? '완료' : '다음';
    id('tour-voice').textContent = player.muted ? '음성 켜기' : '음성 끄기';
    dash?.show(id('tour-dash'), index ? 4 : 0);
    if (index === 0 || index === tips.length - 1) dash?.wave();
    speak(index ? 'lobby' + index : 'lobby-hello');
    if (dash) dash.showCaption(id('tour-line'), message, starts);
    else id('tour-line').textContent = message;
    // 소리가 늦게 시작하면 끝까지 기다리되, 재생이 불가능해도 자막은 진행한다.
    const limit = performance.now() + duration + 4500;
    function advanceTip() {
      if (!player.muted && !player.paused && !player.ended && performance.now() < limit) {
        tourTimer = setTimeout(advanceTip, 150);
      } else showTip(index + 1);
    }
    // 음성 재생이 시작되지 않는 WebKit에서도 다음 장면까지 빈 말풍선이 남지 않게 한다.
    const opening = id('tour-line').firstElementChild;
    if (opening) opening.style.opacity = '1';
    tourTimer = setTimeout(() => {
      if (!player.muted && (player.currentTime < .04 || player.paused || player.error)) {
        player.pause();
        dash?.finishCaption();
      }
      tourTimer = setTimeout(advanceTip, duration - 750);
    }, 750);
  }

  function startTour() {
    if (!lobby || lobby.classList.contains('hidden') || !stage.hidden || dialog.open ||
        document.querySelector('dialog[open], .lb-sheet.open')) return;
    clearTimeout(tourTimer);
    tour.classList.remove('leaving');
    tour.hidden = false;
    showTip(0);
  }
  id('tour-next').onclick = () => showTip(tourIndex + 1);
  id('tour-skip').onclick = () => stopTour(true);
  id('tour-voice').onclick = () => {
    player.muted = !player.muted;
    save('davinci_dash_mute', player.muted ? 'yes' : 'no');
    if (player.muted) {
      player.pause();
      dash?.finishCaption();
      id('tour-voice').textContent = '음성 켜기';
    } else showTip(tourIndex);
  };
  document.addEventListener('click', e => {
    if (tourIndex >= 0 && !tour.contains(e.target)) stopTour();
  }, true);
  document.addEventListener('keydown', e => {
    if (tourIndex >= 0 && e.key === 'Escape') stopTour();
  });
  new MutationObserver(() => {
    if (lobby.classList.contains('hidden')) stopTour();
  }).observe(lobby, {attributes:true, attributeFilter:['class']});

  function close() {
    stopTour();
    cancelAnimationFrame(frame);
    player.pause();
    current = -1;
    guessing = false;
    pad.hidden = true;
    clearReminder();
    stage.classList.remove('guessing', 'missed');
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
    lastCoachStep = null;
    if (!id('auth-screen').classList.contains('hidden')) beforeLogin = 'skip';
    else if (welcomeKey) save(welcomeKey, 'skip');
    close();
  };
  document.addEventListener('keydown', event => {
    if (stage.hidden) return;
    if (event.key === 'Escape') guessing ? selectNumber(false) : close();
  });

  function show(heading, message, label) {
    match?.stop();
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
        table.setGlyph(1);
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
      id('guide-flat').textContent = '튜토리얼 완료';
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
    id('guide-flat').innerHTML = `<div>상대 패</div><div>${row([...other.hand].reverse(),false)}${other.pending ? row([other.pending],false) : ''}</div>
      <div>${me.pending ? '받은 타일 ' + row([me.pending],true) : deck('black','검은') + '　' + deck('white','흰')}</div>
      <div>${rack.join('')}</div><div>내 패</div>`;
  }

  id('guide-flat').onclick = event => {
    const {slot, color, target} = event.target.dataset;
    if (target != null) choose({type:'target', pi:1, idx:Number(target)});
    if (slot != null) choose({type:'slot', idx:Number(slot)});
    if (color) choose({type:'deck', color});
  };

  function clearReminder() {
    reminder = '';
    elapsed = 0;
    stage.classList.remove('nudge');
  }

  function help() {
    if (current < 0 || cue || document.hidden) return;
    const key = (guessing ? 'hint' : 'help') + clip();
    reminder = key;
    stage.classList.add('nudge');
    // 흰 4의 첫 질문 자체가 힌트다. 읽는 도중 눌러도 처음으로 되감지 않는다.
    if (soundPlaying === key && !player.paused && !player.ended && !player.error) return;
    say(key, guessing ? prompt : line);
  }

  function controls() {
    actions.replaceChildren();
    const sound = clip();
    if (current) button('이전', () => guessing ? selectNumber(false) : play(current - 1));
    if (cue === MISSED) {
      button('다시 추리', () => {
        cue = 0;
        stage.classList.remove('missed');
        title.textContent = '대시  ·  ' + scenes[current].heading;
        deal();
        point();
        controls();
        selectNumber(true);
      }, 'primary');
    } else if (sound === 1 || sound === 15) {
      button(sound === 1 ? '첫 장 받기' : '턴 넘기기', accept, 'primary');
    } else {
      button('힌트 보기', () => help());
    }
    // 계속 추리를 누른 자리에 처음부터 버튼이 생기면 두 번째 터치로 진행을 잃는다.
    if (current && current < mainSteps) button('처음부터', () => play());
    else button('다시 듣기', () => speak(soundPlaying));
  }

  function selectNumber(show, answered = false) {
    clearReminder();
    guessing = show;
    pad.hidden = !show;
    stage.classList.toggle('guessing', show);
    board.classList.toggle('choosing', !show);
    line.textContent = scenes[current].message;
    scene.textContent = show ? (clip() === 6 ? '검은 7　←　?　←　흰 4' : '상대 타일의 숫자를 골라요') : scenes[current].hint;
    if (show) {
      say(questionKey(), prompt);
      keys.querySelector('button:enabled').focus({preventScroll:true});
    } else {
      if (!answered) speak(sceneSound(clip()));
      title.focus({preventScroll:true});
    }
  }

  function guess(num) {
    if (!guessing || cue || current < 0) return;
    const answer = state.players[1].hand[state.targets[0].idx].num;
    if (num !== answer) {
      keys.children[num === -1 ? 12 : num].disabled = true;
      selectNumber(false, true);
      cue = MISSED;
      stage.classList.add('missed');
      title.textContent = '대시  ·  추리 실패';
      deal();
      say(clip() !== 14 ? 'missSix' : choices.color === 'black' ? 'missBlack' : 'missWhite');
      point();
      controls();
      return;
    }
    selectNumber(false, true);
    accept();
    // 마지막 정답은 accept가 완료 장면을 먼저 연다. 음성과 관계없이 한 번만 축하한다.
    dash?.celebrate();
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
    if (clip() === 17) return finish(true);
    if (clip() === 6 || clip() === 16) {
      const five = clip() === 6;
      title.textContent = '대시  ·  ' + (five ? '검은 5' : '흰 9') + ' 정답!';
      say('risk');
      actions.replaceChildren();
      button('턴 넘기기', () => finish(false));
      button('계속 추리', () => play(current + 1), 'primary');
      title.focus({preventScroll:true});
      return;
    }
    title.textContent = clip() === 15 ? '상대 차례' : '대시';
    if (clip() === 3 && choices[3] >= 2) dash?.surprise();
    say({
      1:'deal', 11:'small', 2:'sorted',
      3:['jokerLeft','jokerMiddle','jokerBefore','jokerRight'][choices[3]],
      12:'eight', 13:'placed', 14:'correct', 15:'opponent', 4:'six', 5:'same'
    }[clip()]);
  }

  function deal() {
    const sound = clip();
    const tile = (id, color, num, revealed = false) => ({id, color, num, revealed});
    const hand = [], other = [];
    let pending = null, otherPending = null, slots = [], turn = 0;
    marker = scenes[current].target;
    scene.textContent = scenes[current].hint;
    function highlight(target, hint) {
      marker = target;
      if (hint) scene.textContent = hint;
    }

    // 두 사람 모두 빈 거치대에서 시작한다. 첫 장만 자동으로 놓인다.
    if (reached(1)) {
      hand.push(tile('white6','white',6));
      other.push(tile('last','black',11,reached(17)));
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
      other.splice(1,0,tile('nine','white',9,reached(16)));
      place(2, tile('ten','black',10), 'white6', null);
    }
    if (reached(3,0)) {
      other.splice(1,0,tile('other','black',5,reached(6)));
      place(3, tile('joker','black',-1));
    }

    // 첫 추리에서 흰 4를 맞히고, 상대가 조커를 틀려 검은 7이 공개된다.
    if (reached(12)) {
      place(13, tile('eight',choices.color,8), 'white6', 'ten');
      if (sound === 12) highlight('eight', (choices.color === 'black' ? '검은' : '흰') + ' 8을 뽑았어요');
    }
    if (sound === 14 && cue > 0) highlight('four', '정답!　흰 4 공개');
    if (reached(15)) {
      const seven = tile('seven','black',7,reached(15,4));
      if (sound === 15 && cue === 1) otherPending = seven;
      else other.splice(2,0,seven);
      if (sound === 15) {
        turn = 1;
        if (cue === 1) highlight('seven', '상대가 검은 타일을 뽑았어요');
        if (cue === 2) highlight('seven', '상대도 순서에 맞게 놓아요');
        if (cue === 3) highlight('joker', '상대　“검은 5인가요?”');
        if (cue === 4) highlight('seven', '오답!　상대의 검은 7 공개');
        if (cue === 5) highlight('joker', '기록은 초보자만 · 메모는 모두');
      }
    }
    if (reached(4)) {
      place(5, tile('six','black',6), 'two', 'white6');
      if (sound === 4) highlight('six', '검은 6을 뽑았어요');
    }
    if (sound === 5 && cue) highlight('six', '같은 숫자는 검은색 먼저!');
    if (sound === 13 && cue) highlight('eight', '8은 6과 10 사이에!');
    if ((sound === 6 || sound === 16) && cue > 0) scene.textContent = '계속 추리할까요, 차례를 넘길까요?';
    if (cue === MISSED) {
      const drawn = hand.find(t => t.id === (sound === 14 ? 'eight' : 'six'));
      drawn.revealed = true;
      turn = 1;
      const name = (drawn.color === 'black' ? '검은 ' : '흰 ') + drawn.num;
      highlight(drawn.id, '내 ' + name + ' 공개 · 상대 차례');
    }
    if (current >= mainSteps) {
      const remaining = other.filter(t => !t.revealed).length;
      id('guide-step').textContent = `연속 추리  ·  ${remaining}장 남음`;
    }
    const decks = {black:13, white:13};
    for (const t of [...hand, ...other, pending, otherPending]) if (t) decks[t.color]--;
    const canDraw = (sound === 12 || sound === 4) && !cue;
    const targets = !cue && [14,6,16,17].includes(sound)
      ? [{pi:1, idx:other.findIndex(t => t.id === marker)}] : [];
    state = {n:2, mode:'solo', turn, players:[{name:'나', hand, pending},{name:'상대',hand:other,pending:otherPending}],
      decks, slots, canDraw, targets};
    // 조커 자리와 첫 뽑기는 정답이 여러 개다. 한 곳만 가리키지 않는다.
    const count = !table || !marker ? 0 : marker === 'slot' ? slots.length :
      marker === 'deck' && sound === 12 ? 2 : 1;
    while (pointers.length < count) {
      const extra = document.createElement('div');
      extra.className = 'guide-option';
      extra.setAttribute('aria-hidden','true');
      board.append(extra);
      pointers.push(extra);
    }
    pointers.forEach((pointer,i) => { pointer.hidden = i >= count; });
    board.classList.toggle('multiple',count > 1);
    board.classList.toggle('choosing', !guessing && (canDraw || slots.length > 0 || targets.length > 0));
    if (table) table.update(state);
    else flatTable(state);
  }

  function point() {
    if (!table || !marker) return;
    let x = 0, y = 0, visible = 0;
    for (let i=0; i<pointers.length && !pointers[i].hidden; i++) {
      const pos = table.locate(marker,i);
      if (!pos) continue;
      pointers[i].style.left = pos.x + 'px';
      pointers[i].style.top = pos.y + 'px';
      x += pos.x; y += pos.y; visible++;
    }
    if (visible) dash?.aim({x:x/visible, y:y/visible});
  }
  function tick(now) {
    if (stage.hidden || current < 0) return;
    elapsed += Math.max(0, now - lastTime);
    lastTime = now;
    // 자동 장면에서는 음성이 끝나길 기다리되 로딩 실패로 멈추지 않게 한다.
    const speakingNow = !player.muted && !player.paused && !player.ended && !player.error && elapsed < 15000;
    if (!cue) {
      if (elapsed >= 8000 && !reminder && !speakingNow) help();
    } else if (clip() === 15) {
      if (!speakingNow && elapsed >= [0,1050,1250,2300,3000,3700][cue]) {
        if (cue === 5) return play(current + 1);
        elapsed = 0;
        cue++;
        say({2:'position',3:'ask',4:'wrong',5:'memory'}[cue]);
        deal();
      }
    } else if (cue !== MISSED && clip() !== 6 && clip() !== 16 && !speakingNow &&
        elapsed >= (clip() === 3 ? 4500 : clip() === 1 ? 2100 : 1300)) {
      return play(current + 1);
    }
    point();
    frame = requestAnimationFrame(tick);
  }

  document.addEventListener('visibilitychange', () => {
    if (tourIndex >= 0) {
      if (document.hidden) {
        clearTimeout(tourTimer);
        player.pause();
      } else showTip(tourIndex);
      return;
    }
    if (document.hidden) {
      resumeAudio = current >= 0 && !player.paused;
      player.pause();
      cancelAnimationFrame(frame);
    } else if (!stage.hidden) {
      lastTime = performance.now();
      if (resumeAudio) player.play().catch(() => {});
      if (current >= 0) frame = requestAnimationFrame(tick);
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
    stage.classList.remove('guessing', 'complete', 'missed');
    for (const key of keys.children) key.disabled = false;
    skip.hidden = voice.hidden = progress.hidden = false;
    labelVoice();
    controls();
    const {sound, heading, message} = scenes[index];
    if (index < mainSteps) id('guide-step').textContent = `튜토리얼  ·  ${index + 1} / ${mainSteps}`;
    title.textContent = '대시  ·  ' + heading;
    line.textContent = message;
    title.focus({preventScroll:true});
    progress.style.setProperty('--done', index / scenes.length);
    lastTime = performance.now();
    dash?.show(mascot, sound, table, hello);
    speak(sceneSound(sound));
    deal();
    point();
    frame = requestAnimationFrame(tick);
  }

  function finish(won) {
    cancelAnimationFrame(frame);
    skip.hidden = true;
    if (!id('auth-screen').classList.contains('hidden')) beforeLogin = 'learn';
    current = -1;
    title.textContent = won ? '대시  ·  승리!' : '대시  ·  차례 넘기기';
    id('guide-step').textContent = '튜토리얼 완료';
    scene.textContent = won ? '상대 타일 5장 모두 공개!' : '검은 6 비공개 · 상대 차례';
    if (!won) {
      state.turn = 1;
      table?.update(state);
    }
    board.classList.remove('choosing');
    stage.classList.add('complete');
    dash?.show(mascot, 9, table, hello);
    say(won ? 'win' : 'pass');
    progress.style.setProperty('--done', 1);
    actions.replaceChildren();
    button('다시 하기', () => play());
    button('돌아가기', () => {
      pendingTour = !id('auth-screen').classList.contains('hidden');
      close();
      if (!pendingTour) startTour();
    }, 'primary').focus({preventScroll:true});
  }

  function summary() {
    show('게임 방법', '내 패를 지키면서 상대의 숨은 타일을 모두 맞히면 이겨요.', '한눈에 보는 규칙');
    scene.innerHTML = `<ol>
      <li><b>순서</b> 주사위 눈이 작은 사람부터 시작해요. 동점인 사람만 다시 굴려요.</li>
      <li><b>시작</b> 검정과 흰색에 각각 0~11과 조커가 한 장씩 있어요. 첫 장은 자동으로 놓이고 나머지는 + 자리를 골라요.</li>
      <li><b>배치</b> 작은 수부터 놓아요. 같은 수는 검은색 먼저, 조커(−)는 어디든 놓아요.</li>
      <li><b>내 차례</b> 한 장 뽑아 +에 놓고 상대의 숨은 패를 한 번 이상 맞혀 봐요.</li>
      <li><b>정답</b> 맞힌 상대 타일을 눕혀요. 새로 뽑지 않고 더 추리하거나 내 패를 숨긴 채 턴을 넘겨요.</li>
      <li><b>오답</b> 뽑은 타일을 공개하고 차례가 끝나요. 더미가 비면 내 숨은 패 중 맨 오른쪽을 공개해요.</li>
      <li><b>기록과 메모</b> 초보자 모드에선 지난 추리를 다시 볼 수 있어요. 두 모드 모두 내 메모는 이번 판에서 나만 볼 수 있어요.</li>
    </ol>`;
    button('닫기', close);
    if (document.body.classList.contains('in-game') || !id('game-screen').classList.contains('hidden')) {
      button(coaching ? '대시 안내 끄기' : '대시 안내 켜기', () => {
        coaching = !coaching;
        if (coaching) {
          player.muted = false;
          save('davinci_dash_mute','no');
        }
        lastCoachStep = null;
        save(welcomeKey, coaching ? 'learn' : 'done');
        close();
        const hint = document.querySelector('#turn-steps .hint[data-dash]');
        if (coaching && hint) coach(hint, Number(hint.dataset.dash));
        if (!coaching) document.querySelector('.dash-coach')?.remove();
      }, 'primary');
    } else {
      if (!lobby.classList.contains('hidden')) {
        button('로비 안내', () => { close(); startTour(); });
      }
      button('튜토리얼', () => play(), 'primary');
    }
  }

  document.querySelectorAll('[id^="open-rules-"]').forEach(el => el.addEventListener('click', summary));

  id('practice-lobby')?.addEventListener('click', event => {
    lastFocus = event.currentTarget;
    play();
  });

  function welcome(uid, resuming = false) {
    const key = 'davinci_guide_' + uid;
    // 로그아웃한 동안 연습을 건너뛰었다면 같은 계정으로 돌아와도 선택을 반영한다.
    if (key === welcomeKey && !beforeLogin) return;
    welcomeKey = key;
    lastCoachStep = null;
    // 자동 로그인 응답보다 먼저 연습을 연 경우, 대사와 버튼이 이미 연습판으로 이동했다.
    // 그 위에 빈 첫 방문 창을 열지 않고 진행 중인 연습을 이어간다.
    const choice = stage.hidden ? beforeLogin : 'learn';
    if (choice) save(key, choice);
    beforeLogin = null;
    const preference = choice || read(key);
    coaching = preference === 'learn';
    if (pendingTour) {
      pendingTour = false;
      if (!resuming) startTour();
    }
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
    if (!coaching || !stage.hidden) return;
    const icon = document.createElement('button');
    icon.className = 'dash-coach';
    icon.setAttribute('aria-label','대시 안내 끄기');
    icon.title = '대시 안내 끄기';
    icon.onclick = () => { endRound(); icon.remove(); };
    hint.prepend(icon);
    dash?.show(icon, n);
    if (lastCoachStep === n || player.muted || document.hidden || dialog.open) return;
    lastCoachStep = n;
    speak(n);
  }
  function quiet() {
    lastCoachStep = null;
    if (stage.hidden && !match?.active) player.pause();
  }
  function endRound() {
    if (!coaching) return;
    coaching = false;
    quiet();
    save(welcomeKey,'done');
  }
  function dice(target, cue, audible) {
    if (dialog.open || !stage.hidden) return;
    player.pause();
    dash?.show(target, cue==='ready'?9:4);
    if (!audible || player.muted) return;
    player.src='audio/dice-'+cue+'.mp3';
    player.play().catch(()=>{});
  }
  function stopDice() {
    if (!dialog.open && stage.hidden) {
      player.pause();
      dash?.pause(true);
    }
  }
  const match = dash && id('match-reaction') && window.createMatchDash?.({
    dash, player,
    blocked: () => coaching || dialog.open || !stage.hidden || !!document.querySelector('dialog[open]') ||
      !id('guess-modal').classList.contains('hidden')
  });
  window.gameGuide = {welcome, close, coach, endRound, quiet, dice, stopDice, match};
})();
