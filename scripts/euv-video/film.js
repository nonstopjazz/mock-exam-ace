import * as T from 'three';
import {EffectComposer} from 'three/addons/postprocessing/EffectComposer.js';
import {RenderPass} from 'three/addons/postprocessing/RenderPass.js';
import {UnrealBloomPass} from 'three/addons/postprocessing/UnrealBloomPass.js';
import {OutputPass} from 'three/addons/postprocessing/OutputPass.js';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
const W=1920,H=1080,AM=0xffb35c,VI=0x8f7bff;
const R=new T.WebGLRenderer({antialias:false,preserveDrawingBuffer:true});R.setSize(W,H);R.toneMapping=T.ACESFilmicToneMapping;
document.body.prepend(R.domElement);
const env=new T.PMREMGenerator(R).fromScene(new RoomEnvironment(),.04).texture;
const cam=new T.PerspectiveCamera(38,W/H,.1,900);
const comp=new EffectComposer(R,new T.WebGLRenderTarget(W,H,{type:T.HalfFloatType,samples:4}));
const rp=new RenderPass(null,cam);comp.addPass(rp);const bloom=new UnrealBloomPass(new T.Vector2(W/2,H/2),.55,.6,.85);comp.addPass(bloom);comp.addPass(new OutputPass());
const V=(x,y,z)=>new T.Vector3(x,y,z),cl=(x,a=0,b=1)=>Math.min(b,Math.max(a,x)),lerp=(a,b,k)=>a+(b-a)*k;
const pr=(t,a,b)=>cl((t-a)/(b-a)),es=k=>k*k*(3-2*k),eo=k=>1-(1-k)**3,E=(t,a,b)=>es(pr(t,a,b));
const io=(t,a,b,f=.35)=>Math.min(pr(t,a,a+f),1-pr(t,b-f,b));
let sd=7;const rnd=()=>(sd=(sd*16807)%2147483647)/2147483647;
const M4=new T.Matrix4(),Q=new T.Quaternion(),C=new T.Color();
function scene(fog,ei=.35){const s=new T.Scene();s.background=new T.Color(0x050608);s.environment=env;s.environmentIntensity=ei;if(fog)s.fog=new T.Fog(0x050608,fog[0],fog[1]);return s}
const std=(c,r=.35,m=.8,o={})=>new T.MeshStandardMaterial({color:c,roughness:r,metalness:m,...o});
const add=(c,o=1)=>new T.MeshBasicMaterial({color:c,transparent:true,opacity:o,blending:T.AdditiveBlending,depthWrite:false,side:T.DoubleSide,fog:false});
const mesh=(g,m,s,p)=>{const o=new T.Mesh(g,m);if(p)o.position.copy(p);s.add(o);return o};
const glow=(()=>{const c=document.createElement('canvas');c.width=c.height=256;const x=c.getContext('2d'),g=x.createRadialGradient(128,128,0,128,128,128);for(let i=0;i<=24;i++){const u=i/24;g.addColorStop(u,`rgba(255,255,255,${(Math.exp(-u*u*9)*(1-u)).toFixed(4)})`)}x.fillStyle=g;x.fillRect(0,0,256,256);return new T.CanvasTexture(c)})();
const spr=(c,s)=>{const o=new T.Sprite(new T.SpriteMaterial({map:glow,color:c,blending:T.AdditiveBlending,transparent:true,depthWrite:false,fog:false}));s.add(o);return o};
function beam(m,a,b,r){const d=b.clone().sub(a),l=d.length();m.position.copy(a).addScaledVector(d,.5);m.quaternion.setFromUnitVectors(V(0,1,0),d.normalize());m.scale.set(r,Math.max(l,1e-4),r)}
const look=(p,q,f=38)=>{cam.fov=f;cam.updateProjectionMatrix();cam.position.copy(p);cam.lookAt(q)};
const ui=document.getElementById('ui');
const el=(cls,html,par=ui)=>{const e=document.createElement('div');e.className=cls;e.innerHTML=html;par.append(e);return e};
const labels=[];const label=(a,b,html,pos,off=[80,-22])=>labels.push({a,b,e:el('lb','<i></i>'+html),pos,off});
const bigs=[];const big=(a,b,html,fn)=>bigs.push({a,b,e:el('big',html),fn});

// ---------- chip die
function makeChip(){const s=scene([60,330],.8),items=[];
 const split=(x,z,w,d,n)=>{if(n==0||Math.max(w,d)<7){block(x,z,w,d);return}const k=.35+rnd()*.3;if(w>d){split(x,z,w*k,d,n-1);split(x+w*k,z,w*(1-k),d,n-1)}else{split(x,z,w,d*k,n-1);split(x,z+d*k,w,d*(1-k),n-1)}};
 const pal=[0x1d3442,0x5a3d1e,0x222c40,0x3a2f33,0x1c3a38,0x363c44];
 const block=(x,z,w,d)=>{x+=.6;z+=.6;w-=1.2;d-=1.2;const c=pal[rnd()*6|0],mem=rnd()<.45;
  if(mem){const nx=Math.max(2,w/1.5|0),nz=Math.max(2,d/3|0);for(let i=0;i<nx;i++)for(let j=0;j<nz;j++)items.push([x+(i+.5)*w/nx,z+(j+.5)*d/nz,w/nx*.78,.55,d/nz*.88,c,.9+rnd()*.2])}
  else{const n=w*d/1.5|0;for(let i=0;i<n;i++){const a=.35+rnd()*1.3,b=.35+rnd()*1.3;items.push([x+a/2+rnd()*(w-a),z+b/2+rnd()*(d-b),a,.3+rnd()**3*2.6,b,c,.6+rnd()*.8])}}};
 split(-50,-50,100,100,6);
 const im=new T.InstancedMesh(new T.BoxGeometry(1,1,1),std(0xffffff,.32,.85),items.length);
 items.forEach((a,i)=>{im.setMatrixAt(i,M4.compose(V(a[0],a[3]/2,a[1]),Q.identity(),V(a[2],a[3],a[4])));im.setColorAt(i,C.set(a[5]).multiplyScalar(a[6]))});s.add(im);
 mesh(new T.BoxGeometry(104,1,104),std(0x14181f,.4,.7),s,V(0,-.5,0));
 mesh(new T.BoxGeometry(150,2,150),std(0x0d2a22,.7,.2),s,V(0,-2,0));
 const pads=new T.InstancedMesh(new T.BoxGeometry(1.5,.4,5),std(0xd9a441,.25,1),160);let k=0;
 for(let q=0;q<4;q++)for(let i=0;i<40;i++){const r=q*Math.PI/2,x=(i-19.5)*2.6;Q.setFromAxisAngle(V(0,1,0),r);pads.setMatrixAt(k++,M4.compose(V(x,-.9,63).applyQuaternion(Q),Q,V(1,1,1)))}s.add(pads);Q.identity();
 const N=520,pu=new T.InstancedMesh(new T.BoxGeometry(1,1,1),new T.MeshBasicMaterial({color:new T.Color(3,2.1,1.1),fog:true}),N),pd=[];for(let i=0;i<N;i++)pd.push([rnd()*100-50,rnd()*100,rnd()<.5,6+rnd()*16,.2+rnd()*2.4]);s.add(pu);
 const l=new T.DirectionalLight(0xffe2bd,3);l.position.set(-60,50,-40);s.add(l);const l2=new T.DirectionalLight(0x7f9cff,1.6);l2.position.set(60,30,60);s.add(l2);
 return{s,pulse(t){pd.forEach((p,i)=>{const u=((p[1]+t*p[3])%100)-50;pu.setMatrixAt(i,M4.compose(p[2]?V(u,p[4],p[0]):V(p[0],p[4],u),Q.identity(),p[2]?V(1.6,.09,.09):V(.09,.09,1.6)))});pu.instanceMatrix.needsUpdate=true}}}
const chip=makeChip();

// ---------- scanner
function circuitTex(col,bg){const c=document.createElement('canvas');c.width=c.height=512;const x=c.getContext('2d');x.fillStyle=bg;x.fillRect(0,0,512,512);x.strokeStyle=x.fillStyle=col;for(let i=0;i<150;i++){x.lineWidth=2+rnd()*5;let a=rnd()*512,b=rnd()*512;x.beginPath();x.moveTo(a,b);for(let j=0;j<3;j++){if(rnd()<.5)a+=rnd()*200-100;else b+=rnd()*200-100;x.lineTo(a,b)}x.stroke()}for(let i=0;i<40;i++)x.fillRect(rnd()*512,rnd()*512,12+rnd()*40,12+rnd()*30);const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;t.anisotropy=8;return t}
const pat=circuitTex('#ffcf95','#000'),DS=2.3;
function makeWafer(s,col){const g=new T.Group();s.add(g);mesh(new T.CylinderGeometry(15,15,.25,96),std(0x6f7885,.18,1),g);const d=[];for(let j=-6;j<=6;j++)for(let i=-6;i<=6;i++){const c=j%2?-i:i;if(Math.hypot(Math.abs(c*DS)+DS/2,Math.abs(j*DS)+DS/2)<14.4)d.push([c*DS,j*DS])}
 const gm=new T.PlaneGeometry(DS*.9,DS*.9).rotateX(-Math.PI/2);
 const base=new T.InstancedMesh(gm,std(0x2c3947,.3,.9),d.length);const lit=new T.InstancedMesh(gm,new T.MeshBasicMaterial({map:pat,blending:T.AdditiveBlending,transparent:true,depthWrite:false}),d.length);
 d.forEach((p,i)=>{base.setMatrixAt(i,M4.makeTranslation(p[0],.14,p[1]));lit.setMatrixAt(i,M4.makeTranslation(p[0],.16,p[1]));lit.setColorAt(i,C.set(0))});g.add(base,lit);
 return{g,d,lit,set(f){d.forEach((p,i)=>lit.setColorAt(i,C.set(col).multiplyScalar(f(i))));lit.instanceColor.needsUpdate=true}}}
const sc=scene(null,.5);{const l=new T.DirectionalLight(0xffffff,1.6);l.position.set(20,40,20);sc.add(l)}
const wf=makeWafer(sc,0xffc47e);
mesh(new T.CylinderGeometry(1.5,2.4,3,48),std(0x3a3f47,.3,1),sc,V(0,33,0));const srcG=spr(AM,sc);srcG.position.set(0,31,0);srcG.scale.setScalar(9);
const maskM=mesh(new T.BoxGeometry(9.4,.25,9.4),std(0x9fb4c4,.1,.1,{transparent:true,opacity:.35}),sc,V(0,22,0));const maskP=mesh(new T.PlaneGeometry(8.4,8.4).rotateX(-Math.PI/2),new T.MeshBasicMaterial({map:pat,transparent:true,blending:T.AdditiveBlending,depthWrite:false,side:T.DoubleSide}),sc,V(0,22.2,0));
mesh(new T.TorusGeometry(6.9,.35,12,4).rotateX(Math.PI/2).rotateY(Math.PI/4),std(0x2b3038,.3,1),sc,V(0,22,0));
[[14,5],[11.4,4.4],[8.8,3.5]].forEach(([y,r])=>{const g=mesh(new T.SphereGeometry(r,48,24),std(0xbfd8ee,.04,.1,{transparent:true,opacity:.3}),sc,V(0,y,0));g.scale.y=.2;mesh(new T.TorusGeometry(r,.3,16,64).rotateX(Math.PI/2),std(0x4a515b,.25,1),sc,V(0,y,0))});
const frus=(r1,r2,h,y,o)=>mesh(new T.CylinderGeometry(r1,r2,h,4,1,true).rotateY(Math.PI/4),add(AM,o),sc,V(0,y,0));
const cones=[frus(.6,5.6,9,26.6,.16),frus(5.6,4,8,18,.12),frus(3.6,1.5,13.8,7,.2)];
// layers
const ly=scene([40,120],.7);{const l=new T.DirectionalLight(0xffdfb8,3);l.position.set(-20,30,10);ly.add(l)}mesh(new T.BoxGeometry(34,1.4,34),std(0x2c3947,.3,.9),ly,V(0,-1,0));
const layers=[];for(let k=0;k<7;k++){const g=new T.Group(),n=[34,34,24,24,16,11,8][k],p=33/n,im=new T.InstancedMesh(new T.BoxGeometry(1,1,1),std([0xc77b45,0x9fb0c2,0xd99a56,0x8794ab,0xc77b45,0xb9c4d0,0xd9a441][k],.25,1),n*3);let q=0;for(let i=0;i<n;i++){let z=-16;for(let j=0;j<3;j++){const L=j<2?4+rnd()*11:Math.max(.5,16-z);const u=(i+.5)*p-16.5;im.setMatrixAt(q++,M4.compose(k%2?V(z+L/2,0,u):V(u,0,z+L/2),Q.identity(),k%2?V(Math.max(.4,L-.7),p*.5,p*.5):V(p*.5,p*.5,Math.max(.4,L-.7))));z=Math.min(15.4,z+L)}}g.add(im);
 const fl=mesh(new T.PlaneGeometry(34,34).rotateX(-Math.PI/2),add(AM,0),g);g.userData.f=fl;ly.add(g);layers.push(g)}

// ---------- wave
const wv=scene([70,170],.45);{const l=new T.DirectionalLight(0xffffff,1.4);l.position.set(-30,40,30);wv.add(l)}
mesh(new T.BoxGeometry(400,2,40),std(0x222a34,.35,.9),wv,V(0,-1,0));const NR=70;{const im=new T.InstancedMesh(new T.BoxGeometry(2,3,40),std(0x8a96a5,.3,.9),NR);for(let i=0;i<NR;i++)im.setMatrixAt(i,M4.makeTranslation((i-NR/2)*4+2,1.5,0));wv.add(im)}
const expo=new T.ShaderMaterial({transparent:true,depthWrite:false,blending:T.AdditiveBlending,uniforms:{k:{value:0},o:{value:0},c:{value:new T.Color()},f:{value:0}},vertexShader:'varying vec3 p;void main(){p=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',fragmentShader:'varying vec3 p;uniform float k,o,f;uniform vec3 c;void main(){float b=pow(.5+.5*cos(p.x*6.2832/19.3-f),1.3)*.75;float s=smoothstep(.02,.2,cos((p.x-2.)*6.2832/4.))*1.25;float e=smoothstep(20.,14.,abs(p.z))*smoothstep(75.,25.,abs(p.x));gl_FragColor=vec4(c*mix(b,s,k)*o*e,1.);}'});
mesh(new T.PlaneGeometry(200,40).rotateX(-Math.PI/2),expo,wv,V(0,3.05,0));
class Wave{constructor(s,n=2600){this.n=n;const g=this.g=new T.BufferGeometry();this.p=new Float32Array(n*6*3);g.setAttribute('position',new T.BufferAttribute(this.p,3));const ix=[];for(let i=0;i<n-1;i++)for(let j=0;j<6;j++){const a=i*6+j,b=i*6+(j+1)%6;ix.push(a,b,a+6,b,b+6,a+6)}g.setIndex(ix);this.m=new T.Mesh(g,new T.MeshBasicMaterial({transparent:true,fog:true}));this.m.frustumCulled=false;s.add(this.m)}
 set(L,A,y,z,ph,r,reach=1){for(let i=0;i<this.n;i++){const x=-80+160*reach*i/(this.n-1),a=x*6.28319/L-ph,yy=y+A*Math.sin(a),sl=A*6.28319/L*Math.cos(a),q=1/Math.hypot(1,sl);for(let j=0;j<6;j++){const w=j*1.0472,c=Math.cos(w)*r,k=(i*6+j)*3;this.p[k]=x-sl*q*c;this.p[k+1]=yy+q*c;this.p[k+2]=z+Math.sin(w)*r}}this.g.attributes.position.needsUpdate=true}}
const waves=[-12,-4,4,12].map(z=>{const w=new Wave(wv);w.z=z;return w});

// ---------- multi pattern lines
const mp=scene([60,150],.5);{const l=new T.DirectionalLight(0xffffff,1.5);l.position.set(-20,40,25);mp.add(l)}
mesh(new T.BoxGeometry(200,2,60),std(0x222a34,.35,.9),mp,V(0,-1,0));
const NG=8,gc=[0xc9822e,0xa8432c,0x2f8a94],grp=gc.map((c,k)=>{const im=new T.InstancedMesh(new T.BoxGeometry(2,3,34),std(c,.35,.55,{emissive:c,emissiveIntensity:.12}),NG);for(let i=0;i<NG;i++)im.setMatrixAt(i,M4.makeTranslation(((i-NG/2)*3+k)*4+2,1.5,0));mp.add(im);return im});
const flash=mesh(new T.PlaneGeometry(110,34).rotateX(-Math.PI/2),add(AM,0),mp,V(0,3.3,0));const curtain=mesh(new T.PlaneGeometry(1,34).rotateZ(Math.PI/2),add(VI,0),mp);curtain.rotation.set(0,0,0);curtain.geometry=new T.PlaneGeometry(34,50).rotateY(Math.PI/2);curtain.position.y=25;
const neutral=new T.Color(0x9a94d8);

// ---------- tin source
const tn=scene(null,.45);{const l=new T.DirectionalLight(0xffd9b0,1.5);l.position.set(10,20,30);tn.add(l)}
{const pts=[];for(let i=0;i<=40;i++){const a=lerp(.16,1.25,i/40);pts.push(new T.Vector2(Math.sin(a)*15,-Math.cos(a)*17))}const g=new T.LatheGeometry(pts,96).rotateZ(-Math.PI/2);mesh(g,std(0x7d86a0,.42,1,{side:T.DoubleSide}),tn)}
const drops=[...Array(9)].map(()=>mesh(new T.SphereGeometry(.62,40,24),std(0xffc08a,.15,1,{emissive:0xff6a1c,emissiveIntensity:.55}),tn));
const cy=()=>new T.CylinderGeometry(1,1,1,24,1,true);
const las=mesh(cy(),add(0xff5a3a,0),tn),las2=mesh(cy(),add(0xffe0d0,0),tn),pl=spr(0xffffff,tn),pl2=spr(VI,tn),plL=new T.PointLight(0xa594ff,0,60,1.2);tn.add(plL);
const NP=900,pp=new Float32Array(NP*3),pv=[];for(let i=0;i<NP;i++){const v=V(rnd()*2-1,rnd()*2-1,rnd()*2-1).normalize().multiplyScalar(2+rnd()*9);v.x*=.8;pv.push(v)}const pg=new T.BufferGeometry();pg.setAttribute('position',new T.BufferAttribute(pp,3));const pm=new T.PointsMaterial({size:.2,color:0xffb070,transparent:true,blending:T.AdditiveBlending,depthWrite:false,map:glow});const pts=new T.Points(pg,pm);pts.frustumCulled=false;tn.add(pts);
const rays=[];for(let i=0;i<26;i++){const a=i/26*Math.PI*2,r=.62+.45*(i%3)/2;const D=V(-Math.cos(r)*17,Math.sin(r)*15*Math.cos(a),Math.sin(r)*15*Math.sin(a));rays.push([D,mesh(cy(),add(VI,0),tn),mesh(cy(),add(VI,0),tn)])}const IF=V(27,0,0),ifS=spr(VI,tn);ifS.position.copy(IF);

// ---------- mirrors
const mr=scene(null,.5);{const l=new T.DirectionalLight(0xffffff,.6);l.position.set(-10,20,30);mr.add(l)}
const P=[V(-34,-9,0),V(-17,-11,0),V(-22,5,0),V(-3,13,0),V(7,2,0),V(-6,-2,0),V(16,12,0),V(9,-5,0),V(23,0,0),V(17,-12,0)];
const mirr=P.slice(1,-1).map((p,i)=>{const a=P[i].clone().sub(p).normalize(),b=P[i+2].clone().sub(p).normalize(),n=a.add(b).normalize(),g=new T.Group();const mask=i==2,r=mask?3.6:3;
 if(mask){mesh(new T.BoxGeometry(8,1,6),std(0x343a44,.3,1),g,V(0,-.6,0));mesh(new T.PlaneGeometry(7,5).rotateX(-Math.PI/2),new T.MeshBasicMaterial({map:circuitTex('#8f7bff','#0b0d14')}),g,V(0,-.08,0))}else{const f=mesh(new T.CylinderGeometry(r,r*.92,.9,72),std(0xe4e8f2,.06,1),g,V(0,-.45,0));mesh(new T.TorusGeometry(r,.16,12,72).rotateX(Math.PI/2),std(0xc09a5a,.3,1),g,V(0,-.05,0))}
 g.position.copy(p);g.quaternion.setFromUnitVectors(V(0,1,0),n);mr.add(g);return{g,p}});
const wf2=makeWafer(mr,VI);wf2.g.position.set(17,-12.3,0);wf2.g.scale.setScalar(.62);
const seg=[...Array(P.length-1)].map(()=>[mesh(cy(),add(VI,0),mr),mesh(cy(),add(0xffffff,0),mr)]);const hits=P.slice(1).map(p=>{const s=spr(VI,mr);s.position.copy(p);return s});
const NA=1500,ap=new Float32Array(NA*3),av=[];for(let i=0;i<NA;i++)av.push([rnd()*90-45,rnd()*50-25,rnd()*30-12,rnd()*6.28]);const ag=new T.BufferGeometry();ag.setAttribute('position',new T.BufferAttribute(ap,3));const am=new T.PointsMaterial({size:.95,color:0xa9c6e6,map:glow,transparent:true,depthWrite:false,blending:T.AdditiveBlending});const airP=new T.Points(ag,am);airP.frustumCulled=false;mr.add(airP);

// ---------- wafers en masse
const ms=scene([50,210],.28);{const l=new T.DirectionalLight(0xffffff,.8);l.position.set(-20,40,-30);ms.add(l)}
const many=[];for(let i=0;i<5;i++)for(let j=0;j<7;j++){const w=makeWafer(ms,VI);w.g.position.set((i-2)*34,0,-j*34);w.i=i;w.j=j;many.push(w)}

// ---------- labels
const vc=(x,y,z)=>()=>V(x,y,z);
big(3,5.75,'<b></b><span>個電晶體，在大約 1 平方公分裡</span>',(e,t)=>{e.firstChild.textContent=Math.round(19e9*eo(pr(t,3,5))).toLocaleString('en-US')});
label(6.3,9,'光源',vc(2.4,32.5,0));label(6.55,9,'光罩<small>電路的底片</small>',vc(5,22,0));label(6.8,9,'透鏡<small>把圖案縮小</small>',vc(5.2,13,0));label(7.05,9,'晶圓',vc(13,.3,0),[90,-40]);
big(14.4,16.9,'<b>193<u>nm</u></b><span>深紫外光 DUV 的波長</span>');
label(17.3,19.6,'線寬約 20 nm',vc(6,3,2),[90,-60]);labels.at(-1).e.classList.add('k');
[['步驟',24,.95],['成本',24.9,.85],['誤差',25.8,.7]].forEach(([n,a,v],i)=>{const e=el('g',n+'<div></div>');e.style.top=130+i*92+'px';bigs.push({a:a-.1,b:27.6,e,fn:(e,t)=>e.lastChild.style.transform=`scaleX(${eo(pr(t,a,a+.9))*v})`})});
big(20.9,23.65,'<b></b><span>次曝光，才能完成一層</span>',(e,t)=>{e.firstChild.textContent=t<21.9?1:t<22.7?2:3});
big(31.9,34.5,'<b></b><span></span>',(e,t)=>{const L=lam(t);e.firstChild.innerHTML=L.toFixed(1)+'<u>nm</u>';e.lastChild.textContent=t>33.3?'大約是原本的十四分之一':'波長'});
label(35.4,38.5,'熔融的錫滴<small>直徑約 25 微米</small>',()=>drops[6].position.clone());label(37.9,41.2,'收集鏡',vc(-14,-7,0),[-190,20]);labels.at(-1).e.classList.add('f');
big(37.1,41.3,'<b class="r">50,000</b><span>次撞擊，每一秒</span>');
label(41.9,43.9,'空氣分子吸收了光',vc(-23.5,-10,0),[70,-120]);label(45,47.2,'光罩也是鏡面',vc(-1,13,0),[130,-30]);label(45.7,47.2,'多層膜反射鏡',vc(18.5,12,0),[80,-20]);label(46.2,47.2,'晶圓',vc(26,-12,0),[80,-22]);
big(47.8,49.95,'<b></b><span>次曝光</span>',(e,t)=>{e.firstChild.textContent=t<49.0?3:1});
const scrim=el('','',document.body);scrim.style.cssText='position:absolute;inset:0;z-index:1';const sub=el('','');sub.id='sub';const end=el('','<h1>光有多細<br>晶片的未來就能走多遠</h1><p>資料參考：ASML、Semiconductor Engineering　｜　畫面為示意，非實際比例</p>');end.id='end';
const vig=el('','',document.body);vig.id='vig';vig.style.zIndex=1;ui.style.zIndex=2;const fade=el('','',document.body);fade.id='fade';fade.style.zIndex=1;
const lam=t=>Math.exp(lerp(Math.log(193),Math.log(13.5),E(t,31.6,33.2)));
let phase=null;// integrate wave phase numerically for continuity
const CUT=[0,5.9,9.05,11.2,19.8,27.8,34.7,41.5,47.5,50,53.8,60];

function draw(t){let s;
 if(t<5.9||t>=53.8){s=chip.s;chip.pulse(t);if(t<5.9){const k=E(t,2.3,5.9),a=V(-14+t*2.2,4.2,44-t*7),b=V(2,205,16);const y=Math.exp(lerp(Math.log(a.y),Math.log(b.y),k));look(V(lerp(a.x,b.x,k),y,lerp(a.z,b.z,k)),V(lerp(a.x+5,-22,k),lerp(1.5,0,k),lerp(a.z-26,0,k)),42)}
  else{const k=E(t,53.8,60);look(V(-40+k*30,lerp(24,120,k),70+k*40),V(0,0,lerp(-6,0,k)),40)}s.fog.near=t<5.9?lerp(30,190,E(t,2.5,5)):120;s.fog.far=t<5.9?lerp(120,420,E(t,2.5,5)):330}
 else if(t<9.05){s=sc;const u=(t-6)/.17,i=Math.max(0,Math.floor(u)),f=cl(u-i),n=wf.d.length,a=wf.d[Math.min(i,n-1)],b=wf.d[Math.min(i+1,n-1)],m=es(cl((f-.45)/.55));wf.g.position.set(-lerp(a[0],b[0],m),0,-lerp(a[1],b[1],m));wf.set(j=>j<i?.35:j==i?(1.6*(1-f)+.35):0);
  const on=f<.5?1:.35;cones.forEach((c,k)=>c.material.opacity=[.16,.12,.2][k]*(.55+.6*on));srcG.scale.setScalar(8+3*on);const o=-.5+(t-5.9)*.13;look(V(Math.sin(o)*60,27-(t-5.9)*1.5,Math.cos(o)*60),V(6,12,0),44)}
 else if(t<11.2){s=ly;let top=0;layers.forEach((g,k)=>{const h=[.5,.5,.7,.7,1.05,1.5,2.05][k],y=top+h/2;top+=h+.1;const a=9.0+k*.23,q=eo(pr(t,a,a+.4));g.visible=t>a;g.position.y=lerp(y+12,y,q);g.userData.f.material.opacity=.7*Math.max(0,1-pr(t,a+.3,a+.7))*pr(t,a+.2,a+.35);g.userData.f.position.y=h/2});const o=.6+(t-9)*.16;look(V(Math.sin(o)*50,24,Math.cos(o)*50),V(0,1.2,0),41)}
 else if(t<19.8||(t>=27.8&&t<34.7)){s=wv;const eu=t>20,L=eu?lam(t)/10:19.3,k=eu?E(t,31.6,33.2):0,c=new T.Color(AM).lerp(new T.Color(VI),k);
  const reach=eu?1:eo(pr(t,11.3,12.6));let ph;if(!eu)ph=t*3.2;else ph=t*3.2;
  waves.forEach((w,i)=>{const h=i==2;w.set(L,lerp(4.2,1.5,k),lerp(13,9.5,k),w.z,ph,(h?.34:.13)*lerp(1,.55,k),reach);w.m.material.color.copy(c).multiplyScalar(h?2.1:.65)});
  expo.uniforms.k.value=k;expo.uniforms.c.value.copy(c);expo.uniforms.f.value=ph;expo.uniforms.o.value=eu?lerp(.6,1.1,k):.75*E(t,14,15.5);
  if(!eu){const q=E(t,11.2,16.6),z=E(t,16.6,18.6);look(V(lerp(-34,4,q),lerp(16,21,q)-z*6,lerp(62,72,q)-z*28),V(lerp(0,-4,q)+z*4,lerp(10,11,q)-z*5,0),40)}
  else{const q=E(t,27.8,34.7);const dk=E(t,27.8,29);s.environmentIntensity=.45*lerp(.15,1,dk);look(V(lerp(14,-6,q),lerp(26,15,q),lerp(70,44,q)),V(lerp(0,-5,q),lerp(8,8.5,q),0),40)}if(!eu)s.environmentIntensity=.45}
 else if(t<27.8||(t>=47.5&&t<50)){s=mp;const e2=t>40,X=[0,.75,-.95],a=[20.9,21.9,22.7];const q=e2?E(t,48.75,49.35):0;
  grp.forEach((g,k)=>{const u=e2?1:eo(pr(t,a[k]+.1,a[k]+.55));g.visible=u>0;g.scale.y=Math.max(u,.001);g.position.x=(e2?X[k]*(1-q):lerp(X[k]*2.4,X[k],u));g.material.color.set(gc[k]).lerp(neutral,q);g.material.emissive.set(gc[k]).lerp(new T.Color(VI),q);g.material.emissiveIntensity=.12+q*.18});
  let f=0,fc=0;if(!e2)a.forEach((x,k)=>{if(t>x-.08&&t<x+.6){f=1-pr(t,x,x+.6);fc=k}});flash.material.color.set(e2?VI:gc[fc]);flash.material.opacity=e2?.9*Math.max(0,1-pr(t,49.05,49.7))*pr(t,48.75,49.05):f*.7;
  const cu=pr(t,48.6,49.3);curtain.visible=e2&&cu>0&&cu<1;curtain.position.x=lerp(-50,50,cu);curtain.material.opacity=.35;
  if(!e2){const k=E(t,19.8,23.7),z=E(t,23.7,27.4);look(V(lerp(-30,-16,k)+z*24,lerp(46,40,k)-z*19,lerp(56,48,k)-z*14),V(-9+z*8,0,2+z*3),40)}else{const k=E(t,47.5,50);look(V(lerp(14,-6,k),lerp(38,44,k),lerp(50,46,k)),V(-8,0,0),40)}}
 else if(t<41.5){s=tn;const T0=37.05,per=1.05,u=(t-T0)/per;const sp=7;const vis=t;
  drops.forEach((d,i)=>{const n=i-2+Math.floor(u);const y=(n-u)*-1*-sp;/* droplet n reaches 0 at u=n */const dt=(n-u)*per;d.position.set(0,dt/per*sp,0);const fl=n>=0?E(-dt,-.22,-.02):0;d.scale.set(lerp(1,.28,fl),lerp(1,1.9,fl),lerp(1,1.9,fl));d.visible=!(n>=0&&dt<=0)&&d.position.y<30});
  const n=Math.floor(u),age=u>=0?(u-n)*per:9,nx=(Math.ceil(u)-u)*per;const pre=(Math.ceil(u)>=0&&nx>.18&&nx<.25)?.5:0,mn=age<.12?1:0;
  const y0=pre?nx/per*sp:0;[las,las2].forEach((m,i)=>{beam(m,V(-60,y0,0),V(0,y0,0),i?.1:.3);m.material.opacity=Math.max(pre,mn)*(i?1:.6)});
  const g=u>=0?Math.exp(-age*4.2)*pr(age,0,.03):0;pl.scale.setScalar(.01+g*8);pl2.scale.setScalar(.01+17*g**.6);pl2.material.opacity=g*.7;pl.material.opacity=g;plL.intensity=g*35;
  pv.forEach((v,i)=>{const k=1-Math.exp(-age*2.6);pp[i*3]=v.x*k*1.3;pp[i*3+1]=v.y*k*1.3;pp[i*3+2]=v.z*k*1.3});pg.attributes.position.needsUpdate=true;pm.opacity=u>=0?Math.max(0,1-age/.95):0;
  const ro=u>=0?Math.exp(-age*2.3):0;rays.forEach(([D,a,b])=>{const r1=pr(age,.0,.14),r2=pr(age,.14,.36);beam(a,V(0,0,0),D.clone().multiplyScalar(r1),.05);beam(b,D,D.clone().lerp(IF,r2),.05);a.material.opacity=ro*.5;b.material.opacity=r2>0?ro*.6:0});ifS.scale.setScalar(.01+10*ro*pr(age,.34,.42));
  const o=lerp(-.15,.55,E(t,34.7,41.5)),d=lerp(30,50,E(t,34.9,38));look(V(Math.sin(o)*d+3,4,Math.cos(o)*d),V(lerp(-2,3,E(t,34.9,38)),0,0),42)}
 else if(t<47.5){s=mr;const air=1-E(t,43.7,44.6);am.opacity=.75*air;av.forEach((a,i)=>{const q=1+(1-air)*2.5;ap[i*3]=(a[0]+Math.sin(t*1.3+a[3])*1.2)*q;ap[i*3+1]=(a[1]+Math.cos(t*1.1+a[3]*2)*1.2)*q;ap[i*3+2]=a[2]});ag.attributes.position.needsUpdate=true;airP.visible=air>.01;
  const adv=t<44.2?0:pr(t,44.3,46)*(P.length-1);seg.forEach(([a,b],i)=>{const q=cl(adv-i),pu=.8+.2*Math.sin(t*40-i);beam(a,P[i],P[i].clone().lerp(P[i+1],q),.42);beam(b,P[i],P[i].clone().lerp(P[i+1],q),.11);a.material.opacity=q>0?.4*pu:0;b.material.opacity=q>0?.8*pu:0});
  if(t<44.2){const q=.62*eo(pr(t,41.7,42.3))*(1-pr(t,43.9,44.2));const[a,b]=seg[0];beam(a,P[0],P[0].clone().lerp(P[1],q),.42);beam(b,P[0],P[0].clone().lerp(P[1],q),.11);const fl=.75+.25*Math.sin(t*23);a.material.opacity=.3*fl;b.material.opacity=.45*fl}
  hits.forEach((h,i)=>h.scale.setScalar(.01+5*cl((adv-i-.95)*8)));wf2.set(j=>adv>=8.9?cl((t-46)*30-j,0,1.2):0);
  const k=E(t,43.6,46.2);look(V(lerp(-20,-3,k),lerp(-6,2,k),lerp(40,62,k)),V(lerp(-20,-3,k),lerp(-6,0,k),0),42)}
 else{s=ms;many.forEach(w=>w.set(q=>.5+3.2*Math.max(0,Math.sin(t*4-w.j*.8-q*.045+w.i*.6))**4*E(t,50,50.6)));look(V(lerp(-26,14,pr(t,50,53.8)),lerp(24,34,pr(t,50,53.8)),lerp(38,14,pr(t,50,53.8))),V(4,0,-52),42)}
 rp.scene=s;bloom.strength=s==tn?.7:s==chip.s?.35:.5;cam.updateMatrixWorld();
 // fades
 let f=0;for(const c of CUT){if(c==0)f=Math.max(f,1-pr(t,0,1));else if(c==60)f=Math.max(f,pr(t,59.3,59.95));else if(c==9.05||c==50)f=f;else f=Math.max(f,1-Math.abs(t-c)/(c==27.8?.45:.22))}
 fade.style.opacity=Math.max(cl(f),t>=53.8?.62*E(t,54,55.2):0);
 labels.forEach(l=>{const o=io(t,l.a,l.b,.25);l.e.style.opacity=o;if(o<=0)return;const p=l.pos().project(cam);l.e.style.left=(p.x*.5+.5)*W+l.off[0]+'px';l.e.style.top=(-p.y*.5+.5)*H+l.off[1]+'px'});
 bigs.forEach(l=>{const o=io(t,l.a,l.b,.25);l.e.style.opacity=o;if(o>0&&l.fn)l.fn(l.e,t)});
 {const o=Math.max(0,...bigs.map(l=>+l.e.style.opacity));const rt=t>37&&t<41.5;scrim.style.opacity=o;scrim.style.background=`radial-gradient(ellipse 900px 480px at ${rt?88:12}% 14%,#000d,#0009 45%,transparent)`}
 const c=LN.find(l=>t>=l.s-.1&&t<l.s+l.d+.12);sub.textContent=c&&c.id!='i1'?c.sub:'';sub.style.opacity=c?io(t,c.s-.1,c.s+c.d+.12,.1):0;
 end.style.opacity=t>54.2?Math.min(pr(t,54.3,55.3),1-pr(t,59.2,59.8)):0;
 const nt=t>=6&&t<53.6;document.getElementById('note').textContent=nt?'示意動畫':'';
 comp.render()}
const LN=await(await fetch('cues.json')).json();
await Promise.all(['500 40px "Noto Sans TC"','700 40px "Noto Serif TC"'].map(f=>document.fonts.load(f,document.body.innerText+LN.map(l=>l.sub).join('')+'0123456789.,nm大約是原本的十四分之一波長示意動畫')));
window.draw=draw;window.ready=true;
