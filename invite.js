// 방 코드는 재사용되므로 초대에 방을 만들 때 정한 식별자도 포함한다.
// 초대는 입장 경로일 뿐이며 로그인, 좌석 수, 팀 배정 규칙은 그대로 적용한다.
export function newInviteId() {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return Array.from(bytes, n => n.toString(16).padStart(2, '0')).join('');
}

export function parseInvite(hash) {
  const match = /^#invite=((classic|expanded|team|solo)_(auto|3|4|5)_(\d{4}))\.([0-9a-f]{24})$/.exec(hash);
  if (!match) return null;
  const [,key,gameMode,tileSetting,code,token] = match;
  return { key, gameMode, tileSetting, code, token };
}

// 동시 입장으로 마지막 자리가 둘에게 배정되지 않도록 서버 재시도 때도 같은 검사를 한다.
export function seatInvitee(room, invite, pid, identity, spectate, capacity) {
  if (!room || room.inviteId !== invite.token || room.gameMode !== invite.gameMode ||
      room.tileSetting !== invite.tileSetting || !['waiting','playing'].includes(room.gameState)) {
    return { status:'expired' };
  }
  const players = Object.values(room.players || {});
  const spectators = Object.values(room.spectators || {});
  if (!players.some(p => !p.left) && !spectators.length) return { status:'expired' };
  if (identity.accountId && [...players,...spectators].some(p => !p.left && p.accountId === identity.accountId)) {
    return { status:'duplicate' };
  }
  if (spectate) {
    return { status:'joined', data:{ ...room, spectators:{ ...room.spectators, [pid]:identity } } };
  }
  if (room.gameState === 'playing') return { status:'playing' };
  if (players.length >= capacity(room)) return { status:'full' };
  const count = team => players.filter(p => p.team === team).length;
  const team = room.gameMode === 'team' && count('A') > count('B') ? 'B' : 'A';
  const player = { ...identity, team, isHost:false, hand:[] };
  return { status:'joined', data:{ ...room, players:{ ...room.players, [pid]:player } } };
}

export function createRoomInvite({prepare, accept}) {
  const byId = name => document.getElementById('invite-' + name);
  const modal = byId('modal'), login = byId('login'), link = byId('url');
  const primary = byId('primary'), secondary = byId('secondary'), close = byId('close');
  const description = byId('description');
  const storageKey = 'davinci_pending_invite';
  let busy = false;
  let operation = 0;
  const dismiss = () => {
    operation++;
    busy = false;
    primary.onclick = secondary.onclick = null;
    link.value = '';
    modal.close();
  };
  close.onclick = dismiss;
  modal.addEventListener('cancel', event => {
    event.preventDefault();
    if (!busy) dismiss();
  });

  function show(title, message, action = '확인', run = dismiss, other = '', onOther = dismiss) {
    busy = !action;
    byId('title').textContent = title;
    description.textContent = message;
    link.hidden = true;
    close.hidden = busy;
    primary.hidden = busy;
    primary.textContent = action;
    primary.onclick = run;
    secondary.hidden = !other;
    secondary.textContent = other;
    secondary.onclick = onOther;
    if (!modal.open) modal.showModal();
  }

  async function share() {
    if (modal.open) return;
    const current = ++operation;
    show('친구 초대', '초대 링크를 만들고 있어요.', '');
    try {
      const room = await prepare();
      if (current !== operation) return;
      if (!room) return show('초대할 수 없어요', '대기 중인 방에서 다시 시도해 주세요.');
      const url = new URL('./', document.baseURI);
      url.hash = 'invite=' + room.key + '.' + room.token;
      const copy = async () => {
        try {
          await navigator.clipboard.writeText(url.href);
          if (current !== operation) return;
          description.textContent = '초대 링크를 복사했어요. 친구에게 보내 주세요.';
        } catch {
          if (current !== operation) return;
          link.value = url.href;
          link.hidden = false;
          link.focus();
          link.select();
          description.textContent = '아래 링크를 길게 눌러 복사해 주세요.';
        }
      };
      const send = async () => {
        try {
          await navigator.share({title:'다빈치 코드', text:'다빈치 코드 ' + room.code + '번 방에서 같이 해요!', url:url.href});
          if (current === operation) dismiss();
        } catch (e) {
          if (current === operation && e.name !== 'AbortError') description.textContent = '공유할 수 없어요. 링크를 복사해 주세요.';
        }
      };
      const summary = room.mode + ' · ' + room.code + '번 방\n친구가 링크를 열고 로그인하면 바로 입장해요.';
      if (navigator.share) show('친구 초대', summary, '공유하기', send, '링크 복사', copy);
      else show('친구 초대', summary, '링크 복사', copy);
    } catch {
      if (current === operation) show('초대할 수 없어요', '연결을 확인한 뒤 다시 시도해 주세요.');
    }
  }

  // 브라우저 로그인으로 잠시 페이지를 떠나도 같은 탭의 초대를 한 번만 처리한다.
  let pending = '';
  function readLink() {
    if (busy) return false;
    pending = location.hash.startsWith('#invite=') ? location.hash : '';
    try {
      if (pending) sessionStorage.setItem(storageKey, pending);
      else pending = sessionStorage.getItem(storageKey) || '';
    } catch {}
    const target = parseInvite(pending);
    login.hidden = !target;
    if (target) login.textContent = '로그인하면 ' + target.code + '번 방에 입장해요.';
    return !!pending;
  }
  readLink();
  function discard() {
    pending = '';
    login.hidden = true;
    try { sessionStorage.removeItem(storageKey); } catch {}
    if (location.hash.startsWith('#invite=')) {
      try { history.replaceState(history.state, '', location.pathname + location.search); } catch {}
    }
  }

  async function enter(target, spectate = false) {
    const current = ++operation;
    show('초대받은 방', target.code + '번 방에 입장하고 있어요.', '');
    try {
      const status = await accept(target, spectate);
      if (current !== operation) return;
      if (status === 'joined') return dismiss();
      if (status === 'duplicate') return show('이미 참가한 방이에요', '먼저 입장한 화면에서 계속 플레이해 주세요.');
      if (status === 'playing' || status === 'full') {
        return show(status === 'full' ? '방이 가득 찼어요' : '이미 게임이 시작됐어요',
          '관전자로 입장할까요?', '관전하기', () => enter(target,true), '취소');
      }
      show('초대가 만료됐어요', '친구에게 새 초대 링크를 요청해 주세요.');
    } catch {
      if (current === operation) show('방에 들어가지 못했어요', '연결을 확인하고 다시 시도해 주세요.', '다시 시도', () => enter(target,spectate), '취소');
    }
  }
  function openPending() {
    if (!pending) return false;
    const target = parseInvite(pending);
    discard();
    if (target) enter(target);
    else show('초대 링크를 확인해 주세요', '친구에게 받은 링크를 다시 열어 주세요.');
    return true;
  }
  return { share, readLink, openPending, discard, close:dismiss };
}
