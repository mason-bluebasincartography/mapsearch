// Lettering tiles for MapLibre from a font file. Usage: npm i fontnik; node build_glyphs.js font.ttf "Font Name"
const fontnik = require("fontnik"), fs = require("fs"), path = require("path");
const [,, file, name] = process.argv, dir = path.join(__dirname, "..", "glyphs", name);
fs.mkdirSync(dir, {recursive: true});
for (const start of [0, 256, 8192]) fontnik.range({font: fs.readFileSync(file), start, end: start + 255}, (e, d) => { if (e) throw e; fs.writeFileSync(path.join(dir, `${start}-${start + 255}.pbf`), d); });
