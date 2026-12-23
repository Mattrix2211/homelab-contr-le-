-- UI preference only: which space (personal / common / future consolidated view) each module opens on, per user.
-- It grants nothing: every request is still checked server-side by canAccessSpace.
ALTER TABLE user_preferences ADD COLUMN space_choice TEXT;
