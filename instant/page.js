// The customer page: find a place, frame it, name it, mark spots, then see the real sheet before ordering.
(async () => {
const $ = id => document.getElementById(id), clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const json = async f => { const r = await fetch(f); if (!r.ok) throw new Error(f); return r.json(); };
let CFG, GAZ, WI;
try { [CFG, GAZ, WI] = await Promise.all(["config.json", "data/gazetteer.json"].map(json).concat(json("../custom/wisconsin.json"))); }
catch (e) { $("status").textContent = "The map maker did not load. Reload the page to try again."; return; }
const opened = bbcLink.read(location.hash, CFG), S = opened || bbcLink.clean(CFG.start, CFG), marks = [];
let own = !!opened, moving = 0, run = 0;
maplibregl.addProtocol("pmtiles", new pmtiles.Protocol().tile);

// ---------- framing map
const frame = $("frame"), over = document.createElement("div"); $("overlay").append(over);
let map, unit = 20;
const B = CFG.sheet.bleed, dims = () => bbcSheet.inches(CFG, S).map(v => v + 2 * B);
const scaleNow = () => bbcSheet.EARTH * Math.cos(map.getCenter().lat * Math.PI / 180) * unit / (512 * 2 ** map.getZoom() * bbcSheet.IN);
function overlay(){ bbcSheet.furnish(over, CFG, S); over.style.setProperty("--in", unit + "px"); }
function limits(){ const z = k => bbcSheet.zoomAt(S.c[1], k, unit); map.setMinZoom(Math.min(z(CFG.scales.max), map.getMaxZoom())); map.setMaxZoom(z(CFG.scales.min)); map.setMinZoom(z(CFG.scales.max)); }
function place(){ moving++; map.setMinZoom(0); map.setMaxZoom(22); map.jumpTo({center: S.c, zoom: bbcSheet.zoomAt(S.c[1], S.k, unit)}); limits(); moving--; after(); }
function layout(){
  const [w, h] = dims(), room = frame.parentElement.clientWidth, tall = clamp(innerHeight * .8, 380, 860);
  unit = Math.min(room / w, tall / h); frame.style.width = w * unit + "px"; frame.style.height = h * unit + "px";
  if (!map){
    map = new maplibregl.Map({container: "map", style: bbcSheet.mapStyle(CFG, unit, S.k, true), center: S.c, zoom: bbcSheet.zoomAt(S.c[1], S.k, unit), maxBounds: [CFG.woods_bounds.slice(0, 2), CFG.woods_bounds.slice(2)],
      dragRotate: false, pitchWithRotate: false, touchPitch: false, cooperativeGestures: true, attributionControl: {compact: true, customAttribution: "© OpenStreetMap contributors"}, trackResize: false});
    map.touchZoomRotate.disableRotation(); map.keyboard.disableRotation(); map.addControl(new maplibregl.NavigationControl({showCompass: false}), "top-right");
    map.on("moveend", () => { if (moving) return; const c = map.getCenter(); S.c = [c.lng, c.lat]; S.k = clamp(scaleNow(), CFG.scales.min, CFG.scales.max); after(); });
  } else { moving++; map.resize(); moving--; }
  place();
}
function after(){
  const [w, h] = dims(), mi = v => { const m = v * S.k * bbcSheet.IN / 1609.344; return m < 9.95 ? +m.toFixed(1) : Math.round(m); };
  $("readout").textContent = `Your map covers about ${mi(w)} by ${mi(h)} miles.`; overlay(); marks.forEach(side); check();
}
// The outline is coarse along the rivers, so ground within about two miles of a Wisconsin name counts too.
const inWI = ([x, y]) => GAZ.some(r => Math.abs(r[3] - y) < .03 && Math.abs(r[2] - x) < .04) || WI.some(r => { let hit = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++){ const [a, b] = r[i], [c, d] = r[j]; if (b > y !== d > y && x < (c - a) * (y - b) / (d - b) + a) hit = !hit; } return hit; });
function check(){
  const b = map.getBounds(), out = marks.filter(m => !b.contains([m.lng, m.lat])), ok = inWI(S.c), box = $("warn"); let text = "";
  if (!ok) text = "This map maker covers Wisconsin. Move the middle of the map into the state, or ask us for a custom map.";
  else if (out.length) text = (out.length === 1 ? "One marked place is" : out.length + " marked places are") + " off the map. Move it back on, or remove it.";
  else if (!S.t) text = "Add a title for your map.";
  box.textContent = text; box.hidden = !text; $("see").disabled = !!text;
}

// ---------- place search, from our own list of Wisconsin names
const KIND = {P: "town or village", C: "town", L: "lake", R: "lake", S: "river or creek", B: "bay", V: "valley", G: "ridge", M: "hill", I: "island", E: "point", F: "falls"}, WEIGHT = {P: 0, C: 1, L: 1, R: 1, S: 3, F: 3};
const norm = s => s.toLowerCase().normalize("NFD").replace(/[^a-z0-9 ]/g, "").replace(/\bsaint\b/g, "st").trim();
const INDEX = GAZ.map(r => [norm(r[0]), r]); let hits = [], pick = -1;
function find(q){
  const [name, area] = q.split(",").map(norm); if (name.length < 2) return [];
  return INDEX.filter(([n, r]) => n.includes(name) && (!area || norm(r[4]).startsWith(area.replace(/ (county|co|wi|wisconsin).*$/, "")) || "wisconsin".startsWith(area)))
    .map(([n, r]) => [(n === name ? 0 : n.startsWith(name) ? 10 : n.includes(" " + name) ? 20 : 40) + (WEIGHT[r[1]] ?? 5) + n.length / 100, r]).sort((a, b) => a[0] - b[0]).slice(0, 20).map(x => x[1]);
}
// Wisconsin repeats its lake names, often inside one county, so each match also says the closest town.
const TOWNS = GAZ.filter(r => r[1] === "P");
function near(r){ if (r[1] === "P" || r[1] === "C") return ""; let best = 9, name = ""; for (const t of TOWNS){ const d = ((t[2] - r[2]) * .71) ** 2 + (t[3] - r[3]) ** 2; if (d < best){ best = d; name = t[0]; } } return `, near ${name}`; }
function show(){
  const ul = $("hits"); ul.replaceChildren(...hits.map((r, i) => { const li = document.createElement("li"), s = document.createElement("small"); li.id = "hit" + i; li.role = "option"; li.setAttribute("aria-selected", i === pick); li.textContent = r[0]; s.textContent = `${KIND[r[1]]}, ${r[4]} County${near(r)}`; li.append(s); li.addEventListener("pointerdown", e => { e.preventDefault(); go(r); }); return li; }));
  ul.hidden = !hits.length; $("q").setAttribute("aria-expanded", !!hits.length); if (pick >= 0) $("q").setAttribute("aria-activedescendant", "hit" + pick); else $("q").removeAttribute("aria-activedescendant");
}
function go(r){
  hits = []; pick = -1; show(); $("q").value = r[0]; S.c = [r[2], r[3]]; S.k = "PC".includes(r[1]) ? CFG.scales.town : CFG.scales.water;
  if (!own){ S.t = r[0].slice(0, CFG.title_max); S.u = `${r[4]} County, Wisconsin`; $("t").value = S.t; $("u").value = S.u; }
  $("status").textContent = `Showing ${r[0]}, ${r[4]} County${near(r)}.`; place();
}
$("q").addEventListener("input", () => { hits = find($("q").value); pick = -1; show(); if (hits.length > 6 && !$("q").value.includes(",")) $("status").textContent = "Lots of matches. Add the county to narrow it, like Mud Lake, Dane."; });
$("q").addEventListener("blur", () => { hits = []; show(); });
$("q").addEventListener("keydown", e => {
  if (e.key === "ArrowDown" || e.key === "ArrowUp"){ e.preventDefault(); if (hits.length){ pick = (pick + (e.key === "ArrowDown" ? 1 : -1) + hits.length) % hits.length; show(); } }
  else if (e.key === "Escape"){ hits = []; show(); }
  else if (e.key === "Enter"){ e.preventDefault(); const r = hits[Math.max(0, pick)] || find($("q").value)[0]; if (r) go(r); else $("status").textContent = "No match in Wisconsin. Try a nearby town or lake, or drag the map."; }
});
$("controls").addEventListener("submit", e => e.preventDefault());

// ---------- shape, lettering, markers
for (const i of document.querySelectorAll("[name=o]")){ i.checked = i.value === S.o; i.addEventListener("change", () => { S.o = i.value; layout(); }); }
for (const [k, max] of [["t", CFG.title_max], ["u", CFG.subtitle_max]]){ $(k).maxLength = max; $(k).value = S[k]; $(k).addEventListener("input", () => { own = true; S[k] = $(k).value.trim(); overlay(); check(); }); }
function side(m){ m.el.classList.toggle("left", map.project([m.lng, m.lat]).x > frame.clientWidth * .72); }
function mark(lng, lat, label){
  const el = document.createElement("div"), em = document.createElement("em"), m = {lng, lat, label, el}; el.className = "mk"; em.textContent = label; el.append(em);
  m.pin = new maplibregl.Marker({element: el, draggable: true}).setLngLat([lng, lat]).addTo(map);
  m.pin.on("dragend", () => { const c = m.pin.getLngLat(); m.lng = c.lng; m.lat = c.lat; side(m); check(); });
  const li = document.createElement("li"), inp = document.createElement("input"), acts = document.createElement("div");
  inp.maxLength = CFG.label_max; inp.value = label; inp.placeholder = "Name it"; inp.setAttribute("aria-label", "Name for this marked place"); inp.addEventListener("input", () => { m.label = inp.value.trim(); em.textContent = m.label; });
  const act = (t, f) => { const b = document.createElement("button"); b.type = "button"; b.className = "link"; b.textContent = t; b.addEventListener("click", f); acts.append(b); };
  act("Move to the middle", () => { const c = map.getCenter(); m.lng = c.lng; m.lat = c.lat; m.pin.setLngLat(c); side(m); check(); });
  act("Remove", () => { m.pin.remove(); li.remove(); marks.splice(marks.indexOf(m), 1); $("add").disabled = false; $("add").focus(); check(); });
  li.append(inp, acts); $("places").append(li); marks.push(m); side(m); $("add").disabled = marks.length >= CFG.max_places; return inp;
}
$("add").addEventListener("click", () => { const c = map.getCenter(); mark(c.lng, c.lat, "").focus({preventScroll: true}); check(); });

// ---------- the proof: the print sheet itself, drawn at a smaller size
const sheet = $("sheet"), stage = $("proofStage"), design = () => bbcLink.clean(Object.assign({}, S, {p: marks.map(m => [m.lng, m.lat, m.label])}), CFG);
let shown = null, close = false;
function fit(){
  if (!shown) return; const [w, h] = dims(), c = sheet.querySelector("canvas");
  const u = close ? c.width / w / Math.min(devicePixelRatio, 2) : Math.min(stage.clientWidth / w, clamp(innerHeight * .82, 380, 1000) / h);
  sheet.style.setProperty("--in", u + "px");
}
function magnify(e){
  if (!shown || !$("busy").hidden) return; const r = sheet.getBoundingClientRect(), fx = e ? (e.clientX - r.left) / r.width : .5, fy = e ? (e.clientY - r.top) / r.height : .5;
  close = !close; stage.classList.toggle("close", close); fit(); $("zoomHint").textContent = close ? "Scroll to look around. Select the map to step back." : "Select the map to look closer.";
  if (close){ stage.scrollLeft = fx * sheet.offsetWidth - stage.clientWidth / 2; stage.scrollTop = fy * sheet.offsetHeight - stage.clientHeight / 2; }
}
stage.addEventListener("click", magnify);
stage.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " "){ e.preventDefault(); magnify(); } });
function view(proof){ document.body.classList.toggle("proofing", proof); $("frameView").hidden = proof; $("proofView").hidden = !proof; $("app").scrollIntoView({block: "start"}); }
$("see").addEventListener("click", async () => {
  const d = design(), me = ++run; shown = d; close = false; stage.classList.remove("close"); view(true);
  $("ok").checked = false; $("order").disabled = true; $("proofActs").hidden = true; $("done").textContent = ""; $("busy").hidden = false; sheet.classList.add("drawing");
  history.replaceState(null, "", "#d=" + bbcLink.write(d, CFG));
  try {
    bbcSheet.furnish(sheet, CFG, d); fit();
    const info = await bbcSheet.drawSheet(sheet, CFG, d, GAZ, {outPx: innerWidth < 900 ? CFG.proof_px.phone : CFG.proof_px.desktop, progress: t => { if (me === run) $("busy").textContent = t + " This can take a minute."; }});
    if (me !== run) return;
    if (info.warnings.length) throw new Error(info.warnings[0]);
    fit(); $("busy").hidden = true; $("proofActs").hidden = false; window.bbcProof = info;
  } catch (e) { if (me !== run) return; console.error(e); $("busy").textContent = "The map did not finish drawing. Go back and try again."; }
  sheet.classList.remove("drawing");
});
$("back").addEventListener("click", () => { run++; shown = null; view(false); layout(); });

// ---------- order
const link = () => new URL("#d=" + bbcLink.write(shown, CFG), location.href.split("#")[0].split("?")[0]).href, open = CFG.ordering_open && CFG.variant_id;
$("order").textContent = open ? `Order this map, ${CFG.price}` : "Ordering is not open yet"; $("custom").href = CFG.custom_page;
$("ok").addEventListener("change", () => { $("order").disabled = !($("ok").checked && open); });
$("order").addEventListener("click", () => {
  const u = new URL("/cart/add", CFG.store_url), d = shown;
  u.search = new URLSearchParams({id: CFG.variant_id, quantity: 1, "properties[Title]": [d.t, d.u].filter(Boolean).join(", "), "properties[Marked places]": d.p.map(p => p[2] || "No name").join(", ") || "None", "properties[Your map]": link()});
  location.href = u;
});
$("copy").addEventListener("click", async () => { try { await navigator.clipboard.writeText(link()); $("done").textContent = "Link copied. It opens this map again."; } catch (e) { $("done").textContent = link(); } });

// ---------- start
layout(); S.p.forEach(p => mark(...p)); check();
let lastW = innerWidth; addEventListener("resize", () => { if (innerWidth === lastW) return; lastW = innerWidth; if ($("proofView").hidden) layout(); else fit(); });
})();
