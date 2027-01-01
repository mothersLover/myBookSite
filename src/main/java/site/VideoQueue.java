package site;

import java.io.IOException;
import java.nio.file.Files;
import java.time.LocalDateTime;
import java.util.*;
import java.util.concurrent.atomic.AtomicBoolean;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/admin/api/video-jobs")
class VideoQueue {
    record Job(UUID id,String filename,String extension,long bytes,LocalDateTime created,String state,String error){}
    private final JdbcClient db;
    private final MediaStorage storage;
    private final Maintenance maintenance;
    private final TransactionTemplate tx;
    private final AtomicBoolean busy=new AtomicBoolean();
    private static final String FIELDS="id,filename,extension,bytes,created,state,error";
    private static final long RESERVE=1L<<30;

    VideoQueue(JdbcClient db,MediaStorage storage,Maintenance maintenance,TransactionTemplate tx){
        this.db=db;
        this.storage=storage;
        this.maintenance=maintenance;
        this.tx=tx;
    }

    void checkDuplicate(String fingerprint){
        if(db.sql("select exists(select from video_jobs where fingerprint=?)").param(fingerprint).query(Boolean.class).single())
            throw new ResponseStatusException(HttpStatus.CONFLICT,"Это видео уже есть в очереди.");
    }

    Job enqueue(UUID id,String name,String extension,MultipartFile file,String fingerprint) throws IOException {
        long size=file.getSize();
        if(Files.getFileStore(SiteArchive.FILES).getUsableSpace()<RESERVE+size*2)
            throw new ResponseStatusException(HttpStatus.INSUFFICIENT_STORAGE,"Недостаточно места для видео.");
        file.transferTo(storage.path(id,"original"));
        return db.sql("insert into video_jobs(id,filename,extension,bytes,fingerprint) values(?,?,?,?,?) returning "+FIELDS)
            .params(id,name,extension,size,fingerprint).query(Job.class).single();
    }

    @GetMapping
    List<Job> jobs(){
        return db.sql("select "+FIELDS+" from video_jobs order by created,id").query(Job.class).list();
    }

    @PostMapping("/{id}/retry")
    boolean retry(@PathVariable UUID id){
        if(db.sql("update video_jobs set state='queued',error='',created=editorial_now() where id=? and state='failed'")
            .param(id).update()!=1)throw new ResponseStatusException(HttpStatus.CONFLICT);
        return true;
    }

    @DeleteMapping("/{id}")
    boolean cancel(@PathVariable UUID id) throws IOException {
        if(db.sql("delete from video_jobs where id=? and state in ('queued','failed')")
            .param(id).update()!=1)throw new ResponseStatusException(HttpStatus.CONFLICT);
        storage.remove(id);
        return true;
    }

    // Only one app container. Recover interrupted work before accepting the next queued file.
    @Scheduled(fixedDelay=2000)
    void tick(){
        if(!busy.compareAndSet(false,true))return;
        Thread.startVirtualThread(()->{
            var lock=maintenance.edits.readLock();
            try {
                if(!lock.tryLock())return;
                try {
                    db.sql("""
                        update video_jobs set state='processing' where id=(
                            select id from video_jobs where state!='failed'
                            order by (state='processing') desc,created,id limit 1 for update skip locked
                        ) returning
                        """+FIELDS).query(Job.class).optional().ifPresent(this::process);
                } finally {lock.unlock();}
            } catch(Exception error){
                LoggerFactory.getLogger(VideoQueue.class).error("Video queue unavailable",error);
            } finally {busy.set(false);}
        });
    }

    private void clean(UUID id) throws IOException {
        for(String suffix:List.of("thumb","display","stream"))Files.deleteIfExists(storage.path(id,suffix));
    }

    private void process(Job job){
        UUID id=job.id();
        try {
            clean(id);
            if(Files.getFileStore(SiteArchive.FILES).getUsableSpace()<RESERVE+job.bytes())
                throw new IOException("Insufficient space");
            storage.process(id,job.extension());
            tx.executeWithoutResult(status->{
                db.sql("""
                    insert into media(id,kind,filename,extension,title,bytes)
                    values(?,'video',?,?,?,?)
                    """).params(id,job.filename(),job.extension(),
                    job.filename().substring(0,job.filename().lastIndexOf('.')),job.bytes()).update();
                if(db.sql("delete from video_jobs where id=? and state='processing'").param(id).update()!=1)
                    throw new IllegalStateException("Video job no longer active");
            });
        } catch(Exception error){
            LoggerFactory.getLogger(VideoQueue.class).warn("Video processing failed for {}",id,error);
            if(db.sql("select exists(select from video_jobs where id=?)").param(id).query(Boolean.class).single()){
                try {clean(id);}catch(IOException ignored){}
                db.sql("update video_jobs set state='failed',error=? where id=?")
                    .params("Не удалось обработать видео. Проверьте формат и свободное место.",id).update();
            }
        }
    }
}
