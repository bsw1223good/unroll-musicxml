# Builds a representative score with music21's own MusicXML writer: 2 parts, rests, two voices in part 2,
# key/time change inside the repeated region, first/second endings, then compares our unrolled output to music21 expandRepeats.
import music21 as m, sys
from music21 import stream, note, chord, meter, key, bar, spanner, repeat, clef
def build():
    s = stream.Score(); parts = []
    for pi in range(2):
        p = stream.Part(); p.id = f"P{pi+1}"
        for i in range(1, 7):
            meas = stream.Measure(number=i)
            if i == 1:
                meas.insert(0, meter.TimeSignature("4/4")); meas.insert(0, key.KeySignature(0)); meas.insert(0, clef.TrebleClef() if pi == 0 else clef.BassClef())
            if i == 3: meas.insert(0, key.KeySignature(2))
            if pi == 0:
                meas.append(note.Note(60 + i, quarterLength=2)); meas.append(note.Rest(quarterLength=1)); meas.append(note.Note(62 + i, quarterLength=1))
            else:
                v1 = stream.Voice(); v1.append(note.Note(48 + i, quarterLength=4))
                v2 = stream.Voice(); v2.append(note.Rest(quarterLength=2)); v2.append(chord.Chord([40 + i, 43 + i], quarterLength=2))
                meas.insert(0, v1); meas.insert(0, v2)
            if i == 2: meas.leftBarline = bar.Repeat(direction="start")
            if i == 4: meas.rightBarline = bar.Repeat(direction="end")
            p.append(meas)
        rb1 = spanner.RepeatBracket(p.getElementsByClass("Measure")[3], number=1); p.insert(0, rb1)
        rb2 = spanner.RepeatBracket(p.getElementsByClass("Measure")[4], number=2); p.insert(0, rb2)
        s.insert(0, p); parts.append(p)
    return s
if sys.argv[1] == "write":
    build().write("musicxml", fp="fixtures/representative.musicxml"); print("written")
else:
    def flat(sc):
        out = []
        for p in sc.parts:
            seq = []
            for meas in p.getElementsByClass("Measure"):
                seq.append(tuple((type(e).__name__, getattr(e, "pitches", None) and tuple(x.nameWithOctave for x in e.pitches), float(e.quarterLength)) for e in meas.recurse().notesAndRests))
            out.append(seq)
        return out
    ref = m.converter.parse("fixtures/representative.musicxml").expandRepeats()
    ours = m.converter.parse(sys.argv[2])
    a, b = flat(ref), flat(ours)
    print("parts", len(a), len(b), "measures", [len(x) for x in a], [len(x) for x in b])
    print("IDENTICAL notes/rests/durations per measure:", a == b)
    ks = [ (meas.number, [k.sharps for k in meas.recurse().getElementsByClass("KeySignature")]) for meas in ours.parts[0].getElementsByClass("Measure")]
    print("key signatures in our output (measure, sharps):", ks)
