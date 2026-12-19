// 혼자 하는 대국의 상태는 현재 탭에만 있다. 같은 3D 원탁과 배분·배치 규칙을 쓴다.
export const levels = { easy:'초급', normal:'중급', hard:'고급' };
const pick = (items, random) => items[Math.floor(random() * items.length)];
const rank = t => t.num * 2 + Number(t.color === 'white');
const numbers = Array.from({length:13}, (_,i) => i-1);

export function newDuel(level, dealGame, slots, count=2, logMode='beginner') {
  if (!Object.hasOwn(levels,level)) throw new Error('알 수 없는 난이도');
  if (![2,3,4].includes(count)) throw new Error('AI 대전은 나를 포함해 2~4명이에요.');
  const players = {human:{name:'나'}};
  const names = ['루나','모카','토리'];
  for (let i=1; i<count; i++) {
    players[i===1?'bot':'bot'+i] = {name:count===2 ? levels[level]+' AI' : names[i-1]};
  }
  const setup = {gameMode:'classic', tileSetting:'auto', level, players, logMode};
  const room = {...setup, ...dealGame(setup), lastLog:'시작 타일을 순서대로 놓아 주세요.'};
  for (const [id,bot] of Object.entries(room.players)) {
    if (id==='human') continue;
    while (bot.unplacedPool.length) {
      const tile = bot.unplacedPool.shift();
      bot.hand.splice(pick(slots(bot.hand,tile),Math.random),0,tile);
    }
  }
  return room;
}

// 타일 ID에도 실제 숫자가 들어 있다. 추리 함수에는 뒷면 색과 공개된 단서만 전달한다.
export function botView(room, who='bot') {
  const bot = room.players[who];
  const opponents = Object.entries(room.players).filter(([id])=>id!==who).map(([id,p])=>({
    id, hand:p.hand.map(t=>t.revealed ? {color:t.color,num:t.num} :
      {color:t.color,misses:t.misses || []})
  }));
  return {
    level:room.level, mine:bot.hand, pending:bot.unplacedPool[0], turn:bot.turn,
    black:room.blackDeck.length, white:room.whiteDeck.length,
    ...(opponents.length===1 ? {opponent:opponents[0].hand} : {opponents})
  };
}

// 고급은 왼쪽부터 가능한 줄을 센다. 앞 숫자와 이미 쓴 조커 두 장의 상태만 기억하면
// 같은 뒷부분을 여러 번 계산할 필요가 없다. 숫자 패의 순위는 같은 값의 검은색이 먼저다.
function countHands(rows) {
  const memo = new Map();
  function visit(i,prev,jokers) {
    if (i===rows.length) return 1;
    const key = (i*25+prev+1)*4+jokers;
    if (memo.has(key)) return memo.get(key).count;
    const node = {count:0,edges:[],prefix:0};
    memo.set(key,node);
    for (const t of rows[i]) {
      const bit = t.num===-1 ? (t.color==='black'?1:2) : 0;
      if (bit ? jokers&bit : rank(t)<=prev) continue;
      const next = bit ? prev : rank(t);
      const count = visit(i+1,next,jokers|bit);
      if (count) {
        node.count += count;
        node.edges.push({t,count,child:memo.get(((i+1)*25+next+1)*4+(jokers|bit))});
      }
    }
    return node.count;
  }
  const total = visit(0,-1,0);
  memo.get(0).prefix=1;
  for (const [,node] of [...memo].sort((a,b)=>a[0]-b[0])) {
    for (const {t,count,child} of node.edges) {
      t.weight += node.prefix*count;
      if (child) child.prefix += node.prefix;
    }
  }
  return total;
}

export function chooseGuess(level,mine,opponent,random=Math.random) {
  const used = [...mine,...opponent.filter(t=>t.num!=null)];
  const rows = opponent.map((tile,i)=>{
    const {color} = tile;
    if (tile.num!=null) return [{...tile,weight:0}];
    const left = opponent.slice(0,i).reverse().find(t=>t.num>=0);
    const right = opponent.slice(i+1).find(t=>t.num>=0);
    return numbers.filter(num=>{
      if (used.some(t=>t.color===color && t.num===num) || tile.misses?.includes(num)) return false;
      const k=rank({color,num});
      return num===-1 || ((!left || rank(left)<k) && (!right || rank(right)>k));
    }).map(num=>({num,color,idx:i,weight:0}));
  });
  const options = rows.filter(row=>row[0]?.idx!=null);
  if (!options.length) return null;
  if (level==='hard') {
    const total=countHands(rows);
    if (total) {
      const choices=options.flat();
      const best=Math.max(...choices.map(t=>t.weight));
      const {num,idx}=pick(choices.filter(t=>t.weight===best),random);
      return {num,idx,chance:best/total};
    }
  }
  const min=Math.min(...options.map(row=>row.length));
  const row=pick(level==='easy'?options:options.filter(row=>row.length===min),random);
  const {num,idx}=pick(row,random);
  return {num,idx,chance:1/row.length};
}

export function botAction(view,slots,random=Math.random) {
  const {level,mine,pending,turn,black,white}=view;
  if (pending) return {type:'place',idx:pick(slots(mine,pending),random)};
  const others=view.opponents ?? [{hand:view.opponent}];
  const tiles=others.flatMap(p=>p.hand);
  if (!turn && black+white) {
    if (level==='hard' && black && white) {
      // 상대의 비공개 패가 많고 더미가 작은 색일수록 한 장을 뽑아 좁힐 수 있는 후보 비율이 크다.
      const hidden=color=>tiles.filter(t=>t.num==null && t.color===color).length;
      const diff=hidden('black')/black-hidden('white')/white;
      if (diff) return {type:'draw',color:diff>0?'black':'white'};
    }
    const color=!white || (black && random()<0.5) ? 'black':'white';
    return {type:'draw',color};
  }
  // 탈락한 자리에서 공개된 패도 다른 상대의 후보에서 제외한다.
  const known=[...mine,...tiles.filter(t=>t.num!=null)];
  const choices=[];
  for (const {id,hand} of others) {
    const candidate=chooseGuess(level,known,hand,random);
    if (candidate) choices.push({...candidate,target:id});
  }
  const best=Math.max(...choices.map(g=>g.chance));
  // 고급은 후보가 세 장으로 좁혀진 정도의 확률부터 연속 추리에 도전한다.
  const minimumChance=level==='hard' ? 1/3 : 0.8;
  if (turn?.hit && (level==='easy' || best<minimumChance)) return {type:'pass'};
  const guess=pick(level==='easy'?choices:choices.filter(g=>g.chance===best),random);
  const action={type:'guess',idx:guess.idx,num:guess.num};
  if (guess.target) action.target=guess.target;
  return action;
}

// 본인과 봇이 같은 검사와 결과 처리를 거친다. 선택을 마친 뒤에만 실제 패와 비교한다.
export function playMove(room,who,action,slots) {
  const seats=room.turnOrder || Object.keys(room.players);
  if (room.isGameOver || !who || !room.players[who] || (room.dice && !room.turnOrder)) return false;
  // 봇이 선이어도 사용자가 시작 패를 놓기 전에는 추리를 시작하지 않는다.
  const placing=room.turnOrder && seats.some(id=>room.players[id].unplacedPool.length && !room.players[id].turn);
  if (placing ? action.type!=='place' || !room.players[who].unplacedPool.length : who!==seats[room.turnIndex]) return false;
  const me=room.players[who];
  const alive=id=>room.players[id].hand.some(t=>!t.revealed);
  if (!alive(who)) return false;
  const {type,idx,color,num}=action;
  const pending=me.unplacedPool[0];
  if (pending) {
    if (type!=='place' || !slots(me.hand,pending).includes(idx)) return false;
    me.hand.splice(idx,0,me.unplacedPool.shift());
    if (me.turn?.drawnId === pending.id) room.lastLog=me.name+' · 뽑은 타일 배치';
    else if (!me.unplacedPool.length) room.lastLog='시작 패 배치 완료';
    return true;
  }
  const next=()=>{
    me.turn=null;
    for (let step=1;step<seats.length;step++) {
      const index=(room.turnIndex+step)%seats.length;
      if (alive(seats[index])) { room.turnIndex=index; return; }
    }
  };
  if (!me.turn && room.blackDeck.length+room.whiteDeck.length) {
    if (type!=='draw' || !['black','white'].includes(color)) return false;
    const deck=room[color+'Deck'];
    if (!deck.length) return false;
    const tile=deck.pop();
    me.unplacedPool.push(tile);
    me.turn={drawnId:tile.id};
    room.lastLog=me.name+' · '+(color==='black'?'검은':'흰')+' 타일 뽑기';
    return true;
  }
  if (type==='pass' && me.turn?.hit) {
    next();
    room.lastLog=me.name+' · 차례 넘기기';
    return true;
  }
  const other=action.target ?? (seats.length===2 ? seats.find(id=>id!==who) : null);
  if (other===who || !seats.includes(other)) return false;
  const opponent=room.players[other], target=opponent.hand[idx];
  if (type!=='guess' || !Number.isInteger(idx) || !target || target.revealed || !numbers.includes(num)) return false;
  const right=target.num===num;
  room.lastGuess={by:who,target:other,idx,num,color:target.color,right,at:Date.now()};
  room.lastLog=room.logMode==='memory' ? null : me.name+' → '+opponent.name+' '+(idx+1)+'번째 타일 · '+(num===-1?'조커':num)+' · '+(right?'정답':'실패');
  if (room.logMode==='beginner') (room.roundGuesses??=[]).push(room.lastLog);
  if (right) {
    me.correctGuessCount = (me.correctGuessCount || 0) + 1;
    me.correctStreak = (me.correctStreak || 0) + 1;
    me.bestCorrectStreak = Math.max(me.bestCorrectStreak || 0, me.correctStreak);
    target.revealed=true;
    me.turn={...me.turn,hit:true};
  } else {
    me.wrongGuessCount = (me.wrongGuessCount || 0) + 1;
    me.correctStreak = 0;
    if (!target.misses?.includes(num)) (target.misses??=[]).push(num);
    const penalty=me.hand.find(t=>t.id===me.turn?.drawnId) || [...me.hand].reverse().find(t=>!t.revealed);
    penalty.revealed=true;
    next();
  }
  const survivors=seats.filter(alive);
  if (survivors.length===1) {
    room.isGameOver=true;
    room.winningIds=survivors;
    for (const t of room.players[survivors[0]].hand) t.revealed=true;
  }
  return true;
}
