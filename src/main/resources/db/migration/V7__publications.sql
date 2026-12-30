alter table chapters add column teaser varchar(300) not null default '';
alter table posts add column teaser varchar(300) not null default '';
alter table media add column listed_at timestamp,
    add constraint video_listing check (listed_at is null or (kind='video' and visible));

alter view media_usage rename to attached_media_usage;
create view media_usage as
    select * from attached_media_usage
    union all
    select id,'Раздел «Видео»',true from media where listed_at is not null;

-- Only public pages can be resolved as cards. A chapter never exposes its body.
create view publications as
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
    from posts p left join media m on m.id=p.attachment and m.visible and m.kind in ('image','video')
    where p.published
    union all
    select '/videos/' || id,title,'Видео','Видео',listed_at,description,null,id
    from media where listed_at is not null;
