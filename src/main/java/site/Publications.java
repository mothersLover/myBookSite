package site;

import java.net.URI;
import java.time.*;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.NOT_FOUND;

@Service
public class Publications {
    public record Entry(String path,String title,String label,String kind,LocalDateTime publishedAt,
                        String summary,String book,UUID artwork) {
        public String headline(){
            return book==null?title:book+" · "+label+". "+title;
        }
        public String description(){
            var text=summary.strip().replaceAll("\\s+"," ");
            if(text.codePointCount(0,text.length())<=300)return text;
            return text.substring(0,text.offsetByCodePoints(0,299)).stripTrailing()+"…";
        }
        public ZonedDateTime date(){
            return publishedAt==null?null:publishedAt.atZone(ZoneId.of("Europe/Moscow"));
        }
    }

    private final JdbcClient db;
    private final Library library;
    private final String fallback;
    final String base;

    public Publications(JdbcClient db, Library library, @Value("${AUTHOR_NAME:Книги автора}") String fallback,
                        @Value("${PUBLIC_URL:http://127.0.0.1:8080}") String url){
        this.db=db;
        this.library=library;
        this.fallback=fallback;
        var uri=URI.create(url.strip());
        if(uri.getHost()==null||!Set.of("http","https").contains(uri.getScheme())||
            uri.getUserInfo()!=null||uri.getRawQuery()!=null||uri.getFragment()!=null||
            !(uri.getPath().equals("/")||uri.getPath().isEmpty()))
            throw new IllegalArgumentException("PUBLIC_URL должен содержать адрес сайта без пути");
        this.base=uri.getScheme()+"://"+uri.getRawAuthority();
    }

    Library.Settings profile(){return library.settings().orElse(Library.Settings.defaults(fallback));}
    String author(){return profile().author();}

    List<Entry> latest(){
        return db.sql("""
            select * from publications where published_at is not null
            order by published_at desc,path limit 50
            """).query(Entry.class).list();
    }

    Entry get(String path){
        return db.sql("select * from publications where path=?").param(path)
            .query(Entry.class).optional().orElseThrow(()->new ResponseStatusException(NOT_FOUND));
    }
}
