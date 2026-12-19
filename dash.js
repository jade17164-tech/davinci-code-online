// 대시 한 명을 로비, 연습 대국, 실전 안내가 공유한다.
window.createDash = function(player) {
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  canvas.className = 'dash-model';
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const parts = {};
  let host, renderer, camera, world, loading, frame, last = 0, time = 0, step = 0;
  let nod = 0, gaze = 0, gesture = 0, volume = 0, frozen = false;
  let samples, lastSrc, table, root, up, target;
  let distance = 0, direction = .65, waveAmount = 0;
  let hitArea, helloUntil = 0, onLogin = false;
  let surpriseAt = -Infinity, sweat, gasp;
  let result, frown;
  const resultSeconds = 1.8;
  const confetti = [];
  const clamp = n => Math.max(0,Math.min(1,n));
  const sin = Math.sin;

  // 미리 녹음한 대사에서 1/30초마다 소리 크기를 구한다. 재생 환경의 볼륨은 바꾸지 않는다.
  async function readVoice() {
    const src = player.src;
    if (!src || src === lastSrc) return;
    lastSrc = src;
    samples = null;
    if (!window.OfflineAudioContext) return;
    try {
      const decoder = new OfflineAudioContext(1,1,24000);
      const bytes = await (await fetch(src)).arrayBuffer();
      const pcm = (await decoder.decodeAudioData(bytes)).getChannelData(0);
      const levels = new Float32Array(Math.ceil(pcm.length / 800));
      for (let i=0; i<pcm.length; i++) levels[Math.floor(i/800)] += pcm[i]*pcm[i];
      for (let i=0; i<levels.length; i++) levels[i] = clamp((Math.sqrt(levels[i]/800)-.009)*9);
      if (src === player.src) samples = levels;
    } catch { /* 디코더가 없는 기기에서는 재생 시간에 맞춘 기본 입 동작을 쓴다. */ }
  }
  player.addEventListener('loadstart',readVoice);

  // 마디의 양 끝을 관절 위치에 맞춘다. 몸을 기울여도 어깨와 골반이 떨어지지 않는다.
  function segment(mesh, from, to) {
    const delta = to.clone().sub(from);
    mesh.position.copy(from);
    mesh.scale.y = delta.length();
    mesh.quaternion.setFromUnitVectors(up, delta.normalize());
  }

  function limbs(t, lift, wave, stride, walking, beat) {
    const {Body, Wave, Hand} = parts;
    Wave.position.set(-1.45 - wave*.27, -.77 + wave*1.09 + .09*sin(t*4), .37);
    Wave.rotation.z = 2.92*(1-wave) + wave*(.31+.34*sin(t*12));
    Wave.rotation.y = .25*sin(t*3);
    Body.updateMatrix();
    for (const side of ['L','R']) {
      const sign = side === 'L' ? -1 : 1;
      const wrist = sign < 0 ? Wave : Hand;
      const shoulder = new THREE.Vector3(.88*sign,-.15,0).applyMatrix4(Body.matrix);
      const hip = new THREE.Vector3(.46*sign,-1.32,0).applyMatrix4(Body.matrix);
      const elbow = new THREE.Vector3(sign*(1.45+.16*wave),wrist.position.y*.48-.48,.1);
      segment(parts['Arm'+side], shoulder, elbow);
      segment(parts['Forearm'+side], elbow, wrist.position);

      const boot = parts['Boot'+side];
      const swing = sign*stride;
      const raise = Math.max(0,sign*sin(beat))*walking;
      boot.position.set(.59*sign, -2.18+.33*raise+.24*lift, swing);
      boot.rotation.x = -.3*raise + .13*lift;
      boot.rotation.z = .12*sign*lift;
      const knee = new THREE.Vector3(.57*sign,-1.78+.12*raise,.13+swing*.45+.32*raise+.19*lift);
      segment(parts['Thigh'+side], hip, knee);
      segment(parts['Shin'+side], knee, boot.position);
    }
  }

  // 중앙 더미와 양쪽 손패가 없는 탁자 왼쪽으로 걷는다.
  function advance(dt, project) {
    if (frozen) return;
    const still = reduced.matches;
    const destination = [1.25,-.15,1.85,2,.68,2.1,1.42,-.52,1.26,-.32,1.8][step] ?? 1;
    const z = root.position.z;
    const speed = Math.min(2.6,Math.abs(destination-z)*5);
    const dz = Math.sign(destination-z)*Math.min(speed*dt,Math.abs(destination-z));
    root.position.z = still ? destination : z+dz;
    distance += dz;
    const walk = still ? 0 : speed/2.6;
    const beat = distance*4.1;
    const intro = step === 1 && player.currentTime<2.55;
    const jumpTime = step === 9 ? player.currentTime-2.42 : -1;
    const lift = still ? 0 : 4*clamp(jumpTime/.64)*(1-clamp(jumpTime/.64));
    root.position.x = -4.51 + .16*sin(root.position.z) + .044*walk*sin(beat);
    root.position.y = 2.64*root.scale.y+.57*lift;
    const source = project(root.position);
    if (hitArea) {
      const height = Math.abs(project(root.position.clone().addScaledVector(up,1)).y-source.y);
      hitArea.style.width = Math.max(44,height*3.2)+'px';
      hitArea.style.height = Math.max(44,height*4.5)+'px';
      hitArea.style.left = source.x+'px';
      hitArea.style.top = source.y+height*.35+'px';
    }
    if (target) {
      const dx = target.x-source.x;
      const dy = target.y-source.y;
      const angle = Math.max(.1,Math.min(2.3,Math.atan2(dy,dx)+Math.PI/2));
      direction += (angle-direction)*(1-Math.exp(-dt*8));
    }
    const greet = intro || step === 0 || lift > .1 || time < helloUntil;
    waveAmount += ((greet ? 1 : 0)-waveAmount)*(1-Math.exp(-dt*9));
    pose(still ? 0 : dt, lift, waveAmount, walk, beat);
    const burst = time < helloUntil ? 1-(helloUntil-time)/1.16 : jumpTime/.95;
    confetti.forEach((star,i) => {
      star.visible = !still && burst>0 && burst<1;
      if (!star.visible) return;
      const side = i%2 ? 1 : -1;
      star.position.set(side*(.35+burst*(1.6-i*.18)),1.25+burst*(1.8+i*.52)-1.82*burst*burst,.1);
      star.rotation.z = side*burst*2;
      star.scale.setScalar((.82+i*.12)*sin(Math.PI*burst));
    });
  }

  function pose(dt, lift = 0, wave = 0, walking = 0, beat = 0) {
    time += dt;
    const t = time;
    const talking = !player.paused && !player.ended;
    const a = player.currentTime;
    const moving = !reduced.matches;
    const explaining = [4,5,7,8,9,12,13,14,15].includes(step);
    const found = [8,9,15].includes(step);
    const emphasis = talking && (step === 9 && a > 2 && a < 3.2 || step === 8 && a > 4
      || step === 5 && a > 3.7 || step === 15 && a < 1);
    const listen = step === 6 && talking;
    const blend = 1 - Math.exp(-dt*9);
    const amp = samples ? samples[Math.floor(a*30)] || 0 : .42+.32*sin(a*26);
    volume += ((talking && moving ? amp : 0)-volume)*(1-Math.exp(-dt*32));
    nod += ((emphasis ? 1 : 0)-nod)*blend;
    gesture += ((explaining && talking ? 1 : 0)-gesture)*blend;
    gaze += ((talking && (a%3.6) > 1 ? 1 : 0)-gaze)*blend;
    const {Body, Mouth, Hand, Spark, Finger, BrowL, BrowR, LookL, LookR, EyeL, EyeR} = parts;
    const age = t - surpriseAt;
    const startled = moving && step === 3 ? clamp(age/.12)*clamp((2.1-age)/.64) : 0;
    const shake = startled ? clamp((1.7-age)/.5) * sin(Math.max(0,age-.22)*12) : 0;
    Body.position.y = -.035 + .044*sin(t*2.8) + .095*nod;
    const beside = !table && host.getBoundingClientRect().left > innerWidth/2;
    const looking = beside ? -1 : 1;
    Body.rotation.y = .21 + .12*sin(t*1.55) + looking*gaze*.32 - (listen ? .19 : 0);
    Body.rotation.x = -.025 - .115*gesture + .05*volume + .044*sin(t*3.3);
    Body.rotation.z = .12 + .052*sin(t*1.9) + .12*nod + (listen ? .10 : 0);
    if (onLogin) {
      Body.rotation.z = -.05 + .052*sin(t*2);
      Body.rotation.y = .29 + .09*sin(t*1.6);
    }
    if (table) {
      Body.rotation.x -= .37;
      Body.rotation.y += .15;
      Body.position.y += walking*.09*Math.abs(sin(beat));
      Body.rotation.z += .095*walking*sin(beat) - lift*.22;
      if (time < helloUntil) {
        Body.rotation.y = .17;
        Body.rotation.z += .18*wave;
      }
    }
    const blink = Math.max(.055, clamp(Math.abs((t+1.25)%3.27-1.63)*10));
    EyeL.scale.y = blink;
    EyeR.scale.y = (found && nod > .74) || (table && helloUntil-time > .76)
      || (onLogin && moving && Math.abs(helloUntil-time-1.1)<.07) ? .1 : blink;
    LookL.position.x = LookR.position.x = .022 + looking*gaze*.107;
    LookL.position.y = LookR.position.y = -.055 + gesture*.051;
    BrowL.position.y = .65 + .044*volume + .10*nod;
    BrowR.position.y = .722 + .039*sin(t*3) + .063*gaze;
    Mouth.scale.y = .46 + volume*1.31;
    if (onLogin) {
      LookL.position.x = LookR.position.x = .02 + .086*sin(t*1.34);
      Mouth.scale.y = .69 + .23*wave;
    }
    Mouth.scale.x = 1.02 - volume*.20 + nod*.07;
    // 10 양옆에 조커를 놓으면 잠깐 놀란 뒤 손을 들어 주의를 환기한다.
    Body.position.y += startled * (.07 + .16 * Math.max(0,1-Math.abs(age-.21)*5));
    Body.rotation.y += .36*shake - .27*startled;
    Body.rotation.z += .095*shake - .18*startled;
    if (startled) EyeL.scale.y = EyeR.scale.y = 1 + .76*startled;
    LookL.scale.set(1-.31*startled,1-.59*startled,1);
    LookR.scale.copy(LookL.scale);
    BrowL.position.y += .27*startled;
    BrowR.position.y += .18*startled;
    BrowL.rotation.z = .56*startled;
    BrowR.rotation.z = -.58*startled;
    Mouth.visible = startled < .38;
    gasp.visible = !Mouth.visible;
    gasp.scale.set(.19,.125 + .09*startled + volume*.075,.032);
    sweat.visible = startled > 0;
    if (sweat.visible) {
      sweat.position.set(-1.08,1.39-.57*age,.45);
      sweat.scale.setScalar(1.28*startled);
    }
    Hand.rotation.z = -.05 + .094*sin(t*3.7) - gesture*.16 + .27*nod;
    Hand.rotation.y = -.28 + .24*sin(t*2.1);
    Hand.position.y = -.46 + .072*sin(t*3.4) + .18*gesture + .095*nod;
    Hand.position.x = 1.51 + .052*sin(t*2.6);
    if (table) {
      const indicate = step && step !== 6 && !lift;
      const point = indicate ? direction : .32;
      Hand.rotation.z = .04 - point + .065*sin(t*3.7);
      Hand.position.y = -.24+.32*Math.cos(point)+lift*.41;
      Hand.position.z = .43;
      Hand.rotation.x = -.55;
      Hand.rotation.y = .08;
      LookL.position.y = LookR.position.y = -.04+.047*Math.cos(point);
    } else {
      Hand.rotation.x = 0;
      Hand.rotation.z -= .16;
    }
    if (startled) {
      Hand.rotation.z += (.06 + .22*shake - Hand.rotation.z)*startled;
      Hand.position.y += .65*startled;
      LookL.position.x = LookR.position.x = .085;
    }
    limbs(t,lift,Math.max(wave,startled),walking*.34*Math.cos(beat),walking,beat);
    Finger.rotation.z = .065*sin(t*4.2);
    Spark.rotation.z = .28*sin(t*3.2)+nod*1.57;
    Spark.scale.setScalar(.72+.14*sin(t*4.1)+.27*gesture+.27*nod);
  }

  // 결과 동작은 첫 프레임부터 다시 계산해도 같은 자세가 나온다. 건너뛰면 마지막 자세만 그린다.
  function resultPose(t, won) {
    const {Body, Mouth, Hand, Spark, Finger, BrowL, BrowR, LookL, LookR, EyeL, EyeR} = parts;
    const ease = (a,b) => {
      const u = clamp((t-a)/(b-a));
      return u*u*(3-2*u);
    };
    const arc = (a,b) => {
      const u = clamp((t-a)/(b-a));
      return 4*u*(1-u);
    };
    gasp.visible = sweat.visible = false;
    frown.visible = !won;
    Spark.visible = Finger.visible = Mouth.visible = won;
    LookL.scale.set(1,1,1);
    LookR.scale.copy(LookL.scale);
    if (won) {
      // 살짝 웅크렸다 점프하고, 착지한 뒤에는 한쪽 눈을 찡긋하며 인사한다.
      const crouch = .15*arc(0,.18) + .18*arc(.76,1.02);
      const jump = arc(.18,.76);
      const cheer = ease(.10,.45);
      const wink = ease(1.06,1.15)-ease(1.35,1.48);
      root.position.y = .48*jump;
      Body.position.y = -.04-crouch;
      Body.rotation.set(-.04-.06*jump,.22-.37*jump,.1-.24*jump+.09*wink);
      BrowL.rotation.z = BrowR.rotation.z = 0;
      BrowL.position.y = .66+.08*jump;
      BrowR.position.y = .79+.11*jump-.08*wink;
      LookL.position.set(.042,-.043,.03);
      LookR.position.set(-.042,-.043,.03);
      EyeL.scale.y = 1+cheer*.16;
      EyeR.scale.y = EyeL.scale.y-.99*wink;
      Mouth.scale.set(1.1,.6+.74*cheer+.28*jump,1);
      Hand.rotation.set(0,-.22,-.56+.32*cheer+.14*wink);
      Hand.position.set(1.52,-.46+.56*cheer-crouch,.37);
      Finger.rotation.z = 0;
      Spark.rotation.z = Math.PI*cheer+.45*wink;
      Spark.scale.setScalar(.3+.67*cheer+.32*arc(.85,1.30));
      limbs(t,jump,cheer,0,0,0);
    } else {
      // 짧은 한숨에 맞춰 손과 시선을 내렸다가 천천히 고개를 든다.
      const sigh = ease(.02,.70);
      const recover = ease(.90,1.76);
      const dip = sigh-.68*recover;
      const blink = ease(.36,.51)-ease(.72,.94);
      root.position.y = 0;
      Body.position.y = -.06-.17*dip;
      Body.rotation.set(.07+.25*dip,.2-.38*dip,-.035-.095*sigh);
      BrowL.rotation.z = .59+.12*dip;
      BrowR.rotation.z = -.66-.1*dip;
      BrowL.position.y = .78-.04*dip;
      BrowR.position.y = .8-.04*dip;
      LookL.position.set(.04,-.06-.04*dip,.03);
      LookR.position.set(-.04,-.06-.04*dip,.03);
      EyeL.scale.y = EyeR.scale.y = .91-.84*blink;
      Hand.rotation.set(0,-.22,-1.05-1.72*sigh);
      Hand.position.set(1.5-.11*sigh,-.3-.49*sigh,.36);
      limbs(t,0,0,0,0,0);
    }
  }

  function render(now) {
    frame = 0;
    if (table || !host?.isConnected || !host.clientWidth || document.hidden || frozen) return;
    if (now-last >= 1000/32 || !last) {
      const size = Math.min(512,Math.ceil(host.clientWidth*Math.min(2.5, Math.max(1.5,devicePixelRatio))));
      if (canvas.width !== size) renderer.setSize(size,size,false);
      if (result) {
        const t = result.complete || result.skipped || reduced.matches ? resultSeconds :
          Math.min(resultSeconds, Math.max(0,(now-result.start)/1000));
        resultPose(t,result.won);
        result.complete = t >= resultSeconds;
      } else if (!reduced.matches || !last) {
        const dt = reduced.matches ? 0 : Math.min((now-last)/1000,.08);
        const greeting = onLogin ? (reduced.matches ? .8 : clamp((helloUntil-time)*3)) : 0;
        pose(dt, 0, greeting);
      }
      renderer.render(world,camera);
      if (result) {
        canvas.hidden = false;
        host.dataset.dashReady = 'true';
      }
      host.classList.add('dash-ready');
      last = now;
    }
    if (result ? !result.complete : !reduced.matches) frame = requestAnimationFrame(render);
  }

  function start() {
    if (host && !table && !frame && renderer && !frozen) {
      last = 0;
      frame = requestAnimationFrame(render);
    }
  }
  async function init() {
    const model = await new THREE.GLTFLoader().loadAsync('icons/dash.glb?v=walk');
    for (const name of ['Body','Mouth','Hand','Finger','Spark','BrowL','BrowR','LookL','LookR','EyeL','EyeR','Wave','ArmL','ArmR','ForearmL','ForearmR','BootL','BootR','ThighL','ThighR','ShinL','ShinR']) {
      parts[name] = model.scene.getObjectByName(name);
      if (!parts[name]) throw new Error(name);
    }
    world = new THREE.Scene();
    // 작은 화면에서도 손가락 경계와 눈의 하이라이트가 빛에 묻히지 않도록 한다.
    const adjusted = new Set();
    model.scene.traverse(node => {
      const m = node.material;
      if (!m || adjusted.has(m)) return;
      if (m.name === 'Glove') m.color.multiplyScalar(.58);
      if (m.name === 'Warm_ivory') m.color.multiplyScalar(.76);
      if (m.name === 'Onyx') m.roughness = .85;
      adjusted.add(m);
    });
    up = new THREE.Vector3(0,1,0);
    root = model.scene;
    sweat = new THREE.Group();
    const blue = new THREE.MeshStandardMaterial({color:0x72deff,roughness:.24});
    const tip = new THREE.Mesh(new THREE.ConeGeometry(.127,.32,16),blue);
    tip.position.y = .16;
    sweat.add(tip,new THREE.Mesh(new THREE.SphereGeometry(.127,16,12),blue));
    sweat.rotation.z = -.33;
    sweat.visible = false;
    parts.Body.add(sweat);
    // 놀랄 때만 둥글게 벌어지는 입. 같은 음성의 세기에 맞춰 세로 길이가 달라진다.
    const round = new THREE.SphereGeometry(1,20,14);
    gasp = new THREE.Mesh(round,new THREE.MeshBasicMaterial({color:0x6b2226}));
    const tongue = new THREE.Mesh(round,new THREE.MeshBasicMaterial({color:0xff8b77}));
    tongue.scale.set(.65,.28,.22);
    tongue.position.set(0,-.55,.81);
    const edge = new THREE.Mesh(new THREE.TorusGeometry(1,.112,8,24),new THREE.MeshBasicMaterial({color:0xffefd1}));
    gasp.add(tongue,edge);
    gasp.position.set(0,-.28,.376);
    gasp.visible = false;
    parts.Body.add(gasp);
    // 원래 미소의 아이보리색 곡선을 뒤집어 아쉬운 입 모양으로 쓴다.
    frown = parts.Mouth.getObjectByName('Teeth').clone();
    frown.name = 'Frown';
    frown.position.set(0,-.38,.36);
    frown.rotation.z = Math.PI-.23;
    frown.scale.set(.8,1.35,1);
    frown.visible = false;
    parts.Body.add(frown);
    root.traverse(mesh => { if (mesh.isMesh) mesh.castShadow = true; });
    for (let i=0; i<4; i++) {
      const star = parts.Spark.clone();
      star.visible = false;
      root.add(star);
      confetti.push(star);
    }
    world.add(root);
    camera = new THREE.OrthographicCamera(-2.73,2.73,2.26,-3.20,.1,30);
    camera.position.set(0,0,9);
    const sun = (color,energy,x,y,z) => {
      const light = new THREE.DirectionalLight(color,energy);
      light.position.set(x,y,z);
      world.add(light);
    };
    world.add(new THREE.HemisphereLight(0xfff8eb,0xffb16b,.69));
    sun(0xffedcb,1.19,-3,5,5);
    sun(0xffcb66,2.45,-4,1,-3);
    sun(0xb6d6ff,.64,3,2,2);
    renderer = new THREE.WebGLRenderer({canvas,alpha:true,antialias:true});
    renderer.outputEncoding = THREE.sRGBEncoding;
    if (table) enter();
    else start();
  }

  function enter() {
    target = null;
    root.scale.setScalar(.79);
    root.position.set(-4.5,2.64*.79,-3.06);
    distance = 0;
    table.setGuide({root,animate:advance});
    if (hitArea) hitArea.hidden = frozen || reduced.matches;
    host.classList.add('on-table');
  }
  function leave() {
    if (!table) return;
    table.setGuide(null);
    if (hitArea) hitArea.hidden = true;
    hitArea = null;
    helloUntil = 0;
    confetti.forEach(star => { star.visible=false; });
    table = null;
    host.classList.remove('on-table');
    if (root) {
      root.scale.setScalar(1);
      root.position.set(0,0,0);
      world.add(root);
    }
  }

  document.addEventListener('visibilitychange', () => { if (!document.hidden) start(); });
  reduced.addEventListener?.('change',start);
  const dash = {
    leave,
    surprise() { if (!reduced.matches) surpriseAt = time; },
    wave() {
      if ((table || onLogin) && !frozen && !reduced.matches) helloUntil = time + (onLogin ? 1.7 : 1.16);
    },
    aim(pos) { target = pos; },
    show(target, number = 0, nextTable = null, button = null) {
      result?.dispose();
      surpriseAt = -Infinity;
      step = number;
      if (!target) return;
      if (table !== nextTable) leave();
      if (host !== target) {
        host?.classList.remove('dash-ready');
        onLogin = target.id === 'auth-dash';
        helloUntil = onLogin ? time + 1.9 : 0;
        last = 0;
        host = target;
        host.appendChild(canvas);
      }
      frozen = false;
      if (button && root) button.hidden = reduced.matches;
      if (nextTable && !table) {
        hitArea = button;
        table = nextTable;
        if (root) enter();
      }
      if (!loading && window.THREE?.GLTFLoader) {
        loading = init().catch(() => { host?.classList.remove('dash-ready'); });
      }
      start();
    },
    pause(value) {
      frozen = value;
      if (hitArea) hitArea.hidden = value || reduced.matches;
      if (!frozen) start();
    }
  };

  // 새 WebGL 컨텍스트 없이 로그인·안내에 쓰던 대시를 잠시 결과 화면으로 옮긴다.
  window.mountResultDash = (container, outcome, {reducedMotion = false} = {}) => {
    dash.show(container);
    canvas.hidden = true;
    const playback = {
      start:performance.now(), won:outcome==='win', skipped:reducedMotion, complete:false,
      skip() {
        if (result !== playback || playback.complete) return;
        playback.skipped = true;
        last = 0;
        start();
      },
      dispose() {
        if (result !== playback) return;
        result = null;
        cancelAnimationFrame(frame);
        frame = 0;
        canvas.remove();
        canvas.hidden = false;
        host.classList.remove('dash-ready');
        delete host.dataset.dashReady;
        host = null;
        if (frown) {
          root.position.y = 0;
          frown.visible = false;
          parts.Finger.visible = parts.Spark.visible = parts.Mouth.visible = true;
        }
      }
    };
    result = playback;
    return playback;
  };
  return dash;
};
