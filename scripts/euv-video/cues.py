import json
S=dict(a1=1.0,a2=3.0,b1=6.3,b2=7.95,c1=11.6,c2=13.9,c3=16.9,d1=20.1,d2=23.7,e1=28.3,e2=31.0,f1=35.0,f2=38.8,g1=41.75,g2=44.2,h1=47.8,h2=50.15,i1=54.6)
L=json.load(open('lines.json'))
for a in L:a['s']=S[a['id']]
for a,b in zip(L,L[1:]): assert a['s']+a['d']<b['s'],(a,b)
json.dump(L,open('cues.json','w'),ensure_ascii=False)
