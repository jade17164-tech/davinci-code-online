import {ROLL_MS} from './dice-order.js';

// BoxGeometry 면 순서 +X,-X,+Y,-Y,+Z,-Z. 마주 보는 눈은 합이 7.
export const FACES = [3,4,1,6,2,5];
const TURN = [null,[0,0],[1,0],[0,1],[0,-1],[-1,0],[2,0]];
const HITS = [.35,.59,.76,.88,.96];
export function landing(T, value, yaw) {
  const [x,z]=TURN[value];
  return new T.Quaternion().setFromEuler(new T.Euler(-x*Math.PI/2,yaw,z*Math.PI/2,'YXZ'));
}

// 회전한 둥근 모서리까지 고려해, 튀는 중에도 큐브가 바닥을 뚫지 않게 한다.
export function travel(T, die, t) {
  const {mesh,shadow,x,z,yaw,value,sign}=die;
  const q=landing(T,value || 1,yaw);
  const time=[0,...HITS,1];
  const i=HITS.filter(h=>h<=t).length;
  const u=(t-time[i])/(time[i+1]-time[i]);
  const height=i===0 ? 1.55*(1-u*u) : 4*u*(1-u)*[0,.46,.19,.07,.022,0][i];
  const spin=(1-t)**2;
  const angle=sign*(spin*11.8 + (i>=3 ? .038*Math.sin(2*Math.PI*u)*(5-i) : 0));
  mesh.quaternion.setFromEuler(new T.Euler(angle,angle*.39,-sign*angle*.57)).multiply(q);
  const m=new T.Matrix4().makeRotationFromQuaternion(mesh.quaternion).elements;
  const support=.36*(Math.abs(m[1])+Math.abs(m[5])+Math.abs(m[9]))+.14;
  mesh.position.set(x+sign*spin*.55,support+height,z+spin*1.85);
  shadow.position.set(mesh.position.x+.035,0,mesh.position.z+.05);
  shadow.scale.setScalar(1.68+height*.46);
  shadow.material.opacity=.74/(1+height*3);
}

// 바닥과 닿는 프레임에서만 소리를 낸다. 여러 개가 동시에 튀어도 볼륨이 겹치지 않게 한다.
export function diceSound(ctx, impulse) {
  const at=ctx.currentTime;
  const n=Math.floor(ctx.sampleRate*.126);
  const buf=ctx.createBuffer(1,n,ctx.sampleRate);
  const dst=buf.getChannelData(0);
  // 첫 충격 뒤 다른 모서리가 따라 닿는다. 약해진 마지막 충격에는 잔향만 둔다.
  const contacts=[[0,1],[.012+Math.random()*.011,.56],[.04+Math.random()*.028,.32]];
  for(const [delay,gain] of contacts) {
    if(impulse<.16 && delay>.03) break;
    const pitch=.78+Math.random()*.44;
    let noise=0;
    const offset=Math.floor(delay*ctx.sampleRate);
    for(let i=0;i<n-offset;i++){
      const t=i/ctx.sampleRate, phase=2*Math.PI*pitch*t;
      const sample=Math.random()*2-1;
      noise=noise*.54+sample*.46;
      const click=(.74*noise+.11*sample)*Math.exp(-t*260);
      const edge=(.24*Math.sin(phase*1242)+.19*Math.sin(phase*2741)+.1*Math.sin(phase*3879))*Math.exp(-t*415);
      const wood=(.16*Math.sin(phase*315)+.075*Math.sin(phase*193))*Math.exp(-t*114);
      dst[i+offset]+=impulse*gain*(click+edge+wood)*Math.min(1,t*12000);
    }
  }
  const src=ctx.createBufferSource();
  src.buffer=buf;
  src.connect(ctx.destination);
  src.start(at);
}

function paper(T,n,gold) {
  const c=document.createElement('canvas');
  c.width=c.height=256;
  const g=c.getContext('2d');
  g.fillStyle=gold?'#ffcd68':'#fff7e1';
  g.fillRect(0,0,256,256);
  if (!n) {
    g.font='bold 172px Georgia';
    g.textAlign='center';
    g.fillStyle='#75512b';
    g.fillText('?',128,185);
  } else {
    const dots=n%2 ? [[0,0]] : [];
    if(n>=2) dots.push([-1,-1],[1,1]);
    if(n>=4) dots.push([1,-1],[-1,1]);
    if(n===6) dots.push([-1,0],[1,0]);
    for(const [a,b] of dots){
      const x=128+a*59,y=128+b*59,r=n===1?38:23;
      for(const [dy,col] of [[3,'#fff9dc'],[0,n===1?'#c23423':'#14222c']]){
        g.beginPath();g.arc(x,y+dy,r,0,Math.PI*2);g.fillStyle=col;g.fill();
      }
    }
  }
  return new T.CanvasTexture(c);
}

export function makeTable(el,play) {
  const T=window.THREE;
  const canvas=el.querySelector('canvas');
  const renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:true});
  renderer.setPixelRatio(Math.min(2,window.devicePixelRatio || 1));
  renderer.setSize(540,450,false);
  const scene=new T.Scene();
  const camera=new T.OrthographicCamera(-3.6,3.6,3,-3,.1,50);
  camera.position.set(0,9,5.7);
  camera.lookAt(0,.24,0);
  camera.updateMatrixWorld();
  scene.add(new T.HemisphereLight(0xfff9e9,0x826240,.79));
  for(const [x,y,z,power] of [[-3,7,3,.51],[2,3,-4,.38]]){
    const l=new T.DirectionalLight(0xfff4da,power);
    l.position.set(x,y,z);scene.add(l);
  }
  const cube=new T.BoxGeometry(1,1,1,12,12,12);
  const {position,normal}=cube.attributes;
  const v=new T.Vector3(),core=v.clone();
  for(let i=0;i<position.count;i++){
    v.fromBufferAttribute(position,i);
    core.copy(v).clampScalar(-.36,.36);
    v.sub(core).normalize();
    normal.setXYZ(i,v.x,v.y,v.z);
    v.multiplyScalar(.14).add(core);
    position.setXYZ(i,v.x,v.y,v.z);
  }
  const plane=new T.PlaneGeometry(1,1);
  const shade=document.createElement('canvas');shade.width=shade.height=128;
  const g=shade.getContext('2d');
  const gradient=g.createRadialGradient(64,64,15,64,64,64);
  gradient.addColorStop(0,'#001310');gradient.addColorStop(1,'#00131000');
  g.fillStyle=gradient;g.fillRect(0,0,128,128);
  const map=new T.CanvasTexture(shade);
  const mats=new Map(), models=new Map();
  function face(value,mine){
    const id=value+(mine?10:0);
    if(!mats.has(id)) mats.set(id,new T.MeshPhongMaterial({map:paper(T,value,mine),specular:0x554733,shininess:42}));
    return mats.get(id);
  }
  let frame=0, lastHit=-Infinity;
  const reduce=matchMedia('(prefers-reduced-motion:reduce)');
  function tick(now) {
    frame=0;
    let active=false;
    for(const die of models.values()){
      const t=die.start===null ? 1 : Math.max(0,Math.min(1,(now-die.start)/ROLL_MS));
      if(t<1) active=true;
      travel(T,die,t);
      const hits=HITS.filter(h=>h<=t).length;
      if(die.start!==null && hits>die.hits && now-lastHit>75 && t<1 && !document.hidden){
        play([.8,.57,.38,.23,.13][hits-1]);
        lastHit=now;
      }
      die.hits=hits;
    }
    renderer.render(scene,camera);
    if(active) frame=requestAnimationFrame(tick);
  }
  function put(id,i,n,mine,value,animate,label) {
    const cols=n>4?3:n===4?2:n;
    const row=Math.floor(i/cols);
    const count=Math.min(cols,n-row*cols);
    const x=(i%cols-(count-1)/2)*(count===3?1.94:2.48);
    const z=n<=3 ? -.15 : (row===0?-1.49:1.11);
    const point=new T.Vector3(x,.5,z).project(camera);
    label.style.left=(point.x+1)*50+'%';
    label.style.top=(1-point.y)*50+12.9+'%';
    let d=models.get(id);
    if(!d) {
      const mesh=new T.Mesh(cube,[]);
      const shadow=new T.Mesh(plane,new T.MeshBasicMaterial({map,transparent:true,depthWrite:false}));
      shadow.rotation.x=-Math.PI/2;
      scene.add(mesh,shadow);
      d={mesh,shadow,sign:i%2?1:-1,yaw:(i%2?-.16:.19)};
      models.set(id,d);
    }
    Object.assign(d,{x,z,value});
    d.mesh.material=FACES.map(n=>face(value?n:0,mine));
    d.start=animate && !reduce.matches?performance.now()+i*12:null;
    d.hits=0;
    if(animate && reduce.matches && performance.now()-lastHit>80) {
      play(.48);lastHit=performance.now();
    }
    if(!frame) frame=requestAnimationFrame(tick);
  }
  return {put,dispose(){
    cancelAnimationFrame(frame);
    for(const m of mats.values()){m.map.dispose();m.dispose();}
    for(const d of models.values()) d.shadow.material.dispose();
    cube.dispose();plane.dispose();map.dispose();renderer.dispose();
  }};
}
