package site;

import java.util.*;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;
import static site.Library.*;

@RestController
@RequestMapping("/admin/api")
public class AdminApi {
    private final Library library;
    private final org.springframework.jdbc.core.simple.JdbcClient db;
    private final Publication publication;
    private final MediaLibrary media;
    private final Cycles cycles;
    private final Galleries galleries;
    AdminApi(Galleries galleries,Cycles cycles, MediaLibrary media, Library library, org.springframework.jdbc.core.simple.JdbcClient db, Publication publication) {
        this.galleries=galleries;
        this.cycles=cycles;
        this.media=media;
        this.publication=publication;
        this.library = library;
        this.db = db;
    }

    @GetMapping("/galleries")
    List<Galleries.Album> galleries(){return galleries.list();}

    @Transactional
    @PostMapping("/galleries")
    boolean saveGalleries(@RequestBody Galleries.Changes changes,
            @org.springframework.beans.factory.annotation.Value("${AUTHOR_NAME:Книги автора}") String author){
        if(changes.albums()==null)throw new ResponseStatusException(BAD_REQUEST);
        for(var album:changes.albums())galleries.save(album);
        if(changes.featured()!=null)library.book(changes.featured());
        db.sql("""
            insert into site_settings(author,featured) values (?,?)
            on conflict(singleton) do update set featured=excluded.featured
            """).params(author,changes.featured()).update();
        return true;
    }

    @GetMapping("/cycles")
    List<Cycles.CycleView> cycles(){ return cycles.list(true); }

    @PostMapping("/cycles")
    long saveCycle(@RequestBody Cycles.Edit edit){ return cycles.save(edit); }

    @DeleteMapping("/cycles/{id}")
    boolean deleteCycle(@PathVariable long id,@RequestParam int revision){
        return cycles.delete(id,revision);
    }

    @GetMapping("/books")
    List<Book> books() { return library.books(true); }

    @GetMapping("/books/{id}")
    Map<String,Object> details(@PathVariable long id) {
        return Map.of("book",library.book(id),"chapters",library.items(id,true),"formats",library.formats(id));
    }

    @GetMapping("/chapters/{id}")
    Chapter chapter(@PathVariable long id) { return library.chapter(id,true); }

    @Transactional
    @PostMapping("/books")
    long saveBook(@RequestBody Book b) {
        if (b.title()==null || b.title().isBlank() || b.title().length()>250 ||
            b.description()==null || b.description().length()>5000 || b.planned()<1 || b.planned()>2000)
            throw new ResponseStatusException(BAD_REQUEST);
        media.check(b.cover(),"image");
        media.check(b.trailer(),"video");
        if (b.id()==0)
            return db.sql("insert into books(title,description,planned,cover,trailer) values (?,?,?,?,?) returning id")
                .params(b.title().strip(),b.description(),b.planned(),b.cover(),b.trailer()).query(Long.class).single();
        lockBook(b.id());
        if (library.items(b.id(),true).stream().anyMatch(i -> i.position()>b.planned()))
            throw new ResponseStatusException(CONFLICT);
        db.sql("update books set title=?,description=?,planned=?,cover=?,trailer=? where id=?")
            .params(b.title().strip(),b.description(),b.planned(),b.cover(),b.trailer(),b.id()).update();
        return b.id();
    }

    private int lockBook(long id) {
        return db.sql("select planned from books where id=? for update").param(id)
            .query(Integer.class).optional().orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
    }

    private static String teaser(String value){
        String text=Objects.toString(value,"").strip();
        if(text.length()>300)throw new ResponseStatusException(BAD_REQUEST,"Анонс должен быть не длиннее 300 символов.");
        return text;
    }

    @Transactional
    @PostMapping("/chapters")
    long saveChapter(@RequestBody Chapter c) {
        if (c.title()==null || c.title().isBlank() || c.title().length()>250 ||
            c.body()==null || c.body().isBlank() || (!c.rich() && c.body().length()>1000000) ||
            c.position()<1 || c.position()>lockBook(c.bookId()))
            throw new ResponseStatusException(BAD_REQUEST);
        publication.validate(c.published(),c.scheduledAt());
        String body=c.rich()?ChapterHtml.sanitize(c.body()):c.body();
        String part=Objects.toString(c.part(),"").strip();
        if (part.length()>150) throw new ResponseStatusException(BAD_REQUEST);
        if (c.id()==0){
            long id=db.sql("""
                insert into chapters(book_id,position,title,body,published,scheduled_at,published_at,part,rich,teaser)
                values (?,?,?,?,?,?,case when ? then editorial_now() end,?,?,?) returning id
                """).params(c.bookId(),c.position(),c.title().strip(),body,c.published(),
                    c.scheduledAt(),c.published(),part,c.rich(),teaser(c.teaser())).query(Long.class).single();
            media.bind(id,body,c.rich());
            return id;
        }
        int count=db.sql("""
            update chapters set position=?,title=?,body=?,published=?,scheduled_at=?,
                published_at=case when ? then case when published then published_at else editorial_now() end end,
                part=?, rich=?, teaser=?, revision=revision+1 where id=? and book_id=? and revision=?
            """).params(c.position(),c.title().strip(),body,c.published(),c.scheduledAt(),
                c.published(),part,c.rich(),teaser(c.teaser()),c.id(),c.bookId(),c.revision()).update();
        if (count==0) throw Publication.stale();
        media.bind(c.id(),body,c.rich());
        return c.id();
    }

    @PostMapping("/schedule")
    boolean schedule(@RequestBody Publication.Batch batch) {
        publication.schedule(batch);
        return true;
    }

    @GetMapping("/chapters/{id}/versions")
    List<Map<String,Object>> versions(@PathVariable long id) {
        return db.sql("""
            select revision,title,to_char(saved_at,'DD.MM.YYYY HH24:MI') as saved
            from chapter_versions where chapter_id=? order by revision desc
            """).param(id).query().listOfRows();
    }

    @GetMapping("/chapters/{id}/versions/{revision}")
    Map<String,Object> version(@PathVariable long id,@PathVariable int revision) {
        return db.sql("select title,body,rich from chapter_versions where chapter_id=? and revision=?")
            .params(id,revision).query().singleRow();
    }

    @GetMapping("/settings")
    Profile settings(@org.springframework.beans.factory.annotation.Value("${AUTHOR_NAME:Книги автора}") String author) {
        var s=library.settings().orElse(Settings.defaults(author));
        return new Profile(s.author(),s.featured(),s.title(),s.bio(),s.email(),library.links(true));
    }

    private static String field(String input,int max) {
        String text=Objects.toString(input,"").strip();
        if(text.length()>max) throw new ResponseStatusException(BAD_REQUEST,"Слишком длинное значение поля.");
        return text;
    }

    @Transactional
    @PostMapping("/settings")
    boolean saveSettings(@RequestBody Profile s) {
        if (s.author()==null || s.author().isBlank() || s.author().length()>120)
            throw new ResponseStatusException(BAD_REQUEST);
        if (s.featured()!=null) library.book(s.featured());
        String email=field(s.email(),254);
        if(!email.isEmpty()&&!email.matches("[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\\.[a-zA-Z]{2,}"))
            throw new ResponseStatusException(BAD_REQUEST,"Проверьте адрес почты.");
        db.sql("""
            insert into site_settings(author,featured,title,bio,email) values (?,?,?,?,?)
            on conflict(singleton) do update set author=excluded.author,featured=excluded.featured,
                title=coalesce(?,site_settings.title),bio=coalesce(?,site_settings.bio),email=coalesce(?,site_settings.email)
            """).params(s.author().strip(),s.featured(),field(s.title(),120),field(s.bio(),1500),email,
                s.title()==null?null:s.title().strip(),s.bio()==null?null:s.bio().strip(),s.email()==null?null:email).update();
        if(s.links()==null) return true;
        if(s.links().size()>20) throw new ResponseStatusException(BAD_REQUEST,"Можно добавить до 20 ссылок.");
        db.sql("delete from social_links").update();
        int position=0;
        for(var link:s.links()){
            if(link==null) throw new ResponseStatusException(BAD_REQUEST);
            String label=field(link.label(),60),url=field(link.url(),1024);
            if(label.isEmpty()) throw new ResponseStatusException(BAD_REQUEST,"Укажите подпись ссылки.");
            try{
                var uri=java.net.URI.create(url);
                if(!"https".equalsIgnoreCase(uri.getScheme())||uri.getHost()==null||uri.getRawUserInfo()!=null)
                    throw new IllegalArgumentException();
            }catch(IllegalArgumentException ex){
                throw new ResponseStatusException(BAD_REQUEST,"Проверьте HTTPS-адрес для «"+label+"».");
            }
            db.sql("insert into social_links(position,label,url,visible) values (?,?,?,?)")
                .params(++position,label,url,link.visible()).update();
        }
        return true;
    }

    @GetMapping("/posts")
    List<Post> posts() {
        return db.sql("select id,title,'' as body,kind,published,scheduled_at,published_at,revision,attachment,teaser from posts order by id desc")
            .query(Post.class).list();
    }

    record EditPost(long id,String title,String body,String kind,boolean published,
        java.time.LocalDateTime scheduledAt,java.time.LocalDateTime publishedAt,int revision,
        UUID attachment,String teaser,List<UUID> attachments) {}

    @GetMapping("/posts/{id}")
    EditPost post(@PathVariable long id) {
        var p=library.post(id,true);
        var files=db.sql("select media_id from post_assets where post_id=? order by position")
            .param(id).query(UUID.class).list();
        return new EditPost(p.id(),p.title(),p.body(),p.kind(),p.published(),p.scheduledAt(),
            p.publishedAt(),p.revision(),p.attachment(),p.teaser(),files);
    }

    @Transactional
    @PostMapping("/posts")
    long savePost(@RequestBody EditPost p) {
        if (p.title()==null || p.title().isBlank() || p.title().length()>250 ||
            p.body()==null || p.body().isBlank() || p.body().length()>1000000 ||
            !("Новость".equals(p.kind()) || "Заметка".equals(p.kind())))
            throw new ResponseStatusException(BAD_REQUEST);
        publication.validate(p.published(),p.scheduledAt());
        List<UUID> files=p.attachments()!=null?p.attachments():
            (p.attachment()==null?List.of():List.of(p.attachment()));
        if(files.stream().anyMatch(Objects::isNull)||new HashSet<>(files).size()!=files.size())
            throw new ResponseStatusException(BAD_REQUEST,"Проверьте список вложений. Файлы не должны повторяться.");
        for(var file:files)media.check(file,null);
        UUID first=files.isEmpty()?null:files.getFirst();
        long id=p.id();
        if (id==0)
            id=db.sql("""
                insert into posts(title,body,kind,published,scheduled_at,published_at,attachment,teaser)
                values (?,?,?,?,?,case when ? then editorial_now() end,?,?) returning id
                """).params(p.title().strip(),p.body(),p.kind(),p.published(),p.scheduledAt(),p.published(),first,teaser(p.teaser()))
                .query(Long.class).single();
        else if (db.sql("""
            update posts set title=?,body=?,kind=?,published=?,scheduled_at=?,
                published_at=case when ? then coalesce(published_at,editorial_now()) end,
                attachment=?,teaser=?,revision=revision+1 where id=? and revision=?
            """).params(p.title().strip(),p.body(),p.kind(),p.published(),p.scheduledAt(),
                p.published(),first,teaser(p.teaser()),p.id(),p.revision()).update()==0) throw Publication.stale();
        db.sql("delete from post_files where post_id=?").param(id).update();
        for(int i=1;i<files.size();i++)
            db.sql("insert into post_files(post_id,position,media_id) values(?,?,?)").params(id,i+1,files.get(i)).update();
        return id;
    }

    @ExceptionHandler(DuplicateKeyException.class)
    @ResponseStatus(CONFLICT)
    Map<String,String> duplicate() {
        return Map.of("message","Номер главы или время выпуска уже заняты в этой книге.");
    }

    @ExceptionHandler(ResponseStatusException.class)
    org.springframework.http.ResponseEntity<?> invalid(ResponseStatusException ex) {
        return org.springframework.http.ResponseEntity.status(ex.getStatusCode()).body(
            Map.of("message", Objects.toString(ex.getReason(),ex.getStatusCode()==CONFLICT ?
                "В книге есть главы с большими номерами." : "Проверьте заполненные поля.")));
    }
}
