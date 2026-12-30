create table cycles (
    id bigint generated always as identity primary key,
    title text not null,
    description text not null,
    visible boolean not null default false,
    revision integer not null default 0
);

create table cycle_books (
    cycle_id bigint not null references cycles on delete cascade,
    book_id bigint primary key references books,
    position integer not null check (position>0),
    announcement text not null check (announcement in ('hidden','planned','preparing')),
    unique(cycle_id,position)
);

create view volume_status as
    select cb.*, b.title,b.planned,
        (select count(*)::int from chapters where book_id=b.id and published) as released
    from cycle_books cb join books b on b.id=cb.book_id;
