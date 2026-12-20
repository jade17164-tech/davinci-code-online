// 대국 상태를 바꾸지 않고, 이미 공개된 사건만 읽는다.
function createMatchCommentary() {
  let round, seen, lastLine, count, tight, glasses, mode = 'talk';
  const reset = id => {
    round = id;
    seen = new Set();
    lastLine = -Infinity;
    count = 0;
    tight = glasses = false;
  };
  reset(null);

  function observe(room, me, {now = Date.now(), spectator = false, blocked = false} = {}) {
    const guess = room?.lastGuess;
    const id = room?.roundId || 'local';
    const first = id !== round;
    if (first) reset(id);
    if (!guess?.at) return null;
    const key = [guess.by, guess.target, guess.at].join('/');
    if (seen.has(key)) return null;
    seen.add(key);
    const players = room.players || {};
    if (first || spectator || blocked || mode === 'off' || !players[me] || players[me].left ||
        room.gameState !== 'playing' || room.isGameOver || room.winningIds?.length ||
        !players[guess.by] || !players[guess.target]) return null;
    const alive = Object.entries(players).flatMap(([pid,p]) => {
      const left = (p.hand || []).filter(tile => !tile.revealed).length;
      return p.left || !left ? [] : [{pid, team:p.team, left}];
    });
    if (alive.length < 2 || !alive.some(p => p.pid === me) ||
        (room.gameMode === 'team' && new Set(alive.map(p => p.team)).size === 1)) return null;

    const mine = guess.by === me;
    const nailBiter = alive.length === 2 && alive.every(p => p.left === 1);
    const pose = mine ? (guess.right ? 'win' : 'lose') : 'watch';
    const silent = mine ? {pose, lines:[]} : null;
    if (mode !== 'talk' || count >= 4) return silent;
    const streak = players[me].correctStreak || 0;
    const joke = mine && guess.right && streak >= 3 && !glasses;
    const close = nailBiter && !tight;
    if (!mine && !close) return null;
    if (now - lastLine < (joke || close ? 6500 : 20000)) return silent;
    let lines;
    if (count === 3) {
      lines = ['quiet'];
    } else if (close) {
      tight = true;
      lines = ['tight'];
    } else if (joke) {
      glasses = true;
      lines = ['glasses','dot'];
    } else if (!guess.right) {
      lines = [(players[me].wrongGuessCount || 1) % 2 ? 'miss' : 'oops'];
    } else {
      lines = [streak >= 2 ? 'read' : count ? 'wow' : 'hit'];
    }
    count++;
    lastLine = now;
    return {pose, lines};
  }
  return {
    observe,
    reset,
    setMode(next) {
      if (!['talk','motion','off'].includes(next)) return;
      mode = next;
    }
  };
}
if (typeof module !== 'undefined') module.exports = {createMatchCommentary};

function createMatchDash({dash, player, blocked}) {
  const speech = {
    hit: ['와! 이걸 맞히네요!', [0, 480, 686]],
    read: ['방금 그 추리, 감다살!', [0, 300, 395, 801]],
    wow: ['오늘 추리 폼 미쳤다!', [0, 302, 536, 775]],
    miss: ['아깝다… 저도 그거 찍었어요.', [0, 680, 873, 1100]],
    oops: ['아… 제 촉도 빗나갔네요.', [0, 307, 518, 698]],
    tight: ['둘 다 한 장… 나 왜 숨 참고 있지?', [0, 175, 307, 473, 1170, 1300, 1450, 1640, 1910]],
    glasses: ['와, AI 안경 낀 거 아니죠?', [0, 720, 1160, 1460, 1580, 1700]],
    dot: ['어? 안경은 대시가 꼈는데?', [0, 540, 930, 1340]],
    punch: ['어? 낀 건 저네요.', [0, 570, 715, 850]],
    quiet: ['저 너무 시끄럽죠? 하하, 조용히 할게요.', [0, 160, 425, 1270, 2040, 2390]],
  };

  const director = createMatchCommentary();
  const box = document.getElementById('match-reaction');
  const actor = document.getElementById('match-actor');
  const caption = document.getElementById('match-words');
  const toggle = document.getElementById('match-toggle');
  const volume = document.getElementById('sfx-toggle');
  const names = {talk:'해설', motion:'동작만', off:'꺼짐'};
  const pref = 'davinci_match_dash_v1';
  let mode, timer, watchdog, generation = 0;

  function select(value) {
    stop();
    mode = Object.hasOwn(names,value) ? value : 'talk';
    director.setMode(mode);
    toggle.querySelector('span').textContent = names[mode];
    toggle.setAttribute('aria-label','대시 반응 변경, 현재 ' + names[mode]);
  }
  let saved;
  try { saved = localStorage.getItem(pref); } catch {}
  select(saved);
  toggle.onclick = () => {
    select({talk:'motion',motion:'off',off:'talk'}[mode]);
    try { localStorage.setItem(pref,mode); } catch {}
  };

  function stop() {
    if (box.hidden) return;
    generation++;
    clearTimeout(timer);
    clearTimeout(watchdog);
    box.hidden = true;
    dash.finishCaption();
    dash.stopReaction();
    player.pause();
    delete player.dataset.line;
    delete player.dataset.silentAt;
    caption.textContent = '';
  }

  // 결과와 대시가 겹치지 않게 이름표 바깥의 여백부터 채운다.
  function position() {
    const wrap = document.getElementById('board3d-wrap');
    const result = wrap.querySelector('.fx-result');
    if (result) {
      result.style.top = '';
      result.classList.remove('compact-result');
    }
    box.dataset.dock = 'side';
    if (!matchMedia('(max-width:760px) and (orientation:portrait)').matches) return;
    const area = wrap.getBoundingClientRect();
    const labels = [...wrap.querySelectorAll('.b3d-pl')].filter(el => el.offsetHeight).map(el => el.getBoundingClientRect());
    const top = labels.length ? Math.min(...labels.map(r => r.top)) - area.top : 0;
    const bottom = labels.length ? area.bottom - Math.max(...labels.map(r => r.bottom)) : 0;
    if (result && top < result.offsetHeight + 14) result.classList.add('compact-result');
    const reserved = result && top >= result.offsetHeight + 10 ? result.offsetHeight + 10 : 0;
    let lower = 0;
    if (reserved) result.style.top = (top - reserved/2) + 'px';
    else if (result && bottom >= result.offsetHeight + 8) {
      // 아바타로 위쪽이 좁아진 경우 내 이름표 아래 빈 공간을 우선 사용한다.
      lower = result.offsetHeight + 8;
      result.style.top = (area.height-lower/2)+'px';
    }
    if (box.hidden) return;
    const above = top - reserved;
    const below = bottom - lower - 20;
    const space = above >= 62 ? above : below;
    if (space >= 62) {
      const size = Math.min(96, Math.floor(space-4));
      const y = above >= 62 ? area.top + Math.min(15, (above-size)/2) : area.bottom - size - 4;
      box.dataset.dock = 'top';
      box.style.setProperty('--actor',size+'px');
      box.style.setProperty('--y',Math.round(y)+'px');
    } else {
      box.dataset.dock = 'slim';
    }
  }

  // 같은 오디오와 모델을 주사위·튜토리얼·결과 화면에 즉시 돌려줄 수 있게 한다.
  function say(motion, lines, audible) {
    const [line, follow] = lines;
    const turn = ++generation;
    box.hidden = false;
    box.dataset.cue = line || motion;
    box.setAttribute('aria-label', line === 'dot' ? '도트 해설' : '대시 해설');
    player.dataset.line = line || '';
    position();
    dash.react(actor, motion, line);
    if (!line) {
      timer = setTimeout(stop, 1660);
      return;
    }
    const [text, starts] = speech[line];
    const hold = {quiet:3650, glasses:2670, tight:3020, dot:2050, punch:1890}[line] || 2310;
    const enabled = audible && !player.muted;
    const start = performance.now();
    function silent() {
      if (generation !== turn) return;
      player.pause();
      player.dataset.silentAt = String(start);
      dash.finishCaption();
      caption.textContent = text;
    }
    if (enabled) {
      delete player.dataset.silentAt;
      player.src = 'audio/dash/match/' + line + '.mp3' + (line === 'dot' ? '?v=3' : '');
      dash.showCaption(caption, text, starts);
      if (caption.firstElementChild) caption.firstElementChild.style.opacity = "1";
      player.play().catch(silent);
      // 일부 모바일 브라우저에서는 play()가 성공도 실패도 알리지 않고 대기한다.
      watchdog = setTimeout(() => {
        if (turn === generation && (player.currentTime < .04 || player.paused || player.error)) silent();
      }, 620);
    } else silent();
    // 느린 네트워크에서도 뒷말이 앞말을 자르거나, 지나간 장면의 음성이 뒤늦게 나오지 않는다.
    function advance() {
      if (turn !== generation) return;
      clearTimeout(watchdog);
      if (enabled && !player.ended && !player.paused && !player.error && performance.now()-start < hold+1800) {
        timer = setTimeout(advance, 80);
      } else if (follow && !blocked() && !document.hidden) {
        // 도트가 늦게 도착해도 게임을 기다리게 하거나 화자를 도중에 바꾸지 않는다.
        const reply = follow === 'dot' && !dash.dotReady ? 'punch' : follow;
        say('watch', [reply], audible);
      } else stop();
    }
    timer = setTimeout(advance,hold);
  }

  let lastGuessAt;
  function update(data, me, spectator, audible) {
    // 새 추리가 도착하면 상대 차례에도 이전 농담을 즉시 끝낸다.
    if (lastGuessAt !== data.lastGuess?.at && ['glasses','dot','punch'].includes(box.dataset.cue)) stop();
    lastGuessAt = data.lastGuess?.at;
    const silent = spectator || blocked() || document.hidden || !document.body.classList.contains('board3d');
    const next = director.observe(data, me, {spectator, blocked:silent, now:performance.now()});
    if (silent || data.players?.[me]?.hand?.every(t => t.revealed)) return stop();
    if (!next) return;
    stop();
    say(next.pose, next.lines, audible);
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
  window.addEventListener('pagehide', stop);
  window.addEventListener('resize', () => {
    if (!box.hidden || document.querySelector('.fx-result')) requestAnimationFrame(position);
  });
  volume.addEventListener('click',stop);
  return {stop, update, position, reset() { stop(); director.reset(null); }, get active() { return !box.hidden; }};
}
