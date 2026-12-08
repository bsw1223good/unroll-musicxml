import json, importlib.util
spec=importlib.util.spec_from_file_location("g","fixtures/gen.py"); g=importlib.util.module_from_spec(spec)
import sys, io; _o=sys.stdout; sys.stdout=io.StringIO(); spec.loader.exec_module(g); sys.stdout=_o
FWD,BWD,END,WORDS,SEGNO,CODA=g.FWD,g.BWD,g.END,g.WORDS,g.SEGNO,g.CODA
def multipart(ms):
    a=g.score(ms); p2=a[a.index('<part id="P1">')+len('<part id="P1">'):a.index('</part>')]
    a=a.replace('<score-part id="P1"><part-name>Voice</part-name></score-part>','<score-part id="P1"><part-name>Voice</part-name></score-part><score-part id="P2"><part-name>Piano</part-name></score-part>')
    return a.replace('</part></score-partwise>','</part><part id="P2">'+p2+'</part></score-partwise>')
cases={
 "two_sections":([{"pre":FWD},{"post":BWD()},{"pre":FWD},{"post":BWD()},{}],[1,2,1,2,3,4,3,4,5]),
 "volta_12_3":([{"pre":FWD},{"pre":END("1, 2","start","left"),"post":END("1, 2","stop","right")+BWD(3)},{"pre":END("3","start","left"),"post":END("3","discontinue","right")}],[1,2,1,2,1,3]),
 "repeat_then_dc_fine":([{"pre":FWD},{"post":BWD()},{"post":WORDS("Fine",'fine="yes"')},{"post":WORDS("D.C. al Fine",'dacapo="yes"')}],[1,2,1,2,3,4,1,2,3]),
 "ds_al_fine":([{},{"pre":SEGNO},{"post":WORDS("Fine",'fine="yes"')},{"post":WORDS("D.S. al Fine",'dalsegno="s1"')}],[1,2,3,4,2,3]),
 "dc_al_coda_voltas":([{"pre":FWD},{"pre":END("1","start","left"),"post":END("1","stop","right")+BWD()},{"pre":END("2","start","left"),"post":END("2","discontinue","right")+WORDS("To Coda",'tocoda="c1"')},{"post":WORDS("D.C. al Coda",'dacapo="yes"')},{"pre":CODA},{}],[1,2,1,3,4,1,3,5,6]),
}
exp={}
for k,(ms,e) in cases.items():
    open(f"fixtures/{k}.musicxml","w").write(g.score(ms)); exp[k]=e
open("fixtures/multipart.musicxml","w").write(multipart([{},{"pre":FWD},{"post":BWD()},{}])); exp["multipart"]=[1,2,3,2,3,4]
old=json.load(open("fixtures/expected_handwritten.json")); old.update(exp); json.dump(old,open("fixtures/expected_handwritten.json","w"),indent=1)
print("ok",list(exp))
