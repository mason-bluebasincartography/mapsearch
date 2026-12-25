// The Driftless sheet. The customer's proof and the print file both come from drawSheet, so they match.
// Sizes are in inches and points. The map is laid out at `ppi` map pixels per inch whatever the output size;
// a proof only lowers the pixel ratio, so names, roads, and line weights land in the same places.
const bbcSheet = (() => {
  const EARTH = 40075016.686, IN = .0254;
  const zoomAt = (lat, k, ppi) => Math.log2(EARTH * Math.cos(lat * Math.PI / 180) * ppi / (512 * k * IN));
  const ppiAt = (lat, k, zoom) => 2 ** zoom * 512 * k * IN / (EARTH * Math.cos(lat * Math.PI / 180));
  const inches = (cfg, d) => d.o === "portrait" ? cfg.sheet.inches : [...cfg.sheet.inches].reverse();
  const FONT = ["Architects Daughter Regular"];
  const abs = u => new URL(u, document.baseURI).href;

  // ---------- the map style, sized in points at a given map pixels per inch
  function mapStyle(cfg, ppi, k, framing){
    const c = cfg.colors, pt = v => v / 72 * ppi, thin = Math.min(1.25, Math.max(.7, (32000 / k) ** .5));
    const cls = (...v) => ["in", ["get", "class"], ["literal", v]];
    const mainRail = ["all", cls("rail"), ["!", ["has", "service"]]]; // yards and sidings print as dark blobs
    const L = [{id: "bg", type: "background", paint: {"background-color": c.land}}];
    const add = l => L.push(Object.assign({source: "omt"}, l));
    const fill = (id, layer, filter, color, op = 1) => add({id, type: "fill", "source-layer": layer, filter, paint: {"fill-color": color, "fill-opacity": op, "fill-antialias": false}});
    fill("park", "landcover", cls("grass"), c.park, .55);
    // Woodland is a mask read as elevation: 0 no data, 40 open, 255 wooded.
    L.push({id: "woods", type: "color-relief", source: "woods", paint: {"color-relief-color": ["interpolate", ["linear"], ["elevation"], 0, "rgba(0,0,0,0)", 132, "rgba(0,0,0,0)", 158, c.wood]}});
    fill("wet", "landcover", cls("wetland"), c.wet, .6);
    fill("sand", "landcover", cls("sand"), c.sand);
    fill("builtup", "landuse", cls("residential", "suburb", "neighbourhood", "commercial", "industrial", "retail"), c.town, .55);
    L.push({id: "shade", type: "hillshade", source: "dem", paint: {"hillshade-exaggeration": .7, "hillshade-shadow-color": c.shadow, "hillshade-highlight-color": c.light, "hillshade-accent-color": c.shadow, "hillshade-illumination-direction": 315}});
    L.push({id: "trees", type: "symbol", source: "trees", layout: {"icon-image": "tree", "icon-size": 1, "icon-allow-overlap": true, "icon-ignore-placement": true}, paint: {"icon-opacity": .55}});
    const line = (id, layer, filter, color, w, extra = {}, layout = {}) => add({id, type: "line", "source-layer": layer, filter, layout: Object.assign({"line-cap": "round", "line-join": "round"}, layout), paint: Object.assign({"line-color": color, "line-width": Math.max(framing ? .5 : 0, pt(w))}, extra)});
    line("border", "boundary", ["all", ["<=", ["coalesce", ["get", "admin_level"], 99], 6], ["!=", ["get", "maritime"], 1]], c.border, 1, {"line-dasharray": [7, 3, 1, 3], "line-opacity": .6}, {"line-cap": "butt"});
    line("stream", "waterway", ["!=", ["get", "brunnel"], "tunnel"], c.stream, .9 * thin);
    // Ink the shore first and lay the water over it, so the clipped tile edges inside a lake never show.
    line("shore", "water", ["!=", ["get", "brunnel"], "tunnel"], c.shore, 2.1 * thin);
    fill("water", "water", ["!=", ["get", "brunnel"], "tunnel"], c.water);
    fill("building", "building", ["has", "render_height"], c.building, .8);
    line("track", "transportation", cls("track"), c.road_minor, .45 * thin, {"line-dasharray": [4, 3], "line-opacity": .6}, {"line-cap": "butt"});
    line("minor", "transportation", cls("minor", "service", "tertiary"), c.road_minor, 1 * thin);
    line("second", "transportation", cls("secondary"), c.road_minor, 1.7 * thin);
    line("major", "transportation", cls("motorway", "trunk", "primary"), c.road_major, 2.6 * thin);
    line("rail", "transportation", mainRail, c.rail, .7, {}, {"line-cap": "butt"});
    line("ties", "transportation", mainRail, c.rail, 3.2, {"line-dasharray": [.22, 1.5]}, {"line-cap": "butt"});

    // ---------- names. Later layers win a collision, so the list runs from least to most important.
    const big = framing ? 2 : 1, name = ["coalesce", ["get", "name:latin"], ["get", "name"]];
    const text = (id, src, layer, filter, size, color, halo, layout = {}) => L.push(Object.assign({id, type: "symbol", source: src, filter,
      layout: Object.assign({"text-field": name, "text-font": FONT, "text-size": Array.isArray(size) ? ["*", pt(big), size] : pt(size * big), "text-max-width": 7, "text-line-height": 1.05, "text-padding": pt(3)}, layout),
      paint: {"text-color": color, "text-halo-color": halo, "text-halo-width": pt(1.1), "text-halo-blur": pt(.7)}}, layer ? {"source-layer": layer} : {}));
    const along = {"symbol-placement": "line", "symbol-spacing": pt(900), "text-max-angle": 30, "text-letter-spacing": .12};
    if (!framing){
      text("roadname", "omt", "transportation_name", cls("secondary", "tertiary", "minor"), 8, c.land_text, c.land, Object.assign({}, along, {"text-letter-spacing": .05, "text-padding": pt(14)}));
      text("streamname", "omt", "waterway", ["all", ["has", "name"], ["!=", ["get", "class"], "river"]], 9, c.water_text, c.land, along);
      text("landform", "names", null, ["==", ["get", "kind"], "land"], 10, c.land_text, c.land, {"text-letter-spacing": .05});
      text("lake", "names", null, ["==", ["get", "kind"], "lake"], ["get", "pt"], c.water_text, c.water, {"text-letter-spacing": .08, "symbol-sort-key": ["-", 0, ["get", "pt"]], "text-variable-anchor": ["center", "top", "bottom", "left", "right"], "text-radial-offset": .9, "text-justify": "auto"});
      // Rivers are lettered from wider, simpler tiles, so a long name is not cut at a tile edge.
      text("rivername", "wide", "waterway", ["all", ["has", "name"], ["==", ["get", "class"], "river"]], 16, c.water_text, c.water, Object.assign({}, along, {"text-letter-spacing": .2}));
    }
    else text("lake", "omt", "water_name", ["has", "name"], 16, c.water_text, c.water);
    const rank = {"symbol-sort-key": ["coalesce", ["get", "rank"], 99]};
    text("hamlet", "omt", "place", framing ? cls("village") : cls("village", "hamlet"), ["match", ["get", "class"], "village", 17, 12.5], c.ink, c.land, rank);
    text("town", "omt", "place", cls("town"), 22, c.ink, c.land, rank);
    text("city", "omt", "place", cls("city"), 27, c.ink, c.land, rank);
    // Invisible squares that hold names off the border, the lettering, and the customer's markers.
    L.push({id: "keepout", type: "symbol", source: "keepout", layout: {"icon-image": "blank", "icon-size": 1, "icon-allow-overlap": true, "icon-padding": 0}});
    const empty = {type: "geojson", data: {type: "FeatureCollection", features: []}};
    return {version: 8, glyphs: abs("glyphs/") + "{fontstack}/{range}.pbf", layers: L, sources: {
      omt: {type: "vector", url: cfg.tiles},
      ...(framing ? {} : {wide: {type: "vector", url: cfg.tiles, maxzoom: 11}}),
      woods: {type: "raster-dem", url: "pmtiles://" + abs(cfg.woods), tileSize: 256, encoding: "terrarium"},
      dem: {type: "raster-dem", tiles: [cfg.terrain], encoding: "terrarium", tileSize: 256, maxzoom: 13},
      names: empty, trees: empty, keepout: empty}};
  }

  // ---------- small drawings used by the map
  function treeMark(ppi, color){
    const w = Math.round(.17 * ppi), h = Math.round(.06 * ppi), c = document.createElement("canvas"); c.width = w; c.height = h;
    const g = c.getContext("2d"); g.strokeStyle = color; g.lineWidth = Math.max(1, ppi * .008); g.lineCap = "round"; g.beginPath();
    g.moveTo(w * .04, h * .8); g.quadraticCurveTo(w * .2, h * .02, w * .36, h * .62); g.quadraticCurveTo(w * .52, h * .02, w * .68, h * .7); g.quadraticCurveTo(w * .82, h * .15, w * .96, h * .85); g.stroke();
    return g.getImageData(0, 0, w, h);
  }
  const load = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error("Could not load " + src)); i.src = src; });

  // Tree marks on a jittered grid wherever the woodland mask says wooded. The jitter is fixed, so proof and print agree.
  async function treePoints(cfg, map, W, H, ppi){
    const pm = new pmtiles.PMTiles(abs(cfg.woods)), z = 11, n = 2 ** z, tiles = {}, step = .27 * ppi, pts = [];
    const px = ([lng, lat]) => [(lng + 180) / 360 * n * 256, (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * n * 256];
    let seed = 11; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    const [x0, y0] = px(map.unproject([0, 0]).toArray()), [x1, y1] = px(map.unproject([W, H]).toArray()), jobs = [];
    for (let x = Math.floor(x0 / 256); x <= Math.floor(x1 / 256); x++) for (let y = Math.floor(y0 / 256); y <= Math.floor(y1 / 256); y++) jobs.push((async () => {
      const t = await pm.getZxy(z, x, y); if (!t) return;
      const img = await createImageBitmap(new Blob([t.data]), {colorSpaceConversion: "none", premultiplyAlpha: "none"});
      const c = document.createElement("canvas"); c.width = c.height = 256; const g = c.getContext("2d", {willReadFrequently: true}); g.drawImage(img, 0, 0);
      tiles[x + "/" + y] = g.getImageData(0, 0, 256, 256).data;
    })());
    await Promise.all(jobs);
    for (let row = 0, y = step / 2; y < H; y += step * .62, row++) for (let x = (row % 2) * step / 2; x < W; x += step){
      const sx = x + (rnd() - .5) * step * .7, sy = y + (rnd() - .5) * step * .4, keep = rnd() < .8;
      const mx = x0 + (x1 - x0) * sx / W, my = y0 + (y1 - y0) * sy / H, t = tiles[Math.floor(mx / 256) + "/" + Math.floor(my / 256)];
      if (!t || !keep) continue;
      const i = (Math.floor(my % 256) * 256 + Math.floor(mx % 256)) * 4;
      if (t[i] * 256 + t[i + 1] + t[i + 2] / 256 - 32768 > 175) pts.push(map.unproject([sx, sy]).toArray());
    }
    return pts;
  }

  // Lake and landform names come from the USGS list. A lake is named only where the map shows water, and larger water gets larger type.
  function namePoints(map, gaz, W, H, ppi){
    const b = map.getBounds(), out = [], seen = [];
    const inView = gaz.filter(r => "LRBVGMIEF".includes(r[1]) && r[2] > b.getWest() && r[2] < b.getEast() && r[3] > b.getSouth() && r[3] < b.getNorth());
    // Water painted once on a small fixed-size mask, so asking "is this wet" is quick and the same for proof and print.
    const m = 24 / ppi, mw = Math.ceil(W * m), mask = document.createElement("canvas"); mask.width = mw; mask.height = Math.ceil(H * m);
    const g = mask.getContext("2d", {willReadFrequently: true}), nw = b.getNorthWest(), se = b.getSouthEast(), my = lat => Math.asinh(Math.tan(lat * Math.PI / 180)), y0 = my(nw.lat), y1 = my(se.lat);
    for (const f of map.querySourceFeatures("omt", {sourceLayer: "water"})){
      if (f.properties.brunnel === "tunnel" || !f.geometry.type.endsWith("Polygon")) continue;
      for (const poly of f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates){
        g.beginPath(); for (const ring of poly) ring.forEach(([lng, lat], i) => g[i ? "lineTo" : "moveTo"]((lng - nw.lng) / (se.lng - nw.lng) * mw, (my(lat) - y0) / (y1 - y0) * mask.height)); g.fill("evenodd");
      }
    }
    const water = g.getImageData(0, 0, mw, mask.height).data;
    const wet = (x, y) => x > 0 && y > 0 && x < W && y < H && water[(Math.floor(y * m) * mw + Math.floor(x * m)) * 4 + 3] > 127;
    for (const [name, code, lng, lat] of inView){
      const q = map.project([lng, lat]); let {x, y} = q, pt = 0;
      if ("LRB".includes(code)){
        if (!wet(x, y)){ // the listed point can sit just off the water, or at a dam
          let hit = null;
          for (const r of [.08, .16, .3]) for (let a = 0; a < 8 && !hit; a++){ const X = x + Math.cos(a * Math.PI / 4) * r * ppi, Y = y + Math.sin(a * Math.PI / 4) * r * ppi; if (wet(X, Y)) hit = [X, Y]; }
          if (!hit) continue; [x, y] = hit;
        }
        const run = (dx, dy) => { let s = 0; while (s < 5 && wet(x + dx * (s + .1) * ppi, y + dy * (s + .1) * ppi)) s += .1; return s; };
        const e = run(1, 0), w = run(-1, 0), n = run(0, -1), s = run(0, 1);
        x += (e - w) / 2 * ppi; // center on the open water either side of the point
        if (!wet(x, y)) x -= (e - w) / 2 * ppi;
        pt = Math.min(20, Math.max(9.5, 8.5 + 3.2 * Math.sqrt((e + w) * (n + s))));
        if (code === "B") pt = Math.min(pt, 12);
      }
      if (seen.some(p => p[0] === name && Math.hypot(p[1] - x, p[2] - y) < 1.5 * ppi)) continue;
      seen.push([name, x, y]);
      out.push({type: "Feature", properties: {name, kind: pt ? "lake" : "land", pt}, geometry: {type: "Point", coordinates: map.unproject([x, y]).toArray()}});
    }
    // The Great Lakes and Green Bay have no usable point in the list, so each is named at its widest open water in the frame.
    const best = {}, great = ([lng, lat]) => lat > 46.5 ? (lng > -92.1 ? "Lake Superior" : "") : lng < -88.05 || lat < 42.3 ? "" :
      lat > 44.5 && (lng + 87.98) * .87 - (lat - 44.5) * 1.05 < 0 ? "Green Bay" : lng > -87.95 ? "Lake Michigan" : "";
    for (let x = 1.6; x < W / ppi - 1.5; x += .8) for (let y = 1.6; y < H / ppi - 3; y += .8){
      let r = 0; while (r < 5 && [0, 1, 2, 3, 4, 5, 6, 7].every(a => wet((x + Math.cos(a * Math.PI / 4) * (r + .25)) * ppi, (y + Math.sin(a * Math.PI / 4) * (r + .25)) * ppi))) r += .25;
      if (r < 1.4) continue;
      const at = map.unproject([x * ppi, y * ppi]).toArray(), name = great(at);
      if (name && r > (best[name] ? best[name].r : 0)) best[name] = {r, at};
    }
    for (const [name, v] of Object.entries(best)) out.push({type: "Feature", properties: {name, kind: "lake", pt: 30}, geometry: {type: "Point", coordinates: v.at}});
    return out;
  }

  // ---------- lettering and rules, as page elements so they stay sharp type in the PDF
  const dms = (v, a, b) => { const t = Math.round(Math.abs(v) * 3600), p = n => String(n).padStart(2, "0"); return `${Math.floor(t / 3600)}° ${p(Math.floor(t / 60) % 60)}' ${p(t % 60)}" ${v < 0 ? b : a}`; };
  function bar(k){
    const len = [5, 4, 2, 1].find(m => m * 63360 / k <= 4.6) || .5, w = len * 63360 / k;
    return {w, html: `<div class="s-bar" style="width:calc(var(--in)*${w})"><i></i><i></i><i></i></div><div class="s-num" style="width:calc(var(--in)*${w})"><span>0</span><span>${len / 2}</span><span>${len} ${len === 1 ? "mile" : "miles"}</span></div>`};
  }
  function furnish(el, cfg, d){
    const [w, h] = inches(cfg, d), B = cfg.sheet.bleed, esc = t => { const s = document.createElement("span"); s.textContent = t || ""; return s.innerHTML; };
    el.className = "bbc-sheet"; el.style.setProperty("--w", w + 2 * B); el.style.setProperty("--h", h + 2 * B); el.style.setProperty("--b", B);
    el.innerHTML = `<canvas></canvas><div class="s-frame"><div class="s-title"><p class="t">${esc(d.t)}</p>${d.u ? `<p class="u">${esc(d.u)}</p>` : ""}<p class="c">${dms(d.c[1], "N", "S")}, ${dms(d.c[0], "E", "W")}</p></div><div class="s-scale">${bar(d.k).html}</div><svg class="s-north" viewBox="0 0 40 52"><path d="M20,2V50M4,30H36M20,2L15,14M20,2L25,14M12,22L28,38M28,22L12,38" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg><p class="s-credit">Blue Basin Cartography. ${esc(cfg.credit)}</p></div><div class="s-pins"></div>`;
  }
  // Boxes, in inches from the canvas corner, that names and heavy detail stay out of.
  function boxes(el){
    const r = el.getBoundingClientRect(), u = r.width / parseFloat(el.style.getPropertyValue("--w"));
    return [...el.querySelectorAll(".s-title,.s-scale,.s-north,.s-credit,.s-pin i,.s-pin em")].map(e => { const b = e.getBoundingClientRect(); return {soft: !e.closest(".s-pin"), x0: (b.left - r.left) / u, y0: (b.top - r.top) / u, x1: (b.right - r.left) / u, y1: (b.bottom - r.top) / u}; });
  }

  async function drawSheet(el, cfg, d, gaz, opt = {}){
    const say = opt.progress || (t => console.log(t)), [w, h] = inches(cfg, d), B = cfg.sheet.bleed, wIn = w + 2 * B, hIn = h + 2 * B, warnings = [];
    furnish(el, cfg, d);
    await document.fonts.load('20px "Architects Daughter"'); await document.fonts.ready;
    const ppi = Math.max(cfg.print.min_ppi, ppiAt(d.c[1], d.k, d.k <= cfg.print.detail_scale ? 14.02 : 13.02));
    const W = Math.round(wIn * ppi), H = Math.round(hIn * ppi), cap = cfg.print.max_canvas_px;
    const ratio = Math.min((opt.outPx || cap) / W, cap / W, cap / H, 1);
    const wrap = document.createElement("div"); wrap.style.cssText = "position:fixed;left:0;top:0;width:0;height:0;overflow:hidden;visibility:hidden";
    const box = document.createElement("div"); box.style.cssText = `width:${W}px;height:${H}px`; wrap.append(box); document.body.append(wrap);
    say("Gathering roads, water, and terrain.");
    const map = new maplibregl.Map({container: box, style: mapStyle(cfg, ppi, d.k), center: d.c, zoom: zoomAt(d.c[1], d.k, ppi), interactive: false, attributionControl: false, fadeDuration: 0, trackResize: false,
      pixelRatio: ratio, maxCanvasSize: [cap, cap], canvasContextAttributes: {preserveDrawingBuffer: true}, maxTileCacheSize: 1500});
    try {
      map.on("error", e => warnings.push(String(e.error && e.error.message || e)));
      map.on("styleimagemissing", () => {});
      const idle = () => new Promise((ok, no) => { const t = setTimeout(() => no(new Error("The map took too long to draw.")), opt.timeout || 180000); map.once("idle", () => { clearTimeout(t); ok(); }); });
      await new Promise((ok, no) => { const t = setTimeout(() => no(new Error(warnings[0] || "The map did not load.")), 90000); map.once("load", () => { clearTimeout(t); ok(); }); });
      map.addImage("tree", treeMark(ppi, cfg.colors.tree));
      const q = Math.round(.25 * ppi); map.addImage("blank", new ImageData(q, q));
      const pins = el.querySelector(".s-pins");
      for (const [lng, lat, label] of d.p){
        const p = map.project([lng, lat]), e = document.createElement("div"); if (p.x < 0 || p.y < 0 || p.x > W || p.y > H) { warnings.push("Marker outside the map: " + label); continue; }
        e.className = "s-pin" + (p.x > W * .72 ? " left" : ""); e.style.left = p.x / W * 100 + "%"; e.style.top = p.y / H * 100 + "%";
        const em = document.createElement("em"); em.textContent = label; e.append(document.createElement("i")); if (label) e.append(em); pins.append(e);
      }
      const hold = [], put = (x, y) => hold.push(map.unproject([x * ppi, y * ppi]).toArray()), f = B + .5, clear = boxes(el);
      for (let x = 0; x <= wIn; x += .22) for (const y of [f, hIn - f]) for (const o of [-.45, -.22, 0, .2]) put(x, y + (y === f ? o : -o));
      for (let y = 0; y <= hIn; y += .22) for (const x of [f, wIn - f]) for (const o of [-.45, -.22, 0, .2]) put(x + (x === f ? o : -o), y);
      for (const c of clear) for (let x = c.x0 + .1; x < c.x1 + .1; x += .2) for (let y = c.y0 + .1; y < c.y1 + .1; y += .2) put(Math.min(x, c.x1), Math.min(y, c.y1));
      const pts = (a) => ({type: "FeatureCollection", features: a.map(c => ({type: "Feature", properties: {}, geometry: {type: "Point", coordinates: c}}))});
      map.getSource("keepout").setData(pts(hold)); await idle();
      say("Lettering the lakes, hills, and towns.");
      const names = namePoints(map, gaz, W, H, ppi);
      map.getSource("names").setData({type: "FeatureCollection", features: names});
      map.getSource("trees").setData(pts(await treePoints(cfg, map, W, H, ppi)));
      await idle();
      say("Aging the paper.");
      const src = map.getCanvas(), out = el.querySelector("canvas"), g = out.getContext("2d"); out.width = src.width; out.height = src.height;
      g.drawImage(src, 0, 0);
      const s = out.width / wIn;
      for (const c of clear.filter(c => c.soft)){ // a soft wash behind the lettering
        g.save(); g.shadowColor = cfg.colors.paper; g.shadowBlur = .6 * s; g.shadowOffsetX = out.width * 2; g.fillStyle = "#000"; g.globalAlpha = .7;
        g.fillRect(c.x0 * s - out.width * 2 - .08 * s, c.y0 * s, (c.x1 - c.x0 + .16) * s, (c.y1 - c.y0) * s); g.restore();
      }
      g.globalCompositeOperation = "multiply"; const paper = await load(abs("img/paper.jpg"));
      if (h > w){ g.save(); g.translate(out.width, 0); g.rotate(Math.PI / 2); g.drawImage(paper, 0, 0, out.height, out.width); g.restore(); } else g.drawImage(paper, 0, 0, out.width, out.height);
      g.globalCompositeOperation = "source-over";
      const shown = map.queryRenderedFeatures({layers: ["lake", "landform", "hamlet", "town", "city", "rivername"]}).map(f => f.properties["name:latin"] || f.properties.name);
      return {css_ppi: Math.round(ppi), canvas: [out.width, out.height], out_ppi: Math.round(out.width / wIn), zoom: +map.getZoom().toFixed(3), names: [...new Set(shown)].sort(), warnings: [...new Set(warnings)]};
    } finally { map.remove(); wrap.remove(); }
  }
  return {drawSheet, furnish, mapStyle, zoomAt, inches, EARTH, IN};
})();
