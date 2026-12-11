(function () {
  try {
  // Library v2: photos [id, naturalW, naturalH, segmentCount], segments in the
  // photo's real pixel grid (the size of photos/<id>.jpg), base36 x10, plus the
  // edge width in px x10 and the line colour flag.
  var LIB = window.LIBRARY || {};
  var MAX_ZOOM = 1.0;      // CSS px per real image px. Never shown larger than 1:1.
  var MAX_ANGLE = 1.0;     // degrees
  var MAX_DEV = 2.0;       // CSS px the photo's line may stray from the stroke ends
  var MAX_MISS = 0.5;      // CSS px of the frame allowed outside the photograph
  var MAX_EDGE = 1.8;      // edge width on screen, CSS px (crispness)
  var THUMB_MAX_ZOOM = 1.6;
  // Per photo, an 8x6 grid (6x8 upright): the largest zoom at which that part
  // of the photograph still measures sharp. "x" = plain area, "0" = never.
  var TILE_ZOOM = [0, 1.0, 0.85, 0.7, 0.55, 0.42, 0.32, 0.25];
  var SHARP_SHARE = 0.8;

  // Share of the textured part of the visible crop that is sharp at zoom s.
  function sharpAt(file, s, Tx, Ty, w, h) {
    var t = file.tiles;
    if (!t) return true;
    var nx = file.w >= file.h ? 8 : 6, ny = file.w >= file.h ? 6 : 8;
    var cx0 = Math.max(0, -Tx / s), cy0 = Math.max(0, -Ty / s);
    var cx1 = Math.min(file.w, (w - Tx) / s), cy1 = Math.min(file.h, (h - Ty) / s);
    var tw = file.w / nx, th = file.h / ny, tex = 0, good = 0;
    for (var j = Math.max(0, Math.floor(cy0 / th)); j < Math.min(ny, Math.ceil(cy1 / th)); j++) {
      for (var i = Math.max(0, Math.floor(cx0 / tw)); i < Math.min(nx, Math.ceil(cx1 / tw)); i++) {
        var ow = Math.min(cx1, (i + 1) * tw) - Math.max(cx0, i * tw);
        var oh = Math.min(cy1, (j + 1) * th) - Math.max(cy0, j * th);
        var share = ow * oh / (tw * th);
        if (share < 0.3) continue;
        var c = t.charAt(j * nx + i);
        if (c === "x") continue;
        tex += share;
        if (TILE_ZOOM[+c] >= s - 1e-9) good += share;
      }
    }
    return tex === 0 || good / tex >= SHARP_SHARE;
  }
  var files = [];
  var segs = [];
  (function parse() {
    var P = LIB.photos || [];
    var rows = (LIB.segs || "").split(";");
    var r = 0;
    for (var i = 0; i < P.length; i++) {
      var file = { id: P[i][0], w: P[i][1], h: P[i][2], tiles: P[i][4] || "" };
      files.push(file);
      for (var k = 0; k < P[i][3]; k++, r++) {
        var f = rows[r].split(",");
        var x1 = parseInt(f[0], 36) / 10, y1 = parseInt(f[1], 36) / 10;
        var x2 = parseInt(f[2], 36) / 10, y2 = parseInt(f[3], 36) / 10;
        segs.push({
          file: file, x1: x1, y1: y1, x2: x2, y2: y2,
          edge: parseInt(f[4], 36) / 10, dark: f[5] === "1",
          len: Math.hypot(x2 - x1, y2 - y1),
          angle: (Math.atan2(y2 - y1, x2 - x1) * 180 / Math.PI + 360) % 180
        });
      }
    }
  })();
  var photos = segs;
  var app = document.getElementById("app");
  var stage = document.getElementById("stage");
  var canvas = document.getElementById("ink");
  var prompt = document.getElementById("prompt");
  var again = document.getElementById("again");
  var ctx = canvas.getContext("2d");
  var bins = [];
  var fullCache = Object.create(null);
  var thumbCache = Object.create(null);
  var drag = null;
  var shown = null;

  for (var i = 0; i < 180; i++) bins.push([]);
  segs.forEach(function (p) { bins[Math.floor(p.angle) % 180].push(p); });

  function fileOf(photo) {
    return photo.file.id;
  }

  function size() {
    var dpr = window.devicePixelRatio || 1;
    var w = stage.clientWidth;
    var h = stage.clientHeight;
    canvas.width = Math.max(1, Math.round(w * dpr));
    canvas.height = Math.max(1, Math.round(h * dpr));
    return { w: w, h: h, dpr: dpr };
  }

  function clear(view) {
    ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, view.w, view.h);
  }

  function placePrompt() {
    var host = app.getBoundingClientRect();
    var r = stage.getBoundingClientRect();
    prompt.style.top = Math.max(8, r.top - host.top - prompt.offsetHeight - 18) + "px";
  }

  function strokeLine(view, a, b, color, width) {
    ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }

  function fingerLine(view, a, b) {
    strokeLine(view, a, b, "#fff", 2.25);
    ctx.beginPath();
    ctx.arc(a.x, a.y, 3.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(b.x, b.y, 7, 0, Math.PI * 2);
    ctx.fill();
  }

  function point(event) {
    var r = stage.getBoundingClientRect();
    var x = event.clientX - r.left;
    var y = event.clientY - r.top;
    if (x < 0 || y < 0 || x > r.width || y > r.height) return null;
    return { x: x, y: y };
  }

  function angDiff(a, b) {
    var d = Math.abs(a - b) % 180;
    if (d > 90) d = 180 - d;
    return d;
  }

  // The photograph is never rotated. Its segment is scaled to the stroke's
  // length and centred on the stroke, so both ends land on the stroke's ends.
  function place(photo, S, E, w, h) {
    var dx = E.x - S.x;
    var dy = E.y - S.y;
    var stroke = Math.hypot(dx, dy);
    var ax = photo.x1, ay = photo.y1, bx = photo.x2, by = photo.y2;
    if ((bx - ax) * dx + (by - ay) * dy < 0) {
      ax = photo.x2; ay = photo.y2; bx = photo.x1; by = photo.y1;
    }
    var s = stroke / photo.len;
    var Tx = (S.x + E.x) / 2 - s * (ax + bx) / 2;
    var Ty = (S.y + E.y) / 2 - s * (ay + by) / 2;
    var x0 = -Tx / s, y0 = -Ty / s, x1 = (w - Tx) / s, y1 = (h - Ty) / s;
    var pw = photo.file.w, ph = photo.file.h;
    var miss = Math.max(
      Math.max(0, -x0) * s,
      Math.max(0, x1 - pw) * s,
      Math.max(0, -y0) * s,
      Math.max(0, y1 - ph) * s
    );
    var err = angDiff(photo.angle, (Math.atan2(dy, dx) * 180 / Math.PI + 360) % 180);
    var dev = stroke / 2 * Math.sin(err * Math.PI / 180);
    var edge = photo.edge * s;
    var exact = err <= MAX_ANGLE && dev <= MAX_DEV && miss <= MAX_MISS && s <= MAX_ZOOM && edge <= MAX_EDGE;
    var sharp = exact ? sharpAt(photo.file, s, Tx, Ty, w, h) : false;
    if (exact && !sharp) exact = false;
    var score = exact
      ? dev * 1.5 + edge + s * 0.5
      : 1000 + err * 16 + dev * 2 + miss * 1.0 + Math.max(0, edge - MAX_EDGE) * 4 + (sharp ? 0 : 6);
    return { s: s, Tx: Tx, Ty: Ty, miss: miss, err: err, dev: dev, edge: edge, exact: exact, score: score };
  }

  function isExact(placed) {
    return placed.exact;
  }

  function poolFor(S, E) {
    var ang = (Math.atan2(E.y - S.y, E.x - S.x) * 180 / Math.PI + 360) % 180;
    var b = Math.floor(ang) % 180;
    var pool = [];
    for (var k = -1; k <= 1; k++) pool = pool.concat(bins[(b + k + 180) % 180]);
    return pool;
  }

  // Never zooms past MAX_ZOOM, even when nothing fits exactly.
  function rank(list, S, E, w, h) {
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var placed = place(list[i], S, E, w, h);
      if (placed.s > MAX_ZOOM) continue;
      placed.photo = list[i];
      out.push(placed);
    }
    out.sort(function (a, b) { return a.score - b.score; });
    return out;
  }

  var lastFile = null;
  function best(S, E, w, h) {
    var ranked = rank(poolFor(S, E), S, E, w, h);
    if (!ranked.length || !ranked[0].exact) {
      var wide = [];
      var ang = (Math.atan2(E.y - S.y, E.x - S.x) * 180 / Math.PI + 360) % 180;
      var b = Math.floor(ang) % 180;
      for (var k = -6; k <= 6; k++) wide = wide.concat(bins[(b + k + 180) % 180]);
      ranked = rank(wide, S, E, w, h);
      if (!ranked.length) ranked = rank(segs, S, E, w, h);
    }
    if (!ranked.length) return null;
    if (!ranked[0].exact) return ranked[0];
    // A little variety among the exact matches; avoid repeating the last photo.
    var exact = [];
    for (var i = 0; i < ranked.length && exact.length < 4; i++) {
      if (ranked[i].exact && fileOf(ranked[i].photo) !== lastFile) exact.push(ranked[i]);
    }
    if (!exact.length) exact = [ranked[0]];
    var pick = exact[Math.floor(Math.random() * exact.length)];
    lastFile = fileOf(pick.photo);
    return pick;
  }

  function prefetchGroup(S, E, w, h) {
    var ranked = rank(poolFor(S, E), S, E, w, h);
    for (var i = 0; i < ranked.length && i < 1; i++) {
      prefetchThumb(ranked[i].photo);
      prefetch(ranked[i].photo);
    }
  }

  function cacheImage(cache, folder, photo) {
    if (!photo) return null;
    var key = fileOf(photo);
    if (cache[key]) return cache[key];
    var img = new Image();
    img.src = folder + key + ".jpg";
    cache[key] = img;
    return img;
  }

  function prefetch(photo) {
    return cacheImage(fullCache, "photos/", photo);
  }

  function prefetchThumb(photo) {
    return cacheImage(thumbCache, "thumbs/", photo);
  }

  function paintPhoto(view, match, image) {
    ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, view.w, view.h);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.setTransform(match.s * view.dpr, 0, 0, match.s * view.dpr, match.Tx * view.dpr, match.Ty * view.dpr);
    ctx.drawImage(image, 0, 0, match.photo.file.w, match.photo.file.h);
    var color = match.photo.dark ? "rgba(17,17,17,0.8)" : "rgba(255,255,255,0.84)";
    strokeLine(view, shown.S, shown.E, color, 2);
  }

  function show(match, S, E) {
    var view = size();
    shown = { match: match, S: S, E: E };
    app.classList.add("result");
    app.classList.remove("drawing");
    again.textContent = "もう一本引く";
    again.disabled = false;
    again.classList.add("ready");
    var full = prefetch(match.photo);
    var thumb = prefetchThumb(match.photo);
    var thumbOk = match.s * match.photo.file.w / 640 <= THUMB_MAX_ZOOM;
    function paintThumb() {
      if (!shown || shown.match !== match) return;
      if (!thumbOk) return;
      if (full.complete && full.naturalWidth) return;
      paintPhoto(size(), match, thumb);
      performance.mark("thumb-painted");
    }
    if (thumbOk && thumb.complete && thumb.naturalWidth) {
      paintThumb();
    } else {
      clear(view);
      strokeLine(view, S, E, "rgba(255,255,255,0.6)", 2.25);
      thumb.addEventListener("load", paintThumb, { once: true });
    }
    function paintFull() {
      if (!shown || shown.match !== match) return;
      paintPhoto(size(), match, full);
      performance.mark("full-painted");
    }
    if (full.complete && full.naturalWidth) paintFull();
    else full.addEventListener("load", paintFull, { once: true });
  }

  var pointerSeen = false;

  function begin(event) {
    if (shown || !photos.length) return;
    var origin = point(event);
    if (!origin) return;
    if (event.pointerId != null) {
      pointerSeen = true;
      try { stage.setPointerCapture(event.pointerId); } catch (err) {}
    }
    drag = { a: origin, b: origin };
    app.classList.add("drawing");
    clear(size());
  }

  function move(event) {
    if (!drag) return;
    var next = point(event);
    if (!next) return;
    drag.b = next;
    var view = size();
    clear(view);
    if (Math.hypot(drag.b.x - drag.a.x, drag.b.y - drag.a.y) > 8) {
      fingerLine(view, drag.a, drag.b);
      prefetchGroup(drag.a, drag.b, view.w, view.h);
    }
  }

  function finish(event) {
    if (!drag) return;
    var end = point(event);
    if (end) drag.b = end;
    var a = drag.a;
    var b = drag.b;
    drag = null;
    var view = size();
    if (Math.hypot(b.x - a.x, b.y - a.y) < 36) {
      app.classList.remove("drawing");
      clear(view);
      return;
    }
    var match = best(a, b, view.w, view.h);
    performance.mark("match-done");
    if (!match) {
      app.classList.remove("drawing");
      clear(view);
      return;
    }
    show(match, a, b);
  }

  stage.addEventListener("pointerdown", begin);
  stage.addEventListener("pointermove", move);
  stage.addEventListener("pointerup", finish);
  stage.addEventListener("pointercancel", finish);
  stage.addEventListener("mousedown", function (event) {
    if (pointerSeen) return;
    begin(event);
  });
  window.addEventListener("mousemove", function (event) {
    if (pointerSeen || !drag) return;
    move(event);
  });
  window.addEventListener("mouseup", function (event) {
    if (pointerSeen || !drag) return;
    finish(event);
  });

  again.addEventListener("click", function () {
    shown = null;
    app.classList.remove("result");
    app.classList.remove("drawing");
    again.textContent = "";
    again.disabled = true;
    again.classList.remove("ready");
    clear(size());
  });

  window.addEventListener("resize", function () {
    var view = size();
    placePrompt();
    if (shown) {
      var key = fileOf(shown.match.photo);
      var full = fullCache[key];
      var thumb = thumbCache[key];
      var thumbFits = shown.match.s * shown.match.photo.file.w / 640 <= THUMB_MAX_ZOOM;
      var img = (full && full.complete && full.naturalWidth) ? full
        : (thumbFits && thumb && thumb.complete && thumb.naturalWidth) ? thumb
        : null;
      if (img) paintPhoto(view, shown.match, img);
      else clear(view);
    } else clear(view);
  });

  placePrompt();
  clear(size());
  window.__boot = "ok " + files.length + " " + segs.length;
  window.__chokusen = { best: best, place: place, segs: segs, files: files, size: size,
    limits: { zoom: MAX_ZOOM, angle: MAX_ANGLE, dev: MAX_DEV, miss: MAX_MISS, edge: MAX_EDGE } };
  } catch (err) {
    window.__boot = String(err && err.stack || err);
  }
})();
