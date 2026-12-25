// The layout link holds the whole design after the #, so an order can carry its map as one line of text.
const bbcLink = (() => {
  const cut = (v, n) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, n), r5 = v => Math.round(v * 1e5) / 1e5;
  const at = a => Array.isArray(a) && Number.isFinite(a[0]) && Number.isFinite(a[1]) && Math.abs(a[0]) <= 180 && Math.abs(a[1]) <= 85;
  function clean(d, cfg){
    if (!d || !at(d.c) || !Number.isFinite(d.k)) return null;
    return {v: cfg.design_version, o: d.o === "portrait" ? "portrait" : "landscape", c: [r5(d.c[0]), r5(d.c[1])], k: Math.round(Math.min(cfg.scales.max, Math.max(cfg.scales.min, d.k))),
      t: cut(d.t, cfg.title_max), u: cut(d.u, cfg.subtitle_max), p: (Array.isArray(d.p) ? d.p : []).filter(at).slice(0, cfg.max_places).map(p => [r5(p[0]), r5(p[1]), cut(p[2], cfg.label_max)])};
  }
  return {
    clean,
    write: (d, cfg) => btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(clean(d, cfg))))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""),
    read(hash, cfg){
      const m = String(hash).match(/d=([A-Za-z0-9_-]+)/); if (!m) return null;
      try { return clean(JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(m[1].replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0)))), cfg); } catch (e) { return null; }
    }
  };
})();
