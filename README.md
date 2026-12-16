# 直線

Draw one straight line inside the frame. A real photograph (taken in Japan or elsewhere) is scaled and shifted, never rotated, so a straight thing in the picture lands on that stroke.

```bash
python3 -m http.server 8741
```

Then open `http://127.0.0.1:8741/`.

The frame is 4:5, 390×488 on a 390×844 phone. Strokes outside the frame are ignored. 「もう一本引く」clears the result. Credits, with author, license, and source page, are at [credits.html](credits.html) and in [CREDITS.md](CREDITS.md). The こす.くま bear next to the title links to https://kosukuma.com/.

## Matching (v4, "norepeat50")

The photograph stays upright. Nothing is rotated.

1. Segments are stored in the real pixel grid of photos/<id>.jpg (js/library.js, format v3: each photo also has a tier, 2 = wide everyday landscape, 1 = middle).
2. Scale is s = stroke length / segment length in CSS px per real image px. It is hard-capped at 1.0.
3. The segment is centred on the stroke, so both ends land on the stroke's ends.
4. An exact match needs: angle within 1.0°, ends within 2 CSS px, the frame fully covered, edge width × s ≤ 1.8 px, and at least 80% of the textured part of the visible crop measured sharp.
5. The last 50 photographs shown are remembered in localStorage (by file). They are not chosen again while another exact match exists.
6. Among the fresh exact matches, wide photographs (tier 2) come first, then the ones that show the largest share of the original photograph (least cropped); one of the best few is picked at random.
7. If no fresh exact match exists, a slightly looser match (angle ≤ 3°, ends ≤ 6 px, still sharp and ≤ 1:1) that was not shown recently is used. If none exists either, the whole library is searched for a sharp, ≤ 1:1 photograph not shown in the last 50. A recent photograph is reused only if every usable photograph was shown recently.
8. The 640 px thumb is only painted first when it is not magnified more than 1.6×.

## Photographs

1,444 photographs, 147,560 segments: 436 kept from the previous 1,108, and 1,008 everyday landscapes (streets, roads, stations, riversides, coasts, fields, railways, power lines; Japan and abroad) added from Wikimedia Commons (CC BY / CC BY-SA / CC0 / public domain). 228 close-up photographs were removed for the landscape shift, and 444 more previous photographs were left out to keep the site under the size limit.

On 7,200 consecutive test draws (390×844 DPR3 and 375×667 DPR2, 3 sequences × 1,200 per size, random + grid), 98.35% were shown sharp, at ≤1:1, and within 1° / 2 px, with no photograph repeated within 50 draws.
