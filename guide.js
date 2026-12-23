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

  // 녹음 번호는 진행 순서와 독립적이다. 뒤의 연습 패와 추리 순서를 그대로 유지한다.
  const TILES = 18, ORDER = 19;
  const scenes = [
    [TILES, '타일 알아보기', '검은색과 흰색, 둘 다 0부터 11까지 12장씩 있어요. 조커도 한 장씩 더하면 모두 26장이죠!', '', null, '숫자를 하나 눌러 봐요. 같은 숫자가 검은색과 흰색에 한 장씩 있죠?'],
    [ORDER, '순서 정하기', '그럼, 누가 먼저 시작할까요? 이건 주사위로 정해요! 작은 수가 나온 사람이 먼저고, 비긴 사람만 다시 굴려요.', '', null, '아래 주사위 굴리기를 눌러 봐요. 누가 먼저 할까요?'],
    [1, '실전처럼 한 판', '자, 이제 저랑 실전처럼 한 판 해 봐요! 상대의 숫자를 먼저 다 맞히면 이겨요. 첫 장을 받아 볼까요?', '첫 장을 받아 볼까요?', null, '아래 금색 첫 장 받기를 눌러요. 두 사람에게 4장씩 나눠 줄게요.'],
    [11, '시작 패', '내 숫자는 나만 볼 수 있어요. 작은 수가 왼쪽이니까 2는 6 앞에 놓아요.', '2 / 4　흰 6 왼쪽의 + 를 눌러요', 'slot', '2는 6보다 작아요. 내 패의 흰 6 왼쪽에 있는 + 를 눌러요.'],
    [2, '타일 순서', '내 패는 왼쪽부터 작은 수대로 놓아요.', '3 / 4　흰 6 오른쪽의 + 를 눌러요', 'slot', '10이 가장 크니까 내 패 맨 오른쪽의 +를 눌러요.'],
    [3, '조커', '아, 저처럼 줄이 그어진 조커요? 어디에 놔도 돼요!', '4 / 4　원하는 + 자리를 눌러요', 'slot', '조커는 숫자가 없어요. 아래 + 네 곳 중 마음에 드는 곳을 눌러요.'],
    [12, '첫 차례', '우리 차례예요! 검은 더미나 흰 더미를 눌러 한 장 뽑아요.', '가운데 더미 두 개 중 하나를 눌러요', 'deck', '게임판 가운데 쌓여 있는 검은 더미와 흰 더미 중 하나를 눌러요.'],
    [13, '첫 배치', '자리가 보이죠? 더하기를 눌러서 쏙, 끼워 넣어요.', '6과 10 사이의 + 를 눌러요', 'slot', '8은 6보다 크고 10보다 작아요. 두 숫자 사이의 + 를 눌러요.'],
    [14, '첫 추리', '그렇죠! 마주 앉아서 상대 숫자는 오른쪽부터 커져요. 이번엔 흰 4로 추리해 볼까요?', '상대 패 맨 오른쪽 흰 타일을 눌러요', 'four', '위쪽이 상대 패예요. 맨 오른쪽에 서 있는 흰 타일을 눌러요.'],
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
    first: '우린 2, 상대는 5네요! 2가 더 작으니까, 우리가 먼저예요!',
    deal: '둘이서 4장씩 받아요. 첫 장은 자동으로 놓여요.',
    small: '잘했어요! 작은 2가 왼쪽에 왔어요.',
    sorted: '2, 6, 10! 대시, 그럼 조커는 어디에 놔요?',
    jokerLeft: '2 앞에 조커를 뒀네요! 상대는 0이나 1로 생각할 수도 있어요.',
    jokerMiddle: '숫자 사이에 조커를 숨겼네요. 상대는 진짜 숫자인지 조커인지 고민하겠죠?',
    jokerBefore: '어라, 검은 10 바로 앞에 조커를 뒀네요! 6과 10이 공개되면 상대는 7, 8, 9 중 하나라고 생각할 수도 있어요.',
    jokerRight: '어라! 검은 10 뒤에 조커를 뒀네요. 10이 공개되면 상대는 11을 의심하겠죠? 조커일 수도 있으니 확정은 아니에요.',
    eight: '8이네요! 이제 내 패에 넣어 볼게요.',
    placed: '쏙! 대시, 이제 상대 숫자를 맞히면 되죠?',
    correct: '정답! 상대의 흰 4가 공개됐어요.',
    opponent: '상대가 검은 타일을 뽑았네요. 도트, 뭘 봐야 하죠?',
    position: '바로, 끼워 넣는 자리요! 어디에 놓았는지 기억해 둬요.',
    ask: '아하, 이번엔 상대가 우리 조커를 가리키네요. “검은 5인가요?”',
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
  const sceneSound = n => [1,2,3,6,11,14,15,16,17,TILES,ORDER].includes(n) ? 'scene' + n : n;
  const questionKey = () => clip() === 14 ? 'hint14' : 'ask' + clip();
  // 첫 녹음은 인사와 타일 설명을 한 파일로 이어서 재생한다. 자막만 음성에 맞춰 바꾼다.
  const greeting = '안녕! 조커 탐정 대시예요. 다빈치 코드는 상대가 숨긴 숫자를 맞히는 게임이에요. 먼저 타일이 몇 장인지 볼까요?';
  const greetingStarts = [0,890,1250,1590,2550,3060,3470,4020,4390,4750,5340,6350,6940,7430,7640,8060];
  const openingStarts = {
    scene18: [8830,9380,10230,10430,10610,11000,11590,12100,13150,13570,13790,14140,14670,14970],
    scene19: [0,830,1110,1440,2520,2810,3430,4250,4510,4720,4980,5480,6240,6600,7090,7480],
    first: [0,400,760,1220,2320,2610,2770,3690,4080],
    scene1: [0,820,1090,1520,2100,2260,2440,2630,3420,3880,4340,4660,4820,5200,6140,6350,6620,6960],
  };
  let showingGreeting = false, openingEndedAt = 0;
  player.addEventListener('ended', () => {
    if (openingStarts[soundPlaying]) openingEndedAt = elapsed;
  });
  const replies = {
    scene14: ['scene14', [0,1020,1320,1780,2220,2700,3430,4330,4670,4850,5110,5620]],
    scene3: ['scene3', [0,470,880,1120,1630,2310,2620,2910]],
    sorted: ['dot/sorted', [0,330,550,1120,1740,2050,2390,2700]],
    placed: ['dot/placed', [0,640,1210,1440,1780,2160,2480]],
    opponent: ['opponent', [0,410,710,1150,1850,2350,2530,2780]],
    position: ['dot/position', [0,680,950,1180,2010,2380,2900,3210]],
    ask: ['ask', [0,860,1210,1580,1860,2300,3130,3410]],
  };
  function say(key, target = line) {
    const [file, starts] = replies[key] || [key];
    if (starts) {
      const topic = clip() === 15 ? '상대 차례' : scenes[current].heading;
      title.textContent = (file.startsWith('dot/') ? '도트' : '대시') + '  ·  ' + topic;
    }
    speak(file);
    if (starts && dash) dash.showCaption(target, speech[key], starts);
    else target.textContent = speech[key];
  }
  function narrateScene(sound) {
    const intro = sceneSound(sound);
    if (replies[intro]) say(intro);
    else speak(intro);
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
    if (player.muted) { player.pause(); dash?.finishCaption(); }
    else if (!tools.hidden) teach(cue - 5);
    else if (soundPlaying) speak(soundPlaying);
  };
  function speak(n) {
    dash?.finishCaption();
    showingGreeting = false;
    openingEndedAt = 0;
    if (tourIndex >= 0 || !stage.hidden) {
      const dot = typeof n === 'string' && n.startsWith('dot/');
      const name = dot ? '도트' : '대시';
      if (tourIndex >= 0) {
        id('tour-cast').dataset.speaker = name;
        id('tour-topic').setAttribute('aria-label', name + ', ' + id('tour-topic').textContent);
      } else {
        mascot.dataset.speaker = name;
        hello.title = name + '에게 인사하기';
        hello.setAttribute('aria-label', hello.title);
      }
      dash?.selectGuide(dot);
    }
    const request = ++playback;
    soundPlaying = n;
    player.pause();
    labelVoice();
    if (openingStarts[n]) line.textContent = speech[n];
    if (!n || player.muted) return;
    const file = typeof n === 'number' ? String(n).padStart(2, '0') : 'guide/' + n;
    const version = openingStarts[n] ? '?v=story1' : typeof n === 'string' ? '?v=roomtalk1' : '';
    player.src = 'audio/dash/' + file + '.mp3' + version;
    player.play().catch(error => {
      if (playback !== request || player.muted || document.hidden) return;
      if (tourIndex >= 0) return retryTip();
      if (error.name === 'AbortError') return;
      dash?.finishCaption();
      if (showingGreeting) {
        showingGreeting = false;
        line.textContent = speech.scene18;
      }
      voice.textContent = '음성 다시 시도';
      if (stage.hidden) lastCoachStep = null;
    });
    if (dash && openingStarts[n]) {
      showingGreeting = n === 'scene18';
      if (showingGreeting) dash.showCaption(line, greeting, greetingStarts);
      else dash.showCaption(line, speech[n], openingStarts[n]);
    }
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

  // 완료 후에는 핵심 화면만 자동으로 보여 주고, 전체 안내는 따로 선택할 수 있다.
  const lobby = id('lobby-screen');
  const tour = id('lobby-tour');
  // 실제 게임과 같은 순서와 아이콘으로 보여 주되 연습 중에는 방이나 채팅에 연결하지 않는다.
  const tools = id('guide-tools');
  const preview = id('tour-tools');
  const lessons = [
    ['log', '기록', '기록! 초보자 모드는 기록을 누르면 지난 추리를 다시 볼 수 있어요. 그렇죠, 도트?', '상대가 검은 5를 지목했어요. 오답!', [0,730,1170,1550,1920,2290,2580,2950,3150,3300,3490,4690,5150], 5710],
    ['notes', '메모', '맞아요! 제 메모는 대시도 못 봐요. 타일을 눌러 후보랑 제외할 숫자를 골라요.', '내 메모  ·  2번째 검은 타일  ·  후보 5  ·  제외 6', [0,1070,1240,1700,2080,2300,3100,3510,3860,4320,4690,5110], 5810],
    ['chat', '채팅', '그럼 전 채팅으로 물어볼래요! 팀전엔 팀 채팅도 돼요. AI전엔 채팅이 없어요.', '상대  ·  방금 추리 아까웠다!', [0,300,510,1080,2220,2620,2790,3360,4160,4960,5370], 6010],
  ];
  for (const [i,[key,label]] of lessons.entries()) {
    const icon = document.querySelector('#feed [data-feed="' + key + '"] svg');
    const tab = document.createElement('button');
    tab.type = 'button';
    if (icon) tab.append(icon.cloneNode(true));
    tab.append(label);
    tab.onclick = () => teach(i);
    tools.firstElementChild.append(tab);
    const sample = tab.cloneNode(true);
    sample.onclick = () => showTip(tourIndex, key);
    preview.append(sample);
  }

  const allTips = [
    // 인사할 때는 단계를 세지 않는다. 화자와 파일은 로그인 상태에 따른 단계 순서와 무관하다.
    [null, '조커 탐정 도트', '안녕! 도트예요. 로비는 제가 안내할게요!', 3750, [0,980,2010,2430,2720], 'dot/welcome'],
    ['.create-mode', '개인전', '여기, 방 만들기요! 기본은 2~4명, 확장은 5~6명이에요. 네 명이면 팀전도 되죠, 도트?', 8000, [0,760,960,1990,2390,3820,4320,6080,6240,6720,7100,7470], 'lobby1'],
    ['.create-mode [data-value=team]', '2:2 팀전', '그럼요! 둘씩 한 팀이에요. 상대 팀의 패를 먼저 다 밝히면 이겨요!', 5090, [0,970,1370,1570,2600,2900,3150,3390,3660,3870,4430], 'dot/teams'],
    ['.create-tiles', '시작 타일', '그럼 시작 타일은요? 3장부터 5장까지! 자동은 4명까지 4장, 5명부터 3장이에요.', 7460, [0,330,710,1760,2440,3700,4100,4920,5590,6390], 'lobby3'],
    ['.create-log', '기록과 메모', '초보자 모드에선 지난 추리를 다시 볼 수 있어요. 기억 모드에선 내 메모만 보여요.', 5660, [0,430,1080,1380,1760,1980,2110,2280,3210,3530,4240,4440,4840], 'dot/memory'],
    ['#join-sheet .lb-code4', '코드 입력', '친구가 준 코드는 여기에 입력해요. 관전도 돼요! 대시, 초대는 어떻게 해요?', 5660, [0,370,500,920,1320,2380,2770,3540,4250,4620,5010], 'dot/join'],
    [null, '방 초대', '대기실에서 초대 링크를 보내면 돼요! 방 코드를 복사해서 보내도 되고요.', 4910, [0,860,1170,1580,1980,2700,2920,3320,3890,4260], 'tour-invite'],
    ['open-heading', '열린 방', '코드가 없어도 괜찮아요. 열린 방에서 자리가 있는 방을 눌러 보세요.', 4810, [0,390,800,1860,2110,2510,2910,3150,3470,3760], 'dot/rooms'],
    ['refresh-rooms', '새로고침', '새 방이 안 보이면 이 화살표로 목록을 새로고침해요.', 3550, [0,150,400,550,1010,1130,1620,2000], 'dot/refresh'],
    ['open-friends', '친구', '여기서 친구 목록을 봐요. 친구 추가는 상대 프로필에서 할 수 있어요.', 4980, [0,430,790,1250,2050,2350,2800,3110,3830,3970,4110], 'dot/friends'],
    ['account-bar', '내 프로필', '내 이름을 누르면 승률과 지금까지 모은 칭호를 볼 수 있어요.', 4040, [0,200,560,1010,1420,1910,2200,2640,2780,2940], 'dot/profile'],
    ['account-bar', '게스트', '게스트로 플레이하면 전적과 칭호는 저장되지 않아요.', 3270, [0,460,1040,1450,1830,2340], 'dot/guest'],
    ['btn-open-settings', '설정', '톱니바퀴를 누르면 원하는 배경색으로 바꿀 수 있어요.', 3550, [0,620,1120,1570,2120,2410,2570], 'dot/settings'],
    ['btn-logout', '로그아웃', '다른 계정으로 바꾸려면 여기서 로그아웃해요.', 2700, [0,250,720,1260,1610], 'dot/logout'],
    ['lobby-secret', '숨은 숫자', '여기 물음표가 보이죠? 누르면 숨은 숫자가 나타나요!', 3720, [0,280,790,1630,2000,2270,2620], 'dot/secret'],
    ['practice-lobby', '튜토리얼', '다시 연습하고 싶으면 여기서 대시를 불러요!', 2690, [0,240,710,1110,1480,1840], 'dot/practice'],
    ['open-rules-lobby', '게임 방법', '부르면 바로 오죠! 규칙이 헷갈리면 물음표를 눌러요. 로비 안내도 다시 볼 수 있어요.', 5840, [0,490,790,1500,2010,2560,3100,3830,4080,4480,4750,4920,5140], 'duo-help'],
    ['tour-tools', '게임 화면 위쪽', '게임 중엔 위쪽에서 기록과 메모를 봐요. 친구와 할 땐 채팅도 돼요!', 5170, [0,310,680,1250,1740,2190,3080,3490,3640,3910,4380], 'dot/tools'],
    ['open-ai', 'AI 대전', '혼자 연습할 땐 AI 대전! 인원과 난이도를 고르면 돼요. 그럼, 원탁에서 봐요!', 6640, [0,330,750,1100,1760,2590,3040,3580,3970,4770,5370,5880], 'dot/ai'],
  ];
  // 짧은 안내에서는 바로 사용할 화면만 재생한다. 전체 안내에서는 초대 방법도 문답으로 잇는다.
  const essentials = allTips.filter(tip =>
    ['dot/welcome', 'lobby1', 'dot/teams', 'dot/join', 'dot/tools'].includes(tip[5])
  ).map(tip => tip[5] === 'dot/join'
    ? [tip[0], tip[1], '친구가 준 코드는 여기에 입력해요. 관전도 돼요!', 3500, [0,370,500,920,1320,2380,2770], 'dot/code']
    : tip);
  const feedback = {
    log:['tour-tools', '지난 추리 확인', '기록! 초보자 모드에선 지난 추리를 다시 볼 수 있어요.', 0, [0,760,1120,1660,1930,2340,2620,2780,2940], 'try-log'],
    notes:['tour-tools', '나만 보는 메모', '메모! 후보 숫자를 적어 둬요. 나만 볼 수 있어요.', 0, [0,1050,1450,1750,2050,2510,2780,2920,3100], 'try-notes'],
    chat:['tour-tools', '친구와 대화', '채팅! 친구랑 이야기해요. 팀전엔 팀 채팅도 돼요.', 0, [0,750,1170,2080,2500,2690,3250], 'try-chat'],
  };
  const mystery = id('lobby-secret');
  const create = id('create-sheet'), join = id('join-sheet');
  const walkthrough = id('tour-create');
  const tourHome = tour.parentElement;
  let activeSheet = null, returnSheet;
  // 실제 창을 잠시 옮긴다. 방을 뽑거나 입력값을 건드리지 않고 예시 코드만 보여 준다.
  function showGuideSheet(sheet) {
    if (activeSheet === sheet) return;
    const previous = activeSheet;
    if (previous) returnSheet();
    activeSheet = sheet;
    if (!sheet) {
      walkthrough.close();
      tourHome.append(tour);
      id(previous === join ? 'btn-open-join' : 'btn-open-create').focus({preventScroll:true});
      return;
    }
    const anchor = document.createComment(sheet.id);
    sheet.before(anchor);
    const code = sheet.querySelector('.lb-code4');
    const example = code.cloneNode(true);
    example.querySelectorAll('input').forEach((input, i) => {
      input.value = '';
      input.placeholder = '1720'[i];
    });
    code.replaceWith(example);
    const locked = sheet.querySelectorAll(':scope > :not(.create-header, .dismiss-sheet, h3, .lb-label, [inert])');
    locked.forEach(el => el.inert = true);
    returnSheet = () => {
      sheet.classList.remove('open');
      locked.forEach(el => el.inert = false);
      example.replaceWith(code);
      anchor.replaceWith(sheet);
      returnSheet = null;
    };
    walkthrough.setAttribute('aria-label', sheet === join ? '코드 입력 안내' : '방 만들기 안내');
    walkthrough.prepend(sheet);
    sheet.classList.add('open');
    sheet.scrollTop = 0;
    if (!walkthrough.open) {
      walkthrough.append(tour);
      walkthrough.showModal();
    }
    sheet.querySelector('#create-title, .dismiss-sheet').focus({preventScroll:true});
  }
  walkthrough.addEventListener('cancel', e => { e.preventDefault(); stopTour(); });
  let tips, tourIndex = -1, tourTimer, tourTarget, pendingTour = false, response, requestedTip;
  const inCard = () => tour.contains(tourTarget);
  let tourRetry = false, tipEnded = false;
  // ended 속성은 이벤트가 전달되기 직전에도 true일 수 있다. 마지막 자막 처리까지 마친 뒤 넘긴다.
  player.addEventListener('ended', () => { if (tourIndex >= 0) tipEnded = true; });
  function retryTip() {
    tourRetry = true;
    dash?.finishCaption();
    id('tour-voice').textContent = '다시 듣기';
  }
  const arrow = document.createElement('i');
  arrow.id = 'tour-arrow';
  arrow.hidden = true;
  arrow.setAttribute('aria-hidden','true');
  document.body.append(arrow);
  function pointAtLobby() {
    arrow.hidden = true;
    if (tourIndex < 0 || !tourTarget || walkthrough.open || inCard() || !tourTarget.offsetWidth) return;
    const r = tourTarget.getBoundingClientRect();
    const high = r.top > 44;
    arrow.style.left = Math.round(r.left + r.width / 2) + 'px';
    arrow.style.top = Math.round(high ? r.top-11 : r.bottom+11) + 'px';
    arrow.classList.toggle('up', !high);
    arrow.hidden = false;
  }
  function positionTip() {
    if (activeSheet && activeSheet.contains(tourTarget)) tourTarget.scrollIntoView({block:'nearest'});
    pointAtLobby();
  }
  const layout = new ResizeObserver(positionTip);
  layout.observe(create);
  layout.observe(join);
  layout.observe(lobby);
  layout.observe(tour);
  window.addEventListener('resize',positionTip);
  lobby.addEventListener('scroll',pointAtLobby,true);

  function stopTour(animate = false) {
    if (tourIndex < 0) return;
    clearTimeout(tourTimer);
    tourIndex = -1;
    playback++;
    arrow.hidden = true;
    lobby.classList.remove('tour-hero');
    requestedTip = null;
    dash?.finishCaption();
    tourTarget?.classList.remove('tour-focus');
    player.pause();
    soundPlaying = null;
    if (activeSheet) showGuideSheet(null);
    else if (tour.contains(document.activeElement)) {
      const focus = tourTarget?.matches('button,[tabindex]') ? tourTarget : id('open-rules-lobby');
      focus.focus({preventScroll:true});
    }
    tourTarget = null;
    if (animate && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      tour.classList.add('leaving');
      tourTimer = setTimeout(() => { tour.hidden = true; }, 340);
    } else tour.hidden = true;
  }

  function showTip(index, reply = null) {
    clearTimeout(tourTimer);
    if (index >= tips.length) return stopTour(true);
    tourIndex = index;
    tourRetry = tipEnded = false;
    response = reply;
    const [target, heading, message, duration, starts, file] = feedback[reply] || tips[index];
    requestedTip = null;
    const done = index === tips.length - 1;
    id('tour-prev').hidden = !index;
    id('tour-all').hidden = tips !== essentials || !!index;
    preview.hidden = target !== preview.id;
    for (const [i,button] of Array.from(preview.children).entries()) {
      button.setAttribute('aria-pressed',String(reply === lessons[i][0]));
    }
    if (target === mystery.id && tourTarget !== mystery && mystery.getAttribute('aria-pressed') === 'true') {
      mystery.textContent = '?';
      mystery.setAttribute('aria-pressed','false');
      mystery.setAttribute('aria-label','숨은 숫자 보기');
    }
    lobby.classList.toggle('tour-hero', target === 'practice-lobby' || target === 'lobby-secret');
    tourTarget?.classList.remove('tour-focus');
    showGuideSheet(target?.startsWith('.') ? create : target?.startsWith('#join-sheet') ? join : null);
    tourTarget = activeSheet ? activeSheet.querySelector(target) : target && id(target);
    tourTarget?.classList.add('tour-focus');
    id('tour-step').textContent = index ? index + ' / ' + (tips.length - 1) : '';
    id('tour-topic').textContent = heading;
    id('tour-skip').hidden = done;
    id('tour-next').textContent = done ? '완료' : '다음';
    id('tour-voice').textContent = player.muted ? '음성 켜기' : '음성 끄기';
    dash?.show(id('tour-cast'), index ? 4 : 0);
    speak(file);
    if (index === 0 || index === tips.length - 1) dash?.wave();
    if (dash) dash.showCaption(id('tour-line'), message, starts);
    else id('tour-line').textContent = message;
    positionTip();
    const opening = id('tour-line').firstElementChild;
    if (opening) opening.style.opacity = '1';

    // 재생이 끝나면 자동으로 진행한다. 음소거·재생 실패 시 자막을 읽을 시간을 준다.
    const next = () => showTip(requestedTip ?? index + 1);
    const minimum = duration || Math.max(3000, starts[starts.length - 1] + 900);
    let position = 0, lastProgress = performance.now();
    function advanceTip() {
      if (player.muted || tourRetry || tipEnded) return next();
      const now = performance.now();
      if (player.currentTime > position) {
        position = player.currentTime;
        lastProgress = now;
      }
      if (player.error || now - lastProgress >= 4500) {
        player.pause();
        retryTip();
        tourTimer = setTimeout(next, minimum);
        return;
      }
      tourTimer = setTimeout(advanceTip, 100);
    }
    tourTimer = setTimeout(advanceTip, minimum);
  }

  function fullTour() {
    const guest = id('account-bar').getAttribute('role') === 'group';
    return allTips.filter(([target,,,,,file]) => {
      if (target === 'account-bar') return file === (guest ? 'dot/guest' : 'dot/profile');
      if (target === 'open-friends') return !guest && !id(target).hidden;
      return true;
    });
  }
  function startTour() {
    if (!lobby || lobby.classList.contains('hidden') || !stage.hidden || dialog.open ||
        document.querySelector('dialog[open], .lb-sheet.open')) return;
    clearTimeout(tourTimer);
    tour.classList.remove('leaving');
    tour.hidden = false;
    tips = essentials;
    showTip(0);
  }
  id('tour-prev').onclick = () => showTip(Math.max(0,(requestedTip ?? tourIndex) - 1));
  id('tour-all').onclick = () => {
    // 첫 인사는 두 경로가 같으므로 재생을 다시 시작하지 않는다.
    tips = fullTour();
    id('tour-all').hidden = true;
    id('tour-step').textContent = '전체 안내';
  };
  id('tour-next').onclick = () => showTip(requestedTip ?? tourIndex + 1);
  id('tour-skip').onclick = () => stopTour(true);
  id('tour-voice').onclick = () => {
    if (tourRetry) return showTip(requestedTip ?? tourIndex, response);
    player.muted = !player.muted;
    save('davinci_dash_mute', player.muted ? 'yes' : 'no');
    if (player.muted) {
      player.pause();
      dash?.finishCaption();
      id('tour-voice').textContent = '음성 켜기';
      if (requestedTip != null) showTip(requestedTip);
    } else showTip(requestedTip ?? tourIndex, response);
  };
  document.addEventListener('click', e => {
    if (tourIndex < 0 || tour.contains(e.target) || mystery.contains(e.target)) return;
    if (walkthrough.open && walkthrough.contains(e.target)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.target.closest('#close-create, .dismiss-sheet')) stopTour();
      return;
    }
    const button = e.target.closest('button,[role="button"],a');
    if (!button) return;
    if (button.id !== 'btn-open-create' && button.id !== 'btn-open-join') return stopTour();
    e.preventDefault();
    e.stopImmediatePropagation();
    const opening = button.id === 'btn-open-create';
    const index = tips.findIndex(([target]) => target === (opening ? '.create-mode' : '#join-sheet .lb-code4'));
    if (player.muted || tipEnded || tourRetry) return showTip(index);
    response = null;
    // 누른 창은 즉시 열고, 진행 중인 한마디가 끝나면 그 창의 설명을 잇는다.
    requestedTip = index;
    tourTarget?.classList.remove('tour-focus');
    tourTarget = null;
    arrow.hidden = true;
    preview.hidden = true;
    id('tour-all').hidden = true;
    id('tour-next').textContent = '다음';
    id('tour-skip').hidden = false;
    showGuideSheet(opening ? create : join);
  }, true);
  document.addEventListener('keydown', e => {
    if (tourIndex >= 0 && e.key === 'Escape') stopTour();
  });
  new MutationObserver(() => {
    if (lobby.classList.contains('hidden')) stopTour();
  }).observe(lobby, {attributes:true, attributeFilter:['class']});

  function close() {
    stopTour();
    leaveStart();
    cancelAnimationFrame(frame);
    player.pause();
    dash?.finishCaption();
    current = -1;
    guessing = false;
    pad.hidden = true;
    clearReminder();
    tools.hidden = true;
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
    if (current >= 0 && !inStart()) deal();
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

  // 실제 방에 굴림을 보내지 않는다. 이후의 '내 첫 차례'와 이어지는 두 사람의 예시다.
  const samples = id('guide-tiles'), order = id('guide-order');
  const dial = order.querySelector('.ds-dial');
  const tags = Array.from(dial.querySelector('.ds-tags').children);
  const example = [2, 5];
  const inStart = () => clip() === TILES || clip() === ORDER;
  let practiceDice, diceTable;

  function compareTiles(number) {
    for (const button of samples.querySelectorAll('button')) {
      button.setAttribute('aria-pressed', String(button.textContent === number));
    }
    id('guide-pair').textContent = '검은 ' + number + ' 한 장  ·  흰 ' + number + ' 한 장';
  }
  for (const suit of samples.querySelectorAll('[data-suit]')) {
    const row = suit.querySelector('.sample-row');
    for (let i = 0; i < 12; i++) {
      const tile = document.createElement('button');
      tile.type = 'button';
      tile.textContent = String(i);
      tile.setAttribute('aria-label', suit.dataset.suit + ' ' + i + ' 짝 보기');
      if (i === 6 || i === 9) tile.className = 'underlined';
      tile.onclick = () => {
        compareTiles(tile.textContent);
        reminder = 'paired';
        stage.classList.remove('nudge');
      };
      row.append(tile);
    }
  }

  function leaveStart() {
    diceTable?.dispose();
    diceTable = null;
    samples.hidden = order.hidden = true;
    stage.classList.remove('show-start');
  }

  function flatDice() {
    diceTable?.dispose();
    diceTable = null;
    dial.classList.add('flat');
    dial.querySelector('canvas').hidden = true;
  }
  dial.querySelector('canvas').addEventListener('webglcontextlost', flatDice);
  function showStart(sound) {
    marker = null;
    stage.classList.add('show-start');
    board.classList.remove('choosing', 'multiple');
    pointers.forEach(pointer => pointer.hidden = true);
    scene.textContent = '';
    if (sound === TILES) {
      samples.hidden = false;
      compareTiles('6');
      return;
    }
    order.hidden = false;
    order.querySelector('strong').textContent = '작은 수부터 시작해요';
    order.querySelector('.sample-lead span').textContent = '같은 눈이 나오면 비긴 사람만 다시 굴려요';
    tags.forEach(tag => {
      tag.classList.remove('first');
      tag.dataset.face = '?';
      tag.querySelector('b').textContent = '';
    });
    if (!table || !practiceDice || dial.classList.contains('flat')) return flatDice();
    try {
      diceTable = practiceDice.makeTable(dial, strength => {
        if (clip() === ORDER && cue === 1 && !document.hidden) practiceDice.sound.dice(strength);
      });
      tags.forEach((tag,i) => diceTable.put(i,i,2,i === 0,0,false,tag));
    } catch {
      flatDice();
    }
  }

  function rollExample() {
    if (clip() !== ORDER || cue) return;
    clearReminder();
    cue = 1;
    lastTime = performance.now();
    speak(null);
    order.querySelector('strong').textContent = '주사위가 굴러가요';
    line.textContent = '어느 쪽이 더 작을까요?';
    practiceDice?.sound.unlock();
    tags.forEach((tag,i) => diceTable?.put(i,i,2,i === 0,example[i],true,tag));
    controls();
  }
  function revealOrder() {
    cue = 2;
    elapsed = 0;
    order.querySelector('strong').textContent = '우리가 먼저예요!';
    order.querySelector('.sample-lead span').textContent = '2가 5보다 작으니까 우리가 먼저 시작해요';
    tags.forEach((tag,i) => {
      tag.dataset.face = String.fromCodePoint(0x267f + example[i]);
      tag.querySelector('b').textContent = example[i];
    });
    tags[0].classList.add('first');
    if (!diceTable) practiceDice?.sound.dice(.48);
    speak('first');
    controls();
  }

  function controls() {
    actions.replaceChildren();
    const sound = clip();
    if (current) button('이전', () => guessing ? selectNumber(false) : play(current - 1));
    if (sound === TILES) {
      button('순서 정하기', () => play(current + 1), 'primary');
    } else if (sound === ORDER) {
      const roll = button(cue === 2 ? '다음' : cue ? '굴리는 중…' : '주사위 굴리기',
        () => cue === 2 ? play(current + 1) : rollExample(), 'primary');
      roll.disabled = cue === 1;
    } else if (cue === MISSED) {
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
    if (!inStart() && sound !== 1 && current < mainSteps) button('처음부터', () => play());
    else button('다시 듣기', () => {
      elapsed = 0;
      speak(soundPlaying);
    }).disabled = sound === ORDER && cue === 1;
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
      if (!answered) narrateScene(clip());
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
    if (current < 0 || inStart() || cue || guessing || document.hidden) return;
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
    if (!inStart() && !event.target.closest('#dash-hello') && !guessing) help();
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
        if (cue >= 5) highlight(null);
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

  // 상대가 오답을 공개한 직후에 그 추리를 실제 기록 예시로 보여 준다.
  // 자동으로 넘기되 원하는 탭을 직접 고르거나 곧바로 다음 턴을 진행할 수 있다.
  function teach(index) {
    if (clip() !== 15 || cue < 4) return;
    const [key, label, text, example, starts] = lessons[index];
    clearReminder();
    cue = index + 5;
    tools.hidden = false;
    for (const [i,tab] of Array.from(tools.firstElementChild.children).entries()) {
      tab.setAttribute('aria-pressed',String(i === index));
    }
    tools.lastElementChild.textContent = example;
    title.textContent = (key === 'notes' ? '도트' : '대시') + '  ·  ' + label;
    speak(key === 'notes' ? 'dot/notes' : 'teach-' + key);
    if (dash && !player.muted) {
      dash.showCaption(line,text,starts);
      if (line.firstElementChild) line.firstElementChild.style.opacity = '1';
    } else line.textContent = text;
    actions.replaceChildren();
    button('다시 듣기', () => teach(index));
    button('계속하기', () => play(current + 1), 'primary');
    deal();
    point();
  }

  function point() {
    if (!tools.hidden) {
      if (table) {
        const box = board.getBoundingClientRect();
        const tab = tools.firstElementChild.children[cue-5].getBoundingClientRect();
        dash?.aim({x:tab.left + tab.width/2 - box.left, y:tab.bottom - box.top});
      }
      return;
    }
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
    if (showingGreeting && (player.muted || player.error || player.ended ||
        player.currentTime * 1000 >= openingStarts.scene18[0] - 50)) {
      showingGreeting = false;
      dash.showCaption(line, speech.scene18, openingStarts.scene18);
    }
    // 자동 장면에서는 음성이 끝나길 기다리되 로딩 실패로 멈추지 않게 한다.
    const timeout = openingStarts[soundPlaying] ? 30000 : 15000;
    const speakingNow = !player.muted && !player.paused && !player.ended && !player.error && elapsed < timeout;
    if (!cue) {
      const wait = inStart() ? 12000 : 8000;
      // 첫 안내가 길거나 버퍼링되어도 마지막 문장과 힌트 사이에 여유를 준다.
      if (elapsed >= Math.max(wait, openingEndedAt + 3200) && !reminder && !speakingNow) help();
    } else if (clip() === ORDER) {
      if (cue === 1 && elapsed >= (practiceDice?.duration ?? 1450) + 50) revealOrder();
      else if (cue === 2 && !speakingNow && elapsed >= Math.max(3900, openingEndedAt + 400)) return play(current + 1);
    } else if (clip() === 15) {
      const wait = cue >= 5 ? lessons[cue-5][5] : [0,3260,3660,4070,3000][cue];
      if (elapsed > 750 && (player.paused || player.currentTime < .04)) dash?.finishCaption();
      if (!speakingNow && elapsed >= wait) {
        if (cue === 4 + lessons.length) return play(current + 1);
        if (cue >= 4) teach(cue - 4);
        else {
          elapsed = 0;
          cue++;
          say({2:'position',3:'ask',4:'wrong'}[cue]);
          deal();
        }
      }
    } else if (cue !== MISSED && clip() !== 6 && clip() !== 16 && !speakingNow &&
        elapsed >= ({1:2100, 2:3100, 3:4500, 13:2980}[clip()] || 1300)) {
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
      } else showTip(requestedTip ?? tourIndex, requestedTip == null ? response : null);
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
    leaveStart();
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
    if (!tools.hidden) dash?.finishCaption();
    tools.hidden = true;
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
    if (inStart()) {
      dash?.show(mascot, sound === TILES ? 1 : 4);
      showStart(sound);
    } else {
      dash?.show(mascot, sound, table, hello);
      deal();
      point();
    }
    narrateScene(sound);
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
      <li><b>타일</b> 검은색과 흰색, 두 색 모두 0부터 11까지 한 장씩 있어요. 조커(−)도 색마다 한 장씩, 모두 26장이에요.</li>
      <li><b>순서</b> 주사위 눈이 작은 사람부터 시작해요. 동점인 사람만 다시 굴려요.</li>
      <li><b>시작</b> 첫 장은 자동으로 놓이고 나머지는 + 자리를 골라요.</li>
      <li><b>배치</b> 작은 수부터 놓아요. 같은 수는 검은색 먼저, 조커(−)는 어디든 놓아요.</li>
      <li><b>내 차례</b> 한 장 뽑아 +에 놓고 상대의 숨은 패를 한 번 이상 맞혀 봐요.</li>
      <li><b>정답</b> 맞힌 상대 타일을 눕혀요. 새로 뽑지 않고 더 추리하거나 내 패를 숨긴 채 턴을 넘겨요.</li>
      <li><b>오답</b> 뽑은 타일을 공개하고 차례가 끝나요. 더미가 비면 내 숨은 패 중 맨 오른쪽을 공개해요.</li>
      <li><b>기록과 메모</b> 초보자 모드에선 지난 추리를 다시 볼 수 있어요. 두 모드 모두 내 메모는 이번 판에서 나만 볼 수 있어요.</li>
      <li><b>채팅</b> 친구와 하는 게임에서는 화면 위쪽의 채팅을 눌러요. 팀전은 전체와 팀 채팅을 고를 수 있어요. AI 대전에는 채팅이 없어요.</li>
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
    if (tourIndex < 0 && stage.hidden && !match?.active) player.pause();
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
    if (tourIndex < 0 && !dialog.open && stage.hidden) {
      player.pause();
      dash?.pause(true);
    }
  }
  const match = dash && id('match-reaction') && window.createMatchDash?.({
    dash, player,
    blocked: () => coaching || dialog.open || !stage.hidden || !!document.querySelector('dialog[open]') ||
      !id('guess-modal').classList.contains('hidden')
  });
  window.gameGuide = {welcome, close, coach, endRound, quiet, dice, stopDice, match,
    setPracticeDice(config) { practiceDice = config; }
  };
})();
