(function () {
  try {
  var photos = (window.LIBRARY && window.LIBRARY.photos) || [];
  var app = document.getElementById("app");
  var stage = document.getElementById("stage");
  var canvas = document.getElementById("ink");
  var prompt = document.getElementById("prompt");
  var again = document.getElementById("again");
  var ctx = canvas.getContext("2d");
  var bins = [];
  var sprite = new Image();
  var fullCache = Object.create(null);
  var drag = null;
  var shown = null;

  for (var i = 0; i < 60; i++) bins.push([]);
  photos.forEach(function (p) {
    if (p.angle == null) {
      p.angle = (Math.atan2(p.y2 - p.y1, p.x2 - p.x1) * 180 / Math.PI + 360) % 180;
    }
    var b = Math.floor(((p.angle % 180) + 180) % 180 / 3) % 60;
    bins[b].push(p);
  });

  // The full contact sheet is only worth fetching while the library is small.
  // Larger libraries load a thumb for the chosen photograph, then the file itself.
  function fileOf(photo) {
    return photo.file || photo.id;
  }

  if (photos.length && photos.length <= 400) sprite.src = "thumbs/sheet.jpg";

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

  function place(photo, S, E, w, h) {
    var dx = E.x - S.x;
    var dy = E.y - S.y;
    var stroke = Math.hypot(dx, dy);
    var sang = Math.atan2(dy, dx);
    var ax = photo.x1;
    var ay = photo.y1;
    var bx = photo.x2;
    var by = photo.y2;
    var pang = Math.atan2(by - ay, bx - ax);
    var flip = Math.abs(Math.atan2(Math.sin(pang + Math.PI - sang), Math.cos(pang + Math.PI - sang)))
      < Math.abs(Math.atan2(Math.sin(pang - sang), Math.cos(pang - sang)));
    if (flip) {
      ax = photo.x2;
      ay = photo.y2;
      bx = photo.x1;
      by = photo.y1;
    }
    var plen = Math.hypot(bx - ax, by - ay);
    var s = stroke / plen;
    var Tx = S.x - s * ax;
    var Ty = S.y - s * ay;
    var x0 = (0 - Tx) / s;
    var y0 = (0 - Ty) / s;
    var x1 = (w - Tx) / s;
    var y1 = (h - Ty) / s;
    var coverW = Math.max(0, Math.min(x1, photo.w) - Math.max(x0, 0));
    var coverH = Math.max(0, Math.min(y1, photo.h) - Math.max(y0, 0));
    var frac = 1 - (coverW * coverH) / ((x1 - x0) * (y1 - y0));
    // How many screen pixels of the stage fall outside the photograph.
    var miss = Math.max(
      Math.max(0, -x0) * s,
      Math.max(0, x1 - photo.w) * s,
      Math.max(0, -y0) * s,
      Math.max(0, y1 - photo.h) * s
    );
    var err = angDiff(photo.angle, (Math.atan2(dy, dx) * 180 / Math.PI + 360) % 180);
    // Past 1.2x the crop reads as zoomed in.
    var over = Math.max(0, s - 1.2);
    var score = err * 16 + miss * 0.35 + over * 50;
    return { s: s, Tx: Tx, Ty: Ty, frac: frac, miss: miss, err: err, over: over, score: score };
  }

  function isExact(placed) {
    return placed.err <= 0.5 && placed.miss <= 1 && placed.over === 0;
  }

  function binOf(angle) {
    return Math.floor(((angle % 180) + 180) % 180 / 3) % 60;
  }

  function poolFor(S, E) {
    var ang = (Math.atan2(E.y - S.y, E.x - S.x) * 180 / Math.PI + 360) % 180;
    var b = binOf(ang);
    var pool = [];
    for (var k = -2; k <= 2; k++) pool = pool.concat(bins[(b + k + 60) % 60]);
    return pool.length ? pool : photos;
  }

  function bestIn(list, S, E, w, h) {
    var winner = null;
    for (var i = 0; i < list.length; i++) {
      var placed = place(list[i], S, E, w, h);
      if (!winner || placed.score < winner.score) {
        winner = placed;
        winner.photo = list[i];
      }
    }
    return winner;
  }

  function best(S, E, w, h) {
    var near = bestIn(poolFor(S, E), S, E, w, h);
    if (near && isExact(near)) return near;
    var all = bestIn(photos, S, E, w, h);
    return all || near;
  }

  function prefetchGroup(S, E, w, h) {
    var pool = poolFor(S, E);
    var ranked = [];
    for (var i = 0; i < pool.length; i++) {
      var placed = place(pool[i], S, E, w, h);
      placed.photo = pool[i];
      ranked.push(placed);
    }
    ranked.sort(function (a, b) { return a.score - b.score; });
    if (ranked[0]) prefetch(ranked[0].photo);
    for (var j = 1; j < ranked.length && j < 3; j++) {
      var thumb = new Image();
      thumb.src = "thumbs/" + fileOf(ranked[j].photo) + ".jpg";
    }
  }

  function prefetch(photo) {
    if (!photo || fullCache[photo.id]) return fullCache[photo.id];
    var img = new Image();
    img.src = "photos/" + fileOf(photo) + ".jpg";
    fullCache[photo.id] = img;
    return img;
  }

  function paintPhoto(view, match, image) {
    ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, view.w, view.h);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.setTransform(match.s * view.dpr, 0, 0, match.s * view.dpr, match.Tx * view.dpr, match.Ty * view.dpr);
    if (image === sprite) {
      var p = match.photo;
      ctx.drawImage(sprite, p.sx, p.sy, p.sw, p.sh, 0, 0, p.w, p.h);
    } else {
      ctx.drawImage(image, 0, 0, match.photo.w, match.photo.h);
    }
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
    var thumb = new Image();
    thumb.src = "thumbs/" + fileOf(match.photo) + ".jpg";
    function paintThumb() {
      if (!shown || shown.match.photo.id !== match.photo.id) return;
      if (full.complete && full.naturalWidth) return;
      paintPhoto(size(), match, thumb);
      performance.mark("thumb-painted");
    }
    if (sprite.complete && sprite.naturalWidth && match.photo.sw) {
      paintPhoto(view, match, sprite);
      performance.mark("thumb-painted");
    } else if (thumb.complete && thumb.naturalWidth) {
      paintThumb();
    } else {
      clear(view);
      strokeLine(view, S, E, "#000", 2.25);
      thumb.addEventListener("load", paintThumb, { once: true });
    }
    function paintFull() {
      if (!shown || shown.match.photo.id !== match.photo.id) return;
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
    if (shown) paintPhoto(view, shown.match, fullCache[shown.match.photo.id] && fullCache[shown.match.photo.id].complete ? fullCache[shown.match.photo.id] : sprite);
    else clear(view);
  });

  placePrompt();
  clear(size());
  window.__boot = "ok " + photos.length;
  } catch (err) {
    window.__boot = String(err && err.stack || err);
  }
})();
