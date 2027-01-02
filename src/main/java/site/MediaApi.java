package site;

import java.io.IOException;
import jakarta.servlet.http.HttpServletRequest;
import java.util.*;
import org.springframework.core.io.FileSystemResource;
import org.springframework.http.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;
import static site.MediaLibrary.Asset;

@RestController
public class MediaApi {
    private final MediaStorage storage;
    private final MediaLibrary library;
    private final JdbcClient db;
    private final TransactionTemplate tx;

    private final VideoArchive videoArchive;
    private final VideoQueue videos;
    MediaApi(MediaStorage storage,MediaLibrary library,JdbcClient db,TransactionTemplate tx,VideoArchive videoArchive,VideoQueue videos){
        this.videos=videos;
        this.videoArchive=videoArchive;
        this.storage=storage;
        this.library=library;
        this.db=db;
        this.tx=tx;
    }

    @GetMapping("/admin/api/media")
    List<Asset> list(){
        return db.sql("select * from media order by created desc").query(Asset.class).list();
    }

    @GetMapping("/admin/api/media/{id}/usage")
    List<String> usage(@PathVariable UUID id){
        return db.sql("select label from media_usage where media_id=? order by label")
            .param(id).query(String.class).list();
    }

    @PostMapping("/admin/api/media")
    synchronized ResponseEntity<?> add(@RequestParam MultipartFile file) throws IOException {
        String name=Objects.toString(file.getOriginalFilename(),"").replaceAll("[\\p{Cntrl}/\\\\]","_");
        int dot=name.lastIndexOf('.');
        if(dot<=0 || name.length()>250)throw new ResponseStatusException(BAD_REQUEST,"Проверьте имя файла.");
        String ext=name.substring(dot+1).toLowerCase(Locale.ROOT);
        if(file.isEmpty())throw new ResponseStatusException(BAD_REQUEST,"Пустой файл.");
        boolean video=MediaStorage.VIDEO.contains(ext);
        String incoming=null;
        if(video)try(var input=file.getInputStream()){incoming=MediaStorage.digest(input);}
        if(video)videos.checkDuplicate(incoming);
        var matches=db.sql("select * from media where bytes=? order by created")
            .param(file.getSize()).query(Asset.class).list();
        if(!matches.isEmpty()){
            if(!video)try(var input=file.getInputStream()){incoming=MediaStorage.digest(input);}
            for(var existing:matches){
                boolean same=existing.archived()
                    ?java.nio.file.Files.readAllLines(storage.path(existing.id(),"archived")).contains(incoming)
                    :java.nio.file.Files.isRegularFile(storage.path(existing.id(),"original"))&&
                    incoming.equals(storage.fingerprint(existing.id()));
                if(same)
                    throw new ResponseStatusException(CONFLICT,"Файл уже есть в медиатеке. Выберите «"+existing.title()+"» ("+existing.filename()+").");
            }
        }
        UUID id=UUID.randomUUID();
        try{
            if(video)return ResponseEntity.accepted().body(videos.enqueue(id,name,ext,file,incoming));
            String kind=storage.store(id,file,ext);
            return ResponseEntity.ok(db.sql("""
                insert into media(id,kind,extension,filename,bytes,title)
                values(?,?,?,?,?,?) returning *
                """).params(id,kind,ext,name,file.getSize(),name.substring(0,dot)).query(Asset.class).single());
        }catch(Exception e){
            storage.remove(id);
            throw e;
        }
    }

    public record Metadata(String title,String description,String caption,String credit,boolean ai,boolean visible,boolean listed){}

    @PostMapping("/admin/api/media/{id}")
    Asset update(@PathVariable UUID id,@RequestBody Metadata m){
        var old=library.find(id,true);
        if(old==null)throw new ResponseStatusException(NOT_FOUND);
        if(m.title()==null||m.title().isBlank()||m.title().length()>250||m.description()==null||
            m.description().length()>1000||m.credit()==null||m.credit().length()>1000||
            m.caption()==null||m.caption().length()>1000)
            throw new ResponseStatusException(BAD_REQUEST,"Проверьте название и подписи.");
        if(m.visible()&&!old.kind().equals("document")&&
            (m.description().isBlank()||(!m.ai()&&m.credit().isBlank())))
            throw new ResponseStatusException(BAD_REQUEST,"Для публикации укажите описание и источник или отметьте создание с помощью ИИ.");
        return db.sql("""
            update media set title=?,description=?,caption=?,credit=?,ai=?,visible=?,
                listed_at=case when ? then coalesce(listed_at,editorial_now()) end
            where id=? returning *
            """).params(m.title().strip(),m.description().strip(),m.caption().strip(),m.credit().strip(),
            m.ai(),m.visible(),m.listed()&&m.visible()&&old.kind().equals("video"),id).query(Asset.class).single();
    }

    record Offload(String archive,String confirmation){}
    @PostMapping("/admin/api/media/{id}/archive")
    synchronized boolean archive(@PathVariable UUID id,@RequestBody Offload request){
        var asset=library.find(id,true);
        if(asset==null||!asset.kind().equals("video")||asset.archived()||!"ОРИГИНАЛ".equals(request.confirmation()))
            throw new ResponseStatusException(BAD_REQUEST,"Выберите видео и подтвердите удаление оригинала.");
        try {
            videoArchive.offload(id,request.archive());
            return true;
        }catch(Exception e){
            throw new ResponseStatusException(CONFLICT,"Не удалось подтвердить копию видео. Создайте свежую ручную копию на Яндекс Диске и повторите.");
        }
    }

    @DeleteMapping("/admin/api/media/{id}")
    synchronized boolean delete(@PathVariable UUID id) throws IOException {
        tx.executeWithoutResult(status->{
            db.sql("select id from media where id=? for update").param(id).query(UUID.class).optional()
                .orElseThrow(()->new ResponseStatusException(NOT_FOUND));
            boolean archived=db.sql("select exists(select 1 from chapter_versions where rich and strpos(body,?)>0)")
                .param("/media/"+id+"/display").query(Boolean.class).single();
            if(!usage(id).isEmpty()||archived)
                throw new ResponseStatusException(CONFLICT,"Файл используется на сайте или в истории глав. Можно скрыть его от читателей.");
            db.sql("delete from media where id=?").param(id).update();
        });
        storage.remove(id);
        return true;
    }

    @GetMapping({"/media/{id}/stream","/media/{id}/stream.mp4"})
    ResponseEntity<FileSystemResource> video(@PathVariable UUID id,HttpServletRequest request) throws IOException {
        var asset=library.find(id,request.isUserInRole("ADMIN"));
        if(asset==null||!asset.kind().equals("video"))throw new ResponseStatusException(NOT_FOUND);
        var file=new FileSystemResource(storage.path(id,"stream"));
        if(!file.isReadable())throw new ResponseStatusException(NOT_FOUND);
        long length=file.contentLength();
        String range=request.getHeader(HttpHeaders.RANGE);
        // Spring otherwise includes the entire Resource in a 416 response.
        if(range!=null){
            try{
                var ranges=HttpRange.parseRanges(range);
                if(ranges.isEmpty())throw new IllegalArgumentException();
                HttpRange.toResourceRegions(ranges,file);
                for(var part:ranges)if(part.getRangeEnd(length)<part.getRangeStart(length))
                    throw new IllegalArgumentException();
            }catch(IllegalArgumentException ex){
                return ResponseEntity.status(416).cacheControl(CacheControl.noStore())
                    .header(HttpHeaders.ACCEPT_RANGES,"bytes").header(HttpHeaders.CONTENT_RANGE,"bytes */"+length)
                    .contentLength(0).build();
            }
        }
        // Let Spring stream valid ranges. Do not validate a fragment against a whole-file ETag.
        return ResponseEntity.ok().cacheControl(CacheControl.noStore().noTransform())
            .header(HttpHeaders.ACCEPT_RANGES,"bytes")
            .header(HttpHeaders.CONTENT_DISPOSITION,"inline; filename=\"video.mp4\"")
            .contentType(MediaType.parseMediaType("video/mp4")).body(file);
    }

    @GetMapping("/media/{id}/{variant:thumb|display|original}")
    ResponseEntity<FileSystemResource> serve(@PathVariable UUID id,@PathVariable String variant,HttpServletRequest request){
        boolean admin=request.isUserInRole("ADMIN");
        Asset asset=library.find(id,admin);
        if(asset==null)throw new ResponseStatusException(NOT_FOUND);
        var builder=ResponseEntity.ok().cacheControl(CacheControl.noStore());
        if(variant.equals("original")){
            if(!admin&&!asset.kind().equals("document"))throw new ResponseStatusException(NOT_FOUND);
            builder.contentType(MediaType.APPLICATION_OCTET_STREAM).header("Content-Disposition",
                ContentDisposition.attachment().filename(asset.filename(),java.nio.charset.StandardCharsets.UTF_8).build().toString());
        }else if(!asset.kind().equals("document")){
            builder.contentType(MediaType.parseMediaType("image/webp"));
        }else throw new ResponseStatusException(NOT_FOUND);
        var file=new FileSystemResource(storage.path(id,variant));
        if(!file.isReadable())throw new ResponseStatusException(NOT_FOUND);
        if(!admin&&!variant.equals("original")){
            builder.cacheControl(CacheControl.noCache().cachePrivate().mustRevalidate())
                .eTag("\""+id+"-"+variant+"\"");
        }
        return builder.body(file);
    }

    @ExceptionHandler(ResponseStatusException.class)
    ResponseEntity<?> invalid(ResponseStatusException e){
        return ResponseEntity.status(e.getStatusCode()).body(Map.of("message",Objects.toString(e.getReason(),"Файл недоступен.")));
    }
}
