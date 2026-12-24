// Blue Basin custom map builder. Framing, style, title, and marked places for a custom map request.
// Embedded on the store it hands the design to the page's request form; on its own it opens an email.
(async () => {
const $ = id => document.getElementById(id);
const [CFG, WI] = await Promise.all(["config.json", "wisconsin.json"].map(async f => (await fetch(f)).json()));
const EMBED = window.parent !== window;
const BASE = new URL(".", location.href).href;
const EARTH = 40075016.686, IN = .0254;
const post = m => { if (EMBED) try { window.parent.postMessage(m, CFG.store_url); } catch (e) {} };
const track = (name, data) => post({type: "bbc-custom-event", name, data: data || {}});
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const cut = (v, n) => String(v == null ? "" : v).slice(0, n);

// ---------- design state; the link carries it in the hash, so it never reaches a server log
const S = Object.assign({q: "", places: []}, CFG.start);
function readHash(){
  const m = location.hash.match(/d=([A-Za-z0-9_-]+)/);
  if (!m) return false;
  try {
    const bin = atob(m[1].replace(/-/g, "+").replace(/_/g, "/"));
    const d = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0))));
    const ll = a => Array.isArray(a) && a.length > 1 && a.every((v, i) => i > 1 || Number.isFinite(v)) && Math.abs(a[1]) <= 85;
    if (Object.hasOwn(CFG.styles, d.s)) S.style = d.s;
    if (Object.hasOwn(CFG.sizes, d.z)) S.size = d.z;
    if (d.o === "portrait" || d.o === "landscape") S.orientation = d.o;
    if (ll(d.c)) S.center = [d.c[0], d.c[1]];
    if (d.k > 500 && d.k < 1e8) S.scale = d.k;
    S.title = cut(d.t, 48); S.subtitle = cut(d.u, 70); S.q = cut(d.q, 190);
    S.places = (Array.isArray(d.p) ? d.p : []).filter(ll).slice(0, CFG.max_places).map(p => ({lng: p[0], lat: p[1], label: cut(p[2], 40)}));
    return true;
  } catch (e) { return false; }
}
function link(){
  const r = v => Math.round(v * 1e5) / 1e5;
  const d = {s: S.style, z: S.size, o: S.orientation, c: S.center.map(r), k: Math.round(S.scale), t: S.title, u: S.subtitle, q: S.q, p: S.places.map(p => [r(p.lng), r(p.lat), p.label])};
  const b = btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(d)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return CFG.builder_url + "#d=" + b;
}
let changed = readHash();

// ---------- controls
function radios(box, group, items, onPick){
  for (const [value, make] of items){
    const l = document.createElement("label"); l.className = "opt";
    const i = document.createElement("input"); i.type = "radio"; i.name = group; i.value = value; i.checked = S[group] === value;
    const s = document.createElement("span"); make(s);
    i.addEventListener("change", () => { S[group] = value; changed = true; onPick(); });
    l.append(i, s); box.append(l);
  }
}
const word = t => s => { s.textContent = t; };
radios($("styles"), "style", Object.entries(CFG.styles).map(([k, v]) => [k, s => {
  const img = document.createElement("img"); img.src = v.img; img.alt = ""; img.width = 360; img.height = 240;
  const b = document.createElement("b"); b.textContent = v.label;
  const n = document.createElement("small"); n.textContent = v.note;
  s.append(img, b, n);
}]), () => { if (!inScale(S.scale)) S.scale = CFG.styles[S.style].scales.open; applyStyle(); layout(); track("style", {style: S.style}); });
radios($("sizes"), "size", Object.entries(CFG.sizes).map(([k, v]) => [k, word(v.label)]), () => layout());
radios($("orients"), "orientation", [["portrait", word("Portrait")], ["landscape", word("Landscape")]], () => layout());
$("controls").addEventListener("submit", e => e.preventDefault());

// ---------- map
maplibregl.addProtocol("pmtiles", new pmtiles.Protocol().tile);
const sheet = $("sheet");
const map = new maplibregl.Map({container: "map", style: bbcStyle(CFG.styles[S.style], CFG, BASE), center: S.center, zoom: 9, 
  pitchWithRotate: false, dragRotate: false, touchPitch: false, cooperativeGestures: true, trackResize: false, attributionControl: false});
map.touchZoomRotate.disableRotation();
map.keyboard.disableRotation();
map.addControl(new maplibregl.NavigationControl({showCompass: false}), "top-right");
if (/[?&]debug/.test(location.search)) window.bbcMap = map;

const inches = () => { const [a, b] = CFG.sizes[S.size].inches; return S.orientation === "portrait" ? [a, b] : [b, a]; };
const mapInches = () => $("map").clientWidth / sheet.clientWidth * inches()[0];
const mPerPx = (lat, z) => EARTH * Math.cos(lat * Math.PI / 180) / (512 * 2 ** z);
const zoomFor = scale => Math.log2(EARTH * Math.cos(S.center[1] * Math.PI / 180) * $("map").clientWidth / (512 * scale * mapInches() * IN));

// Each style has a range of scales it is drawn at; zoom stops at both ends.
const inScale = k => { const r = CFG.styles[S.style].scales; return k >= r.min * .99 && k <= r.max * 1.01; };
let settling = 0;
function limits(){
  const r = CFG.styles[S.style].scales;
  settling++;
  map.setMinZoom(0); map.setMaxZoom(22);
  map.setMinZoom(zoomFor(r.max)); map.setMaxZoom(zoomFor(r.min));
  settling--;
}
function place(){
  const r = CFG.styles[S.style].scales;
  S.scale = clamp(S.scale, r.min, r.max);
  settling++; limits(); map.jumpTo({center: S.center, zoom: zoomFor(S.scale)}); settling--;
  readout(); relief();
}
function layout(){
  const [w, h] = inches(), box = $("sheetBox").clientWidth;
  const maxH = clamp(box * 1.45, 420, 820);
  const k = Math.min(box / w, maxH / h);
  sheet.style.width = Math.floor(w * k) + "px";
  sheet.style.height = Math.floor(h * k) + "px";
  sheet.style.setProperty("--u", Math.min(w, h) * k / 100 + "px");
  sheet.dataset.small = Math.min(w, h) * k < 330;
  dropInset();
  bbcFurniture.draw(sheet, S.style, CFG.styles[S.style], w > h);
  settling++; map.resize(); settling--;
  place(); fitTitle(); drawRelief(); addInset();
}
function applyStyle(){
  const s = CFG.styles[S.style];
  sheet.style.setProperty("--paper", s.paper); sheet.style.setProperty("--sink", s.ink); sheet.style.setProperty("--accent", s.accent);
  map.setStyle(bbcStyle(s, CFG, BASE, reliefRange), {diff: false});
}
const nice = n => { const p = 10 ** Math.max(0, Math.floor(Math.log10(n)) - 1) / 2; return (Math.round(n / p) * p).toLocaleString("en-US"); };
const mi = m => { const v = m / 1609.344; return v < 10 ? v.toFixed(1) : String(Math.round(v)); };
function extent(){
  const g = mPerPx(S.center[1], map.getZoom());
  return [$("map").clientWidth * g, $("map").clientHeight * g];
}
function readout(){
  const [w, h] = extent();
  $("readout").textContent = `The map covers about ${mi(w)} by ${mi(h)} miles, at a scale near 1:${nice(S.scale)}.`;
  const s = CFG.styles[S.style], f = n => "1:" + n.toLocaleString("en-US");
  $("range").textContent = `We draw the ${s.label.toLowerCase()} style between ${f(s.scales.min)} and ${f(s.scales.max)}, so the zoom stops there.`;
  platNote();
  put("scale", "1:" + nice(S.scale));
  put("ratio", (63360 / S.scale).toFixed(2) + " inches to one mile, or 1:" + nice(S.scale));
  put("insetScale", "The center of the map, near 1:" + nice(S.scale / 5));
  const dms = (v, a, b) => { const t = Math.round(Math.abs(v) * 3600); return `${Math.floor(t / 3600)}\u00B0 ${Math.floor(t / 60) % 60}' ${t % 60}" ${v < 0 ? b : a}`; };
  put("coords", dms(S.center[1], "N", "S") + "  " + dms(S.center[0], "E", "W"));
  const barAt = sheet.querySelector('[data-f="bar"]');
  if (barAt) barAt.innerHTML = bbcFurniture.bar(w / $("map").clientWidth, sheet.clientWidth * (S.style === "plat" ? .11 : .2));
}
map.on("moveend", () => {
  if (settling) return;
  const c = map.getCenter().wrap();
  S.center = [c.lng, c.lat];
  S.scale = extent()[0] / (mapInches() * IN);
  changed = true; limits(); readout(); relief();
});

// ---------- atlas tints follow the high and low ground in view
let profile = [], reliefRange = null, reliefRun = 0, reliefTimer = 0;
function relief(){
  if (!CFG.styles[S.style].tints) return;
  clearTimeout(reliefTimer); reliefTimer = setTimeout(sampleRelief, 250);
}
async function sampleRelief(){
  const run = ++reliefRun, b = map.getBounds();
  const z = clamp(Math.floor(map.getZoom()), 0, 12), n = 2 ** z;
  const X = lng => (lng + 180) / 360 * n, Y = lat => (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * n;
  const x0 = X(b.getWest()), x1 = X(b.getEast()), y0 = Y(b.getNorth()), y1 = Y(b.getSouth()), yc = Y(map.getCenter().lat), vals = [], line = [], jobs = [];
  for (let x = Math.floor(x0); x <= Math.floor(x1); x++) for (let y = Math.max(0, Math.floor(y0)); y <= Math.min(n - 1, Math.floor(y1)); y++) jobs.push((async () => {
    const r = await fetch(CFG.terrain.replace("{z}", z).replace("{x}", ((x % n) + n) % n).replace("{y}", y));
    if (!r.ok) return;
    const img = await createImageBitmap(await r.blob(), {colorSpaceConversion: "none", premultiplyAlpha: "none"});
    const c = document.createElement("canvas"); c.width = c.height = 256;
    const g = c.getContext("2d", {willReadFrequently: true}); g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, 256, 256).data;
    if (y === Math.floor(yc)) for (let px = 0; px < 256; px++){
      const tx = x + px / 256, i = (Math.floor((yc - y) * 256) * 256 + px) * 4;
      if (tx >= x0 && tx <= x1) line.push([(tx - x0) / (x1 - x0), d[i] * 256 + d[i + 1] + d[i + 2] / 256 - 32768]);
    }
    for (let py = 2; py < 256; py += 5) for (let px = 2; px < 256; px += 5){
      const tx = x + px / 256, ty = y + py / 256;
      if (tx < x0 || tx > x1 || ty < y0 || ty > y1) continue;
      const i = (py * 256 + px) * 4, e = d[i] * 256 + d[i + 1] + d[i + 2] / 256 - 32768;
      if (e > 0) vals.push(e);
    }
  })());
  await Promise.allSettled(jobs);
  if (run !== reliefRun || vals.length < 50) return;
  vals.sort((p, q) => p - q);
  let lo = vals[Math.floor(vals.length * .02)], hi = vals[Math.floor(vals.length * .98)];
  if (hi - lo < 120) hi = lo + 120; // flat country stays calm
  reliefRange = [lo, hi]; profile = line.sort((p, q) => p[0] - q[0]); drawRelief();
  const set = () => { if (map.getLayer("tints")) map.setPaintProperty("tints", "color-relief-color", bbcTints(CFG.styles[S.style].tints, lo, hi)); };
  if (map.isStyleLoaded()) set(); else map.once("idle", set);
}

function drawRelief(){
  const svg = sheet.querySelector('[data-f="profile"]');
  if (!svg || !reliefRange) return;
  const [lo, hi] = reliefRange, ft = m => (Math.round(m * 3.28084 / 50) * 50).toLocaleString("en-US"), colors = CFG.styles[S.style].tints;
  put("lo", ft(lo)); put("hi", ft(hi));
  if (profile.length < 2) return;
  const y = e => clamp(112 - (e - lo) / (hi - lo) * 92, 2, 120);
  svg.innerHTML = `<defs><linearGradient id="cutFill" gradientUnits="userSpaceOnUse" x1="0" y1="112" x2="0" y2="20">${colors.map((c, i) => `<stop offset="${i / (colors.length - 1)}" stop-color="${c}"/>`).join("")}</linearGradient></defs><path d="M0,120${profile.map(([x, e]) => `L${(x * 1000).toFixed(1)},${y(e).toFixed(1)}`).join("")}L1000,120Z" fill="url(#cutFill)" stroke="currentColor" stroke-width=".8" vector-effect="non-scaling-stroke"/>`;
}

// ---------- the plat preview has no parcels; say so, and point Wisconsin land to the plat search
function inWisconsin([x, y]){
  return WI.some(ring => { let hit = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++){ const [a, b] = ring[i], [c, d] = ring[j]; if (b > y !== d > y && x < (c - a) * (y - b) / (d - b) + a) hit = !hit; } return hit; });
}
let platState = "";
function platNote(){
  const state = S.style !== "plat" ? "off" : inWisconsin(S.center) ? "wi" : "other";
  if (state === platState) return;
  platState = state;
  const box = $("plat"); box.hidden = state === "off"; box.replaceChildren();
  if (state === "off") return;
  const p = document.createElement("p");
  p.textContent = "This preview leaves out property lines and owner names. " + (state === "wi"
    ? "Our Wisconsin plat sheets already have them. If you want your own land named, search there first."
    : "Outside Wisconsin, we check what public property records allow before we give you a price.");
  box.append(p);
  if (state === "wi"){ const a = document.createElement("a"); a.href = CFG.plat_search; a.textContent = "Search the Wisconsin plat maps"; box.append(a); }
}

// ---------- the plat panel's enlargement: a second small map of the center, five times larger
let inset = null;
const insetZoom = () => Math.min(map.getZoom() + Math.log2(5), 18);
function dropInset(){ if (inset){ inset.remove(); inset = null; } }
function addInset(){
  const el = sheet.querySelector('[data-f="inset"]');
  if (!el || el.clientHeight < 40) return;
  inset = new maplibregl.Map({container: el, style: bbcStyle(CFG.styles[S.style], CFG, BASE), center: S.center, zoom: insetZoom(), interactive: false, attributionControl: false, trackResize: false});
  inset.getCanvas().tabIndex = -1;
}
map.on("moveend", () => { if (inset) inset.jumpTo({center: map.getCenter(), zoom: insetZoom()}); });

// ---------- lettering on the sheet. The place found fills the title until the visitor types one.
function put(k, text){ sheet.querySelectorAll(`[data-f="${k}"]`).forEach(e => { e.textContent = text; }); }
function fitTitle(){
  put("title", S.title); put("subtitle", S.subtitle); put("colon", S.title && S.subtitle ? ": " : "");
  const t = sheet.querySelector(".title"); if (!t) return;
  t.style.fontSize = "";
  const max = t.parentElement.clientWidth;
  const range = document.createRange(); range.selectNodeContents(t);
  const w = range.getBoundingClientRect().width;
  if (!["atlas", "driftless"].includes(S.style) && w > max) t.style.fontSize = parseFloat(getComputedStyle(t).fontSize) * max / w * .99 + "px";
}
let ownTitle = changed;
for (const k of ["title", "subtitle"]){
  $(k).value = S[k];
  $(k).addEventListener("input", () => { S[k] = $(k).value.trim(); changed = ownTitle = true; fitTitle(); });
}
function titleFrom(hit){
  if (ownTitle) return;
  const a = hit.address || {}, us = a.country_code === "us";
  S.title = cut(hit.name || hit.display_name.split(",")[0], 48);
  S.subtitle = cut([a.county, a.state, us ? "" : a.country].filter((v, i, l) => v && v !== S.title && l.indexOf(v) === i).join(", "), 70);
  $("title").value = S.title; $("subtitle").value = S.subtitle; fitTitle();
}

// ---------- search
const say = t => { $("status").textContent = t; };
function go(hit, q){
  const [s, n, w, e] = hit.boundingbox.map(Number);
  S.q = cut(q, 60) + " (" + cut(hit.display_name, 120) + ")";
  const c = maplibregl.LngLat.convert([Number(hit.lon), Number(hit.lat)]);
  // Open at the style's own scale, wider only if the place needs it.
  const wide = Math.max((e - w) * Math.cos(c.lat * Math.PI / 180) / 360 * EARTH / (mapInches() * IN), (n - s) / 360 * EARTH / (mapInches() * $("map").clientHeight / $("map").clientWidth * IN)) * 1.1;
  S.center = [c.lng, c.lat]; S.scale = Math.max(CFG.styles[S.style].scales.open, wide);
  changed = true; titleFrom(hit); place(); S.places.forEach(side);
  say("Showing " + cut(hit.display_name, 140));
}
async function find(){
  const q = $("q").value.trim();
  if (!q || $("find").disabled) return;
  $("find").disabled = true; say("Searching."); $("hits").replaceChildren();
  try {
    const u = new URL(CFG.geocoder); u.search = new URLSearchParams({format: "jsonv2", limit: 5, addressdetails: 1, "accept-language": "en", q});
    const r = await fetch(u); if (!r.ok) throw new Error(r.status);
    const hits = await r.json();
    if (!hits.length) say("No match. Try a nearby town, or drag the map to the place.");
    else {
      go(hits[0], q); track("search", {});
      if (hits.length > 1) for (const h of hits){
        const li = document.createElement("li"), b = document.createElement("button");
        b.type = "button"; b.className = "link"; b.textContent = cut(h.display_name, 110);
        b.addEventListener("click", () => go(h, q)); li.append(b); $("hits").append(li);
      }
    }
  } catch (e) { say("Search is not answering. Drag the map to the place instead."); }
  setTimeout(() => { $("find").disabled = false; }, 1100);
}
$("q").value = S.q.split(" (")[0];
$("find").addEventListener("click", find);
$("q").addEventListener("keydown", e => { if (e.key === "Enter"){ e.preventDefault(); find(); } });

// ---------- marked places
function side(p){ if (p.el) p.el.classList.toggle("left", map.project([p.lng, p.lat]).x > $("map").clientWidth * .68); }
function mount(p){
  p.el = document.createElement("div"); p.el.className = "pin";
  const em = document.createElement("em"); em.textContent = p.label; p.el.append(document.createElement("i"), em);
  p.marker = new maplibregl.Marker({element: p.el, draggable: true}).setLngLat([p.lng, p.lat]).addTo(map);
  p.marker.on("dragend", () => { const c = p.marker.getLngLat().wrap(); p.lng = c.lng; p.lat = c.lat; changed = true; side(p); });
  const li = document.createElement("li");
  const num = document.createElement("span"); num.className = "num"; num.setAttribute("aria-hidden", "true");
  const inp = document.createElement("input"); inp.maxLength = 40; inp.placeholder = "Label"; inp.value = p.label;
  inp.addEventListener("input", () => { p.label = inp.value.trim(); em.textContent = p.label; changed = true; });
  const acts = document.createElement("div"); acts.className = "acts";
  const btn = (t, f) => { const b = document.createElement("button"); b.type = "button"; b.className = "link"; b.textContent = t; b.addEventListener("click", f); acts.append(b); return b; };
  p.mv = btn("Move to center", () => { const c = map.getCenter().wrap(); p.lng = c.lng; p.lat = c.lat; p.marker.setLngLat(c); changed = true; side(p); });
  p.rm = btn("Remove", () => { p.marker.remove(); li.remove(); S.places.splice(S.places.indexOf(p), 1); changed = true; number(); (S.places.length ? S.places[S.places.length - 1].inp : $("add")).focus(); });
  li.append(num, inp, acts); $("places").append(li);
  Object.assign(p, {inp, num, li}); side(p);
}
function number(){
  S.places.forEach((p, i) => { p.num.textContent = i + 1; p.inp.setAttribute("aria-label", `Label for place ${i + 1}`); p.mv.setAttribute("aria-label", `Move place ${i + 1} to the center`); p.rm.setAttribute("aria-label", `Remove place ${i + 1}`); });
  $("add").disabled = S.places.length >= CFG.max_places;
}
$("add").addEventListener("click", () => {
  if (S.places.length >= CFG.max_places) return;
  const c = map.getCenter().wrap(), p = {lng: c.lng, lat: c.lat, label: ""};
  S.places.push(p); mount(p); number(); changed = true; p.inp.focus({preventScroll: true}); track("place", {n: S.places.length});
});
map.on("moveend", () => S.places.forEach(side));

// ---------- hand off
function design(){
  const b = map.getBounds(), f = v => v.toFixed(5);
  return {
    "Style": CFG.styles[S.style].label,
    "Print size": CFG.sizes[S.size].label + ", " + S.orientation,
    "Map title": [S.title, S.subtitle].filter(Boolean).join(" / "),
    "Place searched": S.q,
    "Map center": f(S.center[1]) + ", " + f(S.center[0]),
    "Frame corners": `NW ${f(b.getNorth())}, ${f(b.getWest())} / SE ${f(b.getSouth())}, ${f(b.getEast())}`,
    "Scale": "1:" + nice(S.scale),
    "Marked places": S.places.map((p, i) => `${i + 1}. ${p.label || "No label"} (${f(p.lat)}, ${f(p.lng)})`).join("; "),
    "Layout link": link()
  };
}
$("use").addEventListener("click", () => {
  if (!changed){ $("done").textContent = "Find your place first, then use the layout."; $("q").focus(); return; }
  const d = design();
  if (EMBED){
    post({type: "bbc-custom-design", design: d}); track("use", {style: S.style, size: S.size});
    $("done").textContent = "Your layout is on the request form below.";
  } else {
    const body = Object.entries(d).filter(([, v]) => v).map(([k, v]) => k + ": " + v).join("\n") + "\n\nWhat should the map show, and who is it for?\n";
    location.href = `mailto:${CFG.email}?subject=${encodeURIComponent("Custom map request")}&body=${encodeURIComponent(body)}`;
    $("done").textContent = "Opening your email with the layout filled in.";
  }
});
$("copy").addEventListener("click", async () => {
  try { await navigator.clipboard.writeText(link()); $("done").textContent = "Link copied. It opens this layout again."; }
  catch (e) { const u = link(); $("done").textContent = ""; const a = document.createElement("a"); a.href = u; a.target = "_blank"; a.rel = "noopener"; a.textContent = "Open this layout in a new tab"; $("done").append(a); }
});

// ---------- start
applyStyle(); layout();
S.places.forEach(mount); number();
document.fonts && document.fonts.ready.then(fitTitle);
let lastW = 0;
new ResizeObserver(() => { const w = $("sheetBox").clientWidth; if (w !== lastW){ lastW = w; layout(); } }).observe($("sheetBox"));
// Late fonts can change the furniture around the map, so keep the canvas matched to its box.
new ResizeObserver(() => {
  const box = $("map"), c = map.getCanvas();
  if (Math.abs(c.clientHeight - box.clientHeight) < 1 && Math.abs(c.clientWidth - box.clientWidth) < 1) return;
  settling++; map.resize(); settling--; place(); fitTitle();
}).observe($("map"));
if (EMBED) new ResizeObserver(() => post({type: "bbc-custom-height", h: Math.ceil(document.body.getBoundingClientRect().height)})).observe(document.body);
})();
