package site;

import java.time.LocalDateTime;
import java.util.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;

@Service
@EnableScheduling
public class Publication {
    private final JdbcClient db;
    private final Maintenance maintenance;
    private final TransactionTemplate tx;
    Publication(JdbcClient db,Maintenance maintenance,TransactionTemplate tx) {
        this.db=db;
        this.maintenance=maintenance;
        this.tx=tx;
    }

    @Scheduled(fixedDelay = 10000)
    public void release() {
        var lock=maintenance.traffic.readLock();
        if(!lock.tryLock()) return;
        try {
            if(Boolean.TRUE.equals(tx.execute(status -> publishDue())))maintenance.invalidate();
        }
        finally { lock.unlock(); }
    }

    private boolean publishDue() {
        int published=db.sql("""
            update chapters set published=true, published_at=scheduled_at,
                scheduled_at=null, revision=revision+1
            where scheduled_at <= editorial_now()
            """).update();
        published+=db.sql("""
            update posts set published=true, published_at=scheduled_at,
                scheduled_at=null, revision=revision+1
            where scheduled_at <= editorial_now()
            """).update();
        return published>0;
    }

    void validate(boolean published, LocalDateTime time) {
        if (time == null) return;
        if (published || time.getSecond()!=0 || time.getNano()!=0 || time.getYear()>9999 ||
            !time.isAfter(db.sql("select editorial_now()").query(LocalDateTime.class).single()))
            throw new ResponseStatusException(BAD_REQUEST,"Выберите будущее время по Москве с точностью до минуты.");
    }

    public record Selection(long id,int revision) {}
    public record Batch(long bookId, LocalDateTime start, List<Selection> chapters) {}

    @Transactional
    public void schedule(Batch batch) {
        if (batch.start()==null || batch.chapters()==null || batch.chapters().isEmpty() ||
            batch.chapters().size()>2000) throw new ResponseStatusException(BAD_REQUEST);
        validate(false,batch.start());
        db.sql("select id from books where id=? for update").param(batch.bookId())
            .query(Long.class).optional().orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
        var time=batch.start();
        int last=0;
        for (Selection item : batch.chapters()) {
            if (item==null || time.getYear()>9999) throw new ResponseStatusException(BAD_REQUEST);
            last=db.sql("""
                update chapters set scheduled_at=?, revision=revision+1
                where book_id=? and id=? and revision=? and position>?
                    and not published and scheduled_at is null
                returning position
                """).params(time,batch.bookId(),item.id(),item.revision(),last)
                .query(Integer.class).optional().orElseThrow(Publication::stale);
            time=time.plusDays(1);
        }
    }

    static ResponseStatusException stale() {
        return new ResponseStatusException(CONFLICT,"Данные изменились. Обновите список и повторите действие.");
    }
}
