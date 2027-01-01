create table video_jobs (
    id uuid primary key,
    filename text not null,
    extension text not null check(extension in ('mp4','mov','webm')),
    bytes bigint not null check(bytes>0),
    fingerprint text not null unique,
    created timestamp not null default editorial_now(),
    state text not null default 'queued' check(state in ('queued','processing','failed')),
    error text not null default ''
);
