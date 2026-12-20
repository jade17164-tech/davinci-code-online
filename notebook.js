// 원본 타일 ID에는 숫자가 들어 있어 화면이나 메모 저장소에 그대로 쓰지 않는다.
// 한 판 안에서 왼쪽에 새 타일이 들어와도 같은 타일의 메모를 찾기 위한 표시다.
export function noteRef(id) {
  let n = 0;
  for (const c of String(id)) n = (Math.imul(n, 31) + c.charCodeAt(0)) >>> 0;
  return n.toString(36);
}

const numbers = ['0','1','2','3','4','5','6','7','8','9','10','11','조커'];
const marks = ['maybe','no'];
const color = t => t.color==='black' ? '검은' : '흰';
const position = (t,i) => (i+1)+'번째 '+color(t)+' 타일';
const empty = () => ({maybe:[],no:[],text:''});

export function toggleMark(entry, mode, value) {
  const add = !entry[mode].includes(value);
  for (const k of marks) entry[k] = entry[k].filter(v=>v!==value);
  if (add) entry[mode].push(value);
}

export function createNotebook(root, face) {
  const find = id => root.querySelector('#note-'+id);
  const pad=find('pad'), reason=find('reason'), editor=find('editor'), list=find('seats');
  const panel=root.closest('#feed');
  const store='davinci_private_note_v1';
  let round='', hands=[], selected=null, mode='maybe', entries=new Map();
  const node=(tag,cls,text)=>{
    const el=document.createElement(tag);
    el.className=cls;
    if (text!=null) el.textContent=text;
    return el;
  };
  function save() {
    if (!round) return;
    try {
      if (pad.value || entries.size) sessionStorage.setItem(store,JSON.stringify({key:round,text:pad.value,tiles:[...entries]}));
      else sessionStorage.removeItem(store);
      find('status').textContent='';
    } catch { find('status').textContent='저장 공간이 부족해요. 새로고침하면 메모가 사라질 수 있어요.'; }
  }
  function reset(key='') {
    round=key;
    selected=null;
    entries.clear();
    hands=[];
    list.replaceChildren();
    find('target').textContent='';
    find('hand').replaceChildren();
    find('overview').hidden=false;
    editor.hidden=true;
    pad.value=reason.value=find('status').textContent='';
    try {
      const saved=JSON.parse(sessionStorage.getItem(store));
      if (!key || saved?.key!==key) { sessionStorage.removeItem(store); return; }
      if (typeof saved.text==='string') pad.value=saved.text;
      if (Array.isArray(saved.tiles)) for (const [id,e] of saved.tiles) {
        if (typeof e?.text==='string' && marks.every(k=>Array.isArray(e[k]) && e[k].every(n=>numbers.includes(n)))) entries.set(id,e);
      }
    } catch { /* 저장소가 차단된 경우에도 이번 창에서는 작성할 수 있다. */ }
  }
  function rack(player) {
    const row=node('div','note-rack');
    player.tiles.forEach((tile,i)=>{
      const ref=tile.ref, memo=entries.get(ref);
      const button=node('button','note-tile '+tile.color);
      button.type='button';
      button.setAttribute('aria-label',player.name+' · '+position(tile,i)+(tile.face!=null?' 공개됨':'')+(memo?' · 메모 있음':''));
      button.setAttribute('aria-pressed',String(selected===ref));
      button.classList.toggle('marked',!!memo);
      button.append(node('span','note-face',tile.face==null ? '?' : tile.face===-1 ? '−' : tile.face));
      button.disabled=tile.face!=null && !memo;
      button.onclick=()=>open(ref);
      row.append(button);
    });
    return row;
  }
  function overview() {
    list.replaceChildren();
    for (const player of hands) {
      if (!player.tiles.length) continue;
      const group=node('section','note-player'), row=node('div','note-row');
      const label=node('div','note-name');
      label.innerHTML=face(player.name);
      label.append(node('b','',player.name));
      row.append(label,rack(player));
      group.append(row);
      player.tiles.forEach((tile,i)=>{
        const memo=entries.get(tile.ref);
        if (!memo) return;
        const summary=node('button','note-summary');
        summary.type='button';
        summary.append(node('strong','',position(tile,i)));
        if (tile.face!=null) summary.append(node('span','shown','공개됨'));
        for (const mark of marks) {
          const values=numbers.filter(n=>memo[mark].includes(n));
          if (values.length) summary.append(node('span',mark,(mark==='maybe'?'후보 ':'제외 ')+values.join(' · ')));
        }
        if (memo.text) summary.append(node('span','clue',memo.text));
        summary.onclick=()=>open(tile.ref);
        group.append(summary);
      });
      list.append(group);
    }
    find('help').hidden=!list.childElementCount;
  }
  function updateMarks() {
    const entry=entries.get(selected) || empty();
    for (const b of editor.querySelectorAll('[data-mark]')) b.setAttribute('aria-pressed',String(mode===b.dataset.mark));
    for (const b of find('numbers').children) {
      const kind=marks.find(k=>entry[k].includes(b.value));
      b.className=kind || '';
      b.setAttribute('aria-pressed',String(kind===mode));
      b.setAttribute('aria-label',b.value+(kind==='maybe'?' 후보':kind==='no'?' 제외':''));
    }
  }
  function open(ref, refresh=false) {
    const player=hands.find(p=>p.tiles.some(t=>t.ref===ref));
    if (!player) return back();
    const i=player.tiles.findIndex(t=>t.ref===ref);
    const tile=player.tiles[i];
    selected=ref;
    editor.hidden=false;
    find('overview').hidden=true;
    find('target').textContent=player.name+' · '+position(tile,i)+(tile.face==null?'':' (공개됨)');
    find('hand').replaceChildren(rack(player));
    if (refresh) return; // 다른 사람의 턴에도 한글 입력과 선택 영역을 유지한다.
    mode='maybe';
    reason.value=entries.get(ref)?.text || '';
    updateMarks();
    panel.scrollTop=0;
    find('target').focus({preventScroll:true});
    const active=find('hand').querySelector('[aria-pressed=true]');
    active.parentElement.scrollLeft=active.offsetLeft-active.parentElement.clientWidth/2+active.offsetWidth/2;
  }
  function back() {
    if (selected==null) return false;
    const old=selected;
    selected=null;
    editor.hidden=true;
    find('overview').hidden=false;
    overview();
    const player=hands.find(p=>p.tiles.some(t=>t.ref===old));
    if (player) {
      const row=Array.from(list.children)[hands.filter(p=>p.tiles.length).indexOf(player)];
      const button=row.querySelectorAll('.note-tile')[player.tiles.findIndex(t=>t.ref===old)];
      button.focus({preventScroll:true});
      button.scrollIntoView({block:'nearest',inline:'nearest'});
    }
    return true;
  }
  function edit(value) {
    if (selected==null) return;
    const memo=entries.get(selected) || empty();
    if (value!=null) toggleMark(memo,mode,value);
    memo.text=reason.value;
    if (memo.text || memo.maybe.length || memo.no.length) entries.set(selected,memo);
    else entries.delete(selected);
    find('hand').querySelector('[aria-pressed=true]').classList.toggle('marked',entries.has(selected));
    if (value!=null) updateMarks();
    save();
  }
  find('back').onclick=find('done').onclick=back;
  // 모바일에서 키보드가 보이는 동안 입력칸이 접힌 탭 아래로 밀리지 않게 한다.
  function fitInput() {
    const view=window.visualViewport, active=document.activeElement;
    if (!view || root.hidden || (active!==pad && active!==reason)) return;
    panel.style.setProperty('--note-view',view.height+'px');
    panel.style.setProperty('--note-offset',view.offsetTop+'px');
    panel.classList.toggle('note-short',view.height<215);
    const box=active.getBoundingClientRect(), bottom=panel.getBoundingClientRect().bottom-8;
    if (box.bottom>bottom) panel.scrollTop+=box.bottom-bottom;
  }
  window.visualViewport?.addEventListener('resize',fitInput);
  window.visualViewport?.addEventListener('scroll',fitInput);
  root.addEventListener('focusin',fitInput);
  root.addEventListener('focusout',()=>{
    panel.classList.remove('note-short');
    panel.style.removeProperty('--note-view');
    panel.style.removeProperty('--note-offset');
  });
  pad.addEventListener('input',save);
  reason.addEventListener('input',()=>edit());
  for (const b of editor.querySelectorAll('[data-mark]')) b.onclick=()=>{mode=b.dataset.mark;updateMarks();};
  for (const n of numbers) {
    const b=node('button','',n);
    b.type='button'; b.value=n; b.onclick=()=>edit(n);
    find('numbers').append(b);
  }
  function update(key,next) {
    const fresh=key!==round;
    if (fresh) reset(key);
    if (!fresh && JSON.stringify(hands)===JSON.stringify(next)) return false;
    hands=next;
    if (selected==null) overview();
    else open(selected,true);
    return fresh;
  }
  return {update,reset,back};
}
