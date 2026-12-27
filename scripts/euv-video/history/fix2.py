s=open('film.js').read()
def r(a,b):
    global s
    assert s.count(a)==1,(s.count(a),a); s=s.replace(a,b)
r("g*260","g*35")
r("vc(-15,-7,0),[-150,30])","vc(-14,-7,0),[-190,20]);labels.at(-1).e.classList.add('f')")
r("vc(24,-12,0),[60,-10]","vc(26,-12,0),[80,-22]")
r("label(17.3,19.6,'線寬約 20 nm',vc(6,3,2),[90,-60])","label(17.3,19.6,'線寬約 20 nm',vc(6,3,2),[90,-60]);labels.at(-1).e.classList.add('k')")
open('film.js','w').write(s)
h=open('index.html').read().replace("#note{",".lb.f i{right:auto;left:calc(100% + 12px)}.lb.k{background:#000c;padding:4px 16px;border-radius:4px;font-size:36px}\n#note{",1);open('index.html','w').write(h)
