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

    MediaApi(MediaStorage storage,MediaLibrary library,JdbcClient db,TransactionTemplate tx){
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
    Asset add(@RequestParam MultipartFile file) throws IOException {
        String name=Objects.toString(file.getOriginalFilename(),"").replaceAll("[\\p{Cntrl}/\\\\]","_");
        int dot=name.lastIndexOf('.');
        if(dot<=0 || name.length()>250)throw new ResponseStatusException(BAD_REQUEST,"Проверьте имя файла.");
        String ext=name.substring(dot+1).toLowerCase(Locale.ROOT);
        UUID id=UUID.randomUUID();
        try{
            String kind=storage.store(id,file,ext);
            return db.sql("""
                insert into media(id,kind,extension,filename,bytes,title)
                values(?,?,?,?,?,?) returning *
                """).params(id,kind,ext,name,file.getSize(),name.substring(0,dot)).query(Asset.class).single();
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

    @DeleteMapping("/admin/api/media/{id}")
    boolean delete(@PathVariable UUID id) throws IOException {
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

    @GetMapping("/media/{id}/{variant:thumb|display|stream|original}")
    ResponseEntity<FileSystemResource> serve(@PathVariable UUID id,@PathVariable String variant,HttpServletRequest request){
        boolean admin=request.isUserInRole("ADMIN");
        Asset asset=library.find(id,admin);
        if(asset==null)throw new ResponseStatusException(NOT_FOUND);
        var builder=ResponseEntity.ok().cacheControl(CacheControl.noStore());
        if(variant.equals("original")){
            if(!admin&&!asset.kind().equals("document"))throw new ResponseStatusException(NOT_FOUND);
            builder.contentType(MediaType.APPLICATION_OCTET_STREAM).header("Content-Disposition",
                ContentDisposition.attachment().filename(asset.filename(),java.nio.charset.StandardCharsets.UTF_8).build().toString());
        }else if(variant.equals("stream")&&asset.kind().equals("video")){
            builder.contentType(MediaType.parseMediaType("video/mp4"));
        }else if(!variant.equals("stream")&&!asset.kind().equals("document")){
            builder.contentType(MediaType.parseMediaType("image/webp"));
        }else throw new ResponseStatusException(NOT_FOUND);
        return builder.body(new FileSystemResource(storage.path(id,variant)));
    }

    @ExceptionHandler(ResponseStatusException.class)
    ResponseEntity<?> invalid(ResponseStatusException e){
        return ResponseEntity.status(e.getStatusCode()).body(Map.of("message",Objects.toString(e.getReason(),"Файл недоступен.")));
    }
}
