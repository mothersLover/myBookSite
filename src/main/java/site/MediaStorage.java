package site;

import java.io.*;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.TimeUnit;
import java.util.zip.ZipFile;
import org.springframework.stereotype.Component;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;

@Component
class MediaStorage {
    private final Path root=Path.of("/files");
    private static final Map<String,String> DEMUXERS=Map.of(
        "jpg","jpeg_pipe","jpeg","jpeg_pipe","webp","webp_pipe","png","png_pipe","mp4","mov","mov","mov","webm","matroska");

    Path path(UUID id,String variant) { return root.resolve(id+"-"+variant); }

    static String digest(InputStream source) throws IOException {
        try {
            var hash=java.security.MessageDigest.getInstance("SHA-256");
            new java.security.DigestInputStream(source,hash).transferTo(OutputStream.nullOutputStream());
            return HexFormat.of().formatHex(hash.digest());
        } catch(java.security.NoSuchAlgorithmException e){throw new IllegalStateException(e);}
    }

    String fingerprint(UUID id) throws IOException {
        try(var in=Files.newInputStream(path(id,"original"),LinkOption.NOFOLLOW_LINKS)){
            return digest(in);
        }
    }

    void remove(UUID id) throws IOException {
        for (String v:List.of("original","thumb","display","stream","card","archived"))
            Files.deleteIfExists(path(id,v));
    }

    static final Set<String> VIDEO=Set.of("mp4","mov","webm");

    synchronized Path card(UUID id,String extension) throws IOException {
        var file=path(id,"card");
        if(!Files.exists(file)){
            try{
                convert(id,extension,"card","-frames:v","1","-vf",
                    "scale=600:630:force_original_aspect_ratio=increase,crop=600:630",
                    "-c:v","mjpeg","-q:v","3","-f","image2","-update","1");
            }catch(RuntimeException|IOException e){
                Files.deleteIfExists(file);
                throw e;
            }
        }
        return file;
    }

    private void convert(UUID id,String ext,String variant,String... args) throws IOException {
        boolean archived=variant.equals("card")&&VIDEO.contains(ext)&&Files.notExists(path(id,"original"));
        var cmd=new ArrayList<>(List.of("ffmpeg","-v","error","-nostdin","-filter_threads","1","-threads","2",
            "-protocol_whitelist","file","-f",archived?"mov":DEMUXERS.get(ext),"-i",path(id,archived?"stream":"original").toString(),
            "-map_metadata","-1","-threads","2"));
        cmd.addAll(List.of(args));
        Path out=path(id,variant);
        cmd.add(out.toString());
        var process=new ProcessBuilder(cmd).redirectError(ProcessBuilder.Redirect.DISCARD)
            .redirectOutput(ProcessBuilder.Redirect.DISCARD).start();
        try {
            if (!process.waitFor(variant.equals("stream")?900:180,TimeUnit.SECONDS) || process.exitValue()!=0 ||
                !Files.exists(out) || Files.size(out)==0)
                throw new ResponseStatusException(BAD_REQUEST,"Не удалось обработать файл. Проверьте формат и размер.");
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            throw new IOException(ex);
        } finally {
            if(process.isAlive())process.destroyForcibly();
        }
    }

    synchronized String store(UUID id,MultipartFile file,String ext) throws IOException {
        if (file.isEmpty()) throw new ResponseStatusException(BAD_REQUEST,"Пустой файл.");
        if(!VIDEO.contains(ext)&&file.getSize()>100L*1024*1024)
            throw new ResponseStatusException(BAD_REQUEST,"До 100 МБ для картинок и документов.");
        Path source=path(id,"original");
        file.transferTo(source);
        return process(id,ext);
    }

    String process(UUID id,String ext) throws IOException {
        Path source=path(id,"original");
        if (!DEMUXERS.containsKey(ext)) {
            if (document(source,ext))return "document";
            throw new ResponseStatusException(BAD_REQUEST,"Нужен JPG, PNG, WebP, MP4, MOV, WebM, PDF, EPUB или DOCX.");
        }
        for(String variant:List.of("thumb","display")){
            int side=variant.equals("thumb")?480:1600;
            convert(id,ext,variant,"-frames:v","1","-vf",
                "scale=w='min("+side+",iw)':h='min("+side+",ih)':force_original_aspect_ratio=decrease",
                "-c:v","libwebp","-quality","84","-f","webp");
        }
        if(!VIDEO.contains(ext)) return "image";
        convert(id,ext,"stream","-map","0:v:0","-map","0:a:0?","-vf",
            "scale=w='min(1920,iw)':h='min(1920,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2",
            "-c:v","libx264","-preset","veryfast","-crf","23","-pix_fmt","yuv420p",
            "-c:a","aac","-movflags","+faststart","-f","mp4");
        return "video";
    }

    private boolean document(Path source,String ext) throws IOException {
        if(ext.equals("pdf")){
            try(var in=Files.newInputStream(source)){return Arrays.equals(in.readNBytes(5),"%PDF-".getBytes());}
        }
        if(!Set.of("epub","docx").contains(ext))return false;
        try(var zip=new ZipFile(source.toFile())){
            if (ext.equals("docx"))return zip.getEntry("word/document.xml")!=null && zip.getEntry("[Content_Types].xml")!=null;
            var mimetype=zip.getEntry("mimetype");
            return mimetype!=null && zip.getEntry("META-INF/container.xml")!=null &&
                Arrays.equals(zip.getInputStream(mimetype).readNBytes(21),"application/epub+zip".getBytes());
        }catch(java.util.zip.ZipException e){return false;}
    }
}
