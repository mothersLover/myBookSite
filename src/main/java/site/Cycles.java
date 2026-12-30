package site;

import java.util.*;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;

@Service
public class Cycles {
    public record Volume(long cycleId,long bookId,int position,String announcement,String title,
                         int planned,int released) {
        public String status(){
            if(released==0)return announcement.equals("planned")?"Задумана":"Готовится";
            return (released==planned?"Завершена":"Выходит")+" · "+released+" из "+planned+" глав";
        }
    }
    public record Series(long id,String title,String description,boolean visible,int revision) {}
    public record Entry(long bookId,String announcement,String title,int planned) {}
    public record Edit(long id,String title,String description,boolean visible,int revision,List<Entry> volumes) {}
    public record CycleView(Series series,List<Volume> volumes) {}

    private final JdbcClient db;
    public Cycles(JdbcClient db){this.db=db;}

    List<CycleView> list(boolean admin){
        var series=db.sql("select * from cycles where visible or ? order by id desc")
            .param(admin).query(Series.class).list();
        var grouped=new HashMap<Long,List<Volume>>();
        for(var v:db.sql("""
            select * from volume_status where ? or (released>0 or announcement<>'hidden')
            order by cycle_id,position
            """).param(admin).query(Volume.class).list()){
            grouped.computeIfAbsent(v.cycleId(),key->new ArrayList<>()).add(v);
        }
        return series.stream().filter(s->admin||grouped.containsKey(s.id()))
                .map(s->new CycleView(s,grouped.getOrDefault(s.id(),List.of()))).toList();
    }

    private static ResponseStatusException conflict(){
        return new ResponseStatusException(CONFLICT,"Состав цикла изменился. Обновите список и повторите действие.");
    }

    @Transactional
    public long save(Edit edit){
        if(edit.title()==null||edit.title().isBlank()||edit.title().length()>250||
           edit.description()==null||edit.description().length()>5000||edit.volumes()==null)
            throw new ResponseStatusException(BAD_REQUEST,"Проверьте название и описание цикла.");
        long id=edit.id();
        if(id==0){
            id=db.sql("insert into cycles(title,description,visible) values(?,?,?) returning id")
                .params(edit.title().strip(),edit.description(),edit.visible()).query(Long.class).single();
        }else{
            int rows=db.sql("""
                update cycles set title=?,description=?,visible=?,revision=revision+1 where id=? and revision=?
                """).params(edit.title().strip(),edit.description(),edit.visible(),id,edit.revision()).update();
            if(rows!=1)throw conflict();
            db.sql("delete from cycle_books where cycle_id=?").param(id).update();
        }
        int position=0;
        for(var entry:edit.volumes()){
            if(entry==null||entry.announcement()==null||
                !Set.of("hidden","planned","preparing").contains(entry.announcement()))
                throw new ResponseStatusException(BAD_REQUEST,"Укажите статус тома.");
            long book=entry.bookId();
            if(book==0){
                if(entry.title()==null||entry.title().isBlank()||entry.title().length()>250||
                    entry.planned()<1||entry.planned()>2000)
                    throw new ResponseStatusException(BAD_REQUEST,"Проверьте название и число глав новой книги.");
                book=db.sql("insert into books(title,description,planned) values (?,'',?) returning id")
                    .params(entry.title().strip(),entry.planned()).query(Long.class).single();
            }
            try{
                int rows=db.sql("""
                    insert into cycle_books(cycle_id,book_id,position,announcement)
                    select ?,id,?,? from books where id=?
                    """).params(id,++position,entry.announcement(),book).update();
                if(rows!=1)throw conflict();
            }catch(DuplicateKeyException ex){
                throw new ResponseStatusException(CONFLICT,"Книга уже входит в цикл. Проверьте состав и обновите список.");
            }
        }
        return id;
    }

    @Transactional
    public boolean delete(long id,int revision){
        if(db.sql("delete from cycles where id=? and revision=?").params(id,revision).update()!=1)
            throw conflict();
        return true;
    }
}
