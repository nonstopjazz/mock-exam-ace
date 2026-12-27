// node shoot.js outdir fps start end step | or: node shoot.js outdir list t1,t2
const {chromium}=require('playwright');const fs=require('fs');(async()=>{const[,,o,a,b,c,st]=process.argv;fs.mkdirSync(o,{recursive:true});
const br=await chromium.launch({args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});const p=await br.newPage({viewport:{width:1920,height:1080}});p.on('console',m=>m.type()=='error'&&console.log(m.text()));p.on('pageerror',e=>console.log('ERR',e.message));
await p.goto('http://127.0.0.1:8123/index.html');await p.waitForFunction('window.ready',null,{timeout:60000});
const L=a=='list'?b.split(',').map(t=>[+t,'t'+t]):(()=>{const r=[];for(let i=+b;i<+c;i+=+(st||1))r.push([i/+a,String(i).padStart(5,'0')]);return r})();
const T0=Date.now();for(const[t,n]of L){const f=`${o}/${n}.jpg`;if(a!='list'&&fs.existsSync(f)&&fs.statSync(f).size)continue;await p.evaluate(t=>draw(t),t);await p.screenshot({path:f+'.tmp',type:'jpeg',quality:93});fs.renameSync(f+'.tmp',f)}
console.log('ms/frame',(Date.now()-T0)/L.length);await br.close()})()
