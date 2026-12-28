-- Everything the API keeps. Google content has no column here except place ids inside a trip and,
-- for at most 30 days, coordinates in place_coords_cache.
--
-- Documents use json, not jsonb: jsonb reorders object keys, and nothing is queried inside them.

CREATE TABLE users (
  id text PRIMARY KEY,
  google_sub text NOT NULL UNIQUE,
  display_name text NOT NULL,
  avatar_url text,
  -- Keyed hash, only to recognise operators from the configuration.
  email_hash text,
  created_at timestamptz NOT NULL
);

CREATE TABLE sessions (
  token_hash text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE INDEX sessions_user ON sessions (user_id);
CREATE INDEX sessions_expiry ON sessions (expires_at);

CREATE TABLE pending_intents (
  id text PRIMARY KEY,
  action json NOT NULL,
  claimed_by text REFERENCES users (id) ON DELETE CASCADE,
  -- Not a foreign key: a deleted trip must still answer as claimed.
  result_trip_id text,
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE INDEX pending_intents_expiry ON pending_intents (expires_at);

CREATE TABLE oauth_states (
  state_hash text PRIMARY KEY,
  browser_hash text NOT NULL,
  code_verifier text NOT NULL,
  return_to text NOT NULL,
  intent_id text REFERENCES pending_intents (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  -- Set once the sign-in is done, so a repeated callback leads to the same page.
  user_id text REFERENCES users (id) ON DELETE CASCADE,
  result_path text
);
CREATE INDEX oauth_states_expiry ON oauth_states (expires_at);

CREATE TABLE trips (
  id text PRIMARY KEY,
  owner_id text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  request_id text NOT NULL,
  doc json NOT NULL,
  version integer NOT NULL,
  -- Where a copied trip came from: names of the stops, what was checked and why it changed.
  remix json,
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  UNIQUE (owner_id, request_id)
);
CREATE INDEX trips_owner ON trips (owner_id, updated_at DESC);

CREATE TABLE trip_ops (
  trip_id text NOT NULL REFERENCES trips (id) ON DELETE CASCADE,
  mutation_id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  kind text NOT NULL CHECK (kind IN ('edit', 'undo')),
  actor text NOT NULL CHECK (actor IN ('user', 'agent', 'system')),
  turn_id text,
  version integer NOT NULL,
  ops json NOT NULL,
  changes json NOT NULL,
  -- Answer of an undo, for a request that is sent again.
  outcome json,
  created_at timestamptz NOT NULL,
  PRIMARY KEY (trip_id, mutation_id)
);
CREATE INDEX trip_ops_turn ON trip_ops (trip_id, turn_id, seq) WHERE turn_id IS NOT NULL;

-- Derived from the trip in the same transaction. The trip stays the owner of every price.
CREATE TABLE bookings (
  trip_id text NOT NULL REFERENCES trips (id) ON DELETE CASCADE,
  booking_id text NOT NULL,
  category text NOT NULL,
  payment_status text NOT NULL,
  price_source text NOT NULL,
  amount_idr bigint,
  document_id text,
  PRIMARY KEY (trip_id, booking_id)
);
CREATE INDEX bookings_document ON bookings (document_id) WHERE document_id IS NOT NULL;

CREATE TABLE agent_runs (
  id text PRIMARY KEY,
  trip_id text NOT NULL REFERENCES trips (id) ON DELETE CASCADE,
  turn_id text NOT NULL,
  request_id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  kind text NOT NULL CHECK (kind IN ('message', 'remix', 'adapt')),
  status text NOT NULL
    CHECK (status IN ('queued', 'running', 'completed', 'stopped', 'interrupted', 'failed')),
  prompt text NOT NULL,
  scope json,
  -- Operations the traveler declined, for a run that looks for a way around them.
  declined json,
  -- The interrupted run this one goes on with.
  resumes text,
  -- The trip when the turn began. Receipts and the 40% rule compare with it; cleared at the end.
  turn_start json,
  last_seq integer NOT NULL DEFAULT 0,
  undone json,
  input_tokens integer NOT NULL DEFAULT 0,
  output_tokens integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL,
  ended_at timestamptz,
  UNIQUE (trip_id, request_id),
  UNIQUE (trip_id, turn_id)
);
CREATE UNIQUE INDEX agent_runs_one_active ON agent_runs (trip_id)
  WHERE status IN ('queued', 'running');
CREATE INDEX agent_runs_history ON agent_runs (trip_id, seq);

CREATE TABLE run_events (
  run_id text NOT NULL REFERENCES agent_runs (id) ON DELETE CASCADE,
  seq integer NOT NULL,
  type text NOT NULL,
  data json NOT NULL,
  created_at timestamptz NOT NULL,
  PRIMARY KEY (run_id, seq)
);

CREATE TABLE approvals (
  id text PRIMARY KEY,
  trip_id text NOT NULL REFERENCES trips (id) ON DELETE CASCADE,
  run_id text NOT NULL REFERENCES agent_runs (id) ON DELETE CASCADE,
  turn_id text NOT NULL,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  status text NOT NULL
    CHECK (status IN ('pending', 'approved', 'rejected', 'stale', 'expired')),
  ops json NOT NULL,
  op_hash text NOT NULL,
  targets json NOT NULL,
  reasons json NOT NULL,
  work_remaining boolean NOT NULL,
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE INDEX approvals_trip ON approvals (trip_id, seq);

CREATE TABLE booking_documents (
  id text PRIMARY KEY,
  trip_id text NOT NULL REFERENCES trips (id) ON DELETE CASCADE,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  file_name text NOT NULL,
  mime_type text NOT NULL,
  sha256 text NOT NULL,
  status text NOT NULL
    CHECK (status IN ('extracting', 'pending_confirmation', 'confirmed', 'discarded', 'failed')),
  failure text,
  -- Masked and stripped of identity and card numbers before it is written.
  extraction json,
  matches json NOT NULL,
  duplicate_of text,
  created_at timestamptz NOT NULL,
  -- A booking has pointed to the file at some time, so an undo can need it again.
  was_linked boolean NOT NULL DEFAULT false,
  -- When no booking pointed to the file any more; it is deleted a day later.
  released_at timestamptz
);
CREATE INDEX booking_documents_trip ON booking_documents (trip_id, seq);

CREATE TABLE draft_photos (
  id text PRIMARY KEY,
  trip_id text NOT NULL REFERENCES trips (id) ON DELETE CASCADE,
  seq bigint GENERATED ALWAYS AS IDENTITY,
  file_name text NOT NULL,
  item_id text,
  caption text NOT NULL DEFAULT '',
  is_cover boolean NOT NULL,
  had_metadata boolean NOT NULL,
  created_at timestamptz NOT NULL,
  -- A removed photo can come back for a short time.
  removed_at timestamptz
);
CREATE INDEX draft_photos_trip ON draft_photos (trip_id, seq);

CREATE TABLE handoff_checks (
  id text PRIMARY KEY,
  trip_id text NOT NULL REFERENCES trips (id) ON DELETE CASCADE,
  item_id text NOT NULL,
  opened_otas text[] NOT NULL,
  status text NOT NULL CHECK (status IN ('open', 'resolved', 'dismissed')),
  created_at timestamptz NOT NULL
);
CREATE UNIQUE INDEX handoff_checks_one_open ON handoff_checks (trip_id, item_id)
  WHERE status = 'open';

CREATE TABLE place_coords_cache (
  place_id text PRIMARY KEY,
  lat double precision NOT NULL,
  lng double precision NOT NULL,
  coords_fetched_at timestamptz NOT NULL
);
CREATE INDEX place_coords_cache_age ON place_coords_cache (coords_fetched_at);

CREATE TABLE kiwi_cache (
  query_key text PRIMARY KEY,
  offers json NOT NULL,
  captured_at timestamptz NOT NULL
);

CREATE TABLE stories (
  slug text PRIMARY KEY,
  owner_id text REFERENCES users (id) ON DELETE SET NULL,
  -- No automatic rule: a trip can only be deleted once its story is offline.
  trip_id text REFERENCES trips (id),
  provenance text NOT NULL CHECK (provenance IN ('curated', 'community')),
  status text NOT NULL CHECK (status IN ('public', 'unpublished', 'hidden')),
  -- Emptied when a story goes offline. The row stays, so the address keeps answering "gone".
  story json,
  remix_count integer NOT NULL DEFAULT 0,
  published_at timestamptz NOT NULL,
  gone_at timestamptz,
  CHECK ((status = 'public') = (story IS NOT NULL))
);

CREATE TABLE feed_entries (
  id text PRIMARY KEY,
  slug text NOT NULL REFERENCES stories (slug) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('trip', 'day_spotlight', 'route_guide')),
  entry json NOT NULL,
  -- Lower comes first in the featured order.
  rank double precision NOT NULL,
  duration_days integer NOT NULL,
  per_person_idr bigint,
  tags text[] NOT NULL,
  -- Title and destinations in lower case.
  search text NOT NULL,
  published_at timestamptz NOT NULL
);
CREATE INDEX feed_entries_slug ON feed_entries (slug);
CREATE INDEX feed_entries_rank ON feed_entries (rank, id);
CREATE INDEX feed_entries_recent ON feed_entries (published_at DESC, id);
CREATE INDEX feed_entries_budget ON feed_entries (per_person_idr, id);

CREATE TABLE saves (
  user_id text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  slug text NOT NULL REFERENCES stories (slug) ON DELETE CASCADE,
  created_at timestamptz NOT NULL,
  PRIMARY KEY (user_id, slug)
);

CREATE TABLE story_reports (
  id text PRIMARY KEY,
  slug text NOT NULL REFERENCES stories (slug) ON DELETE CASCADE,
  reason text NOT NULL,
  created_at timestamptz NOT NULL
);

-- Visibility of a trip, and what is being checked before it goes public.
CREATE TABLE publications (
  trip_id text PRIMARY KEY REFERENCES trips (id) ON DELETE CASCADE,
  state text NOT NULL CHECK (state IN
    ('checking', 'published_public', 'rejected', 'unpublished', 'hidden_by_operator')),
  slug text REFERENCES stories (slug) ON DELETE SET NULL,
  reason text,
  photo_id text,
  -- The story and photos as they were when the traveler pressed Publish.
  pending json,
  updated_at timestamptz NOT NULL
);

CREATE TABLE sku_usage_counters (
  sku text NOT NULL,
  month text NOT NULL,
  calls integer NOT NULL,
  PRIMARY KEY (sku, month)
);

-- What the models cost per day, in millionths of a US dollar.
CREATE TABLE ai_spend (
  day date PRIMARY KEY,
  micro_usd bigint NOT NULL
);
