-- #1787: a question closed by its asker before anybody answered it, and why; empty when no reason was given. Written only
-- by that call (conversation.ts), so it is no column of the Comment Table that a save could set.
--
-- Changes: A question can be closed by the person who asked it, with a reason.
-- Can be undone: yes. It only adds a place for the reason.
alter table featherbase.comment add column if not exists no_longer_needed text;
