-- The Google account's display name and avatar, shown in the header's account area.
ALTER TABLE users ADD COLUMN name TEXT;
ALTER TABLE users ADD COLUMN picture TEXT;
