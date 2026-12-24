// The parts of the sheet around the map, laid out after the real Blue Basin sheets:
// plat side panel, touring header and foot, atlas foot with cross section, Driftless corner lettering.
const bbcFurniture = (() => {
  const RULE = '<div class="rule"><i></i><i></i><i></i></div>';
  const T = k => `<span data-f="${k}"></span>`;
  const COMPASS = (() => {
    const ray = (a, r, w) => { const p = (d, t) => { const q = (a + t) * Math.PI / 180; return `${(50 + d * Math.sin(q)).toFixed(1)},${(50 - d * Math.cos(q)).toFixed(1)}`; };
      return `<path d="M50,50L${p(w, -45)}L${p(r, 0)}Z" fill="currentColor"/><path d="M50,50L${p(w, 45)}L${p(r, 0)}Z" fill="var(--paper)" stroke="currentColor" stroke-width=".8"/>`; };
    return `<svg class="compass" viewBox="-2 -12 104 114"><circle cx="50" cy="50" r="37" fill="none" stroke="currentColor"/><circle cx="50" cy="50" r="34" fill="none" stroke="currentColor" stroke-width=".5"/>${[45, 135, 225, 315].map(a => ray(a, 30, 8)).join("")}${[0, 90, 180, 270].map(a => ray(a, 48, 10)).join("")}<text x="50" y="-2" text-anchor="middle" font-size="13" fill="currentColor">N</text></svg>`;
  })();
  const key = (s, items) => `<ul class="key">${items.map(([label, kind, color]) => `<li><b class="${kind}" style="--c:${color}"></b>${label}</li>`).join("")}</ul>`;
  const legend = s => key(s, [["Woodland", "area", s.wood], ["Lake or river", "area", s.water], ["Highway", "line", s.road_major], ["Road", "line", s.road_minor], ["Boundary", "dash", s.border]]);

  const build = {
    plat: (s, wide) => {
      const head = `<div class="head"><p class="kick">A plat of the lands about</p><p class="title">${T("title")}</p><p class="sub">${T("subtitle")}</p>${RULE}<p class="made">Blue Basin Cartography<br>South Lake Tahoe, California</p></div>`;
      const scale = `<div class="sc">${COMPASS}<div><h4>Scale</h4><p><em data-f="ratio"></em></p><div data-f="bar"></div></div></div>`;
      const expl = `<div class="ex"><h4>Explanation</h4>${legend(s)}</div>`;
      const more = `<div class="more"><h4>An enlargement</h4><div class="inset" data-f="inset"></div><p><em data-f="insetScale"></em></p></div>`;
      return {[wide ? "side" : "foot"]: `<div class="panel">${wide ? [head, scale, expl, more].join(RULE) : head + scale + expl}</div>`};
    },
    touring: s => ({
      top: `<div class="bar" data-f="bar"></div><div class="ttl"><p class="title">${T("title")}</p><p class="sub">${T("subtitle")}</p><p class="ser">Touring sheet, ${T("scale")}</p></div>`,
      foot: `<div><h4>Notes for the traveler</h4><p>A short account of the place, written for your map: how to get there, what to look for, and where the road goes next.</p></div><div><h4>Gazetteer</h4><p>Towns, waters, and landmarks on the sheet, each keyed to its grid square.</p></div><div><h4>Explanation</h4>${legend(s)}</div>`
    }),
    atlas: s => ({
      top: `<p class="title">${T("subtitle")}<span data-f="colon"></span>${T("title")}</p><p>Blue Basin Atlas</p>`,
      foot: `<div class="ramp"><div><i style="background:linear-gradient(90deg,${s.tints.join(",")})"></i><p><span data-f="lo"></span><span>feet</span><span data-f="hi"></span></p></div><div data-f="bar"></div></div><div class="cut"><p>Cross section, west to east through the center of the map, heights exaggerated</p><svg data-f="profile" viewBox="0 0 1000 120" preserveAspectRatio="none"></svg></div>`
    }),
    driftless: () => ({over: `<div class="corner"><p class="title">${T("title")}</p><p class="sub">${T("subtitle")}</p><p class="ll">${T("coords")}</p></div><div class="bar" data-f="bar"></div><svg class="cross" viewBox="0 0 20 26"><path d="M10,2V26M3,15H17M10,2L7,8M10,2L13,8" fill="none" stroke="currentColor" stroke-width="1"/></svg>`})
  };
  return {
    draw(sheet, id, style, wide){
      const parts = build[style.layout](style, wide);
      sheet.dataset.layout = style.layout; sheet.dataset.wide = wide;
      for (const slot of ["top", "side", "foot", "over"]){ const el = sheet.querySelector(".f-" + slot); el.innerHTML = parts[slot] || ""; el.hidden = !parts[slot]; }
      const grid = sheet.querySelector(".grid");
      grid.innerHTML = "";
      if (style.layout === "touring"){
        const n = wide ? [9, 5] : [6, 7], cells = (k, f) => Array.from({length: k}, (_, i) => `<span>${f(i)}</span>`).join("");
        for (const side of ["n", "s"]) grid.insertAdjacentHTML("beforeend", `<div class="${side}">${cells(n[0], i => String.fromCharCode(65 + i))}</div>`);
        for (const side of ["w", "e"]) grid.insertAdjacentHTML("beforeend", `<div class="${side}">${cells(n[1], i => i + 1)}</div>`);
      }
    },
    // A scale bar in miles, true to the preview, no wider than max pixels.
    bar(mPerPx, max){
      const px = m => m * 1609.344 / mPerPx, len = [100, 50, 40, 20, 10, 8, 4, 2, 1, .5, .2].find(m => px(m) <= max) || .1;
      const w = px(len), f = v => String(Math.round(v * 100) / 100);
      return `<div class="sbar" style="width:${w.toFixed(1)}px"><i></i><i></i><i></i><i></i></div><div class="snum" style="width:${w.toFixed(1)}px"><span>0</span><span>${f(len / 2)}</span><span>${f(len)} miles</span></div>`;
    }
  };
})();
