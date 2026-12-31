create table reader_stats (
    day date not null,
    visitor uuid not null,
    kind text not null,
    item text not null,
    source text not null,
    views integer not null,
    seconds integer not null,
    finished boolean not null,
    seen timestamptz not null default now(),
    primary key(day, visitor, kind, item)
);
create index reader_seen on reader_stats(seen);
