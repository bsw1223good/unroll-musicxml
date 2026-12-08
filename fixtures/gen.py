# Generates small MusicXML fixtures. Each measure has one whole note whose pitch step encodes the measure (C..B cycling, octave by index)
import json, sys
STEPS="CDEFGAB"
def note(i): return f'<note><pitch><step>{STEPS[i%7]}</step><octave>{4+i//7}</octave></pitch><duration>4</duration><type>whole</type></note>'
def score(measures):
    out=['<?xml version="1.0" encoding="UTF-8"?>','<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">','<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Voice</part-name></score-part></part-list><part id="P1">']
    for i,m in enumerate(measures):
        n=i+1
        attrs='<attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>' if i==0 else ''
        out.append(f'<measure number="{n}">{attrs}{m.get("pre","")}{note(i)}{m.get("post","")}</measure>')
    out.append('</part></score-partwise>')
    return "\n".join(out)
FWD='<barline location="left"><bar-style>heavy-light</bar-style><repeat direction="forward"/></barline>'
def BWD(times=None): return '<barline location="right"><bar-style>light-heavy</bar-style><repeat direction="backward"%s/></barline>'%(f' times="{times}"' if times else '')
def END(n,t,loc): return f'<barline location="{loc}"><ending number="{n}" type="{t}"/></barline>'
def WORDS(w,sound): return f'<direction placement="above"><direction-type><words>{w}</words></direction-type><sound {sound}/></direction>'
SEGNO='<direction placement="above"><direction-type><segno/></direction-type><sound segno="s1"/></direction>'
CODA='<direction placement="above"><direction-type><coda/></direction-type><sound coda="c1"/></direction>'
cases={
 "simple":([{},{"pre":FWD},{"post":BWD()},{}],[1,2,3,2,3,4]),
 "from_start":([{},{"post":BWD()},{}],[1,2,1,2,3]),
 "times3":([{"pre":FWD},{"post":BWD(3)},{}],[1,2,1,2,1,2,3]),
 "voltas":([{"pre":FWD},{},{"pre":END("1","start","left"),"post":END("1","stop","right")+BWD()},{"pre":END("2","start","left"),"post":END("2","discontinue","right")},{}],[1,2,3,1,2,4,5]),
 "dc_al_fine":([{},{"post":WORDS("Fine",'fine="yes"')},{},{"post":WORDS("D.C. al Fine",'dacapo="yes"')}],[1,2,3,4,1,2]),
 "ds_al_coda":([{},{"pre":SEGNO},{"post":WORDS("To Coda",'tocoda="c1"')},{},{"post":WORDS("D.S. al Coda",'dalsegno="s1"')},{"pre":CODA},{}],[1,2,3,4,5,2,3,6,7]),
}
for k,(ms,exp) in cases.items():
    open(f"fixtures/{k}.musicxml","w").write(score(ms))
json.dump({k:v[1] for k,v in cases.items()},open("fixtures/expected_handwritten.json","w"),indent=1)
print("ok",list(cases))
