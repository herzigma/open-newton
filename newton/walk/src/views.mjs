// Opening views for the named places (controls, movement and feel piece).
//
// A place in the manifest is an OpenStreetMap point (a place node or the middle of a relation). Standing
// on that point can mean a parking lot, the middle of a lake or a lawn, so each place may name the view
// it opens on instead: a point on a mapped street centreline (data.streets, from OpenStreetMap) and a
// heading. These are camera choices, not records. Each was chosen by looking at the walk from the
// street named here; the test in walk.test.mjs checks that every view stands within a few feet of
// that street and within reach of its place. A place without a view stands on its nearest street.
//
// Interface: viewFor(key) -> {x, y, heading, portrait?, portraitTilt?, street} in local feet, headings clockwise
// from north (portrait: the heading on a screen taller than wide; portraitTilt: its look up, in degrees), or null.

export const VIEWS = {
  // Centre Street at Beacon Street, looking up Centre Street past the shops.
  "newton-centre": {x: 3692, y: -2470, heading: 8, street: "Centre Street"},
  "west-newton": {x: -4990, y: 4447, heading: 80, street: "Washington Street"},
  "newtonville": {x: 388, y: 4850, heading: 356, street: "Walnut Street"},
  "newton-corner": {x: 6475, y: 7508, heading: 145, street: "Centre Street"},
  "nonantum": {x: 1500, y: 8254, heading: 48, street: "Watertown Street"},
  "waban": {x: -6090, y: -3933, heading: 48, street: "Beacon Street"},
  "newton-highlands": {x: 500, y: -5626, heading: 56, street: "Lincoln Street"},
  "auburndale": {x: -10640, y: 3398, heading: 85, street: "Auburn Street"},
  "upper-falls": {x: -3239, y: -10084, heading: 73, street: "Chestnut Street"},
  "lower-falls": {x: -13060, y: -4215, heading: 66, street: "Washington Street"},
  "chestnut-hill": {x: 11669, y: -3580, heading: 30, street: "Hammond Street"},
  "thompsonville": {x: 6800, y: -6391, heading: 351, street: "Langley Road"},
  "oak-hill": {x: 5696, y: -13640, heading: 320, street: "Dedham Street"},
  // Commonwealth Avenue, looking across the pond side to City Hall.
  "city-hall": {x: -150, y: 329, heading: 165, street: "Commonwealth Avenue"},
  // Lake Avenue on the west shore, looking over the water.
  "crystal-lake": {x: 1491, y: -3292, heading: 115, street: "Lake Avenue"},
  // Ellis Street, beside the start of the footbridge over the Charles.
  "echo-bridge": {x: -4784, y: -7985, heading: 237, street: "Ellis Street"},
  "heartbreak-hill": {x: 5669, y: -264, heading: 85, street: "Commonwealth Avenue"},
};

export function viewFor(key) {
  return (key && VIEWS[key]) || null;
}
