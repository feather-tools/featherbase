-- #1656: two spellings of a tag are one tag. The word stays as it was typed, for showing; tag_key is its plain version
-- (tagKey, packages/shared), which every comparison uses and of which a row holds one. A row that carried two spellings
-- keeps the one it had first.
--
-- Changes: Two spellings of one tag count as the same tag. A record that carried both keeps the one it had first.
-- Can be undone: no. The second spelling is not kept, and the version before can't add a tag any more.
alter table featherbase.tag_link add column tag_key text;

update featherbase.tag_link
  set tag_key = coalesce(nullif(regexp_replace(lower(normalize(tag, nfc)), '[\s\u00a0_-]', '', 'g'), ''), btrim(tag));

delete from featherbase.tag_link later using featherbase.tag_link first
  where later.ref_table = first.ref_table and later.ref_name = first.ref_name and later.tag_key = first.tag_key
    and (first.created_at, first.tag) < (later.created_at, later.tag);

alter table featherbase.tag_link
  alter column tag_key set not null,
  drop constraint tag_link_pkey,
  add constraint tag_link_pkey primary key (ref_table, ref_name, tag_key);

create index tag_link_key_idx on featherbase.tag_link (ref_table, tag_key);
