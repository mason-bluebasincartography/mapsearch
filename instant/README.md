# Instant map maker

A customer frames a place in Wisconsin, names it, marks up to five spots, and sees the finished 24 by 36 sheet before ordering. One command turns the order's layout link into the print file.

- `config.json`: sheet size, scale range, colors, limits, services, credit line, and the order settings (`ordering_open`, `variant_id`, `price`).
- `sheet.js`, `sheet.css`: the sheet. The proof and the print file both come from `drawSheet`, so change the design here and both change.
- `page.js`, `page.css`, `index.html`: the customer page.
- `link.js`: reads and writes layout links, and trims anything over the limits.
- `print.html`, `tools/render_order.py`: the print file.
- `data/gazetteer.json`: 16,045 Wisconsin names from the USGS Domestic Names file (public domain), built by `tools/build_gazetteer.py`.

## Make a print file from an order

```
pip install playwright pypdf
playwright install chromium
python tools/render_order.py "PASTE THE LINK FROM THE ORDER" --name BBC-1012 --out orders
```

You get `BBC-1012.pdf` (24.315 by 36.315 inches with bleed), a check picture, and a record with the design, the names drawn, and the md5. Five checks print PASS or FAIL. Open the PDF and match the title, the markers, and the place to the order before it goes to Gelato.

## Limits to know

- The woodland layer covers Wisconsin only (longitude -93.0 to -86.7, latitude 42.3 to 47.2). The map cannot be dragged past that box, and the middle of the sheet has to be in Wisconsin.
- OpenFreeMap refreshes its map data about weekly. A print made long after an order can differ slightly from the proof, so make the file the day the order arrives.
- Print resolution is about 225 pixels per inch, the most Chrome draws in one pass. Sheet lettering is real type. Names on the map are part of the picture.
- Test locally with a server that supports range requests. Python's `http.server` does not.
