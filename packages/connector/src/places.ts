// Places on a map, and a line's own colours, as Transport and Travel send them.

/** A transit line's own colours, as `#rrggbb`: its badge or bar in that colour, its text in `ink`. */
export type LineColour = { color: string; ink: string };

/** A place on the map, in degrees. */
export type MapSpot = { lat: number; lon: number };

/** A stop on the map: tapped, it fills From or To as its suggestion would. */
export type MapStop = MapSpot & { value: string; label: string };
