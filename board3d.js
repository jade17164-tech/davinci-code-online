/* 다빈치 코드 3D 보드 렌더러
 *
 * 프로토타입(prototype/davinci-3d-2to6.html)의 렌더러를 떼어내 게임 엔진 의존성을 없앴다.
 * 규칙은 전혀 모르고, 넘겨받은 상태를 그리고 클릭만 되돌려준다. 그래서 index.html의
 * Firebase 데이터든 로컬 엔진이든 같은 모양으로 맞춰 넘기기만 하면 된다.
 *
 *   Board3D.mount({ canvas, app, labels })
 *   Board3D.update(state)
 *   Board3D.onPick(fn)      // {type:'target',pi,idx} | {type:'slot',idx} | {type:'deck',color}
 *   Board3D.resetCam()
 *
 * state = {
 *   n, mode, over, turn, phase,                       // phase: init|draw|place|guess|reveal
 *   players: [{ name, team, hand:[{id,color,num,revealed}], pending, peek, open }],   // 0번이 나. open: 관전자에게 숫자 공개
 *   decks: { black:수, white:수 },
 *   slots:   [idx...],          // 내 손패에 띄울 [+] 자리
 *   targets: [{pi,idx}...],     // 지목할 수 있는 상대 타일
 *   canDraw: bool
 * }
 */
// 높이는 현황판과 조작부를 제외한 실제 원탁 영역이다. 각도는 수직축 기준.
function boardView(n, width, height, portrait) {
  if (n < 4) return {depth:1, span:1, pol:.92};
  const depth = portrait ? Math.max(1, Math.min(n === 4 ? 1.36 : 1.72, height / width * 1.14)) : 1;
  const span = portrait ? 1 : Math.max(1, Math.min(n === 4 ? 1.14 : 1.32, width / height * .66));
  return {depth, span, pol:n === 4 ? .79 : portrait ? .64 : .76};
}

// 가로로 긴 탁자의 접선 방향. 받침대, 세워둔 패, 눕힌 패가 같은 축을 공유한다.
function seatAngle(i,n,span) {
  const theta = -2 * Math.PI * i / n;
  return Math.atan2(Math.sin(theta), span * Math.cos(theta));
}

// d는 패 주인 쪽, r은 그 사람이 탁자를 바라봤을 때의 오른쪽이다.
// 타일의 로컬 가로축과 같은 방향으로 배치해 카메라가 돌아가도 순서를 유지한다.
function seatAxes(th) {
  const d = new THREE.Vector3(Math.sin(th), 0, Math.cos(th));
  return {d, r:new THREE.Vector3(d.z, 0, -d.x)};
}

function createBoard3D(prefix = '') {
  const V3 = THREE.Vector3;
  const TW = 1.12, TH = 1.58, TD = 0.3;     // 타일 크기

  let canvas, appEl, labelsEl, panelsEl, renderer, scene, camera, world, tileGroup, tileGeo, clock;
  let S = null, pickCb = null, zoom = 1, hover = null, pickables = [], raf = 0;
  let guide = null, renderFace, felt;
  let fit = 1;     // 테이블을 화면에 얼마나 꽉 채울지 (작을수록 크게 보인다)
  let glyph = 1, compact = false, short = false, surface, depth = 1, span = 1, defaultPol = .92;
  const cam = { az: 0, pol: 0.92, rad: 20, tgt: new V3(0, 0, 0.4) };
  let focus = null, focusChanged;
  const look = cam.tgt.clone(), eye = new V3();
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  function focusSeat(index) {
    if (index === focus) return;
    focus = index;
    if (S) sync3D(false);
    wake();
    focusChanged?.(index);
    panelsEl.querySelectorAll('[data-seat]').forEach(b =>
      b.setAttribute('aria-pressed',String(Number(b.dataset.seat) === index)));
  }
  const tileMeshes = new Map();
  let seats = [], racks = [], deckMeshes = {}, slotSprites = [], builtN = 0;
  // 누가 누구인지: 'top' 이름표를 타일 위에 / 'rack' 받침대를 그 사람 색으로 / 'chip' 받침대 끝에 색 칩.
  // top이 아니면 이름은 구석 현황판(색 점)에만 두고, 더미 수는 더미 앞 탁자로 내린다 — 둘 다 타일을 가리지 않게.
  let labelMode = 'chip';
  const esc = t => String(t ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');   // 이름은 사용자가 정한 값
  const SEAT_COLORS = ['#d4af37', '#e05a4f', '#4f8fd6', '#4fbf7a', '#b36fd6', '#e08a3c'];
  let myRowX = {}, myRowSc = 1;   // 내 줄에서 자리표시가 들어갈 x 좌표

  /* ---------- 타일 면 텍스처 ---------- */
  const matCache = new Map();
  const edgeMat = {
    black: new THREE.MeshStandardMaterial({ color: 0x0c0c0e, roughness: .5 }),
    white: new THREE.MeshStandardMaterial({ color: 0xd8d0bb, roughness: .6 }),
  };
  function rr(c, x, y, w, h, r) {
    c.beginPath(); c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
  }
  function faceMat(kind, color, num) {
    const key = kind + color + glyph + (kind === 'cover' ? '' : num);
    if (matCache.has(key)) return matCache.get(key);
    const W = 220, H = 310, c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d'), blk = color === 'black';
    const bg = blk ? '#17171a' : '#f2ede0', fg = blk ? '#f4efe0' : '#1a1a1e';
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    g.strokeStyle = blk ? '#4a4a52' : '#b8ae92'; g.lineWidth = 6; rr(g, 7, 7, W - 14, H - 14, 16); g.stroke();
    if (kind === 'cover' || kind === 'peek') {
      // 가려진 타일은 실물처럼 민무늬다. 색만 보이고 숫자는 보이지 않는다.
      if (kind === 'peek') {   // 팀전 아군 타일만 작게 숫자를 띄운다
        g.fillStyle = 'rgba(59,130,214,.92)'; rr(g, 14, 14, 56, 40, 8); g.fill();
        g.fillStyle = '#fff'; g.font = '800 28px Georgia, serif';
        g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(num === -1 ? '-' : String(num), 42, 35);
      }
    } else {
      g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
      const label = num === -1 ? '-' : String(num);
      // 멀리서도 한눈에 읽히도록 글자를 면 높이의 70% 가까이 키운다
      g.font = 'bold ' + Math.round((label.length > 1 ? 194 : 238) * glyph) + 'px Georgia, "Times New Roman", serif';
      const metrics = g.measureText(label);
      // 회전하는 숫자도 실제 타일 면에 인쇄한다. 6·9는 아래쪽에 짧은 기준선을 둔다.
      const mark = label === '6' || label === '9';
      const y = H / 2 + (metrics.actualBoundingBoxAscent - metrics.actualBoundingBoxDescent) / 2 - (mark ? 9 : 0);
      g.fillText(label, W / 2, y, W - 22);
      if (mark) g.fillRect(W / 2 - 43, y + metrics.actualBoundingBoxDescent + 10, 86, 11);
      if (kind === 'rev') {
        g.fillStyle = '#c0392b'; g.beginPath();
        g.moveTo(W - 68, 7); g.lineTo(W - 7, 7); g.lineTo(W - 7, 68); g.closePath(); g.fill();
        g.fillStyle = 'rgba(192,57,43,.10)'; g.fillRect(0, 0, W, H);
      }
    }
    const tex = new THREE.CanvasTexture(c); tex.encoding = THREE.sRGBEncoding; tex.anisotropy = 8;
    const m = new THREE.MeshStandardMaterial({ map: tex, roughness: .55, metalness: 0 });
    matCache.set(key, m); return m;
  }
  function setFaces(m, t, pz, nz) {
    const key = pz + '|' + nz; if (m.userData.key === key) return; m.userData.key = key;
    const e = edgeMat[t.color];
    m.material = [e, e, e, e, faceMat(pz, t.color, t.num), faceMat(nz, t.color, t.num)];
  }

  /* 튜토리얼과 실전 모두 같은 펠트를 쓰고, 인원 변경 뒤에도 재사용한다. */
  function feltTex() {
    if (felt) return felt;
    const c = document.createElement('canvas');
    c.width = c.height = 1024;
    const g = c.getContext('2d');
    const tint = g.createRadialGradient(512,490,35,512,512,512);
    tint.addColorStop(0,'#23674f');
    tint.addColorStop(.58,'#12513f');
    tint.addColorStop(.92,'#07382e');
    tint.addColorStop(1,'#04221f');
    g.fillStyle = tint; g.fillRect(0,0,1024,1024);
    const cloth = g.getImageData(0,0,1024,1024);
    for (let i=0;i<cloth.data.length;i+=4) {
      const grain = (Math.random()+Math.random()-1)*12;
      for (let j=0;j<3;j++) cloth.data[i+j] += grain;
    }
    g.putImageData(cloth,0,0);
    g.translate(512,512);
    for (const r of [183,197,472,484]) {
      g.strokeStyle = r>200 ? '#f0cf7799' : '#d6cd813f';
      g.lineWidth = r===484 ? 3 : 1.6;
      g.beginPath(); g.arc(0,0,r,0,2*Math.PI); g.stroke();
    }
    g.fillStyle = '#e3d88860';
    for (let i=0;i<60;i++) {
      if (i%15===0) {
        g.beginPath(); g.moveTo(0,-211); g.lineTo(6,-197);
        g.lineTo(0,-177); g.lineTo(-6,-197); g.fill();
      } else g.fillRect(-1,-194,2,i%5 ? 4 : 9);
      g.rotate(Math.PI/30);
    }
    felt = new THREE.CanvasTexture(c);
    felt.encoding = THREE.sRGBEncoding;
    return felt;
  }
  let _ghost = null;
  function ghostMat() {
    if (_ghost) return _ghost;
    const W = 220, H = 310, c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d');
    g.clearRect(0, 0, W, H);
    g.fillStyle = 'rgba(18,69,54,.88)'; rr(g, 10, 10, W - 20, H - 20, 16); g.fill();
    g.strokeStyle = 'rgba(240,215,140,.95)'; g.lineWidth = 7; g.setLineDash([22, 16]);
    rr(g, 10, 10, W - 20, H - 20, 16); g.stroke(); g.setLineDash([]);
    g.strokeStyle = '#ffe78e'; g.lineWidth = 23; g.lineCap = 'round';
    g.beginPath(); g.moveTo(W / 2 - 42, H / 2); g.lineTo(W / 2 + 42, H / 2);
    g.moveTo(W / 2, H / 2 - 42); g.lineTo(W / 2, H / 2 + 42); g.stroke();
    const tex = new THREE.CanvasTexture(c); tex.encoding = THREE.sRGBEncoding; tex.anisotropy = 8;
    _ghost = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false });
    return _ghost;
  }

  /* ---------- 좌석·탁자 ---------- */
  const tableR = n => n <= 2 ? 7.2 : n <= 4 ? 8.4 : 10;
  function seat(i, n) {
    const theta = -2 * Math.PI * i / n, th = seatAngle(i,n,span), Rs = tableR(n) - 1.7;
    const {d,r} = seatAxes(th);
    const center = new V3(Math.sin(theta) * span, 0, Math.cos(theta) * depth).multiplyScalar(Rs);
    // 긴 줄도 원탁 가장자리를 벗어나지 않게 옆자리 받침대를 조금 안으로 둔다.
    if (!prefix && n >= 4 && Math.abs(d.x) > .7) center.addScaledVector(d, -.62);
    // 6인 가로 화면에서 양옆 두 줄의 끝 패를 모두 눕혀도 서로 맞닿지 않게 한다.
    if (!prefix && n === 6 && Math.abs(d.x) > .7) {
      center.z = Math.sign(center.z) * Math.max(Math.abs(center.z), 4.72);
    }
    return { th, Rs, center, d, r };
  }
  function arrangeSeats() {
    surface.scale.x = span;
    surface.scale.z = depth;
    seats = racks.map((rack, i) => {
      const st = seat(i, builtN);
      rack.position.copy(st.center); rack.position.y = .07; rack.rotation.y = st.th;
      return st;
    });
  }
  function buildWorld(n) {
    while (world.children.length) {
      const o = world.children.pop();
      o.traverse && o.traverse(x => { if (x.geometry) x.geometry.dispose(); });
    }
    tileMeshes.forEach(m => tileGroup.remove(m)); tileMeshes.clear();
    labelsEl.querySelectorAll('.b3d-pl, .b3d-dl').forEach(e => e.remove());
    panelsEl.querySelector('.b3d-sb')?.remove();
    builtN = n; const Rt = tableR(n);
    labelsEl.dataset.seats = n;

    const edge = new THREE.MeshStandardMaterial({ color: 0x4a2f18, roughness: .7 });
    const topMat = new THREE.MeshStandardMaterial({ map: feltTex(), roughness: 1 });
    // CylinderGeometry 머티리얼 순서: 옆면, 윗면, 아랫면
    const top = new THREE.Mesh(new THREE.CylinderGeometry(Rt, Rt, 0.4, 72), [edge, topMat, edge]);
    surface = new THREE.Group(); world.add(surface);
    top.position.y = -0.2; top.receiveShadow = true; surface.add(top);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(Rt + 0.1, 0.25, 18, 96), new THREE.MeshStandardMaterial({ color: 0x915229, roughness: .38 }));
    rim.rotation.x = Math.PI / 2; rim.position.y = 0.02; rim.castShadow = true; surface.add(rim);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(Rt + 0.5, Rt + 0.8, 0.5, 72), new THREE.MeshStandardMaterial({ color: 0x2b1810, roughness: .8 }));
    base.position.y = -0.62; surface.add(base);

    seats = []; racks = [];
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(1, 0.14, 0.75), new THREE.MeshStandardMaterial({ color: 0x6b4226, roughness: .5, emissive: 0x000000 }));
      m.castShadow = m.receiveShadow = true; world.add(m); racks.push(m);
    }

    deckMeshes = {};
    ['black', 'white'].forEach((c, k) => {
      const mat = new THREE.MeshStandardMaterial({ color: c === 'black' ? 0x17171a : 0xf2ede0, roughness: .5, emissive: 0x000000 });
      const m = new THREE.Mesh(new THREE.BoxGeometry(1.05, 1, 1.45), mat);
      m.castShadow = m.receiveShadow = true; m.position.set(k === 0 ? -1.25 : 1.25, 0.2, 0);
      world.add(m); deckMeshes[c] = m;
      const lab = document.createElement('div'); lab.className = 'b3d-dl'; lab.id = prefix + 'b3d-dl-' + c; labelsEl.appendChild(lab);
      if (!prefix) lab.onclick = () => {
        if (m.userData.pick && focus == null) pickCb?.(m.userData.pick);
      };
    });
    for (let i = 0; i < n; i++) {
      const d = document.createElement(prefix ? 'div' : 'button');
      d.className = 'b3d-pl'; d.id = prefix + 'b3d-pl-' + i;
      if (!prefix) { d.type = 'button'; d.dataset.seat = i; }
      labelsEl.appendChild(d);
    }
    // 참가자 목록은 미공개 수와 전체 장수를 함께 보여 준다.
    const sb = document.createElement('div'); sb.className = 'b3d-sb'; sb.id = prefix + 'b3d-sb'; panelsEl.appendChild(sb);
    arrangeSeats();
  }

  /* ---------- 카메라 ---------- */
  function fitCamera() {
    const W = appEl.clientWidth, H = appEl.clientHeight, asp = W / H, Rt = tableR(builtN || 4);
    if (!W || !H) return;
    const t = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    if (prefix) {
      // 대시의 시범은 정해진 원형 무대와 카메라를 쓴다.
      const needW = (Rt + 1.4 * fit) / (t * Math.min(asp, 1.6)) * 0.98;
      const needH = (Rt * 1.15 + 2.5 * fit) / t * 0.62;
      cam.rad = Math.max(needW, needH) * zoom * fit;
      wake();
      return;
    }
    short = !compact && H <= 500 && W > H;
    const top = compact ? 56 : short ? 100 : 120;
    // 5~6인 세로 화면은 양옆 이름표가 가운데까지 온다. 내 자리 밑에 추리 결과 한 줄을 확보한다.
    const bottom = compact ? (builtN >= 5 ? 86 : 40) : short ? 34 : 124;
    const height = Math.max(1, H - top - bottom);
    const view = boardView(builtN, W, height, compact);
    if (defaultPol !== view.pol) cam.pol = defaultPol = view.pol;
    if (depth !== view.depth || span !== view.span) {
      depth = view.depth;
      span = view.span;
      arrangeSeats();
    }
    // 긴 원탁의 맞은편이 지나치게 작아지지 않도록 시야각을 좁히고 뒤로 물러난다.
    camera.zoom = compact ? (builtN >= 4 ? Math.max(1, 1.22 * asp) : 1) : 1.35;
    camera.setViewOffset(W, H, 0, (bottom - top) / 2, W, H);
    const focal = H * camera.zoom / (2 * t);
    const half = Rt * depth, sin = Math.sin(defaultPol), cos = Math.cos(defaultPol);
    const byWidth = (Rt + .1) * span * 2 * focal / W;
    const byHeight = ((half + .55) * 2 * cos + 1.4 * sin) * focal / height;
    const distance = Math.max(byWidth, byHeight);
    // 앞쪽 테두리가 더 크게 보이는 원근 효과만큼 시선을 내 쪽으로 옮긴다.
    cam.tgt.z = Math.max(.4, half * half * sin / distance - .4);
    cam.rad = distance * zoom;
    wake();
  }
  function placeCamera(dt) {
    const seat = seats[focus];
    // 확대해도 첫 칸을 왼쪽에 유지한다. 미공개 패의 양면은 여전히 가린다.
    const center = seat ? seat.center.clone().addScaledVector(seat.d, -.45) : cam.tgt;
    if (seat) center.y = S.players[focus].pending ? 1.85 : .75;
    const az = seat ? seat.th : cam.az;
    const pol = seat ? .94 : cam.pol;
    const rad = seat ? camera.zoom * Math.max(9, Math.max(6,racks[focus].scale.x) / (.63 * camera.aspect)) : cam.rad;
    eye.set(Math.sin(pol)*Math.sin(az),Math.cos(pol),Math.sin(pol)*Math.cos(az)).multiplyScalar(rad).add(center);
    const blend = reduced.matches || !camera.position.lengthSq() || camera.position.distanceToSquared(eye)<.0001
      ? 1 : 1 - Math.exp(-dt*12);
    look.lerp(center,blend);
    camera.position.lerp(eye,blend);
    camera.lookAt(look);
    camera.updateMatrixWorld();
  }
  function resize(refresh = true) {
    const W = appEl.clientWidth, H = appEl.clientHeight;
    if (!W || !H) return;
    const narrow = window.matchMedia('(max-width:760px) and (orientation:portrait)').matches;
    if (compact !== narrow) focusSeat(null);
    compact = narrow;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    if (renderer.getPixelRatio() !== ratio) renderer.setPixelRatio(ratio);
    if (canvas.width !== Math.floor(W*ratio) || canvas.height !== Math.floor(H*ratio)) renderer.setSize(W, H, false);
    camera.aspect = W / H; camera.updateProjectionMatrix();
    if (refresh && S) sync3D();
  }

  /* ---------- 상태 → 장면 ---------- */
  const hiddenCount = p => (p.hand || []).filter(t => !t.revealed).length;
  const isDead = p => p.result ? p.result === '나감' : (p.hand || []).length > 0 && p.hand.every(t => t.revealed);
  function rowScale(pi, len, n, gap) {
    const st = seats[pi];
    if (pi === 0) {
      if (!prefix && compact && n >= 4)
        return Math.min(n === 4 ? 1.5 : 1.8, (tableR(n) * 1.24) / (Math.max(len, 1) * TW * gap));
      if (!prefix && n >= 4) return Math.min(1.34, 11 / (Math.max(len, 1) * TW * gap));
      const maxRow = compact ? Math.min(12,st.Rs*1.78) : 10.8;
      return Math.min(compact ? 1.40 : 1.1, maxRow / (Math.max(len, 1) * TW * gap));
    }
    const chord = n === 2 ? 10 : 2 * st.Rs * Math.sin(Math.PI / n) * .8 * Math.sqrt(span);
    const scale = !prefix ? (n >= 4 ? 1.16 : 1.04) : n === 2 ? .9 : .74;
    return Math.min(scale, chord / (Math.max(len, 1) * TW * gap));
  }
  const deckSpawn = color => new V3(color === 'black' ? -1.25 : 1.25, 0.6, 0);
  function getMesh(t, spawnAt) {
    let m = tileMeshes.get(t.id);
    if (m) return m;
    const e = edgeMat[t.color];
    m = new THREE.Mesh(tileGeo, [e, e, e, e, e, e]);
    m.rotation.order = 'YXZ'; m.castShadow = true; m.receiveShadow = true;
    m.position.copy(spawnAt);
    m.userData = { tid: t.id, tgt: new V3().copy(spawnAt), sc: 1, scT: 1, tilt: 0, tiltT: 0, key: '' };
    tileGroup.add(m); tileMeshes.set(t.id, m); return m;
  }

  function sync3D(refreshLabels = true) {
    const s = S; if (!s) return;
    if (builtN !== s.n) buildWorld(s.n);
    if (refreshLabels) renderLabels();
    fitCamera();
    const picks = [];
    labelsEl.classList.toggle('placing', !!s.players[0]?.pending);
    const targetKey = new Set((s.targets || []).map(t => t.pi + ':' + t.idx));
    const live = new Set();

    s.players.forEach((p, pi) => {
      const st = seats[pi], hand = p.hand || [], len = hand.length;
      // 자리표시는 들어갈 자리에만 생긴다. 줄 전체를 벌리면 자리가 없는 틈까지 비어 보이므로,
      // 타일과 자리표시를 한 줄에 늘어놓고 들어가는 곳에서만 폭을 차지하게 한다.
      const mySlots = pi === 0 ? (s.slots || []) : [];
      const slotSet = new Set(mySlots);
      const spacing = pi && !prefix ? 1.16 : 1.1;
      const sc = rowScale(pi, len + slotSet.size, s.n, spacing);
      const unit = TW * sc, gapS = unit * (spacing - 1);
      const row = [];
      for (let i = 0; i <= len; i++) {
        if (slotSet.has(i)) row.push({ slot: i });
        if (i < len) row.push({ tile: i });
      }
      const total = row.length * unit + Math.max(0, row.length - 1) * gapS;
      let cur = -total / 2;
      row.forEach(it => { it.x = cur + unit / 2; cur += unit + gapS; });
      const tileX = {}, slotX = {};
      row.forEach(it => { if (it.tile !== undefined) tileX[it.tile] = it.x; else slotX[it.slot] = it.x; });
      if (pi === 0) { myRowX = slotX; myRowSc = sc; }
      const side = !prefix && pi !== 0 && focus == null && Math.abs(st.d.x) > .7;
      const stand = focus === pi || pi === 0 ? -.42 : side && st.d.z > -.1 ? .84 : .42;
      const rack = racks[pi]; rack.scale.x = Math.max(2.4, total + 0.9);
      rack.visible = focus == null || focus === pi;

      hand.forEach((t, i) => {
        live.add(t.id);
        const m = getMesh(t, deckSpawn(t.color));
        const x = tileX[i];
        // 공개된 타일은 세우지 않고 눕힌다. 비스듬한 시점에서 세워두면 숫자가 찌그러져 읽기 어렵다.
        const flat = !!t.revealed;
        const tilt = flat ? -Math.PI / 2 : stand;
        const mine = pi === 0;
        const inset = prefix ? 1.5 : sc * (side ? 1.1 : .52);
        const pos = st.center.clone().addScaledVector(st.d, flat ? -inset : 0).addScaledVector(st.r, x);
        pos.y = flat ? TD * sc / 2 + (prefix || side ? .02 : .15) : 0.14 + TH * sc / 2 * Math.cos(tilt);
        Object.assign(m.userData, { tgt: pos, scT: sc, tiltT: tilt, pi, idx: i, pick: null });
        m.rotation.y = st.th;

        const reveal = t.revealed || s.over;
        // 확대 중에도 상대의 숨은 숫자는 앞뒷면 모두 가린다.
        const kind = mine && flat ? 'rev' : reveal || mine || p.open ? 'face' : p.peek ? 'peek' : 'cover';
        setFaces(m, t, kind, kind);

        m.visible = rack.visible;
        if (m.visible && targetKey.has(pi + ':' + i)) m.userData.pick = { type: 'target', pi, idx: i };
        if (m.userData.pick) picks.push(m);
      });

      if (p.pending) {
        const t = p.pending; live.add(t.id);
        const m = getMesh(t, deckSpawn(t.color));
        m.visible = rack.visible;
        // 높은 시점에서 뽑은 타일이 내 패를 가리지 않게 안쪽에 띄운다.
        const pos = st.center.clone().addScaledVector(st.d, pi === 0 ? (compact && s.n >= 4 ? -1.25 : 0) : -2.4);
        pos.y = pi === 0 ? 0.14 + TH * sc * (compact ? 1.9 : 2.15) : 1.6;
        // 위로 띄우면 카메라에 가까워져 커 보인다. 패와 같은 크기로 보이도록 조금 줄인다.
        Object.assign(m.userData, { tgt: pos, scT: pi === 0 ? sc * 0.82 : 0.8, tiltT: pi === 0 ? -0.42 : -0.55, pi, idx: -1, pick: null });
        m.rotation.y = st.th;
        setFaces(m, t, pi === 0 ? 'face' : 'cover', 'cover');
      }
      rack.material.color.set(labelMode === 'rack' ? SEAT_COLORS[pi % 6] : 0x6b4226);
      rack.material.emissive.setHex(!s.over && s.turn === pi ? 0x8a6a10 : 0x000000);
    });

    // 사라진 타일 정리 (판이 바뀌거나 사람이 나간 경우)
    tileMeshes.forEach((m, id) => { if (!live.has(id)) { tileGroup.remove(m); tileMeshes.delete(id); } });

    slotSprites.forEach(sp => scene.remove(sp)); slotSprites = [];
    const me = s.players[0];
    if ((focus == null || focus === 0) && me && me.pending && (s.slots || []).length) {
      const st = seats[0];
      s.slots.forEach(idx => {
        if (myRowX[idx] === undefined) return;
        const m = new THREE.Mesh(tileGeo, ghostMat());
        m.renderOrder = 2;
        m.scale.setScalar(myRowSc * 0.98);
        m.position.copy(st.center).addScaledVector(st.r, myRowX[idx]);
        m.position.y = 0.14 + TH * myRowSc * 0.92 / 2 * Math.cos(0.42);
        m.rotation.order = 'YXZ'; m.rotation.y = st.th; m.rotation.x = -0.42;
        m.userData.pick = { type: 'slot', idx };
        scene.add(m); slotSprites.push(m); picks.push(m);
      });
    }

    ['black', 'white'].forEach(c => {
      const cnt = (s.decks && s.decks[c]) || 0, m = deckMeshes[c]; if (!m) return;
      const h = Math.max(0.02, cnt * 0.075);
      m.scale.y = h; m.position.y = h / 2; m.visible = cnt > 0 && focus == null;
      const el = document.getElementById(prefix + 'b3d-dl-' + c);
      if (el) {
        const color = c === 'black' ? '검은' : '흰';
        el.textContent = prefix ? color+' '+cnt : cnt+'장';
        if (!prefix) el.setAttribute('aria-label',color+' 타일 '+cnt+'장');
      }
      const can = !!s.canDraw && m.visible;
      el?.classList.toggle('available',can && !prefix);
      m.material.emissive.setHex(can ? 0x090805 : 0x000000);
      m.userData.pick = can ? { type: 'deck', color: c } : null;
      if (can) picks.push(m);
    });

    pickables = picks;
    wake();
  }

  /* ---------- 라벨 ---------- */
  const _v = new V3();
  function project(v) {
    _v.copy(v).project(camera);
    return { x: (_v.x * .5 + .5) * appEl.clientWidth, y: (-_v.y * .5 + .5) * appEl.clientHeight };
  }
  function renderLabels() {
    if (!S) return;
    S.players.forEach((p, pi) => {
      const el = document.getElementById(prefix + 'b3d-pl-' + pi); if (!el) return;
      const dead = isDead(p), turn = !S.over && S.turn === pi;
      el.className = 'b3d-pl' + (turn ? ' turn' : '') + (dead ? ' dead' : '');
      if (!prefix) {
        const count = hiddenCount(p);
        el.innerHTML = (renderFace?.(p.nickname || p.name) || '') + '<b>' + esc(p.name) + '</b>';
        const face = el.querySelector('.room-face');
        if (face && !S.over) face.dataset.count = count;
        el.classList.toggle('winner', S.over && p.result === '승리');
        const tiles = S.over ? p.hand.map(t => (t.color === 'black' ? '검은 ' : '흰 ') +
          (t.num === -1 || t.num === '-' ? '조커' : t.num)).join(', ') : '';
        const detail = S.over ? p.result + ' · ' + tiles : '미공개 ' + count + '장' + (turn?' · 현재 차례':'');
        el.setAttribute('aria-label', p.name + ' 패 확대 · ' + detail);
        el.setAttribute('aria-pressed', String(focus === pi));
        return;
      }
      el.style.background = labelMode === 'chip' ? SEAT_COLORS[pi % 6] : '';
      if (labelMode === 'chip') { el.textContent = [...(p.name || '?')][0]; return; }
      const team = p.team ? `<span class="b3d-tag t${esc(p.team)}">팀 ${esc(p.team)}</span>` : '';
      el.innerHTML = `<span>${esc(p.name || '?')}</span>${team}`
        + (p.result || dead ? `<span class="b3d-tag">${esc(p.result || '탈락')}</span>` : '');
    });
    const sb = document.getElementById(prefix + 'b3d-sb');
    if (sb) sb.innerHTML = S.players.map((p, pi) => {
      const dead = isDead(p), turn = !S.over && S.turn === pi;
      const dot = labelMode === 'top' ? '' : `<i class="b3d-dot" style="background:${SEAT_COLORS[pi % 6]}"></i>`;
      const team = p.team ? `<span class="b3d-tag t${esc(p.team)}">${esc(p.team)}</span> ` : '';   // 판 위 이름표가 없으니 팀은 여기서 보인다
      const result = p.result || (dead ? '탈락' : '');
      const count = hiddenCount(p)+'/'+(p.hand || []).length;
      const detail = esc(result || '미공개 '+count);
      if (!prefix) {
        return `<button type="button" data-seat="${pi}" class="${turn?'turn':''}" aria-pressed="${focus===pi}"
          aria-label="${esc(p.name)} 패 확대 · ${turn?'현재 차례 · ':''}${detail}">${dot}<b>${esc(p.name)}</b>${team}${esc(result || count)}</button>`;
      }
      return `<div class="${turn ? 'turn' : ''}${dead ? ' dead' : ''}">${dot}<b>${esc(p.name || '?')}</b> ${team}`
        + detail + '</div>';
    }).join('');
  }
  function updateLabels() {
    if (!S || builtN !== S.n) return;
    const middle = project(new V3(0, 0, -.18 * depth)).y;
    const frontView = focus == null && Math.abs(cam.az) < .1;
    S.players.forEach((p, pi) => {
      const el = document.getElementById(prefix + 'b3d-pl-' + pi); if (!el) return;
      el.style.visibility = focus == null ? '' : 'hidden';
      const st = seats[pi];
      // 내 이름표는 패 위가 아니라 패 앞(화면 아래)에 둔다. 위에 두면 내 타일 숫자를 가린다.
      let a;
      if (!prefix && focus == null) {
        const side = Math.abs(st.d.x) > .1;
        const anchor = st.center.clone();
        if (side) anchor.addScaledVector(st.r, Math.sign(st.d.x) * racks[pi].scale.x / 2);
        anchor.y = pi ? 1.55 : 0;
        const q = project(anchor), w = appEl.clientWidth, h = appEl.clientHeight;
        const hw = el.offsetWidth / 2 + 6;
        let x = side ? q.x + Math.sign(st.d.x)*11 : q.x;
        const hh = el.offsetHeight/2;
        const gap = short ? 13 : compact ? 20 : 29;
        let y = q.y + (pi ? -hh-gap : hh+gap);
        if (frontView && side && !compact && w>=h) {
          const outside = project(st.center.clone().addScaledVector(st.d, 2.4));
          // 비스듬한 자리에서는 긴 패의 가장 바깥쪽 모서리보다 더 멀리 이름을 둔다.
          const sign = Math.sign(st.d.x);
          const end = st.center.clone().addScaledVector(st.r, Math.sign(st.r.x*sign)*racks[pi].scale.x/2);
          end.addScaledVector(st.d,1.15);
          end.y=1.7;
          const edge = project(end);
          x = sign * (Math.max(sign*outside.x,sign*edge.x)+hw);
          y = outside.y;
        } else if (frontView && side && st.d.z > .1) {
          if (S.n === 6) y = middle;
          // 5인전에서는 아래쪽 두 자리를 패 길이와 무관하게 두 줄 사이에 둔다.
          if (S.n === 5) y = project(new V3(0,0,-st.Rs*depth*(compact ? .36 : .51))).y;
        }
        el.style.left = Math.min(Math.max(x,hw),w-hw)+'px';
        el.style.top = Math.min(Math.max(y,hh+(compact ? 3 : 59)),h-hh-3)+'px';
        return;
      }
      if (labelMode === 'chip') {
        a = st.center.clone().addScaledVector(st.r, racks[pi].scale.x / 2 + .55);
        a.y = .1;
      } else {
        a = st.center.clone().addScaledVector(st.d, pi === 0 ? 1.6 : 1.15);
        a.y = pi === 0 ? 0.35 : 1.15;
      }
      const q = project(a), W = appEl.clientWidth, hw = el.offsetWidth / 2 + 4;
      el.style.left = Math.min(Math.max(q.x, hw), W - hw) + 'px'; el.style.top = q.y + 'px';
    });
    ['black', 'white'].forEach(c => {
      const m = deckMeshes[c]; if (!m) return;
      const q = project(labelMode === 'top' ? new V3(m.position.x, m.position.y + m.scale.y / 2 + 0.55, 0.9) : new V3(m.position.x, 0.02, 1.25));
      const el = document.getElementById(prefix + 'b3d-dl-' + c);
      if (el) { el.hidden = focus != null || (!prefix && !m.visible); el.style.left = q.x + 'px'; el.style.top = q.y + 'px'; }
    });
  }

  /* ---------- 프레임 ---------- */
  // 상대 차례를 기다리는 동안 정지된 원탁을 계속 그리지 않는다.
  let motionTime = 0;
  function wake() {
    motionTime = 1.05;
    if (!raf && clock) {
      clock.getDelta();
      raf = requestAnimationFrame(frame);
    }
  }
  function frame() {
    if (appEl.hidden || canvas.hidden || !appEl.clientWidth) { raf = 0; return; }
    const dt = Math.min(clock.getDelta(), .25), k = 1 - Math.exp(-dt * 9);
    motionTime -= dt;
    tileMeshes.forEach(m => {
      const u = m.userData;
      const lift = (hover === m && u.pick) ? 0.35 : 0;
      m.position.x += (u.tgt.x - m.position.x) * k;
      m.position.y += (u.tgt.y + lift - m.position.y) * k;
      m.position.z += (u.tgt.z - m.position.z) * k;
      u.sc += (u.scT - u.sc) * k; m.scale.setScalar(u.sc);
      u.tilt += (u.tiltT - u.tilt) * k; m.rotation.x = u.tilt;
    });
    placeCamera(dt); updateLabels();
    if (guide) guide.animate(Math.min(dt,.05), project);
    renderer.render(scene, camera);
    raf = guide || motionTime > 0 ? requestAnimationFrame(frame) : 0;
  }

  /* ---------- 입력 ---------- */
  const ray = new THREE.Raycaster(), mouse = new THREE.Vector2();
  const pointers = new Map();
  function pick(ev) {
    const r = canvas.getBoundingClientRect();
    mouse.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(mouse, camera);
    const hits = ray.intersectObjects(pickables, false).filter(h => h.object.userData.pick);
    if (hits.length) return hits[0].object;
    // 빈 공간을 살짝 빗누른 경우에만 +를 보정한다. 추리할 상대 타일은 자동 선택하지 않는다.
    let closest = null, distance = 22;
    for (const slot of slotSprites) {
      const pos = project(slot.position);
      const d = Math.hypot(pos.x - ev.clientX + r.left, pos.y - ev.clientY + r.top);
      if (d < distance) { closest = slot; distance = d; }
    }
    return closest;
  }
  function bindInput() {
    function selectSeat(e) {
      const button = e.target.closest('button[data-seat]');
      if (button) {
        const index = Number(button.dataset.seat);
        focusSeat(focus === index ? null : index);
      }
    }
    labelsEl.addEventListener('click', selectSeat);
    if (panelsEl !== labelsEl) panelsEl.addEventListener('click', selectSeat);
    canvas.addEventListener('pointerdown', e => {
      canvas.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, moved: false });
      if (pointers.size > 1) pointers.forEach(p => { p.moved = true; });
    });
    canvas.addEventListener('pointermove', e => {
      const p = pointers.get(e.pointerId);
      if (!p) { const h = pick(e); if (h !== hover) { hover = h; canvas.style.cursor = h ? 'pointer' : 'grab'; wake(); } return; }
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      if (Math.hypot(e.clientX - p.sx, e.clientY - p.sy) > 6) p.moved = true;
      if (focus != null) return;
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()]; const before = Math.hypot(a.x - b.x, a.y - b.y);
        p.x = e.clientX; p.y = e.clientY; const after = Math.hypot(a.x - b.x, a.y - b.y);
        if (before > 0) { zoom = THREE.MathUtils.clamp(zoom * before / after, 0.55, 1.5); fitCamera(); }
      } else if (p.moved) {
        cam.az = THREE.MathUtils.clamp(cam.az - dx * 0.006, -1.3, 1.3);
        cam.pol = THREE.MathUtils.clamp(cam.pol - dy * 0.005, 0.35, 1.3);
        wake();
        p.x = e.clientX; p.y = e.clientY;
      }
    });
    const end = e => {
      const p = pointers.get(e.pointerId); pointers.delete(e.pointerId);
      if (p && !p.moved && e.type === 'pointerup' && pointers.size === 0) {
        const h = pick(e); if (h && pickCb) pickCb(h.userData.pick);
      }
    };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
    canvas.addEventListener('wheel', e => {
      e.preventDefault(); zoom = THREE.MathUtils.clamp(zoom * (e.deltaY > 0 ? 1.08 : 0.92), 0.55, 1.5); fitCamera();
    }, { passive: false });
    window.addEventListener('resize', () => resize());
    // 아이폰은 화면을 돌릴 때 resize를 화면이 다 바뀌기 전에 보내 판이 예전 크기로 남았다. 판 영역 크기가 실제로 바뀌면 다시 잰다.
    if (window.ResizeObserver) new ResizeObserver(() => resize()).observe(appEl);
  }

  /* ---------- 공개 API ---------- */
  return {
    mount(opts) {
      if (renderer) return;
      canvas = opts.canvas; appEl = opts.app; labelsEl = opts.labels;
      panelsEl = opts.panels || labelsEl;
      renderFace = opts.roomFace;
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
      renderer.outputEncoding = THREE.sRGBEncoding;
      renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      scene = new THREE.Scene();
      camera = new THREE.PerspectiveCamera(40, 1, 0.1, 200);
      scene.add(new THREE.HemisphereLight(0xfff1d0, 0x2a1a10, 0.85));
      const sun = new THREE.DirectionalLight(0xfff3dc, 0.9);
      sun.position.set(5, 16, 9); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
      Object.assign(sun.shadow.camera, { left: -13, right: 13, top: 13, bottom: -13, near: 1, far: 40 });
      sun.shadow.bias = -0.0004; scene.add(sun);
      world = new THREE.Group(); scene.add(world);
      tileGroup = new THREE.Group(); scene.add(tileGroup);
      tileGeo = new THREE.BoxGeometry(TW, TH, TD);
      clock = new THREE.Clock();
      bindInput(); resize();
    },
    update(state) {
      if (focus != null && (state.over !== S.over || state.n !== S.n || state.turn !== S.turn ||
          state.players[0]?.pending?.id !== S.players[0]?.pending?.id)) focusSeat(null);
      S = state; resize(false); sync3D();
    },
    setGuide(actor) {
      if (guide) scene.remove(guide.root);
      guide = actor;
      if (guide) scene.add(guide.root);
      wake();
    },
    locate(id, index = 0) {
      const m = id === 'deck' ? deckMeshes[index ? 'white' : 'black'] : id === 'slot' ? slotSprites[index] : tileMeshes.get(id);
      return m ? project(m.position) : null;
    },
    onPick(fn) { pickCb = fn; },
    onFocus(fn) { focusChanged = fn; },
    resetCam() { focusSeat(null); cam.az = 0; cam.pol = defaultPol; zoom = 1; fitCamera(); },
    setFit(f) { fit = f; fitCamera(); },
    setLabelMode(m) { labelMode = m; if (labelsEl) labelsEl.dataset.mode = m; if (S) sync3D(); },
    setGlyph(g) {
      glyph = g;
      // 면 머티리얼은 캐시되고 타일은 '바뀐 게 없으면 넘어간다'로 판단하므로 둘 다 풀어줘야 다시 그려진다
      matCache.clear();
      tileMeshes.forEach(m => { m.userData.key = ''; });
      sync3D();
    },
  };
}
if (window.THREE) window.Board3D = createBoard3D();
