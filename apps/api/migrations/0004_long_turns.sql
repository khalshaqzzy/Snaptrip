-- What a run said and did, for the messages after it. Written from an allowlist: no opening hours,
-- travel times or other content of Google, and no thought signatures of the model.
ALTER TABLE agent_runs ADD COLUMN transcript json;
-- Changes that were only tried, by their short name, so that a later message can carry one out.
ALTER TABLE agent_runs ADD COLUMN trials json;
-- The trip when the run ended. `turn_start` now stays as well, for the last runs of a trip.
ALTER TABLE agent_runs ADD COLUMN turn_end json;

-- "s3" means the same stop in every message of a trip.
ALTER TABLE trips ADD COLUMN short_names json;
-- What the traveler wants to be kept in mind. Never part of a public story or a copy.
ALTER TABLE trips ADD COLUMN wishes json NOT NULL DEFAULT '[]';
