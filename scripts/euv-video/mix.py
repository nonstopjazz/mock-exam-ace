import numpy as np,json
from scipy.signal import butter,sosfilt,resample_poly,fftconvolve
from scipy.io import wavfile
sr=48000;N=60*sr;T=np.arange(N)/sr;rg=np.random.default_rng(3)
def flt(x,f,k='low',o=2):return sosfilt(butter(o,f,k,fs=sr,output='sos'),x,axis=0)
mu=np.zeros((N,2));fx=np.zeros((N,2))
def put(b,t,s,p=0,g=1):
    i=int(t*sr);s=s[:max(0,N-i)];b[i:i+len(s),0]+=s*g*np.sqrt((1-p)/2);b[i:i+len(s),1]+=s*g*np.sqrt((1+p)/2)
hz=lambda m:440*2**((m-69)/12)
def pad(m,d,br=900):
    t=np.arange(int(d*sr))/sr;o=np.zeros((len(t),2));e=np.clip(t/1.6,0,1)*np.clip((d-t)/1.8,0,1)
    for c in(0,1):
        for dt in(-.09,.0,.08):
            f=hz(m+dt*(1 if c else -1));ph=rg.random()*6.28
            for h in range(1,9):o[:,c]+=np.sin(2*np.pi*f*h*t+ph*h)/h**1.5
    return flt(o,br)*e[:,None]
# D minor world; brightens to D major after EUV
ch=[(0,6.6,[38,50,57,62],700),(5.6,6.4,[34,50,53,65],800),(11.0,9.4,[38,45,53,57],600),(19.4,8.8,[36,43,51,58],600),
(28,7.6,[34,46,53,62,65],1200),(34.4,7.6,[31,43,50,58,65],1300),(41.2,6.8,[36,48,55,60,64],1200),(47.4,6.8,[34,46,53,62,69],1700),(53.4,6.6,[38,50,57,62,66,69],1900)]
for s,d,ns,br in ch:
    for n in ns:
        p=pad(n,d,br);i=int(s*sr);p=p[:N-i];mu[i:i+len(p)]+=p*(.055 if n>40 else .09)
# pulse arpeggio, 100bpm sixteenths
def pl(m,d=.35,b=2500):
    t=np.arange(int(d*sr))/sr;x=sum(np.sin(2*np.pi*hz(m)*h*t)/h for h in(1,2,3,4))*np.exp(-t*13);return x*np.clip(t/.004,0,1)
def chord(t):
    for s,d,ns,_ in ch[::-1]:
        if t>=s:return[n for n in ns if n>44]
k=0;t=5.9
while t<57:
    ns=chord(t);lev=np.interp(t,[5.9,11,20,27.4,27.6,28.9,29,34,47,54,57],[.02,.035,.05,.08,0,0,.045,.07,.09,.07,0])
    put(mu,t,pl(ns[(k*3)%len(ns)]+12),(-.6 if k%2 else .6),lev);t+=.15;k+=1
def boom(f0=70,f1=32,d=2.2):
    t=np.arange(int(d*sr))/sr;f=f1+(f0-f1)*np.exp(-t*9);return np.sin(2*np.pi*np.cumsum(f)/sr)*np.exp(-t*2.6)
def noise(d):return rg.standard_normal(int(d*sr))
def riser(d):
    t=np.arange(int(d*sr))/sr/d;return flt(noise(d),[400,5000],'band')*t**3
def whoosh(d=.9):
    t=np.arange(int(d*sr))/sr/d;return flt(noise(d),[200,2200],'band')*np.sin(np.pi*t)**3
for t,g in[(1,.35),(5.9,.3),(11.2,.35),(19.8,.35),(28.0,.7),(34.7,.35),(41.5,.3),(47.5,.3),(49.1,.65),(53.8,.5)]:put(fx,t,boom(),0,g);put(fx,max(0,t-.45),whoosh(),0,.06)
put(fx,25.6,riser(2.0),0,.16);put(fx,31.4,riser(1.8),0,.09);put(fx,47.9,riser(1.2),0,.12)
def click(f=2600,d=.09):
    t=np.arange(int(d*sr))/sr;return np.sin(2*np.pi*f*t)*np.exp(-t*70)+.4*noise(d)*np.exp(-t*160)
for i in range(18):put(fx,6+i*.17,click(1800),.3,.035)
for i in range(7):put(fx,9.32+i*.23,boom(160,70,.35),0,.13);put(fx,9.32+i*.23,click(900+i*120),0,.05)
for t in(20.9,21.9,22.7):put(fx,t,boom(190,60,.6),0,.3);put(fx,t,click(1300,.15),0,.12)
def zap():
    d=.7;t=np.arange(int(d*sr))/sr;return flt(noise(d),[700,7000],'band')*np.exp(-t*14)+.7*np.sin(2*np.pi*np.cumsum(180+1800*np.exp(-t*30))/sr)*np.exp(-t*9)
t=37.05
while t<41.4:put(fx,t,zap(),0,.13);put(fx,t,boom(110,38,.9),0,.34);t+=1.05
for i in range(9):put(fx,44.3+(i+1)*1.7/9,pl(74+[0,3,5,7,10,12,15,17,19][i],.8),(-1)**i*.5,.12)
put(fx,48.8,zap(),0,.12)
# reverb
def rev(x,d,g):
    t=np.arange(int(d*sr))/sr;o=np.zeros_like(x)
    for c in(0,1):
        ir=flt(rg.standard_normal(len(t))*np.exp(-t*6/d),5000);ir/=np.sqrt((ir**2).sum());o[:,c]=fftconvolve(x[:,c],ir)[:N]
    return x+g*o
mu=rev(mu,3.2,.45);fx=rev(fx,2.4,.3)
vo=np.zeros(N)
for l in json.load(open('cues.json')):
    a=resample_poly(np.load(f"n_{l['id']}.npy").astype(float),2,1);a/=np.sqrt(np.mean(a**2))/.1
    f=int(.012*sr);a[:f]*=np.linspace(0,1,f);a[-f*3:]*=np.linspace(1,0,f*3);i=int(l['s']*sr);vo[i:i+len(a)]+=a
vo=flt(vo,85,'high');vo+=.25*flt(vo,220);vo=np.tanh(vo*1.6)/1.6
env=flt((np.abs(vo)>.004).astype(float),2.2);env=np.clip(env,0,1)[:,None]
v2=rev(np.stack([vo,vo],1),.9,.07)
bed=(mu*1.15+fx*.9)
bed*=1-.7*env
m=v2*1.0+bed*.25;fo=np.clip((60-T)/1.6,0,1)*np.clip(T/.4,0,1);m*=fo[:,None]
g=lambda x:20*np.log10(np.sqrt(np.mean(x**2))+1e-9)
sp=env[:,0]>.8
print('voice rms',g(v2[sp]),'bed under voice',g(bed[sp]*.25),'bed gaps',g(bed[env[:,0]<.2]*.25),'peak',abs(m).max())
wavfile.write('mix.wav',sr,(np.tanh(m/max(1,abs(m).max())*.95)).astype('float32'))
