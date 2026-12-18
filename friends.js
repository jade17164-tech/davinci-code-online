// 공개 프로필에는 친구 관계를 기록하지 않는다. 기기에서 회원 계정별로 분리한다.
export function createFriends({ roomFace, showCustomConfirm }) {
  const byId = id => document.getElementById(id);
  const open = byId('open-friends');
  const dialog = byId('friends-modal');
  const list = byId('friend-list');
  const toggle = byId('profile-friend');
  let owner = null, profile = null;
  let friends = new Map(), hosts = [];
  const key = () => 'davinci_friends_' + owner;

  function read() {
    if (!owner) return new Map();
    const entries = JSON.parse(localStorage.getItem(key()) || '[]');
    return new Map(entries.filter(pair => Array.isArray(pair) && typeof pair[0] === 'string'
      && pair[0] !== owner && typeof pair[1] === 'string'));
  }

  function renderProfile() {
    toggle.hidden = !owner || !profile || profile.id === owner;
    if (toggle.hidden) return;
    const added = friends.has(profile.id);
    toggle.textContent = added ? '✓ 내 친구' : '＋ 친구 추가';
    toggle.classList.toggle('added', added);
    toggle.setAttribute('aria-label', added ? '내 친구에서 삭제' : '친구 추가');
    byId('profile-friend-status').textContent = added ? '이 브라우저에 저장했어요. 다시 누르면 삭제할 수 있어요.' : '';
  }

  function change(id, name, add) {
    if (!owner || owner === id) return;
    const status = byId(dialog.open ? 'friend-status' : 'profile-friend-status');
    try {
      const next = read();
      if (add) next.set(id,name);
      else next.delete(id);
      localStorage.setItem(key(),JSON.stringify([...next]));
      friends = next;
    } catch {
      status.textContent = '친구 목록을 저장할 수 없어요. 브라우저의 저장 설정을 확인해 주세요.';
      return;
    }
    status.textContent = '';
    render();
    if (dialog.open) byId('close-friends').focus();
  }

  function askRemove(id, name) {
    const viewer = owner;
    showCustomConfirm('친구 삭제', name + ' 님을 내 친구 목록에서 삭제할까요?', true,
      () => { if (viewer === owner) change(id, name, false); });
  }

  function renderList() {
    if (!dialog.open) return;
    if (!friends.size) {
      list.innerHTML = '<div class="friends-empty"><img src="icons/joker-guide.png" alt=""><b>아직 추가한 친구가 없어요</b><span>대기실에서 친구의 캐릭터를 누르고<br>프로필에서 ‘친구 추가’를 눌러 보세요.</span></div>';
      return;
    }
    list.replaceChildren();
    for (const [id, name] of friends) {
      const row = document.createElement('div');
      row.className = 'friend-row';
      row.innerHTML = roomFace(name) + '<div><b></b></div><button type="button" class="remove-friend">삭제</button>';
      row.querySelector('b').textContent = name;
      const remove = row.querySelector('button');
      remove.setAttribute('aria-label', name + ' 친구 삭제');
      remove.onclick = () => askRemove(id, name);
      hosts.forEach((host,index) => {
        if (host.id !== id) return;
        const room = document.createElement('button');
        room.type = 'button';
        room.className = 'friend-room';
        room.textContent = '방 코드 입력 · ' + host.code + ' ›';
        room.onclick = () => {
          dialog.close();
          hosts[index].row.click();
        };
        row.querySelector('div').append(room);
      });
      list.append(row);
    }
  }

  function markRooms() {
    for (const host of hosts) host.row.classList.toggle('friend-host',friends.has(host.id));
  }

  function render() {
    byId('friend-count').textContent = friends.size;
    renderProfile();
    markRooms();
    renderList();
  }

  function reload() {
    try {
      friends = read();
      byId('friend-status').textContent = '';
    } catch {
      friends = new Map();
      byId('friend-status').textContent = '저장된 친구 목록을 읽을 수 없어요.';
    }
    render();
  }

  window.addEventListener('storage', e => {
    if (owner && (e.key === null || e.key === key())) reload();
  });
  toggle.onclick = () => {
    if (toggle.hidden) return;
    const {id,name} = profile;
    if (friends.has(id)) askRemove(id, name);
    else change(id, name, true);
  };
  open.onclick = () => {
    if (!owner) return;
    dialog.showModal();
    reload();
  };
  byId('close-friends').onclick = () => dialog.close();

  return {
    setAccount(id) {
      dialog.close();
      byId('profile-modal').close();
      owner = id;
      profile = null;
      hosts = [];
      list.replaceChildren();
      open.hidden = !id;
      reload();
    },
    setProfile(id, name) {
      profile = {id, name};
      byId('profile-friend-status').textContent = '';
      renderProfile();
    },
    setRooms(rooms) {
      // 같은 방에서 채팅이 도착해도 친구 목록의 스크롤과 키보드 초점을 유지한다.
      const changed = rooms.length !== hosts.length
        || rooms.some((room,i) => room.id !== hosts[i].id || room.code !== hosts[i].code);
      hosts = rooms;
      markRooms();
      if (changed) renderList();
    }
  };
}
