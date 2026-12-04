# 直線

Draw one straight line inside the frame. A real photograph taken in Japan is scaled and shifted, never rotated, so a short straight thing in the picture lands on that stroke.

```bash
python3 -m http.server 8741
```

Then open `http://127.0.0.1:8741/`.

The frame is 4:5, 390×488 on a 390×844 phone. The start screen says “Draw a line inside the frame.” Strokes outside the frame are ignored. 「もう一本引く」clears the result. Credits, with author, license, and source page, are at [credits.html](credits.html) and in [CREDITS.md](CREDITS.md).

## Matching

The photograph stays upright. Nothing is rotated.

1. The stroke is the segment from S to E inside the frame.
2. A photograph can carry several annotated segments. Each is straight only between its endpoints: a pole, sign edge, cable, handrail, eave support, tree trunk, fence, stick, or shadow.
3. The angle already has to agree. The comparison is undirected.
4. Scale is `s = stroke length / segment length`, and it is capped at 1.2.
5. Translation puts the first endpoint on the start of the stroke, so the other endpoint lands on the end. There is no slide along the line.
6. The placed photograph has to cover the frame. More than a pixel of the frame outside the photograph is not an exact match.
7. An exact match is an angle within 0.5°, full frame coverage, and scale at most 1.2. If nothing qualifies, the closest photograph is shown the same way.

On the 789-stroke test (seed 1, lengths 90–520, 20 px margin, strokes that stay inside the frame), 750 were exact.

## Photographs

1,216 photographs, 4,775 segments. Wikimedia Commons, Openverse, Flickr CC, Pexels, and Unsplash, each with a free license and a credit. Segments are rejected when they are horizons, road paint, curbs, rails, roof edges, or walls.
