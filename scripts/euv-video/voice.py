import sys,json,numpy as np
sys.path.insert(0,'z')
import zhtts
from scipy.io import wavfile
t=zhtts.TTS()
# id, spoken text, on-screen subtitle
L=[
("a1","一片指甲大小的晶片，","一片指甲大小的晶片"),
("a2","裝著將近兩百億個電晶體。","裝著將近 200 億個電晶體"),
("b1","它們不是刻出來的，","它們不是刻出來的"),
("b2","而是用光，易層易層印上去的。","而是用光，一層一層印上去的"),
("c1","問題是，光也有粗細。","問題是，光也有粗細"),
("c2","傳統微影的波常是一百九十三奈米。","傳統微影的波長，是 193 奈米"),
("c3","要畫的線，卻只剩幾十奈米。","要畫的線，卻只剩幾十奈米"),
("d1","工程師只好把易張圖，拆成三次曝光。","工程師只好把一張圖，拆成三次曝光"),
("d2","步驟變多，成本變高，誤差也跟的疊加。","步驟變多，成本變高，誤差也跟著疊加"),
("e1","真正的解法，是換易種光。","真正的解法，是換一種光"),
("e2","極紫外光，波常只有十三點五奈米。","極紫外光 EUV，波長只有 13.5 奈米"),
("f1","為了產生它，雷射每秒擊中五萬顆錫滴，","為了產生它，雷射每秒擊中 5 萬顆錫滴"),
("f2","炸出比太陽表面更熱的電漿。","炸出比太陽表面更熱的電漿"),
("g1","這種光，連空氣都會吸收，","這種光，連空氣都會吸收"),
("g2","只能在近乎真空中，靠鏡子反射。","只能在近乎真空中，靠鏡子反射"),
("h1","三次曝光，變回宜次。","三次曝光，變回一次"),
("h2","更小的晶片，才有辦法大量生產。","更小的晶片，才有辦法大量生產"),
("i1","光有多細，晶片的未來，就能走多遠。","光有多細，晶片的未來就能走多遠"),
]
out=[];tot=0
for i,s,sub in L:
    print(i,t.frontend(s)[1])
    import io,contextlib
    with contextlib.redirect_stdout(io.StringIO()): a=t.synthesis(s,sil_time=.06)
    e=np.abs(a)>.012; k=np.where(e)[0]; a=a[max(0,k[0]-600):k[-1]+1800]
    np.save(f'n_{i}.npy',a); d=len(a)/24000; tot+=d; out.append(dict(id=i,sub=sub,d=round(d,3)));print('   ',round(d,2),'peak',round(float(abs(a).max()),2))
print('TOTAL',tot); json.dump(out,open('lines.json','w'),ensure_ascii=False)
