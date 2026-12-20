// 대시와 도트가 로비, 튜토리얼, 실전에서 한 캔버스와 음성 재생기를 공유한다.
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
  let surpriseAt = -Infinity, correctAt = -Infinity, sweat, gasp;
  let result, frown, reaction, glasses, dot, dotLoading, crown;
  let actors, guidingDot = false, dotStart = 0;
  let lastStage, pivot;
  const inTour = () => host?.id === 'tour-cast';
  const resultSeconds = 1.8;
  const confetti = [];
  const clamp = n => Math.max(0,Math.min(1,n));
  const sin = Math.sin;

  // 결과와 튜토리얼의 대시가 같은 준비·도약·착지·윙크 동작을 쓴다.
  function arc(t, start, end) {
    const u = clamp((t-start)/(end-start));
    return 4*u*(1-u);
  }
  function ease(t, a, b) {
    const u = clamp((t-a)/(b-a));
    return u*u*(3-2*u);
  }
  // 입장 변환은 각자의 중심을 기준으로 한다. 말할 차례가 바뀌어도 다시 구르지 않는다.
  function addActor(actor) {
    const group = new THREE.Group();
    group.add(actor);
    actors.add(group);
  }
  function entrance(now) {
    const stage = table || host;
    for (const group of actors.children) {
      const actor = group.children[0];
      if (!actor.visible) {
        group.userData.arrival = null;
        continue;
      }
      if (lastStage !== stage || group.userData.arrival == null) group.userData.arrival = now;
      arrive(group, actor, now);
    }
    lastStage = stage;
  }
  function arrive(group, actor, now) {
    const roll = actor !== root;
    const duration = roll ? 580 : 450;
    const t = (now-group.userData.arrival)/duration;
    if (result || reduced.matches || t >= 1) {
      if (group.userData.arrival !== -Infinity) {
        group.position.set(0,0,0);
        group.rotation.set(0,0,0);
        group.scale.setScalar(1);
        group.userData.arrival = -Infinity;
      }
      return;
    }
    const travel = 1-ease(t,0,.76);
    const jump = arc(t,0,.72);
    const land = arc(t,.72,.89);
    const bounce = arc(t,.89,1);
    const size = 1-(roll ? .39 : .26)*travel-.13*jump;
    group.rotation.set(-.22*jump, (roll ? -.28 : .36)*travel,
      (roll ? 2*Math.PI : -.28)*travel + (roll ? -.09 : .08)*land);
    group.scale.set(size+.04*land,size-.08*land+.02*bounce,size);
    pivot.copy(actor.position);
    pivot.y -= .45*actor.scale.y;
    group.position.copy(pivot).multiply(group.scale).applyQuaternion(group.quaternion).negate().add(pivot);
    group.position.x -= (roll ? 1.12 : .5)*travel;
    group.position.y += (roll ? .17 : .41)*jump - .56*travel - .12*land + .05*bounce;
  }
  function victoryMotion(t) {
    return {
      crouch:.15*arc(t,0,.18) + .18*arc(t,.76,1.02),
      jump:arc(t,.18,.76),
      cheer:ease(t,.10,.45),
      wink:ease(t,1.06,1.15)-ease(t,1.35,1.48)
    };
  }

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
    // 다음 안내까지 1.3초인 일반 정답은 짧게, 마지막 한 장은 승리 속도 그대로.
    const age = (time - correctAt) * (step === 9 ? 1 : 1.5);
    const victory = !still && age < resultSeconds ? victoryMotion(age) : null;
    if (victory) victory.cheer *= 1 - ease(age,1.44,resultSeconds);
    const lift = victory?.jump || 0;
    root.position.x = -4.51 + .16*sin(root.position.z) + .044*walk*sin(beat);
    root.position.y = 2.64*root.scale.y + .96*lift;
    if (dot) guideDotPose();
    const source = project(root.position);
    if (hitArea) {
      const actor = guidingDot && dot ? dot.scene : root;
      const anchor = project(actor.position);
      const height = Math.abs(project(actor.position.clone().addScaledVector(up,1)).y-anchor.y);
      hitArea.style.width = Math.max(44,height*3.2)+'px';
      hitArea.style.height = Math.max(44,height*4.5)+'px';
      hitArea.style.left = anchor.x+'px';
      hitArea.style.top = anchor.y+height*.35+'px';
    }
    entrance(performance.now());
    if (target) {
      const dx = target.x-source.x;
      const dy = target.y-source.y;
      const angle = Math.max(.1,Math.min(2.3,Math.atan2(dy,dx)+Math.PI/2));
      direction += (angle-direction)*(1-Math.exp(-dt*8));
    }
    const greet = intro || step === 0 || time < helloUntil;
    waveAmount += ((greet ? 1 : 0)-waveAmount)*(1-Math.exp(-dt*9));
    pose(still ? 0 : dt, victory, waveAmount, walk, beat);
    const burst = time < helloUntil ? 1-(helloUntil-time)/1.16 : (age-.18)/.95;
    confetti.forEach((star,i) => {
      star.visible = !still && burst>0 && burst<1;
      if (!star.visible) return;
      const side = i%2 ? 1 : -1;
      star.position.set(side*(.35+burst*(1.6-i*.18)),1.25+burst*(1.8+i*.52)-1.82*burst*burst,.1);
      star.rotation.z = side*burst*2;
      star.scale.setScalar((.82+i*.12)*sin(Math.PI*burst));
    });
  }

  function pose(dt, victory = null, wave = 0, walking = 0, beat = 0) {
    const lift = victory?.jump || 0;
    time += dt;
    const t = time;
    const talking = !guidingDot && !player.muted && !player.paused && !player.ended;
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
      const indicate = step && step !== 6;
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
    Finger.rotation.z = .065*sin(t*4.2);
    Spark.rotation.z = .28*sin(t*3.2)+nod*1.57;
    Spark.scale.setScalar(.72+.14*sin(t*4.1)+.27*gesture+.27*nod);
    if (victory) {
      const {crouch, wink, cheer} = victory;
      wave = Math.max(wave,cheer);
      Body.position.y -= crouch;
      Body.rotation.y -= .37*lift;
      Body.rotation.z += .09*wink;
      BrowL.position.y += .08*lift;
      BrowR.position.y += .11*lift-.08*wink;
      EyeL.scale.y += .16*cheer;
      EyeR.scale.y = Math.max(.08, EyeR.scale.y+.16*cheer-.99*wink);
      Mouth.scale.y += .74*cheer+.28*lift;
      Hand.rotation.z += (-.24+.14*wink-Hand.rotation.z)*cheer;
      Hand.position.y += (.1+.41*lift-crouch-Hand.position.y)*cheer;
      Spark.rotation.z += Math.PI*cheer;
    }
    limbs(t,lift,Math.max(wave,startled),walking*.34*Math.cos(beat),walking,beat);
  }

  // 결과 동작은 첫 프레임부터 다시 계산해도 같은 자세가 나온다. 건너뛰면 마지막 자세만 그린다.
  function resultPose(t, won) {
    const {Body, Mouth, Hand, Spark, Finger, BrowL, BrowR, LookL, LookR, EyeL, EyeR} = parts;
    gasp.visible = sweat.visible = false;
    frown.visible = !won;
    frown.scale.y = 1.35;
    Spark.visible = Finger.visible = Mouth.visible = won;
    LookL.scale.set(1,1,1);
    LookR.scale.copy(LookL.scale);
    if (won) {
      // 살짝 웅크렸다 점프하고, 착지한 뒤에는 한쪽 눈을 찡긋하며 인사한다.
      const {crouch, jump, cheer, wink} = victoryMotion(t);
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
      Spark.scale.setScalar(.3+.67*cheer+.32*arc(t,.85,1.30));
      limbs(t,jump,cheer,0,0,0);
    } else {
      // 짧은 한숨에 맞춰 손과 시선을 내렸다가 천천히 고개를 든다.
      const sigh = ease(t,.02,.70);
      const recover = ease(t,.90,1.76);
      const dip = sigh-.68*recover;
      const blink = ease(t,.36,.51)-ease(t,.72,.94);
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

  function dashQuietPose() {
    // 눈을 감았을 때도 작은 모바일 화면에서 웃는 눈이 또렷하게 보이도록 한다.
    if (parts.smileEyes) parts.smileEyes.forEach(eye => { eye.visible = false; });
    if (player.dataset.line !== 'quiet') return;
    const t = reduced.matches ? 2.9 : player.dataset.silentAt ?
      (performance.now() - Number(player.dataset.silentAt)) / 1000 : player.currentTime;
    const {Body, BrowL, BrowR, Mouth, EyeL, EyeR, LookL, LookR, Hand, Finger, Spark} = parts;
    const ask = arc(t, .32, 1.23);
    const laugh = arc(t, 1.23, 1.47) + .85 * arc(t, 1.47, 1.73);
    const lift = ease(t, 1.76, 2.56);
    const hush = ease(t, 2.43, 2.78);
    const wink = ease(t, 2.46, 2.63) - ease(t, 3.04, 3.17);
    if (!parts.smileEyes) {
      const curve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(-.307,0,0), new THREE.Vector3(0,.248,0), new THREE.Vector3(.307,0,0));
      const arcMesh = new THREE.TubeGeometry(curve, 20, .043, 8, false);
      const ivory = new THREE.MeshBasicMaterial({color:0xffefc6});
      parts.smileEyes = [EyeL, EyeR].map(eye => {
        const closed = new THREE.Mesh(arcMesh, ivory);
        closed.position.set(eye.position.x, eye.position.y - .055, .407);
        Body.add(closed);
        return closed;
      });
    }
    Body.position.y += .10 * laugh;
    Body.rotation.z += .17 * ask - .07 * laugh - .23 * lift;
    Body.rotation.x -= .12 * laugh;
    Body.rotation.y *= 1 - .79 * lift;
    BrowL.position.y += .16 * ask + .11 * laugh + .05 * hush;
    BrowR.position.y += .06 * ask - .09 * wink;
    EyeL.scale.y = Math.max(.08, EyeL.scale.y + .28 * ask - .9 * laugh + .21 * lift);
    EyeR.scale.y = Math.max(.075, EyeR.scale.y + .24 * ask - .9 * laugh - wink);
    const happy = ease(t, 1.24, 1.35) - ease(t, 1.60, 1.75);
    for (const [i, eye] of [EyeL, EyeR].entries()) {
      const amount = Math.max(happy, i === 1 ? wink : 0);
      const closed = parts.smileEyes[i];
      closed.visible = amount > .35;
      closed.scale.y = amount;
      if (closed.visible) eye.scale.y = .001;
    }
    LookL.position.x = .05 * (1 - lift);
    LookR.position.x = -.035;
    Mouth.scale.y = (Mouth.scale.y + .72 * laugh) * (1 - .32 * hush);
    Mouth.scale.x += .12 * laugh - .19 * hush;
    Spark.scale.multiplyScalar(1 - ease(t, 1.75, 2.06));
    Finger.rotation.z *= 1 - lift;

    // 검지 끝보다 조금 아래가 입술의 중앙을 지나게 한다. 이동 중 장갑은 타일 앞을 지난다.
    Body.updateMatrix();
    const lip = new THREE.Vector3(0, -.28, .38).applyMatrix4(Body.matrix);
    const wrist = new THREE.Vector3(lip.x - .022, lip.y - .84, lip.z + .34);
    Hand.position.lerp(wrist, lift);
    Hand.position.y += .11 * laugh - .14 * Math.sin(lift * Math.PI);
    Hand.position.z = .36 + .38 * ease(t, 1.76, 2.02) + .12 * Math.sin(lift * Math.PI);
    Hand.rotation.z += (.096 - Hand.rotation.z) * lift;
    Hand.rotation.x = -.065 * lift;
    Hand.rotation.y *= 1 - lift;
    const shoulder = new THREE.Vector3(.88, -.15, 0).applyMatrix4(Body.matrix);
    const elbow = new THREE.Vector3(1.45 - .46 * lift, Hand.position.y * .48 - .48 - .32 * lift, .1 + .55 * lift);
    segment(parts.ArmR, shoulder, elbow);
    segment(parts.ForearmR, elbow, Hand.position);
  }

  function addGlasses() {
    const rig = new THREE.Group();
    parts.Body.add(rig);
    const frame = new THREE.MeshPhongMaterial({color:0xffc33d, specular:0xfff7cb, shininess:28});
    const lens = new THREE.MeshBasicMaterial({color:0x00bfff, transparent:true, opacity:.24});
    const shine = new THREE.MeshBasicMaterial({color:0xe4fbff});
    function piece(geo,mat,x,y,z) {
      const mesh = new THREE.Mesh(geo,mat);
      mesh.position.set(x,y,z);
      rig.add(mesh);
      return mesh;
    }
    for (const side of [1,-1]) {
      piece(new THREE.TorusGeometry(.376,.055,12,40),frame,side*.437,.312,.511);
      piece(new THREE.CircleGeometry(.37,36),lens,side*.437,.312,.50);
      piece(new THREE.BoxGeometry(.27,.11,.12),frame,side*.92,.325,.49);
      piece(new THREE.TorusGeometry(.29,.019,6,15,.69),shine,side*.437,.31,.53).rotation.z=1.76;
    }
    piece(new THREE.BoxGeometry(.215,.08,.12),frame,0,.348,.51);
    return rig;
  }
  // 로비, 안내, 실전, 결과 화면이 같은 도트 모델과 애니메이션을 쓴다.
  function prepareDot() {
    if (dot || !renderer) return;
    return dotLoading ||= loadDot().catch(() => {}).finally(() => { dotLoading = null; });
  }
  async function loadDot() {
    const {scene, animations} = await new THREE.GLTFLoader().loadAsync('icons/dot.glb?v=1');
    const mouth = scene.getObjectByName('Mouth');
    if (!mouth || !animations.length) return;
    const adjusted = new Set();
    scene.traverse(mesh => {
      if (mesh.isMesh) mesh.castShadow = true;
      const {material} = mesh;
      if (!material || adjusted.has(material)) return;
      if (material.name === 'Pearl' || material.name === 'Glove') material.color.multiplyScalar(.58);
      adjusted.add(material);
    });
    // 발은 펠트에 붙인 채 허리를 기준으로 상체와 두 팔만 함께 기울인다.
    const boot = scene.getObjectByName('BootL');
    const soleHeight = -new THREE.Box3().setFromObject(boot).min.y;
    const waist = new THREE.Group(), torso = new THREE.Group();
    waist.position.y = -1.34;
    torso.position.y = -waist.position.y;
    boot.parent.add(waist);
    waist.add(torso);
    for (const name of ['Body','ArmL','ArmR','ForearmL','ForearmR','Hand','Wave']) {
      torso.add(scene.getObjectByName(name));
    }
    scene.visible = false;
    scene.position.y = -.22;
    const mixer = new THREE.AnimationMixer(scene);
    mixer.clipAction(animations[0]).play();
    addActor(scene);
    const face = {};
    for (const name of ['Beret','EyeL','EyeR','LookL','LookR','LidR','BrowL','BrowR']) {
      face[name] = scene.getObjectByName(name);
    }
    const pout = mouth.getObjectByName('Smile').clone();
    pout.rotation.z = Math.PI;
    pout.scale.set(.82,.52,1);
    pout.position.set(0,-.39,.36);
    pout.visible = false;
    mouth.parent.add(pout);
    dot = {scene, mouth, mixer, waist, soleHeight, face, pout};
    // 로딩 도중 건너뛰거나 다른 화면으로 옮겼다면 화자를 바꾸지 않는다.
    if (table || inTour()) selectGuide(guidingDot, true);
  }

  function selectGuide(isDot, refresh = false) {
    if (isDot === guidingDot && !refresh) return;
    guidingDot = isDot;
    if (!renderer) return;
    const paired = !!table || inTour();
    if (paired) prepareDot();
    root.visible = true;
    if (dot) dot.scene.visible = paired;
    if (refresh || isDot) dotStart = performance.now();
    last = 0;
    start();
  }
  function guideDotPose() {
    const t = (performance.now()-dotStart)/1000;
    const speaking = guidingDot && !player.muted && !player.paused && !player.ended;
    const still = reduced.matches;
    // 인사가 끝나도 입 모양은 남은 대사의 실제 음량을 따라간다.
    dot.mixer.setTime(still ? .65 : Math.min(1.88,t));
    if (!still) {
      const amp = speaking ? (samples?.[Math.floor(player.currentTime*30)] ?? .35) : 0;
      dot.mouth.scale.y = .72 + amp;
    }
    const body = dot.scene;
    const sway = still ? 0 : .03*sin(3*t);
    if (table) {
      body.scale.setScalar(.76);
      body.position.set(4.48,dot.soleHeight*body.scale.y,1.04);
      body.rotation.set(0,-.25,0);
      dot.waist.rotation.set(-.30,0,sway);
    } else {
      body.position.y = -.22 + sway;
      body.rotation.z = sway;
    }
  }

  // 원형 띠의 윗단을 세워 정면에는 세 봉우리가 보이게 한다.
  function makeCrown() {
    const rig = new THREE.Group();
    const gold = new THREE.MeshPhongMaterial({
      color:0xffaf18, emissive:0x6c3403, specular:0xfff1a4, shininess:22, side:THREE.DoubleSide
    });
    const trim = new THREE.MeshPhongMaterial({color:0xffda54, emissive:0x84430a, specular:0xfff6cb});
    const band = new THREE.CylinderGeometry(.79,.62,1,48,1,true);
    const vertices = band.attributes.position;
    const bead = new THREE.SphereGeometry(.085,12,8);
    for (let i=0; i<vertices.count; i++) {
      if (vertices.getY(i) < 0) {
        vertices.setY(i,0);
        continue;
      }
      const z = vertices.getZ(i);
      const height = .32 + Math.pow(Math.abs(Math.cos(i*Math.PI/12)),3)*(.32+.21*z);
      vertices.setY(i,height);
      if (i%12===0 && i<48) {
        const pearl = new THREE.Mesh(bead,trim);
        pearl.position.fromBufferAttribute(vertices,i);
        rig.add(pearl);
      }
    }
    band.computeVertexNormals();
    const rim = new THREE.Mesh(new THREE.TorusGeometry(.636,.063,8,40),trim);
    rim.rotation.x = Math.PI/2;
    rim.position.y = .052;
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(.165),
      new THREE.MeshPhongMaterial({color:0xea163e, emissive:0x700322, specular:0xffceda, flatShading:true}));
    gem.scale.set(.86,1.2,.82);
    gem.position.set(0,.34,.72);
    rig.add(new THREE.Mesh(band,gold),rim,gem);
    rig.scale.z = .78;
    return rig;
  }

  // 고개를 숙일 때 모자에서 미끄러진 뒤에는 머리와 독립된 궤적으로 떨어진다.
  function dropCrown(t) {
    const side = result.isDot ? -1 : 1; // 도트의 돋보기를 피해 반대쪽으로
    if (!result.release) {
      const slip = ease(t,.12,.46);
      crown.position.x = (result.isDot ? -.13 : 0) + side*.78*slip;
      crown.position.z = .34*slip;
      crown.rotation.z = -side*.25*slip;
      if (t < .42) return;
      world.attach(crown);
      result.release = {position:crown.position.clone(), rotation:crown.rotation.clone()};
    }
    const {position,rotation} = result.release;
    const fall = clamp((t-.42)/.56);
    const bounce = arc(t,.98,1.29);
    const settle = ease(t,.98,1.36);
    const roll = ease(t,.42,.98);
    // 시간 기준으로 계산해 건너뛰거나 프레임이 빠져도 같은 위치에서 멈춘다.
    crown.position.set(
      position.x + (side*1.35-position.x)*fall + side*.09*settle,
      position.y + (-2.16-position.y)*fall*fall + .36*bounce - .39*settle,
      position.z + (1.42-position.z)*roll
    );
    crown.rotation.set(
      rotation.x + (.15-rotation.x)*roll - .25*bounce,
      rotation.y + (side*.18-rotation.y)*roll,
      rotation.z + (-side*1.02-rotation.z)*roll + side*(.84*settle+.29*bounce)
    );
  }

  function dotResultPose(t, won) {
    const {scene, mixer, waist, mouth, pout, face} = dot;
    const {EyeL, EyeR, LookL, LookR, LidR, BrowL, BrowR} = face;
    // 승리 때만 원본 손 인사를 재생한다. 패배 때는 돋보기를 내린 자세에서 고개를 숙인다.
    mixer.setTime(won ? Math.min(t,1.26) : .1);
    mouth.visible = won;
    pout.visible = !won;
    if (won) {
      const {crouch, jump, cheer, wink} = victoryMotion(t);
      scene.position.y = .5*jump;
      waist.position.y = -1.34-crouch;
      waist.rotation.set(-.08*jump, .24*jump, .095*jump);
      EyeR.scale.y = Math.max(.001,1-wink);
      LidR.scale.setScalar(Math.max(.001,wink));
      mouth.scale.y = .75+.43*cheer+.26*jump;
    } else {
      const dip = ease(t,.02,.70)-.68*ease(t,.90,1.76);
      const blink = ease(t,.35,.5)-ease(t,.73,.93);
      waist.rotation.set(.12+.24*dip,0,-.045*dip);
      waist.position.y = -1.34-.12*dip;
      EyeL.scale.y = EyeR.scale.y = .9-.82*blink;
      LookL.position.y = LookR.position.y = -.054-.053*dip;
      BrowL.rotation.z = .34+.15*dip;
      BrowR.rotation.z = -BrowL.rotation.z;
    }
  }

  function resetReaction() {
    if (!reaction) return;
    if (reaction.line === 'dot') {
      dot.scene.visible = false;
      root.visible = true;
    }
    reaction = null;
    if (glasses) glasses.visible = false;
    parts.smileEyes?.forEach(eye => { eye.visible = false; });
    if (!frown) return;
    frown.visible = false;
    root.position.y = 0;
    parts.Hand.position.z = .36;
    parts.Finger.visible = parts.Spark.visible = parts.Mouth.visible = true;
  }
  function matchPose(now, dt) {
    const {line, motion, start} = reaction;
    const elapsed = reduced.matches ? resultSeconds : (now-start)/1000;
    if (line === 'dot') {
      const speaking = !player.paused && !player.ended;
      const t = speaking ? player.currentTime : elapsed;
      dot.mixer.setTime(reduced.matches ? .65 : Math.min(1.88, t));
      if (speaking && !reduced.matches) dot.mouth.scale.y = .64 + (samples?.[Math.floor(t*30)] ?? .35);
      return;
    }
    if (line === 'glasses' || line === 'punch') {
      glasses ||= addGlasses();
      glasses.visible = true;
    }
    if (line === 'quiet' || motion === 'watch') {
      pose(dt);
      if (line === 'quiet') dashQuietPose();
      return;
    }
    resultPose(elapsed, motion === 'win');
    if (reduced.matches || player.paused || player.ended) return;
    const level = samples?.[Math.floor(player.currentTime*30)] || 0;
    if (motion === 'win') parts.Mouth.scale.y = .66 + level;
    else frown.scale.y = 1.35 + level*.62;
  }

  function render(now) {
    frame = 0;
    if (table || !host?.isConnected || !host.clientWidth || document.hidden || frozen) return;
    if (result && !result.ready) return;
    if (now-last >= 1000/32 || !last) {
      // 로비에서는 한 카메라를 좌우로 넓혀 말풍선 양 끝에 한 명씩 놓는다.
      const paired = inTour();
      const height = paired ? host.clientHeight : host.clientWidth;
      if (!height) return;
      const size = Math.min(512,Math.ceil(height*Math.min(2.5, Math.max(1.5,devicePixelRatio))));
      const width = Math.round(size * host.clientWidth / height);
      if (canvas.width !== width || canvas.height !== size) {
        renderer.setSize(width,size,false);
        camera.right = (camera.top - camera.bottom) * width / (2*size);
        camera.left = -camera.right;
        camera.updateProjectionMatrix();
      }
      const side = camera.right - (camera.top - camera.bottom)/2;
      root.position.x = -side;
      if (dot) dot.scene.position.x = side;
      if (result) {
        const t = result.complete || result.skipped || reduced.matches ? resultSeconds :
          Math.min(resultSeconds, Math.max(0,(now-result.start)/1000));
        if (result.isDot) dotResultPose(t,result.won);
        else resultPose(t,result.won);
        if (!result.won) dropCrown(t);
        result.complete = t >= resultSeconds;
      } else if (reaction) {
        matchPose(now, reduced.matches ? 0 : Math.min((now-last)/1000,.08));
      } else if (!reduced.matches || !last) {
        const dt = reduced.matches ? 0 : Math.min((now-last)/1000,.08);
        const greeting = (onLogin || paired) ? (reduced.matches ? .8 : clamp((helloUntil-time)*3)) : 0;
        pose(dt, null, greeting);
      }
      if (paired && dot) guideDotPose();
      entrance(now);
      renderer.render(world,camera);
      if (paired && dot) host.classList.add('dot-ready');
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
    actors = new THREE.Group();
    pivot = new THREE.Vector3();
    addActor(root);
    world.add(actors);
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
    else selectGuide(guidingDot, true);
  }

  function enter() {
    target = null;
    root.scale.setScalar(.79);
    root.position.set(-4.5,2.64*.79,-3.06);
    distance = 0;
    table.setGuide({root:actors,animate:advance});
    selectGuide(guidingDot, true);
    if (hitArea) hitArea.hidden = frozen || reduced.matches;
    host.classList.add('on-table');
  }
  function leave() {
    if (!table) return;
    lastStage = null;
    table.setGuide(null);
    if (hitArea) hitArea.hidden = true;
    hitArea = null;
    helloUntil = 0;
    correctAt = -Infinity;
    confetti.forEach(star => { star.visible=false; });
    table = null;
    if (dot) {
      dot.waist.rotation.set(0,0,0);
      dot.scene.position.set(0,-.22,0);
      dot.scene.rotation.set(0,0,0);
      dot.scene.scale.setScalar(1);
    }
    selectGuide(false, true);
    host.classList.remove('on-table');
    if (root) {
      root.scale.setScalar(1);
      root.position.set(0,0,0);
      world.add(actors);
    }
  }

  document.addEventListener('visibilitychange', () => { if (!document.hidden) start(); });
  reduced.addEventListener?.('change',start);
  new ResizeObserver(() => { if (inTour() || (result && !result.complete)) start(); }).observe(canvas);
  // 어절을 미리 배치해 줄바꿈과 말풍선 크기를 유지한다. 시점은 각 음원의 발화 시작(ms)이다.
  let caption;
  function finishCaption() {
    if (!caption) return;
    cancelAnimationFrame(caption.frame);
    for (const word of caption.words) word.style.opacity = '1';
    caption = null;
  }
  function revealWords() {
    if (!caption) return;
    cancelAnimationFrame(caption.frame);
    if (player.muted || reduced.matches || player.ended || player.error) return finishCaption();
    if (player.paused) return;
    // 짧은 페이드의 중간이 단어의 첫 소리에 오도록 한다. 버퍼링 동안에는 진행하지 않는다.
    const now = player.currentTime * 1000 + 45;
    while (caption.starts[caption.index] <= now) {
      const word = caption.words[caption.index++];
      word.style.opacity = '1';
      word.animate([{opacity:0}, {opacity:1}], {duration:95, easing:'ease-out'});
    }
    if (caption.index === caption.words.length) caption = null;
    else caption.frame = requestAnimationFrame(revealWords);
  }
  function showCaption(el, text, starts) {
    finishCaption();
    const parts = text.split(' ');
    if (!starts || starts.length !== parts.length || player.muted || reduced.matches) {
      el.textContent = text;
      return;
    }
    const words = parts.map((part,i) => {
      const word = document.createElement('span');
      word.textContent = (i ? ' ' : '') + part;
      word.style.opacity = '0';
      return word;
    });
    el.replaceChildren(...words);
    caption = {words, starts, index:0};
    if (player.readyState >= 2) revealWords();
  }
  player.addEventListener('playing', revealWords);
  player.addEventListener('ended', finishCaption);
  player.addEventListener('error', finishCaption);
  player.addEventListener('volumechange', () => { if (player.muted) finishCaption(); });

  const dash = {
    showCaption, finishCaption, selectGuide,
    get dotReady() { return !!dot; },
    react(target, motion, line) {
      dash.show(target, line === 'tight' ? 6 : 4);
      if (line === 'glasses') prepareDot();
      if (line === 'dot') {
        root.visible = false;
        dot.scene.visible = true;
      }
      reaction = {motion, line, start:performance.now()};
      last = 0;
    },
    stopReaction() {
      if (!reaction) return;
      resetReaction();
      lastStage = null;
      dash.pause(true);
    },
    leave,
    surprise() { if (!reduced.matches) surpriseAt = time; },
    celebrate() {
      if (reduced.matches || frozen) return;
      if (table) {
        helloUntil = 0;
        correctAt = time;
      } else {
        host?.animate?.([{transform:'none'}, {transform:'translateY(-12%)'}, {transform:'none'}],
          {duration:560, easing:'ease-in-out'});
      }
    },
    wave() {
      if (guidingDot && !frozen && !reduced.matches) dotStart = performance.now();
      else if ((table || onLogin || inTour()) && !frozen && !reduced.matches) helloUntil = time + (onLogin ? 1.7 : 1.16);
    },
    aim(pos) { target = pos; },
    show(target, number = 0, nextTable = null, button = null) {
      resetReaction();
      result?.dispose();
      surpriseAt = -Infinity;
      correctAt = -Infinity;
      step = number;
      if (!target) return;
      if (table !== nextTable) leave();
      if (host !== target) {
        host?.classList.remove('dash-ready','dot-ready');
        onLogin = target.id === 'auth-dash';
        helloUntil = onLogin ? time + 1.9 : 0;
        last = 0;
        host = target;
        host.appendChild(canvas);
        selectGuide(false, true);
      } else if (guidingDot && !table && !inTour()) selectGuide(false);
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

  // 모델이 준비되기 전에 건너뛰거나 다음 판으로 넘어갈 수 있다.
  async function prepareResult(playback, character) {
    if (!renderer) await loading;
    if (!renderer || result !== playback) return;
    if (character === 'dot' && !dot) await prepareDot();
    if (result !== playback || (character === 'dot' && !dot)) return;
    const isDot = character === 'dot';
    playback.isDot = isDot;
    root.visible = !isDot;
    if (dot) {
      dot.scene.visible = isDot;
      dot.scene.position.y = 0;
    }
    crown ||= makeCrown();
    const head = isDot ? dot.face.Beret : parts.Body;
    head.add(crown);
    crown.scale.set(1,1,.78);
    crown.rotation.set(0,0,0);
    crown.position.set(isDot ? -.13 : 0,isDot ? .51 : 1.36,0);
    // 신발 높이는 고정하고, 패배 때는 왕관이 내려앉을 자리를 남긴다.
    const scale = isDot ? .82 : .89;
    actors.scale.setScalar(scale);
    actors.position.set(playback.won ? 0 : isDot ? .17 : -.17, -2.63*(1-scale), 0);
    playback.ready = true;
    last = 0;
    start();
  }
  window.mountResultDash = (container, outcome, {reducedMotion = false, character = 'dash'} = {}) => {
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
        if (crown?.parent) crown.parent.remove(crown);
        if (actors) {
          actors.scale.setScalar(1);
          actors.position.set(0,0,0);
        }
        if (playback.isDot) {
          dot.scene.visible = false;
          dot.scene.position.y = -.22;
          dot.waist.position.y = -1.34;
          dot.waist.rotation.set(0,0,0);
          dot.face.BrowL.rotation.z = dot.face.BrowR.rotation.z = 0;
          dot.pout.visible = false;
          dot.mouth.visible = true;
          dot.mixer.setTime(0);
        }
        if (frown) {
          root.visible = true;
          root.position.y = 0;
          frown.visible = false;
          parts.Finger.visible = parts.Spark.visible = parts.Mouth.visible = true;
        }
      }
    };
    result = playback;
    prepareResult(playback,character);
    return playback;
  };
  return dash;
};
