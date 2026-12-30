package site;

import java.util.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;

@Repository
public class Library {
    public record Book(long id, String title, String description, int planned) {}
    public record Chapter(long id, long bookId, int position, String title, String body, boolean published) {}
    public record Item(long id, int position, String title, boolean published) {}

    final JdbcClient db;
    Library(JdbcClient db) { this.db = db; }

    List<Book> books(boolean admin) {
        return db.sql("""
            select * from books b where ? or exists
            (select 1 from chapters where book_id=b.id and published)
            order by id desc
            """).param(admin).query(Book.class).list();
    }

    Book book(long id) {
        return db.sql("select * from books where id=?").param(id).query(Book.class)
            .optional().orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
    }

    List<Item> items(long book, boolean admin) {
        return db.sql("""
            select id,position,title,published from chapters
            where book_id=? and (? or published) order by position
            """).params(book,admin).query(Item.class).list();
    }

    Chapter chapter(long id, boolean admin) {
        return db.sql("select * from chapters where id=? and (? or published)")
            .params(id,admin).query(Chapter.class).optional()
            .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
    }

    List<String> formats(long id) {
        return db.sql("select format from downloads where book_id=? order by format")
            .param(id).query(String.class).list();
    }
}
