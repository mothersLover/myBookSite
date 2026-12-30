-- Editorial dates are Moscow wall-clock time, independent of the container timezone.
create function editorial_now() returns timestamp language sql stable as
$$ select current_timestamp at time zone 'Europe/Moscow' $$;

alter table chapters
    add column scheduled_at timestamp,
    add column published_at timestamp,
    add column part text not null default '',
    add column revision integer not null default 0,
    add constraint valid_state check (not published or scheduled_at is null);
create unique index chapter_slot on chapters(book_id,scheduled_at) where scheduled_at is not null;
create index pending_chapters on chapters(scheduled_at) where scheduled_at is not null;

create table chapter_versions (
    chapter_id bigint references chapters,
    revision integer,
    title text not null,
    body text not null,
    saved_at timestamp not null default editorial_now(),
    primary key(chapter_id,revision)
);
create function archive_chapter() returns trigger language plpgsql as $$
begin
    insert into chapter_versions(chapter_id,revision,title,body)
    values (old.id,old.revision,old.title,old.body);
    return new;
end $$;
create trigger archive_chapter before update on chapters for each row
when (old.title is distinct from new.title or old.body is distinct from new.body)
execute function archive_chapter();

create table site_settings (
    singleton boolean primary key default true check(singleton),
    author text not null,
    featured bigint references books
);

create table posts (
    id bigint generated always as identity primary key,
    title text not null,
    body text not null,
    kind text not null check(kind in ('Новость','Заметка')),
    published boolean not null,
    scheduled_at timestamp,
    published_at timestamp,
    revision integer not null default 0,
    check(not published or scheduled_at is null)
);

-- A chapter is its own announcement. Edits and repeated scheduler runs cannot duplicate it.
create view news_feed as
    select title,kind,published_at,'/news/' || id as url from posts where published
    union all
    select 'Вышла глава «' || title || '»','Новость',published_at,'/read/' || id
    from chapters where published and published_at is not null;
