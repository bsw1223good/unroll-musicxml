# Unroll repeats in MusicXML

**Use it in your browser:** https://bsw1223good.github.io/unroll-musicxml/

MuseScore issue [#9670](https://github.com/musescore/MuseScore/issues/9670) tracks the request to restore the Unroll Repeats command. This page offers a limited, browser-based alternative for supported MusicXML scores. It expands supported navigation structures into written-out measures but is not a complete notation or playback engine.

1. In your notation program: File → Export → MusicXML (`.mxl` or `.musicxml`).
2. Open the file on the page.
3. Download the written-out `.musicxml` and import it.

The file is processed in your browser and is not uploaded.

## Limits

- Supports partwise MusicXML with compatible measure structures across parts.
- Supports measure-boundary repeats, numbered endings and a limited subset of D.C./D.S./Coda/Fine navigation.
- Supports one D.C. or D.S. instruction per score. After the jump, the tool does not take repeats again and uses the last numbered ending. A warning is shown when the playback after the jump passes through numbered endings.
- Detected unsupported or ambiguous navigation structures are rejected rather than silently omitted.
- Supported inherited musical attributes are restored at repeat and jump boundaries. Scores containing unsupported attribute changes or notation spans that cannot safely be preserved across those boundaries are rejected. Layout and engraving may change when the resulting MusicXML is imported into a notation program.
- Repeat counts from 1 to 16 are supported. Input files up to 30 MB are accepted. Results that would exceed 5,000 measures or about 50 MB of MusicXML are rejected.
- Check the resulting score before printing, performing or sharing it.
- The original file is not modified.

## Tests

`npm install` (test-only dependency `@xmldom/xmldom`), then `node test.mjs` and `node regress.mjs`.

The expected playing orders of the basic fixtures were cross-checked with music21's `expandRepeats`. They agree on 11 of 12 fixtures. For `dc_al_coda_voltas` this tool produces 1 2 1 3 4 1 3 5 6 (9 measures) and music21 10.5.2 produces 1 2 1 2 3 4 1 2 3 5 6 (11 measures); the difference starts in the first pass through the numbered endings.

MIT License.
