// Spreads a style's tint colors evenly between two elevations in meters.
const bbcTints = (colors, lo, hi) => ["interpolate", ["linear"], ["elevation"], ...colors.flatMap((c, i) => [lo + (hi - lo) * i / (colors.length - 1), c])];

// Turns one Blue Basin style from config.json into a MapLibre style (OpenMapTiles schema).
function bbcStyle(s, cfg, base, relief){
  const name = ["coalesce", ["get", "name:latin"], ["get", "name"]];
  const by = (...st) => ["interpolate", ["exponential", 1.5], ["zoom"], ...st];
  const inClass = (...c) => ["in", ["get", "class"], ["literal", c]];
  const L = [{id: "bg", type: "background", paint: {"background-color": s.land}}];
  const add = l => L.push(Object.assign({source: "omt"}, l));
  const fill = (id, layer, filter, color, op) => color && add({id, type: "fill", "source-layer": layer, filter, paint: {"fill-color": color, "fill-opacity": op == null ? 1 : op, "fill-antialias": false}});

  if (s.tints) L.push({id: "tints", type: "color-relief", source: "dem", paint: {"color-relief-color": bbcTints(s.tints, ...(relief || [0, 3000]))}});
  fill("farm", "landcover", inClass("farmland"), s.farm);
  fill("park", "landcover", inClass("grass"), s.park, .7);
  fill("wet", "landcover", inClass("wetland"), s.wet);
  fill("wood", "landcover", inClass("wood", "forest"), s.wood);
  // Our own Wisconsin woodland (custom/data, from ESA WorldCover) covers the patchier OpenStreetMap ground wherever it has data.
  // It is a mask read as elevation: 0 no data, 40 open, 255 wooded.
  if (s.wood && cfg.woods) L.push({id: "woods", type: "color-relief", source: "woods", paint: {"color-relief-color": ["interpolate", ["linear"], ["elevation"], 0, "rgba(0,0,0,0)", 22, "rgba(0,0,0,0)", 30, s.land, 132, s.land, 158, s.wood]}});
  fill("sand", "landcover", inClass("sand"), s.sand);
  fill("builtup", "landuse", inClass("residential", "suburb", "neighbourhood", "commercial", "industrial", "retail"), s.town, .6);
  L.push({id: "shade", type: "hillshade", source: "dem", paint: {
    "hillshade-exaggeration": s.shade, "hillshade-shadow-color": s.shadow, "hillshade-highlight-color": s.light, "hillshade-accent-color": s.shadow, "hillshade-illumination-direction": 315}});

  add({id: "stream", type: "line", "source-layer": "waterway", paint: {"line-color": s.stream, "line-width": by(8, .4, 12, .9, 16, 2.4)}});
  fill("water", "water", ["!=", ["get", "brunnel"], "tunnel"], s.water_deep || s.water);
  // Fine waterlines on the plats and touring sheets, a depth-like glow on the atlas (a look, not real depth).
  // Offsets and widths shrink with zoom so the lines stay inside small lakes; they fade out when zoomed far out.
  const inner = (id, off, w, color, op, blur) => add({id, type: "line", "source-layer": "water", minzoom: 8, layout: {"line-join": "round"},
    paint: {"line-color": color, "line-width": by(9, w * .22, 12, w * .5, 15, w), "line-offset": by(9, off * .22, 12, off * .5, 15, off), "line-opacity": ["interpolate", ["linear"], ["zoom"], 8, 0, 9.5, op], "line-blur": by(9, blur * .1, 15, blur)}});
  if (s.water_deep) { inner("glow2", 13, 26, s.water, .5, 5); inner("glow1", 6, 12, s.water, .9, 2); }
  for (let i = s.waterlines; i >= 1; i--) add({id: "wl" + i, type: "line", "source-layer": "water", minzoom: 10, layout: {"line-join": "round"},
    paint: {"line-color": s.shore, "line-width": .5, "line-offset": by(10, .7 * i, 12, 1.7 * i, 15, 4 * i), "line-opacity": ["interpolate", ["linear"], ["zoom"], 10, 0, 11.5, .65 - i * .11]}});
  add({id: "shore", type: "line", "source-layer": "water", paint: {"line-color": s.shore, "line-width": by(6, .4, 12, 1, 16, 1.6)}});

  add({id: "building", type: "fill", "source-layer": "building", minzoom: 13.5, paint: {"fill-color": s.building, "fill-opacity": .75}});
  add({id: "rail", type: "line", "source-layer": "transportation", filter: inClass("rail"), minzoom: 9, paint: {"line-color": s.rail, "line-width": .8, "line-dasharray": [6, 2]}});
  const minor = inClass("minor", "service", "tertiary"), second = inClass("secondary"), major = inClass("motorway", "trunk", "primary");
  add({id: "track", type: "line", "source-layer": "transportation", filter: inClass("track", "path"), minzoom: 13, paint: {"line-color": s.road_minor, "line-width": .7, "line-dasharray": [3, 2], "line-opacity": .7}});
  const w = (k, m) => by(7, .4 * k * m, 11, 1.1 * k * m, 14, 2.4 * k * m, 17, 7 * k * m);
  const road = (id, filter, color, k, minzoom) => {
    if (s.road_case) add({id: id + "-case", type: "line", "source-layer": "transportation", filter, minzoom: Math.max(minzoom, 11), layout: {"line-cap": "round", "line-join": "round"}, paint: {"line-color": s.road_case, "line-width": w(k, 2.1), "line-opacity": .85}});
    add({id, type: "line", "source-layer": "transportation", filter, minzoom, layout: {"line-cap": "round", "line-join": "round"}, paint: {"line-color": color, "line-width": w(k, 1)}});
  };
  road("minor", minor, s.road_minor, s.minor_w, 10.5);
  road("second", second, s.road_minor, s.minor_w * 1.5, 8);
  road("major", major, s.road_major, s.major_w, 5);
  add({id: "border", type: "line", "source-layer": "boundary", filter: ["all", ["<=", ["coalesce", ["get", "admin_level"], 99], 6], ["!=", ["get", "maritime"], 1]],
    paint: {"line-color": s.border, "line-width": ["case", ["<=", ["coalesce", ["get", "admin_level"], 99], 4], 1.4, .8], "line-dasharray": [6, 2, 1, 2], "line-opacity": .7}});

  const text = (id, layer, filter, font, size, color, extra, minzoom) => add({id, type: "symbol", "source-layer": layer, filter, minzoom: minzoom || 0,
    layout: Object.assign({"text-field": name, "text-font": [font], "text-size": size, "text-max-width": 7}, extra),
    paint: {"text-color": color, "text-halo-color": layer.startsWith("water") ? s.water : s.land, "text-halo-width": 1.2, "text-halo-blur": .6}});
  text("roadname", "transportation_name", inClass("primary", "secondary", "tertiary", "minor"), s.font, 10, s.road_minor, {"symbol-placement": "line", "text-letter-spacing": .04, "symbol-spacing": 320}, 13);
  text("streamname", "waterway", ["has", "name"], s.italic, 11, s.water_text, {"symbol-placement": "line", "text-letter-spacing": .1, "symbol-spacing": 340}, 11);
  text("waterline", "water_name", ["==", ["geometry-type"], "LineString"], s.italic, 15, s.water_text, {"symbol-placement": "line", "text-letter-spacing": .15});
  text("waterpoint", "water_name", ["==", ["geometry-type"], "Point"], s.italic, ["match", ["get", "class"], ["ocean", "sea"], 20, 14], s.water_text, {"text-letter-spacing": .05});
  text("peak", "mountain_peak", ["has", "name"], s.italic, 11, s.ink, {"text-field": ["concat", "", name], "text-font": [s.italic]}, 11);
  text("hamlet", "place", inClass("village", "hamlet", "suburb", "neighbourhood"), s.font, by(9, 10, 14, 14), s.ink, {"symbol-sort-key": ["coalesce", ["get", "rank"], 99]}, 9);
  text("town", "place", inClass("town"), s.font, by(7, 11, 13, 18), s.ink, {"symbol-sort-key": ["coalesce", ["get", "rank"], 99]}, 6);
  text("city", "place", inClass("city"), s.font, by(5, 13, 12, 24), s.ink, {"symbol-sort-key": ["coalesce", ["get", "rank"], 99], "text-letter-spacing": .04});
  return {
    version: 8, glyphs: base + "glyphs/{fontstack}/{range}.pbf",
    sources: {
      omt: {type: "vector", url: cfg.tiles, attribution: '<a href="https://openfreemap.org">OpenFreeMap</a> <a href="https://www.openmaptiles.org/">&copy; OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'},
      ...(cfg.woods ? {woods: {type: "raster-dem", url: "pmtiles://" + base + cfg.woods, tileSize: 256, encoding: "terrarium"}} : {}),
      dem: {type: "raster-dem", tiles: [cfg.terrain], encoding: "terrarium", tileSize: 256, maxzoom: 13, attribution: '<a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md">Terrain Tiles</a>'}
    },
    layers: L
  };
}
