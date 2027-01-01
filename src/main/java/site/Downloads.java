package site;

import java.io.*;
import java.util.*;
import java.nio.file.*;
import java.util.zip.ZipFile;
import org.springframework.core.io.FileSystemResource;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;

@RestController
public class Downloads {
    private final Library library;
    private final Path root = Path.of("/files");
    private final org.springframework.jdbc.core.simple.JdbcClient db;
    Downloads(Library library, org.springframework.jdbc.core.simple.JdbcClient db) {
        this.library = library;
        this.db = db;
    }

    private UUID key(long id,String format) {
        return db.sql("select object_key from downloads where book_id=? and format=?")
            .params(id,format).query(UUID.class).optional().orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
    }

    @GetMapping("/books/{id}/download/{format:pdf|epub}")
    ResponseEntity<FileSystemResource> download(@PathVariable long id,@PathVariable String format) {
        if (!db.sql("select exists(select from chapters where book_id=? and published)")
                .param(id).query(Boolean.class).single())throw new ResponseStatusException(NOT_FOUND);
        var key=key(id,format);
        var path = root.resolve(key.toString());
        if(!Files.isRegularFile(path))throw new ResponseStatusException(NOT_FOUND);
        return ResponseEntity.ok().cacheControl(CacheControl.noCache().cachePrivate().mustRevalidate())
            .eTag("\""+key+"\"").contentType(MediaType.APPLICATION_OCTET_STREAM)
            .header("Content-Disposition","attachment; filename=book-"+id+"."+format)
            .body(new FileSystemResource(path));
    }

    @PostMapping("/admin/api/books/{id}/files/{format:pdf|epub}")
    synchronized boolean upload(@PathVariable long id,@PathVariable String format,
                                @RequestParam MultipartFile file) throws IOException {
        if(file.getSize()>100L*1024*1024)throw new ResponseStatusException(PAYLOAD_TOO_LARGE);
        library.book(id);
        var old = library.formats(id).contains(format) ? key(id,format) : null;
        var uuid = UUID.randomUUID();
        var path = root.resolve(uuid.toString());
        try {
            file.transferTo(path);
            if (!valid(path,format)) throw new ResponseStatusException(BAD_REQUEST);
            db.sql("""
                insert into downloads(book_id,format,object_key) values(?,?,?)
                on conflict(book_id,format) do update set object_key=excluded.object_key
                """).params(id,format,uuid).update();
        } catch (Exception ex) {
            Files.deleteIfExists(path);
            throw ex;
        }
        if (old!=null) Files.deleteIfExists(root.resolve(old.toString()));
        return true;
    }

    private boolean valid(Path path,String format) throws IOException {
        if (format.equals("pdf")) {
            try (var stream = Files.newInputStream(path)) {
                return Arrays.equals(stream.readNBytes(5),"%PDF-".getBytes());
            }
        }
        try (var zip = new ZipFile(path.toFile())) {
            var mime = zip.getEntry("mimetype");
            return mime!=null && zip.getEntry("META-INF/container.xml")!=null &&
                Arrays.equals(zip.getInputStream(mime).readNBytes(21),"application/epub+zip".getBytes());
        } catch (java.util.zip.ZipException e) { return false; }
    }

    @DeleteMapping("/admin/api/books/{id}/files/{format:pdf|epub}")
    synchronized boolean remove(@PathVariable long id,@PathVariable String format) throws IOException {
        var uuid = key(id,format);
        db.sql("delete from downloads where object_key=?").param(uuid).update();
        Files.deleteIfExists(root.resolve(uuid.toString()));
        return true;
    }
}
