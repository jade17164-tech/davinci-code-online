// node scripts/room-rules.mjs 로 배포용 database.rules.json을 갱신한다.
// 콘솔의 관리자 권한은 Firebase IAM이 담당한다. 게임에서 설정하는 admin/isHost는 신뢰하지 않는다.
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {writeFileSync} from 'node:fs';
const room = "root.child('rooms').child($room)";
const me = "('p_' + auth.uid)";
const self = '$id === '+me;
const old = path=>room+".child('"+path+"')";
const player = old('players')+'.child('+me+')';
const viewer = old('spectators')+'.child('+me+')';
const waiting = old('gameState')+".val() === 'waiting'";
const playing = old('gameState')+".val() === 'playing'";
const active = "("+player+".exists() && "+player+".child('left').val() !== true)";
const member = '('+active+' || '+viewer+'.exists())';
const during = [active,playing,old('isGameOver')+'.val() !== true'].join(' && ');
const turn = during+' && '+old('turnOrder')+".child("+old('turnIndex')+".val() + '').val() === "+me;
const host = old('hostId')+'.val()';
const hostPlayer = old('players')+'.child('+host+')';
const connection = old('connections')+'.child('+host+')';
const lastSeen = connection+'.child('+connection+".child('current').val())";
const expired = "("+connection+".child('current').isString() && "+lastSeen+".isNumber() && "+lastSeen+".val() <= now - 180000)";
const write = expr=>({'.write':'auth != null && '+expr});
const allowed = ["!"+old('kickedList')+".child("+me+").exists()",room+".exists()"].join(' && ');
const shape = "newData.child('instance').val() === "+old('inviteId')+".val() && newData.child('name').isString() && newData.child('name').val().length <= 32 && (newData.child('accountId').val() === auth.uid || (auth.token.firebase.sign_in_provider === 'anonymous' && !newData.hasChild('accountId')))";
const newRoom = 'newData.parent().parent()';
const joining = '!data.exists() && newData.exists() && '+allowed+' && '+shape;
const slot = "newData.child('slot').val()";
const myTurn = write(self+' && '+turn);
const move = write(turn);
const lastRound = playing+' && '+old('isGameOver')+'.val() === true && newData.val() === '+old('roundId')+'.val()';
const allowedField = {'.validate':true};
const playerFields = Object.fromEntries('name accountId team isHost slot instance hand unplacedPool turn drewBlackJoker drewWhiteJoker startHadJoker startAllSameColor startAllExtremes bestCorrectStreak correctStreak correctGuessCount wrongGuessCount left'.split(' ').map(name=>[name,allowedField]));
const order = old('turnOrder');
const beforeRoll = during+' && !'+order+'.exists()';
const guess = "newData.parent().parent().parent().parent().parent().child('lastGuess')";
const correctReveal = [
  "newData.val() === true", "data.val() === false", "$id !== "+me,turn,
  guess+".child('by').val() === "+me, guess+".child('target').val() === $id",
  guess+".child('idx').val()+'' === $index",guess+".child('right').val() === true",
  guess+".child('num').val() === data.parent().child('num').val()",
  guess+".child('color').val() === data.parent().child('color').val()",
  "("+old('gameMode')+".val() !== 'team' || "+old('players')+".child($id).child('team').val() !== "+player+".child('team').val())"
].join(' && ');
const nextTurn="("+order+".child((data.val()+1)+'').exists() ? data.val()+1 : 0)";
const roomRules = {
  // 방 전체를 교체하는 트랜잭션은 기존 방장만 수행한다. 방을 생성할 때는 본인이 방장이어야 한다.
  ...write("((!data.exists() && newData.exists() && newData.child('hostId').val() === "+me+") || (data.exists() && "+host+" === "+me+" && "+member+"))"),
  '.validate': "$room.matches(/^(classic|expanded|team|solo)_(auto|3|4|5)_[0-9]{4}$/) && newData.hasChildren(['hostId','inviteId','gameMode','tileSetting','gameState','turnIndex']) && newData.child('inviteId').isString() && newData.child('inviteId').val().matches(/^[a-f0-9]{24}$/) && (!data.exists() || newData.child('inviteId').val() === data.child('inviteId').val()) && (newData.child('players').child(newData.child('hostId').val()).exists() || newData.child('spectators').child(newData.child('hostId').val()).exists())",
  hostId: write(active+' && newData.val() === '+me+" && (!"+hostPlayer+".exists() || "+hostPlayer+".child('left').val() === true || "+expired+")"),
  slots: {
    '$slot': write(waiting+" && ( (!data.exists() && newData.val() === "+me+" && "+newRoom+".child('players').child("+me+").child('slot').val() === $slot && ($slot.matches(/^s[0-3]$/) || ("+old('gameMode')+".val() === 'expanded' && ($slot === 's4' || ($slot === 's5' && "+old('tileSetting')+".val() !== '5'))))) || (data.val() === "+me+" && !newData.exists() && !"+newRoom+".child('players').child("+me+").exists()))")
  },
  players: {
    '$id': {
      ...playerFields,
      ...write(self+' && '+waiting+" && (("+joining+" && "+slot+" != null && "+newRoom+".child('slots').child("+slot+").val() === $id && !"+newRoom+".child('spectators').child($id).exists() && newData.child('isHost').val() === false && !newData.hasChild('left') && !newData.hasChild('turn') && !newData.hasChild('unplacedPool') && !newData.hasChild('hand')) || (data.exists() && !newData.exists() && !"+newRoom+".child('slots').child(data.child('slot').val()).exists()))"),
      '.validate':"newData.hasChildren(['name','slot','team','instance']) && (newData.child('team').val() === 'A' || newData.child('team').val() === 'B') && (!newData.hasChild('accountId') || $id === 'p_' + newData.child('accountId').val())",
      team: write(self+' && '+active+' && '+waiting+" && "+old('gameMode')+".val() === 'team'"),
      left: write(self+' && '+active+' && '+playing+' && newData.val() === true'),
      hand:{
        ...write(self+' && '+during+" && ("+player+".hasChild('unplacedPool') || "+turn+" || newData.parent().child('left').val() === true)"),
        '$index':{revealed:write(correctReveal)}
      },
      unplacedPool:write(self+' && '+active+' && '+playing+" && (!newData.exists() || "+turn+" || data.exists())"),
      turn:write(self+' && '+active+' && '+playing+" && (!newData.exists() || "+turn+")"),
      drewBlackJoker:myTurn,drewWhiteJoker:myTurn,correctStreak:myTurn,bestCorrectStreak:myTurn,correctGuessCount:myTurn,wrongGuessCount:myTurn,
      '$other':{'.validate':false}
    }
  },
  spectators:{'$id':{
    ...write(self+" && (("+joining+" && !"+newRoom+".child('players').child($id).exists()) || (data.exists() && !newData.exists()))"),
    name:allowedField,instance:allowedField,accountId:allowedField,'$other':{'.validate':false}
  }},
  connections:{'$id':write(self+' && '+member)},
  chats:{'$msg':write(member+" && !data.exists() && newData.child('senderId').val() === "+me+" && newData.child('sender').val() === ("+active+" ? "+player+".child('name').val() : "+viewer+".child('name').val()) && (!newData.hasChild('accountId') || newData.child('accountId').val() === auth.uid) && newData.child('text').isString() && newData.child('text').val().length <= 1000 && (newData.child('type').val() === 'all' || ("+active+" && newData.child('type').val() === 'team' && newData.child('team').val() === "+player+".child('team').val()))")},
  diceVotes:{'$id': write(self+" && "+beforeRoll+" && newData.child('roundId').val() === "+old('roundId')+".val() && newData.child('step').val() === "+old('dice/step')+".val() && (!data.exists() || data.child('step').val() !== newData.child('step').val()) && newData.child('value').isNumber() && newData.child('value').val() >= 1 && newData.child('value').val() <= 6 && newData.child('value').val() % 1 === 0")},
  rematch:{'$id':write(self+' && '+active+' && '+lastRound)},
  backToLobby:{'$id':write(self+' && '+member+' && '+lastRound)},
  blackDeck:move,whiteDeck:move,turnIndex:{...write(turn+' && newData.val() === '+nextTurn),'.validate':'newData.isNumber() && newData.val() >= 0 && newData.val() < 6'},
  lastGuess:write(turn+" && newData.child('by').val() === "+me),
  roundGuesses:move,
  lastLog:write(during+" && ("+player+".hasChild('unplacedPool') || "+turn+") && (!newData.exists() || (newData.isString() && newData.val().length <= 256))")
};

export const rules = {
  rooms:{'.read':'auth != null','$room':roomRules},
  users:{'$uid':{'.read':'auth != null',...write('$uid === auth.uid')}}
};
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  writeFileSync(new URL('../database.rules.json',import.meta.url),JSON.stringify({rules},null,2)+'\n');
}
