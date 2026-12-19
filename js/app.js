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
  var NO_REPEAT = 50;      // the same photograph never comes back within this many results
  var SOFT_ANGLE = 3.0;    // fallback only: slightly looser angle / position, still sharp and never above 1:1
  var SOFT_DEV = 6.0;
  var HIST_KEY = "chokusen.recent.v1";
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
      var file = { id: P[i][0], w: P[i][1], h: P[i][2], tiles: P[i][4] || "", tier: P[i][5] == null ? 2 : P[i][5] };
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
    var soft = !exact && err <= SOFT_ANGLE && dev <= SOFT_DEV && miss <= MAX_MISS && s <= MAX_ZOOM && edge <= MAX_EDGE;
    var sharp = (exact || soft) ? sharpAt(photo.file, s, Tx, Ty, w, h) : false;
    if (!sharp) { exact = false; soft = false; }
    var score = exact
      ? dev * 1.5 + edge + s * 0.5
      : soft
        ? 500 + err * 16 + dev * 2 + edge
        : 1000 + err * 16 + dev * 2 + miss * 1.0 + Math.max(0, edge - MAX_EDGE) * 4 + (sharp ? 0 : 6);
    // Share of the photograph that the frame shows (1 = the whole photograph).
    var vis = (w * h / (s * s)) / (pw * ph);
    return { s: s, Tx: Tx, Ty: Ty, miss: miss, err: err, dev: dev, edge: edge, exact: exact, soft: soft, score: score, vis: vis };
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

  // The last NO_REPEAT photographs shown (by file, so every segment of the same
  // photograph counts as the same photograph). Kept across reloads.
  var recent = [];
  try {
    var saved = JSON.parse(window.localStorage.getItem(HIST_KEY) || "[]");
    if (Array.isArray(saved)) recent = saved.filter(function (x) { return typeof x === "string"; }).slice(-NO_REPEAT);
  } catch (err) { recent = []; }

  function recentIndex(file) {
    return recent.lastIndexOf(file);
  }

  function remember(file) {
    var at = recentIndex(file);
    if (at >= 0) recent.splice(at, 1);
    recent.push(file);
    while (recent.length > NO_REPEAT) recent.shift();
    try { window.localStorage.setItem(HIST_KEY, JSON.stringify(recent)); } catch (err) {}
  }

  // Landscapes (tier 2) come first, then looser everyday shots (tier 1).
  function favour(list) {
    var top = 0;
    for (var i = 0; i < list.length; i++) if (list[i].photo.file.tier > top) top = list[i].photo.file.tier;
    return list.filter(function (r) { return r.photo.file.tier === top; });
  }

  // Among equally good matches, prefer the ones that show most of the photograph
  // (least cropped), then pick at random from the best few.
  function pickFrom(list) {
    var pool = favour(list).slice().sort(function (a, b) { return b.vis - a.vis || a.score - b.score; });
    var chosen = [];
    var seen = Object.create(null);
    var top = pool.length ? pool[0].vis : 0;
    for (var i = 0; i < pool.length && chosen.length < 4; i++) {
      var f = fileOf(pool[i].photo);
      if (seen[f] || pool[i].vis < top * 0.8) continue;
      seen[f] = true;
      chosen.push(pool[i]);
    }
    return chosen[Math.floor(Math.random() * chosen.length)];
  }

  // Order of preference. Never above 1:1 and never a soft area in any of them.
  //  1. exact match, not shown in the last NO_REPEAT results
  //  2. slightly looser match (angle <= 3 deg), not shown recently
  //  3. exact match shown recently, the one shown longest ago
  function choose(ranked) {
    var fresh = [], soft = [], used = [];
    for (var i = 0; i < ranked.length; i++) {
      var r = ranked[i];
      var seenAt = recentIndex(fileOf(r.photo));
      if (r.exact) { if (seenAt < 0) fresh.push(r); else { r.seenAt = seenAt; used.push(r); } }
      else if (r.soft && seenAt < 0) soft.push(r);
    }
    if (fresh.length) return pickFrom(fresh);
    return { soft: soft, used: used };
  }

  function freshAnywhere(S, E, w, h) {
    var bestR = null, bestKey = null;
    for (var i = 0; i < segs.length; i++) {
      var p = segs[i];
      if (recentIndex(fileOf(p)) >= 0) continue;
      var r = place(p, S, E, w, h);
      if (r.s > MAX_ZOOM) continue;
      if (!sharpAt(p.file, r.s, r.Tx, r.Ty, w, h)) continue;
      // Prefer covering the frame, then closeness of angle and ends.
      var key = (r.miss > MAX_MISS ? 1000 + r.miss : 0) + r.err * 2 + r.dev + Math.max(0, r.edge - MAX_EDGE) * 4 - (p.file.tier === 2 ? 0.5 : 0);
      if (bestKey === null || key < bestKey) { bestKey = key; bestR = r; bestR.photo = p; }
    }
    return bestR;
  }

  function best(S, E, w, h) {
    var ang = (Math.atan2(E.y - S.y, E.x - S.x) * 180 / Math.PI + 360) % 180;
    var b = Math.floor(ang) % 180;
    function around(n) {
      var pool = [];
      for (var k = -n; k <= n; k++) pool = pool.concat(bins[(b + k + 180) % 180]);
      return pool;
    }
    var pick = null;
    var near = rank(around(1), S, E, w, h);
    var c = choose(near);
    if (c && c.photo) pick = c;
    else {
      var wideRank = rank(around(4), S, E, w, h);
      var c2 = choose(wideRank);
      if (c2 && c2.photo) pick = c2;
      else {
        var soft = c2.soft, used = c2.used;
        if (soft.length) pick = pickFrom(soft);
        else {
          // Nothing fresh fits exactly or loosely. Rather than repeat a recent
          // photograph, look through the whole library for a photograph not shown
          // in the last NO_REPEAT results that is sharp and never above 1:1, and
          // take the one whose line is closest to the stroke.
          var alt = freshAnywhere(S, E, w, h);
          if (alt) pick = alt;
          else if (used.length) {
            // Only if every usable photograph was shown recently: reuse the one shown longest ago.
            used.sort(function (a, b2) { return a.seenAt - b2.seenAt || a.score - b2.score; });
            pick = used[0];
          } else {
            var all = rank(around(6), S, E, w, h);
          if (!all.length) all = rank(segs, S, E, w, h);
          if (!all.length) return null;
          pick = all[0];
          }
        }
      }
    }
    remember(fileOf(pick.photo));
    return pick;
  }

  function prefetchGroup(S, E, w, h) {
    var ranked = rank(poolFor(S, E), S, E, w, h);
    for (var i = 0; i < ranked.length; i++) {
      if (!ranked[i].exact || recentIndex(fileOf(ranked[i].photo)) >= 0) continue;
      prefetchThumb(ranked[i].photo);
      prefetch(ranked[i].photo);
      break;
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

  function paintPhoto(view, match, image, alpha) {
    ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, view.w, view.h);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.globalAlpha = alpha == null ? 1 : alpha;
    ctx.setTransform(match.s * view.dpr, 0, 0, match.s * view.dpr, match.Tx * view.dpr, match.Ty * view.dpr);
    ctx.drawImage(image, 0, 0, match.photo.file.w, match.photo.file.h);
    ctx.globalAlpha = 1;
    var color = match.photo.dark ? "rgba(17,17,17,0.8)" : "rgba(255,255,255,0.84)";
    strokeLine(view, shown.S, shown.E, color, 2);
  }

  // ---- NOW LOADING -------------------------------------------------------
  // While the photograph for the drawn line is loading, the drawn line stays
  // in the frame and a bright segment runs along it, with "NOW LOADING /
  // 読み込み中" in a corner of the frame. Nothing is delayed on purpose:
  // the indicator only appears if the wait lasts longer than SHOW_AFTER ms
  // (no flicker on fast / cached loads), and the photograph fades in once
  // the indicator has been visible for at least MIN_VISIBLE ms.
  var loadEl = document.getElementById("loading");
  var loadLabel = document.getElementById("loading-label");
  var SHOW_AFTER = 140;
  var MIN_VISIBLE = 420;
  var FADE_MS = 380;
  var loader = null;   // current loading state, or null
  var loadSeq = 0;
  var fade = null;     // current fade-in, or null
  var fadeSeq = 0;
  var shownImage = null;

  function ready(img) {
    return !!(img && img.complete && img.naturalWidth);
  }

  function placeLoadingLabel(S, E, view) {
    // Put the label in the corner farthest from the drawn line.
    var corners = { tl: 0, tr: view.w, bl: view.h, br: view.w + view.h };
    function dist(cx, cy) {
      var dx = E.x - S.x, dy = E.y - S.y, L2 = dx * dx + dy * dy || 1;
      var t = Math.max(0, Math.min(1, ((cx - S.x) * dx + (cy - S.y) * dy) / L2));
      return Math.hypot(cx - (S.x + t * dx), cy - (S.y + t * dy));
    }
    var names = ["bl", "br", "tl", "tr"], bestName = "bl", bestD = -1;
    for (var i = 0; i < names.length; i++) {
      var n = names[i];
      var cx = n.charAt(1) === "l" ? 60 : view.w - 60;
      var cy = n.charAt(0) === "b" ? view.h - 40 : 40;
      var d = dist(cx, cy);
      if (d > bestD + 1) { bestD = d; bestName = n; }
    }
    loadLabel.className = bestName.charAt(0) === "b" ? "bottom" : "top";
    if (bestName.charAt(1) === "l") { loadLabel.style.left = "14px"; loadLabel.style.right = "auto"; }
    else { loadLabel.style.right = "14px"; loadLabel.style.left = "auto"; }
  }

  function drawLoading(view, S, E, t) {
    clear(view);
    strokeLine(view, S, E, "rgba(255,255,255,0.55)", 2.25);
    // A short bright segment travelling back and forth along the drawn line.
    var len = Math.hypot(E.x - S.x, E.y - S.y) || 1;
    var ux = (E.x - S.x) / len, uy = (E.y - S.y) / len;
    var seg = Math.min(84, Math.max(28, len * 0.3));
    seg = Math.min(seg, len);
    var period = 2200;
    var ph = (((t % period) + period) % period) / period;
    var tri = ph < 0.5 ? ph * 2 : 2 - ph * 2;
    var ease = tri * tri * (3 - 2 * tri);
    var a0 = ease * (len - seg), a1 = a0 + seg;
    var steps = 14;
    ctx.save();
    ctx.lineCap = "round";
    for (var i = 0; i < steps; i++) {
      var u0 = a0 + seg * i / steps, u1 = a0 + seg * (i + 1) / steps + 0.6;
      var mid = (i + 0.5) / steps;
      ctx.globalAlpha = Math.sin(Math.PI * mid);
      strokeLine(view, { x: S.x + ux * u0, y: S.y + uy * u0 }, { x: S.x + ux * Math.min(u1, a1), y: S.y + uy * Math.min(u1, a1) }, "#fff", 3);
    }
    ctx.restore();
    // The end dot pulses gently.
    ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    ctx.fillStyle = "#fff";
    ctx.beginPath();
    ctx.arc(S.x, S.y, 3.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(E.x, E.y, 7 + 1.5 * Math.sin(t / 260), 0, Math.PI * 2);
    ctx.fill();
  }

  function startLoading(match, S, E) {
    stopLoading();
    var L = { id: ++loadSeq, match: match, S: S, E: E, t0: performance.now(), visibleAt: null, raf: 0, timer: 0 };
    loader = L;
    placeLoadingLabel(S, E, size());
    L.timer = setTimeout(function () {
      if (loader !== L || !shown || shown.match !== match) return;
      L.visibleAt = performance.now();
      loadEl.classList.add("on");
      loadEl.setAttribute("aria-hidden", "false");
      var loop = function (now) {
        if (loader !== L) return;
        drawLoading(size(), S, E, now - L.t0);
        L.raf = requestAnimationFrame(loop);
      };
      L.raf = requestAnimationFrame(loop);
    }, SHOW_AFTER);
  }

  function stopLoading() {
    if (!loader) return;
    clearTimeout(loader.timer);
    cancelAnimationFrame(loader.raf);
    loader = null;
    loadEl.classList.remove("on");
    loadEl.setAttribute("aria-hidden", "true");
  }

  function stopFade() {
    if (!fade) return;
    clearTimeout(fade.timer);
    cancelAnimationFrame(fade.raf);
    fade = null;
  }

  // Show an image for the current result. If it arrives while the NOW LOADING
  // indicator is up, wait out MIN_VISIBLE and fade the photograph in.
  function reveal(match, image) {
    if (!shown || shown.match !== match) return;
    shownImage = image;
    if (fade && fade.match === match) { fade.image = image; return; }
    var L = loader && loader.match === match ? loader : null;
    if (!L || L.visibleAt == null) {
      stopLoading();
      paintPhoto(size(), match, image);
      return;
    }
    var wait = Math.max(0, MIN_VISIBLE - (performance.now() - L.visibleAt));
    var F = { id: ++fadeSeq, match: match, image: image, raf: 0, timer: 0 };
    stopFade();
    fade = F;
    F.timer = setTimeout(function () {
      if (fade !== F) return;
      stopLoading();
      var start = performance.now();
      var step = function (now) {
        if (fade !== F || !shown || shown.match !== match) return;
        var k = Math.min(1, (now - start) / FADE_MS);
        var e = 1 - Math.pow(1 - k, 3);
        paintPhoto(size(), match, F.image, e);
        if (k < 1) F.raf = requestAnimationFrame(step);
        else fade = null;
      };
      F.raf = requestAnimationFrame(step);
    }, wait);
  }

  function giveUp(match, S, E) {
    // Both images failed: never leave the indicator on screen.
    if (!shown || shown.match !== match) return;
    stopLoading();
    stopFade();
    var view = size();
    clear(view);
    fingerLine(view, S, E);
  }


  function show(match, S, E) {
    var view = size();
    stopLoading();
    stopFade();
    shown = { match: match, S: S, E: E };
    shownImage = null;
    app.classList.add("result");
    app.classList.remove("drawing");
    again.textContent = "もう一本引く";
    again.disabled = false;
    again.classList.add("ready");
    var full = prefetch(match.photo);
    var thumb = prefetchThumb(match.photo);
    var thumbOk = match.s * match.photo.file.w / 640 <= THUMB_MAX_ZOOM;
    var failed = { thumb: false, full: false };
    function paintThumb() {
      if (!shown || shown.match !== match) return;
      if (!thumbOk) return;
      if (ready(full)) return;
      if (shownImage === thumb) return;
      reveal(match, thumb);
      performance.mark("thumb-painted");
    }
    function paintFull() {
      if (!shown || shown.match !== match) return;
      reveal(match, full);
      performance.mark("full-painted");
    }
    function onFail(which) {
      return function () {
        failed[which] = true;
        if (!shown || shown.match !== match) return;
        if (shownImage) return;
        if (failed.full && (failed.thumb || !thumbOk)) giveUp(match, S, E);
      };
    }
    if (ready(full)) {
      paintFull();
      return;
    }
    var thumbReady = thumbOk && ready(thumb);
    if (thumbReady) paintThumb();
    else {
      clear(view);
      strokeLine(view, S, E, "rgba(255,255,255,0.6)", 2.25);
      startLoading(match, S, E);
      if (thumbOk) {
        thumb.addEventListener("load", paintThumb, { once: true });
        thumb.addEventListener("error", onFail("thumb"), { once: true });
      }
    }
    full.addEventListener("load", paintFull, { once: true });
    full.addEventListener("error", onFail("full"), { once: true });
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
    stopLoading();
    stopFade();
    shown = null;
    shownImage = null;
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
      if (img) { shownImage = img; if (!(fade && fade.match === shown.match)) paintPhoto(view, shown.match, img); }
      else if (loader && loader.match === shown.match) {
        placeLoadingLabel(shown.S, shown.E, view);
        if (loader.visibleAt == null) { clear(view); strokeLine(view, shown.S, shown.E, "rgba(255,255,255,0.6)", 2.25); }
      } else clear(view);
    } else clear(view);
  });

  placePrompt();
  clear(size());
  window.__boot = "ok " + files.length + " " + segs.length;
  window.__chokusen = { recent: function () { return recent.slice(); }, resetRecent: function () { recent = []; try { window.localStorage.removeItem(HIST_KEY); } catch (err) {} }, best: best, place: place, segs: segs, files: files, size: size,
    limits: { zoom: MAX_ZOOM, angle: MAX_ANGLE, dev: MAX_DEV, miss: MAX_MISS, edge: MAX_EDGE } };
  } catch (err) {
    window.__boot = String(err && err.stack || err);
  }
})();
