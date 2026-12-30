alter table chapters add column rich boolean not null default false;
alter table chapter_versions add column rich boolean not null default false;

create or replace function archive_chapter() returns trigger language plpgsql as $$
begin
    insert into chapter_versions(chapter_id,revision,title,body,rich)
    values (old.id,old.revision,old.title,old.body,old.rich);
    return new;
end $$;

drop trigger archive_chapter on chapters;
create trigger archive_chapter before update on chapters for each row
when (old.title is distinct from new.title or old.body is distinct from new.body or old.rich <> new.rich)
execute function archive_chapter();
