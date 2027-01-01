-- The first attachment stays in posts for existing clients and archives.
create table post_files (
    post_id bigint references posts on delete cascade,
    position int not null check(position>=2),
    media_id uuid not null references media,
    primary key(post_id,position),
    unique(post_id,media_id)
);
create index post_files_by_media on post_files(media_id);
create view post_assets as
    select id as post_id,attachment as media_id,1 as position from posts where attachment is not null
    union all select post_id,media_id,position from post_files;
alter view media_usage rename to single_media_usage;
create view media_usage as
    select * from single_media_usage
    union all select f.media_id,p.kind||' · '||p.title,p.published
    from post_files f join posts p on p.id=f.post_id;

create or replace view publications as
    select '/read/' || c.id as path,c.title,'Глава ' || c.position as label,
        'Глава'::text as kind, c.published_at,
        coalesce(nullif(c.teaser,''),'«' || b.title || '». Глава ' || c.position || '. Читать бесплатно без регистрации.') as summary,
        b.title as book,
        coalesce((select m.id from media m where m.id=b.cover and m.visible),
            (select m.id from slides s join media m on s.media_id=m.id
             where s.book_id=b.id and m.visible order by s.position limit 1)) as artwork
    from chapters c join books b on c.book_id=b.id where c.published
    union all
    select '/news/' || p.id,p.title,p.kind,p.kind,p.published_at,coalesce(nullif(p.teaser,''),left(p.body,500)),null,m.id
    from posts p left join lateral (
        select m.id from post_assets a join media m on m.id=a.media_id
        where a.post_id=p.id and m.visible and m.kind in ('image','video')
        order by a.position limit 1
    ) m on true
    where p.published
    union all
    select '/videos/' || id,title,'Видео','Видео',listed_at,description,null,id
    from media where listed_at is not null;

create table social_channels (
    network text primary key check(network in ('telegram','vk')),
    target text not null default '',
    chapters boolean not null default false,
    news boolean not null default false,
    notes boolean not null default false,
    credential uuid
);
insert into social_channels(network) values ('telegram'),('vk');

create table social_queue (
    id uuid primary key default gen_random_uuid(),
    network text not null references social_channels,
    target text not null,
    path text not null,
    category text not null,
    title text not null,
    created timestamp not null default editorial_now(),
    state text not null default 'queued' check(state in ('queued','sending','sent','failed','unknown','cancelled')),
    detail text not null default '',
    unique(network,path)
);
create index social_pending on social_queue(created) where state='queued';

create table social_releases(path text primary key);
insert into social_releases select path from publications where kind<>'Видео';

-- Both the scheduling service and the editor update published in the same transaction.
create function queue_social_publication() returns trigger language plpgsql as $$
declare
    route text;
    category_name text;
begin
    if TG_TABLE_NAME='chapters' then
        route:='/read/'||new.id;
        category_name:='chapters';
    else
        route:='/news/'||new.id;
        category_name:=case when new.kind='Новость' then 'news' else 'notes' end;
    end if;
    if not new.published then
        update social_queue set state='cancelled',detail='Публикация снята'
        where path=route and state in ('queued','failed');
    elsif TG_OP='INSERT' or not old.published then
        insert into social_releases values(route) on conflict do nothing;
        if not found then return new; end if;
        insert into social_queue(network,target,path,category,title)
        select network,target,route,category_name,new.title from social_channels
        where credential is not null and case category_name
            when 'chapters' then chapters when 'news' then news else notes end
        on conflict(network,path) do nothing;
    end if;
    return new;
end $$;
create trigger social_chapter after insert or update of published on chapters
    for each row execute function queue_social_publication();
create trigger social_news after insert or update of published on posts
    for each row execute function queue_social_publication();
