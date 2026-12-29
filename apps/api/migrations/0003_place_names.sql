-- Which place is meant by a name that Koper wrote. The terms of Google allow keeping place ids; what
-- Google calls the place is not kept. Every hit saves one of the few searches of a day.
CREATE TABLE place_names (
  name text NOT NULL,
  -- Coordinates of the trip in whole degrees, because names repeat around the world.
  area text NOT NULL,
  place_id text NOT NULL,
  found_at timestamptz NOT NULL,
  PRIMARY KEY (name, area)
);
CREATE INDEX place_names_age ON place_names (found_at);
