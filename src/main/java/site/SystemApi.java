package site;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.*;
import java.nio.file.*;
import java.time.*;
import java.util.*;
import org.slf4j.LoggerFactory;
import org.springframework.core.io.FileSystemResource;
import org.springframework.http.*;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import static site.SiteArchive.*;

@RestController
@RequestMapping("/admin/api/system")
class SystemApi {
    record Schedule(boolean enabled,String time,int keep,LocalDateTime next) {}
    record Copy(String name,long size,long created,String type,boolean uploaded) {}
    record Credentials(String token) {}
    record Disk(long total,long free) {}
    record Action(String name,String confirmation) {}
    record Status(Schedule schedule,List<Copy> copies,Disk backups,Disk files,String job,String error,
                  LocalDateTime restored,boolean connected) {}

    private static final ZoneId MOSCOW=ZoneId.of("Europe/Moscow");
    private static final Path CONFIG=ROOT.resolve("schedule.json"), LAST=ROOT.resolve("restored");
    private final ObjectMapper json;
    private final SiteArchive archive;
    private final Maintenance maintenance;
    private final YandexDisk cloud;
    private Schedule schedule;
    private String job="",error="";
    private LocalDateTime restored;
    private Instant retry=Instant.MIN;

    SystemApi(ObjectMapper json,SiteArchive archive,Maintenance maintenance,YandexDisk cloud) throws IOException {
        this.cloud=cloud;
        this.json=json;
        this.archive=archive;
        this.maintenance=maintenance;
        schedule=Files.exists(CONFIG)?json.readValue(CONFIG.toFile(),Schedule.class):new Schedule(false,"03:00",7,null);
        if(Files.exists(LAST)) restored=LocalDateTime.parse(Files.readString(LAST));
        for(String file:List.of(".database",".partial",".restore")) Files.deleteIfExists(ROOT.resolve(file));
        Files.deleteIfExists(FILES.resolve(".incoming"));
    }

    private List<Copy> copies() throws IOException {
        var list=new ArrayList<Copy>();
        try(var paths=Files.list(ROOT)) {
            for(var p:paths.toList()) {
                var name=p.getFileName().toString();
                if(!NAME.matcher(name).matches()||!Files.isRegularFile(p,LinkOption.NOFOLLOW_LINKS)) continue;
                var parts=name.split("-");
                list.add(new Copy(name,Files.size(p),Long.parseLong(parts[1]),parts[0],cloud.copied(name)));
            }
        }
        list.sort(Comparator.comparingLong(Copy::created).reversed());
        return list;
    }

    private Disk disk(Path path) throws IOException {
        var store=Files.getFileStore(path);
        return new Disk(store.getTotalSpace(),store.getUsableSpace());
    }

    @GetMapping("/status")
    synchronized Status status() throws IOException {
        return new Status(schedule,copies(),disk(ROOT),disk(FILES),job,error,restored,cloud.connected());
    }

    @PostMapping("/disk")
    synchronized boolean diskToken(@RequestBody Credentials credentials) {
        idle();
        try {
            cloud.configure(Objects.requireNonNull(credentials.token()));
            error="";
            return true;
        } catch(Exception e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"Проверьте токен и доступ к папке приложения.");
        }
    }

    @PostMapping("/upload")
    synchronized boolean upload(@RequestBody Action action) {
        idle();
        if(!cloud.connected())throw new ResponseStatusException(HttpStatus.CONFLICT);
        var file=find(action.name());
        job="upload";
        error="";
        Thread.startVirtualThread(()->{
            try {send(file);}
            finally {synchronized(this){job="";}}
        });
        return true;
    }

    private void send(Path file){
        try {cloud.upload(file);}
        catch(Exception e){
            synchronized(this){error="Локальная копия сохранена. Загрузка на Яндекс Диск не подтверждена. Проверьте токен и свободное место, затем повторите отправку.";}
        }
    }

    private void idle() {
        if(!job.isEmpty()) throw new ResponseStatusException(HttpStatus.CONFLICT);
    }

    private void save(boolean enabled,String time,int keep) throws IOException {
        var now=LocalDateTime.now(MOSCOW);
        var next=now.toLocalDate().atTime(LocalTime.parse(time));
        if(!next.isAfter(now)) next=next.plusDays(1);
        var value=new Schedule(enabled,time,keep,enabled?next:null);
        Path tmp=ROOT.resolve(".schedule");
        json.writeValue(tmp.toFile(),value);
        Files.move(tmp,CONFIG,StandardCopyOption.ATOMIC_MOVE,StandardCopyOption.REPLACE_EXISTING);
        schedule=value;
        retry=Instant.MIN;
    }

    @PostMapping("/schedule")
    synchronized boolean configure(@RequestBody Schedule value) throws IOException {
        idle();
        if(value.keep()<1||value.keep()>90||value.time()==null||
                !value.time().matches("([01][0-9]|2[0-3]):[0-5][0-9]"))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        save(value.enabled(),value.time(),value.keep());
        return true;
    }

    @Scheduled(fixedDelay=20000)
    synchronized void daily() {
        if(schedule.enabled()&&job.isEmpty()&&!LocalDateTime.now(MOSCOW).isBefore(schedule.next())
                &&Instant.now().isAfter(retry)) start("daily",null);
    }

    @PostMapping("/backup")
    synchronized boolean backup() { return start("manual",null); }

    private Path find(String name) {
        if(name==null||!NAME.matcher(name).matches()||!Files.isRegularFile(ROOT.resolve(name),LinkOption.NOFOLLOW_LINKS))
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        return ROOT.resolve(name);
    }

    @GetMapping("/download/{name}")
    ResponseEntity<FileSystemResource> download(@PathVariable String name) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).contentType(MediaType.APPLICATION_OCTET_STREAM)
            .header("Content-Disposition","attachment; filename="+find(name).getFileName())
            .body(new FileSystemResource(ROOT.resolve(name)));
    }

    @PostMapping("/delete")
    synchronized boolean delete(@RequestBody Action action) throws IOException {
        idle();
        Files.delete(find(action.name()));
        Files.deleteIfExists(YandexDisk.marker(action.name()));
        return true;
    }

    @PostMapping("/restore")
    synchronized boolean restore(@RequestBody Action action) {
        if(!"ВОССТАНОВИТЬ".equals(action.confirmation())) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        find(action.name());
        return start("restore",action.name());
    }

    private boolean start(String type,String name) {
        idle();
        job=type;
        error="";
        Thread.startVirtualThread(()->execute(type,name));
        return true;
    }

    private synchronized void rotate() throws IOException {
        save(true,schedule.time(),schedule.keep());
        int count=0;
        for(var copy:copies()) if(copy.type().equals("daily")&&++count>schedule.keep())
            Files.delete(ROOT.resolve(copy.name()));
    }

    private void execute(String type,String name) {
        boolean restore=name!=null;
        var edits=maintenance.edits.writeLock();
        var traffic=maintenance.traffic.writeLock();
        edits.lock();
        if(restore) traffic.lock();
        try {
            if(restore) {
                archive.restore(name);
                synchronized(this) {
                    restored=LocalDateTime.now(MOSCOW);
                    Files.writeString(LAST,restored.toString());
                }
            } else {
                var file=archive.create(type);
                if(type.equals("daily")) rotate();
                if(type.equals("manual")&&cloud.connected()){
                    synchronized(this){job="upload";}
                    edits.unlock();
                    send(file);
                }
            }
        } catch(Exception e) {
            LoggerFactory.getLogger(SystemApi.class).error("Backup operation failed: "+type,e);
            synchronized(this) {
                error=(restore?"Ошибка восстановления. ":"Ошибка резервного копирования. ")+
                    (e.getMessage()!=null&&e.getMessage().matches("^(Повреждён|Не совпадает|Недостаточно).*")?
                        e.getMessage():"Проверьте свободное место и журнал приложения.");
                if(type.equals("daily")) retry=Instant.now().plusSeconds(3600);
            }
        } finally {
            if(restore){
                maintenance.invalidate();
                traffic.unlock();
            }
            if(edits.isHeldByCurrentThread())edits.unlock();
            synchronized(this) { job=""; }
        }
    }
}
