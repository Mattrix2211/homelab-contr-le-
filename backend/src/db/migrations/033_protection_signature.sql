-- B3-05e: a stored (administrator) protection also remembers WHAT it protected (image repository, Compose service, name at the time),
-- so that renaming or recreating the container does not silently remove the protection. Existing rows keep working by name.
ALTER TABLE protected_resources ADD COLUMN signature TEXT NOT NULL DEFAULT '';
