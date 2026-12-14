# Malé and Hulhumalé in 3D

One model of Greater Malé (Malé, Villimalé, Hulhulé with Velana Airport, and Hulhumalé) is drawn in two places:

- **The TV channel** (`live.html`): the island tour holds longer at Malé, shows the city in 3D with its mosques named,
  then glides past the airport to Hulhumalé.
- **The dashboard map** (`index.html`): from zoom 13 the city model replaces the generic 3D buildings over Greater
  Malé. The "3D OSM buildings" switch turns it on and off with the rest; the height slider applies to it too.

Each island is its own model, built from its own data. The model is not a template for other islands.

## Files

| File | What it is |
|---|---|
| `city/greater-male.json` | Islands, landmarks, counts, sources and the credit line |
| `city/greater-male.bin.gz` (and `.bin`) | 11,341 buildings: outlines, roofs, heights, kinds, colours (about 250 kB gzipped) |
| `js/city3d.js` | The WebGL renderer for both the TV and the map (`window.City3D`) |
| `scripts/city/overture_extract.py` | Reads the building outlines for the box around Greater Malé from Overture Maps |
| `scripts/city/build_city.py` | Cleans them, gives each a height and a kind, adds the landmarks, writes the model |

To rebuild after a new Overture release:

```sh
python3 -m pip install pyarrow shapely numpy
python3 -I scripts/city/overture_extract.py /tmp/gm.parquet 2026-11-18.0
python3 -I scripts/city/build_city.py /tmp/gm.parquet city/greater-male
gzip -9 -k -f city/greater-male.bin
```

## Sources and licences

| Source | Used for | Licence |
|---|---|---|
| Overture Maps Foundation buildings, release 2026-11-18.0 (which carries OpenStreetMap, Google Open Buildings and Microsoft ML Buildings) | Building outlines, floors and heights where mapped | ODbL 1.0 |
| Esri Community Maps footprints, via Overture | Some outlines | CC BY 4.0 |
| Wikipedia articles on the Islamic Centre, Malé Friday Mosque (Hukuru Miskiy), King Salman Mosque and Hulhumalé Grand Mosque | Facts only (which building, rough heights, dome and minaret count); no text or pictures copied | CC BY-SA 4.0 |
| Esri World Imagery | Roof colours, read in the browser at run time and never stored in the repo | Esri terms, credited on screen |

The credit line is in `city/greater-male.json` (`attribution`) and on screen with the existing imagery credit.

## What is measured, estimated and stylised

**Measured (from the data):**
- Every building outline and its position.
- Heights for 1,411 buildings, mostly the Hulhumalé towers (1,334); only 75 in Malé have a mapped height or floor count.

**Estimated (stated in the model, flag 0 on bit 0):**
- Heights of the other 9,930 buildings, from the island, the building's size and kind (a steady pick, so it never
  changes between loads). Most of Malé falls here.
- Landmark sizes: the Grand Friday Mosque dome (12.5 m radius) and its 41 m minaret, the King Salman Mosque tent roof
  and its five 52 m minarets (their spacing around the hall is a guess), the Hulhumalé Grand Mosque dome and 36 m minaret.
- Small minarets on mosques whose minaret isn't mapped.

**Stylised:**
- Windows, shop fronts and roof ribs are painted by the shader, not taken from photos.
- Wall colours are pastel picks by building kind, unless the data gives a colour.
- Roof colours come from the satellite picture when it loads; otherwise a muted palette.
- On the TV, heights are drawn 1.5 times true (`tv.city.height_x`) so the city reads from far away. The map uses
  true heights times the dashboard's height slider.

## Settings

TV, in `atmos_settings` key `tv`, under `city`:

| Key | What it changes |
|---|---|
| `enabled` | `false`: Malé is drawn like any other island |
| `model` | Path of the model (`city/greater-male`) |
| `hold_ms` | How long the tour holds at Malé (18000) |
| `height_x` | Height exaggeration on the TV (1.5) |
| `tree_scale` | Size of the palms among the buildings (0.75) |
| `roofs` | `false`: no satellite roof colours |
| `roof_zoom` | Detail of the Malé roof picture on TVs (17; phones use 16) |
| `first`, `second` | The islands framed first and last (`male`, `hulhumale`) |
| `glide`, `glide_from`, `glide_to` | `false` stops the glide; otherwise the part of the hold it runs over (0.42 to 0.74) |
| `fit` | Share of the free screen the island fills (0.62 landscape, 0.9 upright) |
| `labels` | `false`: no mosque and island names |

Dashboard, in `atmos_settings` key `city3d`: `enabled` (`false` puts the generic 3D buildings back over Malé).

## Testing

- `live.html?scene=tour&autoplay&stop=male` starts the tour at Malé.
- Add `&cityf=0` (Malé) or `&cityf=1` (Hulhumalé) to hold the camera at one end of the glide.
- Without WebGL the TV falls back to the earlier island view, and the map keeps the generic buildings.
