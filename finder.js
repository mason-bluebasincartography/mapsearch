// Blue Basin plat finder: statewide search against the Wisconsin Statewide Parcel Map (V12),
// confirmation against the plat sheets on the store, and a request path when the land is not drawn or not named.
{
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const IN = 0.0254;
let CFG = null, CUR = null, sel = null, view = "zoom", inflight = null;
const imgs = {}, named = {};

// ---------- text
const ADDR_SYN = {ROAD:"RD",STREET:"ST",AVENUE:"AVE",DRIVE:"DR",LANE:"LN",COURT:"CT",HIGHWAY:"HWY",PARKWAY:"PKWY",CIRCLE:"CIR",PLACE:"PL",TRAIL:"TRL",BOULEVARD:"BLVD",TERRACE:"TER",NORTH:"N",SOUTH:"S",EAST:"E",WEST:"W",CTY:"COUNTY",CNTY:"COUNTY",CO:"COUNTY",CTH:"COUNTY RD",STH:"STATE HWY",USH:"US HWY"};
const norm = s => String(s || "").toUpperCase().replace(/&/g, " ").replace(/[^A-Z0-9' -]+/g, " ").replace(/\s+/g, " ").trim();
const addrToks = s => norm(s).split(" ").flatMap(t => (ADDR_SYN[t] || t).split(" ")).filter(Boolean);
const title = s => String(s || "").toLowerCase().replace(/\b[a-z]/g, c => c.toUpperCase()).replace(/\b(Of|Du|De|La)\b/g, w => w.toLowerCase());
const fmtAc = a => a >= 10 ? `${Math.round(a)} acres` : `${(a || 0).toFixed(1)} acres`;
const sqlq = s => s.replace(/'/g, "''");

// ---------- links
const params = new URLSearchParams(location.search);
const utm = [...params].filter(([k]) => k.startsWith("utm_"));
function storeLink(path, extra){
  const u = new URL(path, CFG.site.store_url);
  for (const [k, v] of (utm.length ? utm : [["utm_source","plat-finder"],["utm_medium","referral"]])) u.searchParams.set(k, v);
  for (const [k, v] of Object.entries(extra || {})) u.searchParams.set(k, v);
  return u.toString();
}

// ---------- events for the store page (it forwards them to Shopify customer events and the Meta pixel; no search text or names leave the page)
function track(name, data){
  try { if (window.parent !== window) window.parent.postMessage({type: "bbc-finder-event", name, data: data || {}}, CFG.site.store_url); } catch(e){}
}
// Inside the store's iframe, scrollIntoView can't move the store page, so ask the page to scroll to the element.
function reveal(el){
  if (window.parent === window) return el.scrollIntoView({behavior: "smooth", block: "start"});
  try { window.parent.postMessage({type: "bbc-finder-scroll", top: Math.round(el.getBoundingClientRect().top + window.scrollY)}, CFG.site.store_url); } catch(e){}
}
function goTop(url, ms){ setTimeout(() => { window.top.location.href = url; }, ms || 0); }

function sentBanner(){
  const p = new URLSearchParams(location.search);
  if (p.get("contact_posted") !== "true" && p.get("request") !== "sent") return;
  const st = $("status"); if (!st) return;
  st.textContent = "Thanks. Your request is in, and we will reply by email.";
  track("request_sent", {});
}

// ---------- boot
async function boot(){
  CFG = await (await fetch("data/sheets.json")).json();
  CFG.byConame = {};
  for (const [k, c] of Object.entries(CFG.counties)) for (const n of c.coname) CFG.byConame[n] = k;
  const ids = Object.keys(CFG.counties).sort((a, b) => CFG.counties[a].name.localeCompare(CFG.counties[b].name));
  $("county").innerHTML = `<option value="">All of Wisconsin</option>` + ids.map(k => `<option value="${esc(k)}">${esc(CFG.counties[k].name)} County</option>`).join("");
  const want = (params.get("county") || "").toLowerCase();
  if (CFG.counties[want]) $("county").value = want;
  $("allPlats").href = storeLink("/collections/wisconsin-plat-maps");
  const n = Object.values(CFG.sheets).length;
  $("status").textContent = `Search ${n} plat sheets across Wisconsin.`;
  sentBanner();
  if (params.get("q")) { $("q").value = params.get("q"); search(); }
}

// ---------- V12 queries
async function v12(where, extra){
  if (inflight) inflight.abort();
  inflight = new AbortController();
  const u = new URL(CFG.site.parcel_query_url);
  const p = Object.assign({where, outFields: "PARCELID,OWNERNME1,OWNERNME2,SITEADRESS,PLACENAME,CONAME,LATITUDE,LONGITUDE,GISACRES",
    returnGeometry: "false", orderByFields: "GISACRES DESC", resultRecordCount: CFG.site.query_record_count, f: "json"}, extra || {});
  for (const [k, v] of Object.entries(p)) u.searchParams.set(k, v);
  const d = await (await fetch(u, {signal: inflight.signal})).json();
  if (d.error) throw new Error(d.error.message || "query failed");
  return {rows: (d.features || []).map(f => f.attributes), more: !!d.exceededTransferLimit};
}
function countyClause(){
  const k = $("county").value; if (!k) return "";
  return ` AND CONAME IN (${CFG.counties[k].coname.map(n => `'${sqlq(n)}'`).join(",")})`;
}

async function search(){
  if (!CFG) return;
  const raw = $("q").value.trim();
  hide("results"); hide("detail"); hide("request");
  const isAddr = /\d/.test(raw);
  const toks = (isAddr ? addrToks(raw) : norm(raw).split(" ")).filter(t => t.length >= 2 || /\d/.test(t) || (isAddr && /^[A-Z]$/.test(t)));
  if (!toks.some(t => t.length >= 3)) { $("status").textContent = "Type at least three letters of a name, or a house number and road."; return; }
  const where = (isAddr
    ? toks.map(t => t.length === 1 ? `(SITEADRESS LIKE '% ${t}' OR SITEADRESS LIKE '% ${t} %')` : `SITEADRESS LIKE '%${sqlq(t)}%'`).join(" AND ")
    : toks.map(t => `(OWNERNME1 LIKE '%${sqlq(t)}%' OR OWNERNME2 LIKE '%${sqlq(t)}%')`).join(" AND ")) + countyClause();
  const where_ = $("county").value ? CFG.counties[$("county").value].name + " County" : "Wisconsin";
  $("status").textContent = `Searching ${where_}…`;
  let res;
  try { res = await v12(where); }
  catch(e){ if (e.name === "AbortError") return; $("status").textContent = "The state parcel service didn't answer. Try again in a moment."; return; }
  if (!res.rows.length && isAddr) {
    $("status").textContent = "No parcel lists that address. Looking it up on the map…";
    const g = await geocode(raw);
    if (g) { $("status").textContent = g.nearest ? "Closest parcel to that address." : "Found the parcel at that address."; showResults([g]); open(g); return; }
  }
  if (!res.rows.length) return noMatch(raw);
  const groups = group(res.rows, toks, isAddr);
  const shown = groups.slice(0, CFG.site.max_results);
  const tooMany = (res.more || groups.length > shown.length);
  $("status").textContent = shown.length === 1 ? "One match." :
    tooMany && !$("county").value ? `Showing the ${shown.length} largest of many matches. Pick a county to narrow it down.` :
    `${shown.length} matches${tooMany ? ", largest first" : ""}. Tap one.`;
  showResults(shown);
  track("search", {mode: isAddr ? "address" : "name", county: $("county").value || "all", results: shown.length});
  if (shown.length === 1) open(shown[0]);
}

function group(rows, toks, isAddr){
  const g = new Map();
  for (const r of rows){
    const key = [r.OWNERNME1, r.PLACENAME, r.CONAME].join("|");
    if (!g.has(key)) g.set(key, {own: r.OWNERNME1 || "", own2: r.OWNERNME2 || "", place: r.PLACENAME || "", coname: r.CONAME, rows: [], score: 0});
    const e = g.get(key); e.rows.push(r);
    const h = " " + norm(isAddr ? r.SITEADRESS : (r.OWNERNME1 || "") + " " + (r.OWNERNME2 || "")) + " ";
    e.score = Math.max(e.score, toks.filter(t => h.includes(" " + t + " ")).length);
  }
  return [...g.values()].map(e => { e.rows.sort((a, b) => (b.GISACRES || 0) - (a.GISACRES || 0)); e.acres = e.rows.reduce((s, r) => s + (r.GISACRES || 0), 0); return e; })
    .sort((a, b) => b.score - a.score || b.acres - a.acres);
}

async function geocode(raw){
  const k = $("county").value;
  try{
    const u = new URL(CFG.site.geocoder_url);
    u.searchParams.set("SingleLine", `${raw}${k ? ", " + CFG.counties[k].name + " County" : ""}, WI`);
    u.searchParams.set("outSR", "4326"); u.searchParams.set("maxLocations", "1"); u.searchParams.set("f", "json");
    if (CFG.site.geocoder_token) u.searchParams.set("token", CFG.site.geocoder_token);
    const d = await (await fetch(u)).json(); const c = d.candidates?.[0];
    if (!c || c.score < 85 || !/Wisconsin|, WI/.test(c.address)) return null;
    const {x, y} = c.location;
    let res = await v12("1=1", {geometry: `${x},${y}`, geometryType: "esriGeometryPoint", inSR: "4326", spatialRel: "esriSpatialRelIntersects"});
    let nearest = false;
    if (!res.rows.length){
      nearest = true;
      res = await v12("1=1", {geometry: `${x},${y}`, geometryType: "esriGeometryPoint", inSR: "4326", spatialRel: "esriSpatialRelIntersects",
        distance: CFG.site.nearest_parcel_max_m, units: "esriSRUnit_Meter"});
      if (!res.rows.length) return null;
      res.rows.sort((a, b) => ((a.LATITUDE - y) ** 2 + (a.LONGITUDE - x) ** 2) - ((b.LATITUDE - y) ** 2 + (b.LONGITUDE - x) ** 2));
    }
    const r = res.rows[0];
    return {own: r.OWNERNME1 || "", own2: r.OWNERNME2 || "", place: r.PLACENAME || "", coname: r.CONAME, rows: [r], acres: r.GISACRES || 0, score: 1, nearest, located: true};
  } catch(e){ return null; }
}

// ---------- results list
function showResults(groups){
  const ul = $("results"); ul.hidden = false;
  ul.innerHTML = groups.map((g, i) => {
    const addr = g.rows.find(r => r.SITEADRESS)?.SITEADRESS;
    const cty = CFG.counties[CFG.byConame[g.coname]]?.name;
    const where = [addr || "No street address on file", title(g.place), cty ? cty + " County" : "", `${fmtAc(g.acres)}${g.rows.length > 1 ? `, ${g.rows.length} parcels` : ""}`].filter(Boolean).join(", ");
    return `<li><button data-i="${i}"><span class="who">${esc(g.own || "Owner not listed")}</span><span class="where">${esc(where)}</span><span class="tag" data-tag="${i}">See the map</span></button></li>`;
  }).join("");
  ul.onclick = e => { const b = e.target.closest("button[data-i]"); if (b) open(groups[+b.dataset.i]); };
}

// ---------- sheets and the name check
function toSheet(county, r){
  const c = CFG.counties[county];
  if (!proj4.defs("EPSG:" + c.wkid)) proj4.defs("EPSG:" + c.wkid, c.proj4);
  return proj4("EPSG:4326", "EPSG:" + c.wkid, [r.LONGITUDE, r.LATITUDE]);
}
async function namedOn(slug){
  if (!named[slug]) named[slug] = fetch(CFG.sheets[slug].named).then(r => r.json());
  return named[slug];
}
function inHolding(rings, x, y){
  let inside = false;
  for (const r of rings) for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2){
    const xi = r[i], yi = r[i + 1], xj = r[j], yj = r[j + 1];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
async function coverage(g){
  const county = CFG.byConame[g.coname];
  if (!county || !CFG.counties[county].sheets.length) return {county, cov: []};
  for (const r of g.rows) r._xy = toSheet(county, r);
  const cov = [];
  for (const slug of CFG.counties[county].sheets){
    const s = CFG.sheets[slug];
    const inBox = b => g.rows.some(r => r._xy[0] >= b[0] && r._xy[1] >= b[1] && r._xy[0] <= b[2] && r._xy[1] <= b[3]);
    let on = s.kind === "county" || s.places.includes(g.place) || (s.cover_box && inBox(s.cover_box));
    const labs = new Set();
    try {
      const N = await namedOn(slug);
      for (const r of g.rows) for (const [lab, rings] of N.h) if (inHolding(rings, r._xy[0], r._xy[1])) labs.add(lab);
    } catch(e){}
    for (const f of s.featured || []) if (g.rows.some(r => (f.pids || []).includes(r.PARCELID) || (f.own && (r.OWNERNME1 || "").includes(f.own)))) labs.add(f.label);
    if (labs.size) on = true;
    if (on) cov.push({s, labs: [...labs]});
  }
  return {county, cov};
}

// ---------- detail
async function open(g){
  CUR = g;
  const d = $("detail"); d.hidden = false; hide("request");
  d.innerHTML = `<p class="sub">Checking the sheets…</p>`;
  const {county, cov} = await coverage(g);
  if (CUR !== g) return;
  const cname = county ? CFG.counties[county].name + " County" : title(g.coname) + " County";
  const land = landText(g);
  if (!cov.length){
    d.innerHTML = `<h2>We haven't drawn ${esc(cname)} yet.</h2>
      <p class="sub">${esc(g.own || "This parcel")} is in ${esc(cname)}, and there is no plat sheet of it on the store yet. Ask for one and we will let you know when it is ready.</p>
      <button class="btn primary big" id="askBig" type="button">Request this map</button>`;
    track("result", {county, drawn: false, named: false});
    $("askBig").onclick = () => openRequest("custom", land, `Request a plat map of ${cname}`, "Tell us about the land. We will reply with a quote and a proof.");
    reveal(d); return;
  }
  const namedCov = cov.filter(c => c.labs.length);
  sel = (namedCov.find(c => c.s.kind !== "county") || namedCov[0] || cov.find(c => c.s.kind !== "county") || cov[0]).s.slug;
  view = "zoom";
  const head = namedCov.length ? "Your land is on the map, with your name." : "Your land is on the map.";
  const sub = g.nearest ? "This is the parcel closest to the address you typed. Check the owner name before you order."
    : g.located ? "Found by locating the address on the map. Check the owner name before you order."
    : namedCov.length ? `Printed on ${namedCov.length === 1 ? "one sheet" : namedCov.length + " sheets"}.`
    : "The parcel lines are drawn, but the name isn't printed at this scale.";
  const ask = namedCov.length ? "" : `<div class="askbox"><p>Want your name on it? We can print your land as a featured holding, outlined and named, on a sheet made for you.</p>
      <button class="btn primary big" id="askBig" type="button">Request a map with my name</button></div>`;
  const cards = [...cov].sort((a, b) => b.labs.length - a.labs.length || (a.s.kind === "county") - (b.s.kind === "county")).map(c => sheetCard(g, c)).join("");
  d.innerHTML = `<h2>${esc(head)}</h2><p class="sub">${esc(sub)}</p>${ask}
    <div class="tabs" role="tablist">${cov.map(c => `<button role="tab" data-s="${esc(c.s.slug)}" aria-selected="${c.s.slug === sel}">${esc(c.s.title)}</button>`).join("")}</div>
    <figure><canvas id="cv" width="720" height="480" aria-label="Preview of the sheet with a pin on the parcel"></canvas>
    <figcaption><span id="cap"></span><button id="tog" type="button">Show whole sheet</button></figcaption></figure>
    <ul class="sheets">${cards}</ul>`;
  d.querySelector(".tabs").onclick = e => { const b = e.target.closest("button[data-s]"); if (!b) return; sel = b.dataset.s; d.querySelectorAll(".tabs button").forEach(x => x.setAttribute("aria-selected", x.dataset.s === sel)); draw(); };
  $("tog").onclick = () => { view = view === "zoom" ? "sheet" : "zoom"; draw(); };
  track("result", {county, drawn: true, named: namedCov.length > 0, sheets: cov.length});
  if ($("askBig")) $("askBig").onclick = () => openRequest("name", land, "Order a map with your name",
    "Your land outlined and named on the sheet, with the acres. We email you a proof before it prints.", g);
  d.querySelectorAll("a[data-cart]").forEach(a => a.onclick = e => { e.preventDefault(); track("add_to_cart", {sheet: a.dataset.cart}); goTop(a.href, 200); });
  draw(); reveal(d);
}
function sheetCard(g, c){
  const s = c.s, pid = g.rows[0].PARCELID;
  const line = c.labs.length ? `<span class="named-yes">Your name is printed as ${c.labs.map(esc).join(" and ")}.</span>`
    : s.kind === "county" ? "Parcel lines drawn. At county scale, names go on the largest holdings only."
    : `Parcel lines drawn. Names go on holdings of ${s.holding_min_acres || 10} acres and more where the name fits.`;
  const add = storeLink("/cart/add", {id: s.variant, quantity: 1, "properties[_finder_parcel]": pid});
  return `<li><h3>${esc(s.title)} plat map</h3><p>${line}</p><div class="acts"><a class="btn" href="${esc(storeLink(`/products/${s.handle}`))}">See the map</a><a class="btn primary" data-cart="${esc(s.slug)}" href="${esc(add)}">Add to cart</a></div></li>`;
}
const landText = g => [g.rows.find(r => r.SITEADRESS)?.SITEADRESS, g.own, title(g.place), title(g.coname) + " County", "parcel " + g.rows.map(r => r.PARCELID).slice(0, 3).join(", ")].filter(Boolean).join("; ");

function draw(){
  const s = CFG.sheets[sel], cv = $("cv"), ctx = cv.getContext("2d");
  const go = im => {
    const W = im.naturalWidth, H = im.naturalHeight;
    const px = xy => [(0.5 + (xy[0] - s.cx) / s.scale / IN / s.page_w_in) * W, (0.5 - (xy[1] - s.cy) / s.scale / IN / s.page_h_in) * H];
    const [x0, y0] = px(CUR.rows[0]._xy);
    let sx = 0, sy = 0, sw = W, sh = H;
    if (view === "zoom"){ sw = s.kind === "county" ? 260 : 300; sh = sw * 2 / 3; sx = Math.min(Math.max(x0 - sw / 2, 0), W - sw); sy = Math.min(Math.max(y0 - sh / 2, 0), H - sh); }
    cv.width = 720; cv.height = Math.round(720 * sh / sw);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(im, sx, sy, sw, sh, 0, 0, cv.width, cv.height);
    const k = cv.width / sw;
    ctx.fillStyle = "rgba(83,100,110,.95)";
    for (const r of CUR.rows.slice(1)){ const [x, y] = px(r._xy); ctx.beginPath(); ctx.arc((x - sx) * k, (y - sy) * k, 4, 0, 7); ctx.fill(); }
    const X = (x0 - sx) * k, Y = (y0 - sy) * k;
    ctx.lineWidth = 6; ctx.strokeStyle = "#F0EADF"; ctx.beginPath(); ctx.arc(X, Y, 14, 0, 7); ctx.stroke();
    ctx.lineWidth = 3; ctx.strokeStyle = "#53646E"; ctx.beginPath(); ctx.arc(X, Y, 14, 0, 7); ctx.stroke();
    ctx.beginPath(); ctx.arc(X, Y, 3.5, 0, 7); ctx.fillStyle = "#53646E"; ctx.fill();
    $("cap").textContent = `${s.title} sheet, 24 by 36 inches, 1:${s.scale.toLocaleString()}. Low resolution preview.`;
    $("tog").textContent = view === "zoom" ? "Show whole sheet" : "Zoom to my land";
  };
  if (imgs[sel]?.complete) return go(imgs[sel]);
  const im = imgs[sel] = new Image(); im.onload = () => go(im); im.src = s.img;
  ctx.fillStyle = "#DED3BC"; ctx.fillRect(0, 0, cv.width, cv.height);
}

// ---------- no match and requests
function noMatch(raw){
  track("no_match", {county: $("county").value || "all"});
  const where_ = $("county").value ? CFG.counties[$("county").value].name + " County" : "Wisconsin";
  $("status").textContent = "";
  const d = $("detail"); d.hidden = false;
  d.innerHTML = `<h2>We couldn't find that in ${esc(where_)}.</h2>
    <p class="sub">Many rural parcels have no street address on file, and names are listed the way the county records them (often last name first, or a trust). Try the owner's last name, or send us what you know and we will find it for you.</p>
    <button class="btn primary big" id="askBig" type="button">Request this map</button>`;
  $("askBig").onclick = () => openRequest("find", raw, "Request this map", "Tell us where the land is. We will find it, and reply with a quote and a proof.");
  reveal(d);
}
function openRequest(kind, land, head, lead, g){
  const r = $("request"); r.hidden = false;
  r.classList.toggle("order", kind === "name");
  $("reqTitle").textContent = head; $("reqLead").textContent = lead;
  $("rWant").value = kind; if (land) $("rLand").value = land;
  if (kind === "name") $("rPrint").value = title(g?.own || "");
  $("reqGo").textContent = kind === "name" ? "Continue to checkout" : (window.parent !== window ? "Fill in the request form" : "Send request");
  const out = $("reqOut"); out.hidden = true; out.className = "";
  track("request_open", {kind});
  reveal(r);
  setTimeout(() => $(kind === "name" ? "rPrint" : "rName").focus({preventScroll: true}), 400);
}
$("reqForm").addEventListener("submit", e => {
  e.preventDefault();
  const county = $("county").value ? CFG.counties[$("county").value].name + " County" : (CUR ? title(CUR.coname) + " County" : "Wisconsin");
  const rq = CFG.site.request, out = $("reqOut");
  const fail = msg => { out.hidden = false; out.className = "err"; out.textContent = msg; };
  if ($("request").classList.contains("order")){
    if (!$("rPrint").value.trim()) return fail("Tell us the name to print.");
    const props = {"properties[Name to print]": $("rPrint").value.trim(), "properties[Land]": $("rLand").value.trim(), "properties[County]": county,
      "properties[Notes]": $("rNotes").value.trim(), "properties[_finder_parcel]": CUR ? CUR.rows.map(r => r.PARCELID).slice(0, 8).join(", ") : "", "properties[_finder_sheet]": sel || ""};
    const u = storeLink("/cart/add", Object.assign({id: rq.custom_variants[$("rPaper").value], quantity: 1}, props));
    track("request_submit", {kind: "name", channel: "cart", paper: $("rPaper").value});
    out.hidden = false; out.textContent = "Taking you to the cart.";
    return goTop(u, 250);
  }
  const email = $("rEmail").value.trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return fail("Add an email address so we can reply.");
  const want = $("rWant").selectedOptions[0].textContent;
  const body = [`Request: ${want}`, `County: ${county}`, `Land: ${$("rLand").value}`, `Notes: ${$("rNotes").value}`, `Search: ${$("q").value}`, "Sent from the Wisconsin Plat Map Search"].join("\n");
  const fields = {"contact[name]": $("rName").value.trim(), "contact[email]": email, "contact[Request]": want,
    "contact[County]": county, "contact[Land]": $("rLand").value.trim(), "contact[body]": body};
  out.hidden = false; out.className = "";
  // Embedded: the store page fills its own contact form, which carries Shopify's spam check, and the visitor presses Send there.
  if (window.parent !== window){
    track("request_fill", {kind: $("rWant").value});
    out.textContent = "Your request is filled in on the form below. Check it and press Send.";
    return void window.parent.postMessage({type: "bbc-finder-contact", fields}, CFG.site.store_url);
  }
  // Standalone (not on the store): Shopify's contact form needs its own spam check, so open an email instead.
  track("request_submit", {kind: $("rWant").value, channel: "email"});
  out.textContent = "Opening your email app.";
  location.href = `mailto:${rq.email}?subject=${encodeURIComponent("Plat map request: " + county)}&body=${encodeURIComponent(`Name: ${fields["contact[name]"]}\nEmail: ${email}\n` + body)}`;
});

function hide(id){ $(id).hidden = true; }
$("search").addEventListener("submit", e => { e.preventDefault(); search(); });
$("county").addEventListener("change", () => { if ($("q").value.trim()) search(); });
boot().catch(err => { $("status").textContent = "The page didn't load. Reload to try again."; console.error(err); });

// when embedded on the store, tell the parent page how tall to make the frame
if (window.parent !== window){
  const post = () => window.parent.postMessage({type: "bbc-finder-height", h: Math.ceil(document.body.getBoundingClientRect().height)}, "*");
  const ro = new ResizeObserver(post); ro.observe(document.body); post();
}
}
