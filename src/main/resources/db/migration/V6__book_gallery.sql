create table galleries(
    book_id bigint primary key references books,
    seconds int not null check(seconds=0 or seconds between 3 and 60),
    revision int not null default 1
);
create table slides(
    book_id bigint references galleries on delete cascade,
    media_id uuid references media,
    position int not null check(position>0),
    primary key(book_id,media_id),
    unique(book_id,position)
);
create index slides_by_asset on slides(media_id);
alter view media_usage rename to content_media_usage;
create view media_usage as
    select * from content_media_usage
    union all
    select s.media_id, 'Галерея · ' || b.title,
        exists(select 1 from chapters where book_id=b.id and published)
    from slides s join books b on b.id=s.book_id;
