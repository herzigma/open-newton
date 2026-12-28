[out:json][timeout:300][maxsize:1073741824];
rel(1942017)->.town;
.town map_to_area->.a;
(
  .town;
  node(area.a)[~"."~"."];
  way(area.a);
  rel(area.a);
);
out body geom;
