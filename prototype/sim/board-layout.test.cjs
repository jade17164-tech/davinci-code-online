// node --test prototype/sim/board-layout.test.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../../board3d.js'), 'utf8');
const THREE = require('../../vendor/three.r128.min.js');
const ctx = {window:{},THREE};
vm.runInNewContext(source,ctx);

test('창을 연 터치로 추리가 취소되거나 숫자가 선택되지 않고 새 탭과 키보드는 동작한다', () => {
  const html = fs.readFileSync(path.join(__dirname,'../../index.html'), 'utf8');
  const start = html.indexOf('const guessModal = document.getElementById');
  const end = html.indexOf('const confirmDialog =',start);
  const buttons = [];
  const button = () => ({addEventListener(type,cb){this[type]=cb;}});
  const cancel = button(), modal = button();
  let closed = 0, guesses = 0;
  modal.classList = {contains:()=>false,add(){closed++;}};
  const els = {'guess-modal':modal,'guess-cancel-btn':cancel,'guess-numgrid':{appendChild:b=>buttons.push(b)}};
  const context = {
    document:{getElementById:id=>els[id],createElement:button},
    performance:{now:()=>110}, currentGuessTarget:{pid:'p1',idx:1}, executeGuess(){guesses++;}
  };
  vm.runInNewContext(html.slice(start,end)+'\nguessModalOpenedAt=100;',context);
  cancel.click({detail:1});
  buttons[11].click({detail:1});
  assert.equal(closed,0);
  assert.equal(guesses,0);
  cancel.pointerdown();
  cancel.click({detail:1});
  buttons[11].pointerdown();
  buttons[11].click({detail:1});
  buttons[6].click({detail:0});
  assert.equal(closed,3);
  assert.equal(guesses,2);
});

test('2~6인 모두 패 주인의 오른쪽으로 숫자가 커지고, 누운 숫자의 윗부분이 안쪽을 향한다', () => {
  for (let n=2; n<=6; n++) for (let i=0; i<n; i++) for (const span of [1,1.14,1.32]) {
    const th = ctx.seatAngle(i,n,span);
    const {d,r} = ctx.seatAxes(th);
    const up = new THREE.Vector3(0,1,0);
    const right = up.clone().cross(d);
    assert.ok(r.dot(right) > .99999);
    const face = new THREE.Euler(-Math.PI/2,th,0,'YXZ');
    assert.ok(up.clone().applyEuler(face).dot(d) < -.99999);
    assert.ok(new THREE.Vector3(1,0,0).applyEuler(face).dot(r) > .99999);
    if (i === 0) assert.ok(r.x > .99999);
    if (i*2 === n) assert.ok(r.x < -.99999);
  }
});

test('휴대폰에서 2~3인 구도 유지, 4인은 완만하게, 5~6인은 세로로 확장', () => {
  const view = n => ctx.boardView(n, 360, 478, true);
  assert.equal(view(2).depth, 1);
  assert.equal(view(3).pol, .92);
  assert.ok(view(4).depth > view(3).depth);
  assert.ok(view(5).depth > view(4).depth && view(6).pol < view(4).pol);
  assert.ok(ctx.boardView(6,320,286,true).depth < view(6).depth);
  assert.equal(ctx.boardView(6,844,330,false).depth, 1);
});

test('가로 화면의 6인 원탁은 가로 여백을 활용하고 양쪽 받침대는 서로 대칭이다', () => {
  const view = ctx.boardView(6,844,292,false);
  assert.ok(view.span > 1);
  const left = ctx.seatAngle(1,6,view.span), right = ctx.seatAngle(5,6,view.span);
  assert.ok(left < -.6 && left > -1.1);
  assert.ok(Math.abs(left+right) < 1e-8);
});

test('양쪽 네 자리의 타일 줄이 모두 대각선이고, 맞은편은 수평이다', () => {
  for (const span of [1,1.3]) {
    for (const i of [1,2,4,5]) {
      const angle = ctx.seatAngle(i,6,span);
      assert.ok(Math.abs(Math.sin(angle)) > .45);
      assert.ok(Math.abs(Math.cos(angle)) > .45);
    }
    assert.ok(Math.abs(Math.sin(ctx.seatAngle(3,6,span))) < 1e-8);
  }
});
