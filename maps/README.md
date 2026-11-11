# Generated Greater Cairo maps

`npm run maps:generate` builds **real geographic vector tiles from OpenStreetMap source data**, using the pinned Protomaps/Planetiler generator. It covers Cairo, Giza (including western suburbs), New Cairo, and the New Administrative Capital inside longitude **30.75–32.05**, latitude **29.65–30.40**. The rectangle deliberately includes connecting roads. It is a coverage area, not an administrative boundary.

Requirements: Node 24+, Java **JDK 21+** (`java` and `javac`), `tar`, Internet access, roughly 4 GB available RAM and 5 GB free disk space. Run generation separately from the production API when VPS resources are limited. On Linux x64, a missing JDK is downloaded into the ignored build cache; other systems can set `MAPS_JAVA_HOME`. The pinned profile is compiled against the checksummed official Planetiler release bundle. Maven and Docker are not required for generation.

```sh
npm run maps:generate
```

The script downloads the Egypt OSM PBF extract from Geofabrik, builds a fixed Protomaps source revision, then generates zooms 0–15 clipped to the coverage rectangle. This inland profile uses OSM roads, buildings, places, boundaries, land use and water, without global coastline/landcover downloads. It also copies fonts and sprites locally. Intermediate downloads live in `maps/.cache/`; the resulting `maps/data/` is ignored by Git.

The API serves `maps/data` at authenticated `/api/maps/` URLs with HTTP byte ranges. Alternatively set `MAPS_DIRECTORY` to the absolute directory containing `cairo.pmtiles`, `fonts/`, `sprites/`, and `assets.ready`. Mount the **same** output directory read-only in every API replica. Proxy `/api/maps/*` without compression or stripping `Range`, `If-Range`, `ETag`, `Content-Range`, or `Accept-Ranges`. Do not cache private responses publicly. Map archives contain geography only; employee coordinates stay in authenticated tracking endpoints.

Downloads are cached, so an interrupted build can be resumed with the same command. Run `npm run maps:generate -- --refresh-source` to update the Egypt extract and rebuild the map. Files are installed only after a successful build; the archive replacement is atomic. The app detects absent files and shows a useful map-unavailable message while the employee list and tracking remain usable. The build manifest records source URL, download time, source hash, region, generator revision, and archive hash. `npm run maps:verify` verifies archive metadata and its hash against that manifest.

If an upstream Maven build fails to download `org.geotools:gt-shapefile` or `gt-epsg-hsql` from `repo.osgeo.org` with `Connect timed out`, Maven could not reach the dependency repository. Run `npm run maps:generate` from the TJ project root. This project's generator uses the checksummed [Planetiler 0.10.2 release bundle](https://github.com/onthegomap/planetiler/releases/tag/v0.10.2) and `javac` directly, bypassing Maven dependency resolution. Existing downloads in `maps/.cache/` are reused. After generation, run `npm run maps:verify` to check the output.

The map includes OpenStreetMap attribution. OpenStreetMap data is under ODbL; retain attribution and comply with the data license if distributing generated archives. See [OpenStreetMap copyright](https://www.openstreetmap.org/copyright), [Protomaps generation](https://docs.protomaps.com/basemaps/build), and [PMTiles](https://docs.protomaps.com/pmtiles/).
