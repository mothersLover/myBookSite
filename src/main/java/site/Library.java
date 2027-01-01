package site;

import java.util.*;
import java.time.LocalDateTime;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;

@Repository
public class Library {
    public record Book(long id, String title, String description, int planned, UUID cover, UUID trailer, int released) {}
    public record Chapter(long id, long bookId, int position, String title, String body, boolean published,
        LocalDateTime scheduledAt, LocalDateTime publishedAt, int revision, String part, boolean rich, String teaser) {}
    public record Item(long id, int position, String title, boolean published,
        LocalDateTime scheduledAt, LocalDateTime publishedAt, int revision, String part) {}

    public record Settings(String author,Long featured,String title,String bio,String email) {
        static Settings defaults(String author){return new Settings(author,null,"","","");}
        public String siteName(){return title.isBlank()?author:title;}
    }
    public record SocialLink(String label,String url,boolean visible) {}
    public record Profile(String author,Long featured,String title,String bio,String email,List<SocialLink> links) {}
    public record Post(long id,String title,String body,String kind,boolean published,
                       LocalDateTime scheduledAt,LocalDateTime publishedAt,int revision,UUID attachment,String teaser) {}
    public record News(String title,String kind,LocalDateTime publishedAt,String url) {}

    Optional<Settings> settings() {
        return db.sql("select author,featured,title,bio,email from site_settings").query(Settings.class).optional();
    }

    List<SocialLink> links(boolean admin) {
        return db.sql("select label,url,visible from social_links where visible or ? order by position")
            .param(admin).query(SocialLink.class).list();
    }

    List<News> news(int limit) {
        return db.sql("select * from news_feed order by published_at desc,url limit ?")
            .param(limit).query(News.class).list();
    }

    Post post(long id, boolean admin) {
        return db.sql("select * from posts where id=? and (? or published)")
            .params(id,admin).query(Post.class).optional().orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
    }

    final JdbcClient db;
    Library(JdbcClient db) { this.db = db; }

    // Drop the entire generation so an in-flight query cannot repopulate stale results.
    private static class Cache<K,V> {
        private final int limit;
        private final Map<K,V> entries=new LinkedHashMap<>(16,0.75f,true);
        Cache(int limit){this.limit=limit;}
        V get(K key,java.util.function.Supplier<V> load){
            synchronized(entries){
                V value=entries.get(key);
                if(value!=null)return value;
            }
            V value=load.get();
            synchronized(entries){
                entries.put(key,value);
                if(entries.size()>limit)entries.remove(entries.keySet().iterator().next());
            }
            return value;
        }
    }

    private static class Catalog {
        final Cache<Boolean,List<Book>> books=new Cache<>(1);
        final Cache<Long,List<Item>> contents=new Cache<>(8);
        final Cache<Long,Chapter> chapters=new Cache<>(8);
    }
    private volatile Catalog catalog=new Catalog();

    @org.springframework.scheduling.annotation.Scheduled(fixedDelay=60000)
    public void invalidate(){catalog=new Catalog();}

    List<Book> books(boolean admin) {
        return admin?loadBooks(true):catalog.books.get(false,()->List.copyOf(loadBooks(false)));
    }
    private List<Book> loadBooks(boolean admin){
        return db.sql("""
            select b.*, (select count(*)::int from chapters where book_id=b.id and published) as released from books b where ? or exists
            (select 1 from chapters where book_id=b.id and published)
            order by id desc
            """).param(admin).query(Book.class).list();
    }

    Book book(long id) {
        return db.sql("select b.*, (select count(*)::int from chapters where book_id=b.id and published) as released from books b where id=?").param(id).query(Book.class)
            .optional().orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
    }

    List<Item> items(long book, boolean admin) {
        return admin?loadItems(book,true):catalog.contents.get(book,()->List.copyOf(loadItems(book,false)));
    }
    private List<Item> loadItems(long book,boolean admin){
        return db.sql("""
            select id,position,title,published,scheduled_at,published_at,revision,part from chapters
            where book_id=? and (? or published) order by position
            """).params(book,admin).query(Item.class).list();
    }

    Chapter chapter(long id, boolean admin) {
        return admin?loadChapter(id,true):catalog.chapters.get(id,()->loadChapter(id,false));
    }
    private Chapter loadChapter(long id,boolean admin){
        return db.sql("select * from chapters where id=? and (? or published)")
            .params(id,admin).query(Chapter.class).optional()
            .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
    }

    List<String> formats(long id) {
        return db.sql("select format from downloads where book_id=? order by format")
            .param(id).query(String.class).list();
    }
}
