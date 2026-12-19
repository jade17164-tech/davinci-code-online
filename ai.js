// 혼자 하는 대국의 상태는 현재 탭에만 있다. 같은 3D 원탁과 배분·배치 규칙을 쓴다.
export const levels = { easy:'초급', normal:'중급', hard:'고급' };
const pick = (items, random) => items[Math.floor(random() * items.length)];
const rank = t => t.num * 2 + Number(t.color === 'white');
const numbers = Array.from({length:13}, (_,i) => i-1);

export function newDuel(level, dealGame, slots) {
  if (!Object.hasOwn(levels,level)) throw new Error('알 수 없는 난이도');
  const setup = { gameMode:'classic', tileSetting:'auto', level,
    players:{ human:{name:'나'}, bot:{name:levels[level]+' AI'} } };
  const room = {...setup, ...dealGame(setup), lastLog:'시작 타일을 순서대로 놓아 주세요.'};
  const bot = room.players.bot;
  while (bot.unplacedPool.length) {
    const tile = bot.unplacedPool.shift();
    bot.hand.splice(pick(slots(bot.hand,tile),Math.random),0,tile);
  }
  return room;
}

// 타일 ID에도 실제 숫자가 들어 있다. 추리 함수에는 뒷면 색과 공개된 단서만 전달한다.
export function botView(room) {
  const {bot,human} = room.players;
  return {
    level:room.level, mine:bot.hand, pending:bot.unplacedPool[0], turn:bot.turn,
    black:room.blackDeck.length, white:room.whiteDeck.length,
    opponent:human.hand.map(t => t.revealed ? {color:t.color,num:t.num} :
      {color:t.color,misses:t.misses || []})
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
  const {level,mine,pending,turn,black,white,opponent}=view;
  if (pending) return {type:'place',idx:pick(slots(mine,pending),random)};
  if (!turn && black+white) {
    const color=!white || (black && random()<0.5) ? 'black':'white';
    return {type:'draw',color};
  }
  const guess=chooseGuess(level,mine,opponent,random);
  if (turn?.hit && (level==='easy' || guess.chance < (level==='normal'?0.8:0.52))) return {type:'pass'};
  return {type:'guess',idx:guess.idx,num:guess.num};
}

// 본인과 봇이 같은 검사와 결과 처리를 거친다. 선택을 마친 뒤에만 실제 패와 비교한다.
export function playMove(room,who,action,slots) {
  if (room.isGameOver || who!==(room.turnIndex===0?'human':'bot')) return false;
  const other = who==='human'?'bot':'human';
  const me=room.players[who], opponent=room.players[other];
  const {type,idx,color,num}=action;
  const pending=me.unplacedPool[0];
  if (pending) {
    if (type!=='place' || !slots(me.hand,pending).includes(idx)) return false;
    me.hand.splice(idx,0,me.unplacedPool.shift());
    if (me.turn?.drawnId === pending.id) room.lastLog=me.name+' · 뽑은 타일 배치';
    else if (!me.unplacedPool.length) room.lastLog='시작 패 배치 완료';
    return true;
  }
  const next=()=>{ me.turn=null; room.turnIndex=1-room.turnIndex; };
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
  const target=opponent.hand[idx];
  if (type!=='guess' || !Number.isInteger(idx) || !target || target.revealed || !numbers.includes(num)) return false;
  const right=target.num===num;
  room.lastGuess={by:who,target:other,idx,num,color:target.color,right,at:Date.now()};
  room.lastLog=me.name+' · '+(idx+1)+'번째 타일 → '+(num===-1?'조커':num)+' · '+(right?'정답':'실패');
  if (right) {
    me.correctGuessCount = (me.correctGuessCount || 0) + 1;
    me.correctStreak = (me.correctStreak || 0) + 1;
    me.bestCorrectStreak = Math.max(me.bestCorrectStreak || 0, me.correctStreak);
    target.revealed=true;
    me.turn={...me.turn,hit:true};
  } else {
    me.wrongGuessCount = (me.wrongGuessCount || 0) + 1;
    me.correctStreak = 0;
    if (who==='bot') (target.misses??=[]).push(num);
    const penalty=me.hand.find(t=>t.id===me.turn?.drawnId) || [...me.hand].reverse().find(t=>!t.revealed);
    penalty.revealed=true;
    next();
  }
  if ((right?opponent:me).hand.every(t=>t.revealed)) {
    room.isGameOver=true;
    room.winningIds=[right?who:other];
    for (const t of [...me.hand,...opponent.hand]) t.revealed=true;
  }
  return true;
}
