package site;

import jakarta.annotation.PostConstruct;
import java.io.*;
import java.nio.file.*;
import java.nio.file.attribute.PosixFilePermissions;
import java.time.LocalDateTime;
import java.util.*;
import java.util.concurrent.atomic.AtomicBoolean;
import org.springframework.http.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;

@RestController
@RequestMapping("/admin/api/social")
class SocialPublishing {
    record Channel(String network,String target,boolean chapters,boolean news,boolean notes,UUID credential){
        boolean allows(String category){
            return switch(category){case "chapters" -> chapters; case "news" -> news; case "notes" -> notes; default -> false;};
        }
    }
    record Request(String target,boolean chapters,boolean news,boolean notes,String token,boolean disconnect){}
    record Job(UUID id,String network,String target,String path,String category,String title,LocalDateTime created,String state,String detail){}
    record Retry(boolean checked){}
    private final JdbcClient db;
    private final SocialClient client;
    private final ShareCards cards;
    private final Publications publications;
    private final Maintenance maintenance;
    private final Path secrets=SiteArchive.ROOT.resolve(".social");
    private final AtomicBoolean busy=new AtomicBoolean();

    SocialPublishing(JdbcClient db,SocialClient client,ShareCards cards,Publications publications,Maintenance maintenance){
        this.db=db;
        this.client=client;
        this.cards=cards;
        this.publications=publications;
        this.maintenance=maintenance;
    }

    @PostConstruct
    void init() throws IOException {
        Files.createDirectories(secrets,PosixFilePermissions.asFileAttribute(PosixFilePermissions.fromString("rwx------")));
        db.sql("update social_queue set state='unknown',detail='Перезапуск во время отправки. Проверьте канал.' where state='sending'").update();
    }

    private Channel channel(String network){
        return db.sql("select * from social_channels where network=?").param(network).query(Channel.class)
            .optional().orElseThrow(()->new ResponseStatusException(NOT_FOUND));
    }

    private boolean connected(Channel c){
        return c.credential()!=null&&Files.isRegularFile(secrets.resolve(c.credential().toString()),LinkOption.NOFOLLOW_LINKS);
    }

    @GetMapping
    Map<String,Object> status(){
        var channels=db.sql("select * from social_channels order by network").query(Channel.class).list().stream()
            .map(c->Map.of("network",c.network(),"target",c.target(),"chapters",c.chapters(),"news",c.news(),
                "notes",c.notes(),"connected",connected(c))).toList();
        return Map.of("channels",channels,"base",publications.base,
            "jobs",db.sql("select * from social_queue order by (state in ('failed','unknown')) desc,created desc limit 100")
                .query(Job.class).list());
    }

    @PostMapping("/{network}")
    synchronized boolean save(@PathVariable String network,@RequestBody Request req) throws IOException {
        var old=channel(network);
        String target=Objects.toString(req.target(),"").strip();
        String token=Objects.toString(req.token(),"").strip();
        boolean tg=network.equals("telegram");
        boolean enabled=req.chapters()||req.news()||req.notes();
        UUID key=old.credential();
        if(req.disconnect()){
            key=null;target="";enabled=false;
        }else{
            if(!target.matches(tg?"(@[a-zA-Z0-9_]{5,32}|-100[0-9]{5,18})":"[1-9][0-9]{0,17}"))
                throw new ResponseStatusException(BAD_REQUEST,tg?"Укажите @имя_канала или ID канала.":"Укажите числовой ID сообщества без минуса.");
            if((enabled||!token.isEmpty())&&!publications.base.startsWith("https://"))
                throw new ResponseStatusException(BAD_REQUEST,"Для отправки нужен публичный адрес сайта с HTTPS.");
            if(!token.isEmpty()){
                if(!token.matches(tg?"[0-9]{5,20}:[A-Za-z0-9_-]{20,150}":"[A-Za-z0-9._~-]{20,2048}"))
                    throw new ResponseStatusException(BAD_REQUEST,"Проверьте формат токена.");
                key=UUID.randomUUID();
                var path=Files.createFile(secrets.resolve(key.toString()),PosixFilePermissions.asFileAttribute(
                    PosixFilePermissions.fromString("rw-------")));
                Files.writeString(path,token);
            }else if(enabled&&!connected(old)){
                throw new ResponseStatusException(BAD_REQUEST,"Сначала укажите токен.");
            }
        }
        db.sql("update social_channels set target=?,credential=?,chapters=?,news=?,notes=? where network=?")
            .params(target,key,enabled&&req.chapters(),enabled&&req.news(),enabled&&req.notes(),network).update();
        if(old.credential()!=null&&!old.credential().equals(key))Files.deleteIfExists(secrets.resolve(old.credential().toString()));
        db.sql("""
            update social_queue q set state='cancelled',detail='Отправка отключена или адрес изменился'
            from social_channels c where q.network=c.network and q.network=? and q.state='queued' and
            (c.target<>q.target or not case q.category when 'chapters' then c.chapters when 'news' then c.news else c.notes end)
            """).param(network).update();
        return true;
    }

    @PostMapping("/retry/{id}")
    synchronized boolean retry(@PathVariable UUID id,@RequestBody Retry retry) throws IOException {
        var job=db.sql("select * from social_queue where id=?").param(id).query(Job.class).single();
        if(!(job.state().equals("failed")||job.state().equals("unknown")&&retry.checked()))
            throw new ResponseStatusException(CONFLICT,"Проверьте, не появилась ли запись в канале.");
        if(!allowed(job))throw new ResponseStatusException(CONFLICT,"Проверьте настройки и видимость материала.");
        Files.deleteIfExists(receipt(job));
        set(job,"queued","");
        return true;
    }

    private Path receipt(Job job){return secrets.resolve(job.id()+".attempt");}

    private boolean allowed(Job job){
        var c=channel(job.network());
        if(!connected(c)||!c.target().equals(job.target())||!c.allows(job.category())||
            !publications.base.startsWith("https://"))return false;
        return db.sql("""
            select exists(select from publications where path=? and
              case kind when 'Глава' then 'chapters' when 'Новость' then 'news' else 'notes' end=?)
            """).params(job.path(),job.category()).query(Boolean.class).single();
    }

    private void set(Job job,String state,String detail){
        db.sql("update social_queue set state=?,detail=? where id=?").params(state,detail,job.id()).update();
    }

    @Scheduled(fixedDelay=4000)
    void tick(){
        if(!busy.compareAndSet(false,true))return;
        Thread.startVirtualThread(()->{
            var lock=maintenance.edits.readLock();
            try{
                if(!lock.tryLock())return;
                try{dispatch();}finally{lock.unlock();}
            }finally{busy.set(false);}
        });
    }

    private synchronized void dispatch(){
        var next=db.sql("""
            update social_queue set state='sending' where id=(
                select id from social_queue where state='queued' order by created,id
                limit 1 for update skip locked
            ) returning *
            """).query(Job.class).optional();
        if(next.isEmpty())return;
        var job=next.get();
        boolean attempted=false;
        try{
            if(!allowed(job)){set(job,"cancelled","Отправка отключена или материал недоступен");return;}
            if(Files.exists(receipt(job))){
                set(job,"unknown","Есть предыдущая попытка. Проверьте канал.");return;
            }
            var entry=publications.get(job.path());
            String[] parts=job.path().split("/");
            var image=cards.image(parts[1],parts[2]);
            String token=Files.readString(secrets.resolve(channel(job.network()).credential().toString()));
            String text=message(entry,job.network());
            if(!allowed(job)){set(job,"cancelled","Материал недоступен");return;}
            Files.createFile(receipt(job));
            attempted=true;
            String result=client.send(job.network(),token,job.target(),text,image,job.id());
            set(job,"sent",result);
        }catch(SocialClient.Rejected e){
            set(job,"failed",e.getMessage());
        }catch(Exception e){
            set(job,attempted?"unknown":"failed",attempted?
                "Нет подтверждения. Перед повтором проверьте канал.":"Не удалось подготовить запись. Проверьте настройки и файлы.");
        }
    }

    private String message(Publications.Entry entry,String network){
        boolean chapter=entry.path().startsWith("/read/");
        String prefix=entry.headline()+"\n\n";
        String link="\n\n"+(chapter?"Читать главу":"Читать на сайте")+" → "+publications.base+entry.path();
        int remaining=(network.equals("telegram")?1024:15000)-prefix.length()-link.length();
        String body=entry.description();
        if(!chapter){
            String full=db.sql("select body from posts where id=? and published")
                .param(Long.parseLong(entry.path().substring(6))).query(String.class).single().strip();
            if(full.length()<=remaining)body=full;
        }
        if(remaining<2)throw new IllegalArgumentException("Invalid caption budget");
        if(body.length()>remaining){
            int end=remaining-1;
            if(Character.isHighSurrogate(body.charAt(end-1)))end--;
            body=body.substring(0,end)+"…";
        }
        return prefix+body+link;
    }

    @ExceptionHandler(ResponseStatusException.class)
    ResponseEntity<?> invalid(ResponseStatusException ex){
        return ResponseEntity.status(ex.getStatusCode()).body(Map.of("message",Objects.toString(ex.getReason(),"Проверьте настройки.")));
    }
}
