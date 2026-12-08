import glob, json, music21 as m
STEPS="CDEFGAB"
res={}
for f in sorted(glob.glob("fixtures/*.musicxml")):
    k=f.split("/")[-1][:-9]
    try:
        s=m.converter.parse(f); e=s.parts[0].expandRepeats()
        seq=[]
        for meas in e.getElementsByClass("Measure"):
            n=meas.notes[0]; seq.append(STEPS.index(n.pitch.step)+7*(n.pitch.octave-4)+1)
        res[k]=seq
    except Exception as ex: res[k]="ERR "+str(ex)[:80]
exp=json.load(open("fixtures/expected_handwritten.json"))
for k in res: print(k, "m21=",res[k], "hand=",exp[k], "MATCH" if res[k]==exp[k] else "DIFF")
