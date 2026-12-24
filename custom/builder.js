// Blue Basin custom map builder. Framing, style, title, and marked places for a custom map request.
// Embedded on the store it hands the design to the page's request form; on its own it opens an email.
(async () => {
const $ = id => document.getElementById(id);
const CFG = await (await fetch("config.json")).json();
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
    if (CFG.styles[d.s]) S.style = d.s;
    if (CFG.sizes[d.z]) S.size = d.z;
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
}]), () => { applyStyle(); track("style", {style: S.style}); });
radios($("sizes"), "size", Object.entries(CFG.sizes).map(([k, v]) => [k, word(v.label)]), () => layout());
radios($("orients"), "orientation", [["portrait", word("Portrait")], ["landscape", word("Landscape")]], () => layout());
$("controls").addEventListener("submit", e => e.preventDefault());

// ---------- map
const sheet = $("sheet");
const map = new maplibregl.Map({container: "map", style: bbcStyle(CFG.styles[S.style], CFG, BASE), center: S.center, zoom: 9, minZoom: 2, maxZoom: 17,
  pitchWithRotate: false, dragRotate: false, touchPitch: false, cooperativeGestures: true, trackResize: false, attributionControl: {compact: true}});
map.touchZoomRotate.disableRotation();
map.keyboard.disableRotation();
map.addControl(new maplibregl.NavigationControl({showCompass: false}), "top-right");
if (/[?&]debug/.test(location.search)) window.bbcMap = map;

const inches = () => { const [a, b] = CFG.sizes[S.size].inches; return S.orientation === "portrait" ? [a, b] : [b, a]; };
const mapInches = () => $("map").clientWidth / sheet.clientWidth * inches()[0];
const mPerPx = (lat, z) => EARTH * Math.cos(lat * Math.PI / 180) / (512 * 2 ** z);
const zoomFor = scale => Math.log2(EARTH * Math.cos(S.center[1] * Math.PI / 180) * $("map").clientWidth / (512 * scale * mapInches() * IN));

let settling = 0;
function place(){ settling++; map.jumpTo({center: S.center, zoom: clamp(zoomFor(S.scale), 2, 17)}); settling--; readout(); }
function layout(){
  const [w, h] = inches(), box = $("sheetBox").clientWidth;
  const maxH = clamp(box * 1.45, 420, 820);
  const k = Math.min(box / w, maxH / h);
  sheet.style.width = Math.floor(w * k) + "px";
  sheet.style.height = Math.floor(h * k) + "px";
  sheet.style.setProperty("--u", Math.min(w, h) * k / 100 + "px");
  settling++; map.resize(); settling--;
  place(); fitTitle();
}
function applyStyle(){
  const s = CFG.styles[S.style];
  sheet.dataset.font = s.title_font;
  sheet.style.setProperty("--paper", s.paper); sheet.style.setProperty("--sink", s.ink); sheet.style.setProperty("--accent", s.accent);
  map.setStyle(bbcStyle(s, CFG, BASE), {diff: false});
  fitTitle();
}
const nice = n => { const p = 10 ** Math.max(0, Math.floor(Math.log10(n)) - 1); return (Math.round(n / p) * p).toLocaleString("en-US"); };
const mi = m => { const v = m / 1609.344; return v < 10 ? v.toFixed(1) : String(Math.round(v)); };
function extent(){
  const g = mPerPx(S.center[1], map.getZoom());
  return [$("map").clientWidth * g, $("map").clientHeight * g];
}
function readout(){
  const [w, h] = extent();
  $("readout").textContent = `The map covers about ${mi(w)} by ${mi(h)} miles, at a scale near 1:${nice(S.scale)}.`;
  $("bScale").textContent = `Scale 1:${nice(S.scale)}`;
}
map.on("moveend", () => {
  if (settling) return;
  const c = map.getCenter().wrap();
  S.center = [c.lng, c.lat];
  S.scale = extent()[0] / (mapInches() * IN);
  changed = true; readout();
});

// ---------- title block
function fitTitle(){
  const t = $("bTitle");
  t.textContent = S.title || "Your title"; t.classList.toggle("empty", !S.title);
  $("bSub").textContent = S.subtitle || "Second line"; $("bSub").classList.toggle("empty", !S.subtitle);
  t.style.fontSize = "";
  const max = $("block").clientWidth * .96;
  if (t.scrollWidth > max) t.style.fontSize = parseFloat(getComputedStyle(t).fontSize) * max / t.scrollWidth + "px";
}
for (const k of ["title", "subtitle"]){
  $(k).value = S[k];
  $(k).addEventListener("input", () => { S[k] = $(k).value.trim(); changed = true; fitTitle(); });
}

// ---------- search
const say = t => { $("status").textContent = t; };
function go(hit, q){
  const [s, n, w, e] = hit.boundingbox.map(Number);
  S.q = cut(q, 60) + " (" + cut(hit.display_name, 120) + ")";
  map.fitBounds([[w, s], [e, n]], {padding: 24, maxZoom: 13, animate: false});
  say("Showing " + cut(hit.display_name, 140));
}
async function find(){
  const q = $("q").value.trim();
  if (!q || $("find").disabled) return;
  $("find").disabled = true; say("Searching."); $("hits").replaceChildren();
  try {
    const u = new URL(CFG.geocoder); u.search = new URLSearchParams({format: "jsonv2", limit: 5, "accept-language": "en", q});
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
if (EMBED) new ResizeObserver(() => post({type: "bbc-custom-height", h: Math.ceil(document.body.getBoundingClientRect().height)})).observe(document.body);
})();
