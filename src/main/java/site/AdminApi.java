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
    AdminApi(Library library, org.springframework.jdbc.core.simple.JdbcClient db) {
        this.library = library;
        this.db = db;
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
        if (b.id()==0)
            return db.sql("insert into books(title,description,planned) values (?,?,?) returning id")
                .params(b.title().strip(),b.description(),b.planned()).query(Long.class).single();
        lockBook(b.id());
        if (library.items(b.id(),true).stream().anyMatch(i -> i.position()>b.planned()))
            throw new ResponseStatusException(CONFLICT);
        db.sql("update books set title=?,description=?,planned=? where id=?")
            .params(b.title().strip(),b.description(),b.planned(),b.id()).update();
        return b.id();
    }

    private int lockBook(long id) {
        return db.sql("select planned from books where id=? for update").param(id)
            .query(Integer.class).optional().orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
    }

    @Transactional
    @PostMapping("/chapters")
    long saveChapter(@RequestBody Chapter c) {
        if (c.title()==null || c.title().isBlank() || c.title().length()>250 ||
            c.body()==null || c.body().isBlank() || c.body().length()>1000000 ||
            c.position()<1 || c.position()>lockBook(c.bookId()))
            throw new ResponseStatusException(BAD_REQUEST);
        try {
            if (c.id()==0)
                return db.sql("""
                    insert into chapters(book_id,position,title,body,published) values (?,?,?,?,?) returning id
                    """).params(c.bookId(),c.position(),c.title().strip(),c.body(),c.published())
                    .query(Long.class).single();
            int count = db.sql("""
                update chapters set position=?,title=?,body=?,published=? where id=? and book_id=?
                """).params(c.position(),c.title().strip(),c.body(),c.published(),c.id(),c.bookId()).update();
            if (count==0) throw new ResponseStatusException(NOT_FOUND);
            return c.id();
        } catch (DuplicateKeyException e) {
            throw new ResponseStatusException(CONFLICT);
        }
    }
}
