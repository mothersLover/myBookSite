alter table site_settings
    add column title text not null default '',
    add column bio text not null default '',
    add column email text not null default '';

create table social_links (
    position integer primary key,
    label text not null,
    url text not null,
    visible boolean not null
);
