package site;

import java.util.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;

@Service
public class Galleries {
    public record Album(long bookId,int seconds,int revision,List<UUID> slides) {}
    public record Changes(Long featured,List<Album> albums) {}
    private record Row(long bookId,int seconds,int revision) {}
    private record Slide(long bookId,UUID mediaId) {}
    private final JdbcClient db;
    private final MediaLibrary media;

    public Galleries(JdbcClient db,MediaLibrary media){this.db=db;this.media=media;}

    List<Album> list(){
        var slides=new HashMap<Long,List<UUID>>();
        for(var s:db.sql("select book_id,media_id from slides order by position").query(Slide.class).list())
            slides.computeIfAbsent(s.bookId(),key->new ArrayList<>()).add(s.mediaId());
        return db.sql("select * from galleries").query(Row.class).list().stream()
            .map(r->new Album(r.bookId(),r.seconds(),r.revision(),slides.getOrDefault(r.bookId(),List.of()))).toList();
    }

    List<MediaLibrary.Asset> images(long book){
        return db.sql("""
            select m.* from slides s join media m on s.media_id=m.id
            where s.book_id=? and m.visible order by s.position
            """).param(book).query(MediaLibrary.Asset.class).list();
    }

    int seconds(long book){
        return db.sql("select seconds from galleries where book_id=?").param(book).query(Integer.class).optional().orElse(6);
    }

    void save(Album album){
        if(album==null||album.slides()==null||album.slides().contains(null)||
            new HashSet<>(album.slides()).size()!=album.slides().size()||
            (album.seconds()!=0&&(album.seconds()<3||album.seconds()>60)))
            throw new ResponseStatusException(BAD_REQUEST,"Проверьте набор картинок и интервал показа.");
        db.sql("select id from books where id=? for update").param(album.bookId()).query(Long.class)
            .optional().orElseThrow(()->new ResponseStatusException(NOT_FOUND));
        var revision=db.sql("select revision from galleries where book_id=?").param(album.bookId())
            .query(Integer.class).optional().orElse(0);
        if(revision!=album.revision())
            throw new ResponseStatusException(CONFLICT,"Галерея изменилась в другой вкладке. Обновите страницу.");
        db.sql("""
            insert into galleries(book_id,seconds) values (?,?)
            on conflict(book_id) do update set seconds=excluded.seconds,revision=galleries.revision+1
            """).params(album.bookId(),album.seconds()).update();
        db.sql("delete from slides where book_id=?").param(album.bookId()).update();
        int position=0;
        for(var id:album.slides()){
            media.check(id,"image");
            db.sql("insert into slides(book_id,media_id,position) values(?,?,?)")
                .params(album.bookId(),id,++position).update();
        }
    }
}
