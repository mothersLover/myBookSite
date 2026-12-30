create table media (
    id uuid primary key,
    kind text not null check (kind in ('image','video','document')),
    extension text not null,
    filename text not null,
    bytes bigint not null,
    title text not null,
    description text not null default '',
    caption text not null default '',
    credit text not null default '',
    ai boolean not null default false,
    visible boolean not null default false,
    created timestamp not null default editorial_now()
);
alter table books add column cover uuid references media, add column trailer uuid references media;
alter table posts add column attachment uuid references media;
create table chapter_media (
    chapter_id bigint references chapters on delete cascade,
    media_id uuid references media,
    primary key(chapter_id, media_id)
);
create index chapter_media_by_asset on chapter_media(media_id);
create view media_usage as
    select cover as media_id, 'Обложка · ' || title as label,
        exists(select 1 from chapters where book_id=books.id and published) as live from books where cover is not null
    union all
    select trailer, 'Трейлер · ' || title,
        exists(select 1 from chapters where book_id=books.id and published) from books where trailer is not null
    union all
    select attachment, kind || ' · ' || title, published from posts where attachment is not null
    union all
    select media_id,'Глава · ' || title, published from chapter_media join chapters on chapters.id=chapter_id;
