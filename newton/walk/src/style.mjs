// The two drawing modes. Geometry mode draws only what the records give, in flat colours keyed by
// source. Illustrated mode adds labelled illustration on top. Every pass names its source; a pass
// that invents anything carries `illustration`, and geometry mode may hold none.

export const SOURCES = {
  MassGIS: "MassGIS structures and parcels",
  City: "City of Newton open GIS data",
  OSM: "(c) OpenStreetMap contributors",
  MBTA: "MBTA schedule feed (approximate)",
  USGS: "USGS 3DEP terrain",
};

// OpenStreetMap street classes, widest first. Widths are illustration: OpenStreetMap rarely maps them.
const ROAD_FT = {motorway: 44, trunk: 40, primary: 40, secondary: 34, tertiary: 30, unclassified: 24,
  residential: 24, living_street: 20, service: 12, track: 10, busway: 12};

/** Street width in feet: measured between the City's pavement edges, else the mapped `width` tag (metres), else a class default. */
export function roadWidth(tags) {
  if (tags.pavement_ft) return tags.pavement_ft;
  const w = parseFloat(tags.width);
  if (Number.isFinite(w) && w > 2 && w < 40) return w * 3.2808;
  const k = String(tags.highway || "").replace(/_link$/, "");
  return ROAD_FT[k] || 0;
}

const isRoad = f => f.tags && ROAD_FT[String(f.tags.highway || "").replace(/_link$/, "")] !== undefined &&
  !/^(proposed|construction)$/.test(f.tags.highway);

const GEOMETRY = {
  name: "geometry",
  background: "#e4e6e8",
  ground: "#d7d4ca",
  groundSource: "USGS",
  passes: [
    {layer: "osm:parks", kind: "fill", color: "#f6d3b0", source: "OSM"},
    {layer: "city:parks-rec", kind: "outline", color: "#2f8f8a", width: 1.5, source: "City"},
    {layer: "city:open-space", kind: "outline", color: "#2f8f8a", width: 1.5, source: "City"},
    {layer: "city:cemeteries", kind: "outline", color: "#2f8f8a", width: 1.5, source: "City"},
    {layer: "city:recreation", kind: "outline", color: "#3aa39d", width: 1, source: "City"},
    {layer: "osm:water", kind: "fill", color: "#f2b98a", source: "OSM"},
    {layer: "city:ponds", kind: "fill", color: "#7cbfc0", source: "City"},
    {layer: "city:charles-river", kind: "fill", color: "#7cbfc0", source: "City"},
    {layer: "city:streams", kind: "line", color: "#4fa7a8", width: 3, source: "City"},
    {layer: "city:parking-lots", kind: "fill", color: "#a9d4d0", source: "City"},
    {layer: "city:pavement", kind: "fill", color: "#c9dedb", source: "City"},
    {layer: "city:pavement-edges", kind: "line", color: "#1f8f88", width: 0.8, source: "City"},
    {layer: "city:trails", kind: "line", color: "#2f8f8a", width: 1.5, dash: [6, 4], source: "City"},
    {layer: "city:asphalt-paint", kind: "line", color: "#0e5652", width: 1, source: "City"},
    {layer: "massgis:parcels", kind: "lot", color: "#3f4f73", width: 0.9, source: "MassGIS"},
    {layer: "osm:paths", kind: "line", color: "#e9a15c", width: 1.2, source: "OSM"},
    {layer: "osm:sidewalks", kind: "line", color: "#e48a3a", width: 1.6, source: "OSM"},
    {layer: "osm:water-line", kind: "line", color: "#f2b98a", width: 3, source: "OSM"},
    {layer: "osm:streets", kind: "line", color: "#c8571a", width: 2.2, source: "OSM"},
    {layer: "osm:beyond-line", kind: "line", color: "#c8571a", width: 2.2, source: "OSM"},
    {layer: "osm:crossings-line", kind: "line", color: "#a83c0c", width: 1.4, source: "OSM"},
    {layer: "mbta:bus", kind: "line", color: "#a479c2", width: 1.6, source: "MBTA"},
    {layer: "mbta:rail", kind: "line", color: "#6d2f94", width: 3.5, source: "MBTA"},
    {layer: "mbta:stops", kind: "dot", color: "#6d2f94", radius: 2.5, source: "MBTA"},
    {layer: "osm:crossings", kind: "dot", color: "#a83c0c", radius: 2, source: "OSM"},
    {layer: "osm:signals", kind: "dot", color: "#6e1f00", radius: 3, source: "OSM"},
    {layer: "city:poles", kind: "dot", color: "#1f8f88", radius: 1.2, source: "City"},
  ],
  building: {wall: "#c5cad4", roof: "#a3abba", slab: "#efebe0", slabRoof: "#f4f1e8", slabEdge: "#4b4336"},
  fog: [900, 2100],
  light: {hemi: 2.2, sun: 1.6},
};

const ILLUSTRATED = {
  name: "illustrated",
  background: "#bcd3e2",
  ground: "#a8b68c",
  groundIllustration: "ground color",
  passes: [
    {layer: "osm:parks", kind: "fill", color: "#93ad72", source: "OSM", illustration: "park color"},
    {layer: "city:parks-rec", kind: "fill", color: "#93ad72", source: "City", illustration: "park color"},
    {layer: "city:open-space", kind: "fill", color: "#8ea86e", source: "City", illustration: "park color"},
    {layer: "city:cemeteries", kind: "fill", color: "#9bb27c", source: "City", illustration: "park color"},
    {layer: "city:recreation", kind: "fill", color: "#a5b98b", source: "City", illustration: "field color"},
    {layer: "osm:water", kind: "fill", color: "#7fa9c2", source: "OSM", illustration: "water color"},
    {layer: "city:ponds", kind: "fill", color: "#7fa9c2", source: "City", illustration: "water color"},
    {layer: "city:charles-river", kind: "fill", color: "#7fa9c2", source: "City", illustration: "water color"},
    {layer: "city:streams", kind: "line", color: "#7fa9c2", width: 4, source: "City", illustration: "water color"},
    {layer: "osm:water-line", kind: "line", color: "#7fa9c2", width: 4, source: "OSM", illustration: "water color"},
    {layer: "city:pavement", kind: "fill", color: "#6c6e72", source: "City", illustration: "street color"},
    {layer: "osm:beyond", kind: "fill", color: "#6c6e72", source: "OSM", illustration: "width of the streets past the city line"},
    {layer: "osm:streets", kind: "road", color: "#6c6e72", filter: f => isRoad(f) && !f.tags.pavement_ft, source: "OSM",
      illustration: "street color"},
    {layer: "city:parking-lots", kind: "fill", color: "#77797c", source: "City", illustration: "paving color"},
    {layer: "city:driveways", kind: "fill", color: "#77797c", source: "MassGIS", illustration: "driveways seen in aerial photographs"},
    {layer: "osm:sidewalk-areas", kind: "fill", color: "#cfcbc2", source: "OSM", illustration: "sidewalk width"},
    {layer: "osm:paths", kind: "line", color: "#c9b99a", width: 4, source: "OSM", illustration: "path width"},
    {layer: "city:trails", kind: "line", color: "#b9a67f", width: 3, source: "City", illustration: "trail width"},
    {layer: "osm:crossings-line", kind: "line", color: "#e9e5da", width: 6, source: "OSM",
      illustration: "crossing width"},
    {layer: "city:asphalt-paint", kind: "line", color: "#f4f1e6", width: 1, source: "City"},
    {layer: "massgis:parcels", kind: "lot", color: "#4a5a7a55", width: 0.6, source: "MassGIS"},
    {layer: "mbta:bus", kind: "line", color: "#a479c288", width: 0.8, source: "MBTA"},
    {layer: "mbta:rail", kind: "line", color: "#6d2f94", width: 3, source: "MBTA"},
    {layer: "mbta:stops", kind: "dot", color: "#6d2f94", radius: 2, source: "MBTA"},
    {layer: "osm:crossings", kind: "dot", color: "#f4f1e6", radius: 2, source: "OSM"},
    {layer: "osm:signals", kind: "dot", color: "#3b3b3b", radius: 2.5, source: "OSM"},
  ],
  building: {
    walls: ["#d9ccb6", "#cbb79c", "#bba78f", "#e2d8c6", "#aaa59b", "#c08a68", "#d3c2a3", "#b9b2a4"],
    // integration r3: a no-height marker in Illustrated is a neutral, ground-seated pad, not a bright slab
    roof: "#77706a", edge: "#5e5750", slab: "#8f8a80", slabRoof: "#a19b90", slabEdge: "#4b4336",
  },
  illustrations: ["sky and clouds", "sunlight and shadows", "ground color", "surface colors and textures", "street widths",
    "curb lines and height", "paint line width",
    // [gauntlet buildings] fronts drawn from the assessor record
    "roof forms and covers (fitted inside the recorded height)", "eaves, rakes and cornices", "wall finishes and paint",
    "window bays and rhythm, glass, its reflections and rooms",
    "doors, side entries, stoops, porches, porticoes, lanterns, foundations and bay windows",
    "shopfronts, shop doors, window displays, awnings, sign boards and their lamps (only on a retail, mixed-use or office assessor record)",
    "sign lettering: typeface and colors (the names are recorded in OpenStreetMap)",
    "height of a structure with none recorded, drawn from its parcel's assessor stories",
    "a small outbuilding with no height or stories, drawn as a one-story garage or shed",
    // --- green.mjs (trees): what of a tree is drawn rather than recorded ---
    "tree branches, leaves and the stem below the crown (the 2021 USGS lidar its height and crown width)",
    "the habit of trees found only in the lidar (no species is recorded)", "far tree crowns",
    "tree pits", "mulch rings and contact shade at tree feet", "stakes beside young trees", "shrubs along park edges and house fronts",
    // --- end green.mjs ---
    // --- street life (src/life-streets.mjs LIFE_ILLUSTRATIONS; added by the street life builder) ---
    "signal mast arms, heads and phases at mapped OpenStreetMap signals", "the models of poles and streetlights (their places are City records), wires, and their light at dusk",
    "street-name blades (names from OpenStreetMap)", "parked and moving vehicles and their lights", "people on the sidewalks",
    "bus stop poles at MBTA stop points", "buses and trains on MBTA shapes, signed with the route of the shape (not live positions, not the timetable)",
    "hydrants, litter bins and bus stop benches",
    "curbside bins, benches, bike racks, newspaper boxes, parking meters and sign posts on shop, office and civic frontage",
    "rail track along the MBTA line shapes (approximate)",
    // --- end street life ---
    // light builder: the distance beyond the walk range (distance.mjs)
    "distant skyline: MassGIS outlines simplified to boxes at LiDAR heights", "distant ground color",
  ],
  fog: [700, 2000],
  light: {hemi: 1.9, sun: 2.2},
};

export const STYLES = {geometry: GEOMETRY, illustrated: ILLUSTRATED};
