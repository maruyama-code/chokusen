# 直線

Draw one straight line inside the frame. A real photograph taken in Japan is scaled and shifted, never rotated, so a straight thing in the picture lands on that stroke.

```bash
python3 -m http.server 8741
```

Then open `http://127.0.0.1:8741/`.

The frame is 4:5, 390×488 on a 390×844 phone. Strokes outside the frame are ignored. 「もう一本引く」clears the result. Credits, with author, license, and source page, are at [credits.html](credits.html) and in [CREDITS.md](CREDITS.md). The こす.くま bear next to the title links to https://kosukuma.com/.

## Matching (v3, "sharp98")

The photograph stays upright. Nothing is rotated.

1. Segments are stored in the real pixel grid of `photos/<id>.jpg` (`js/library.js`, format v2).
2. Scale is `s = stroke length / segment length` in CSS px per real image px. It is hard-capped at 1.0 — a photograph is never shown larger than 1:1, even when nothing fits exactly.
3. The segment is centred on the stroke, so both ends land on the stroke's ends.
4. An exact match needs: angle within 1.0°, ends within 2 CSS px of the stroke's ends, the frame fully covered by the photograph, the edge still crisp on screen (edge width × s ≤ 1.8 px), and at least 80% of the textured part of the visible crop measured sharp at that zoom (per-photo 8×6 sharpness grid).
5. One of the best four exact matches is picked, avoiding the last photograph shown.
6. The 640 px thumb is only painted first when it is not magnified more than 1.6×; otherwise the frame waits for the full photograph.

## Photographs

1,108 photographs, 82,756 segments. 1,062 kept from the previous 1,216 (154 removed as blurred, shallow depth of field, or soft), re-encoded from the source at up to 1920 px (q86); 46 added from Wikimedia Commons (CC BY / CC BY-SA / CC0). Segments come from the previous annotations plus line-segment detection, checked for straightness and edge sharpness.

On 7,028 test strokes (390×844 DPR3 and 375×667 DPR2, random + grid, 40–570 px), 98.96% were shown sharp, at ≤1:1, and within 1° / 2 px.
