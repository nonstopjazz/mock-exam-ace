import sys,io,contextlib,numpy as np
sys.path.insert(0,'z')
import zhtts
from scipy.signal import stft
from PIL import Image
o=Image.new('L',(1300,900))
for k,n in enumerate(["FASTSPEECH2","TACOTRON"]):
  try:
    t=zhtts.TTS(n)
    print(n,[(d['name'],d['dtype'].__name__,list(d['shape'])) for d in t.acoustic.get_input_details()])
    m=t.text2mel("傳統微影的波常，是一百九十三奈米。");print('mel',m.shape,m.min(),m.max())
    a=t.mel2audio(m);print('peak',abs(a).max(),'dur',len(a)/24000)
    f,tt,Z=stft(a,24000,nperseg=1024,noverlap=768)
    S=20*np.log10(abs(Z)+1e-6);S=np.clip((S-S.max()+80)/80,0,1)[::-1]
    o.paste(Image.fromarray((S*255).astype('uint8')).resize((1300,440)),(0,k*450))
  except Exception as e: print(n,'ERR',str(e)[:300])
o.save('spec.png')
