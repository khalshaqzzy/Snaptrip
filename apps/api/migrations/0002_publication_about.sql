-- What a refusal is about, so the page can point to it: the title, a stop, a photo or other text.
ALTER TABLE publications
  ADD COLUMN about text CHECK (about IN ('title', 'stop', 'photo', 'other'));
