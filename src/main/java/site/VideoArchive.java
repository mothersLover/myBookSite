package site;

import java.io.*;
import java.nio.file.*;
import java.util.UUID;
import java.util.zip.ZipFile;
import org.springframework.stereotype.Component;
import static site.SiteArchive.*;

@Component
class VideoArchive {
    private final MediaStorage storage;
    private final YandexDisk cloud;

    VideoArchive(MediaStorage storage,YandexDisk cloud){
        this.storage=storage;
        this.cloud=cloud;
    }

    private static String hash(Path file) throws IOException {
        try(var in=Files.newInputStream(file,LinkOption.NOFOLLOW_LINKS)){
            return MediaStorage.digest(in);
        }
    }

    void offload(UUID id,String name) throws Exception {
        if(name==null||!NAME.matcher(name).matches()||!name.startsWith("manual-")||
            !cloud.connected()||!cloud.copied(name))throw new IOException("Manual upload required");
        Path archive=ROOT.resolve(name);
        if(!name.endsWith("-"+hash(archive)+".zip"))throw new IOException("Corrupt archive");
        String originalHash=storage.fingerprint(id);
        try(var zip=new ZipFile(archive.toFile())){
            for(String variant:new String[]{"original","stream","thumb","display"}){
                Path file=storage.path(id,variant);
                var entry=zip.getEntry("files/"+file.getFileName());
                if(entry==null||entry.getSize()<=0||entry.getSize()!=Files.size(file))
                    throw new IOException("Missing video component");
                try(var in=zip.getInputStream(entry)){
                    String expected=variant.equals("original")?originalHash:hash(file);
                    if(!MediaStorage.digest(in).equals(expected))throw new IOException("Mismatched file");
                }
            }
        }
        if(!cloud.verified(archive))throw new IOException("Remote copy not verified");
        // Persist the recovery reference before unlinking the local original.
        Path marker=storage.path(id,"archived");
        Files.writeString(marker,name+"\n"+originalHash+"\n",StandardOpenOption.CREATE_NEW);
        try {Files.delete(storage.path(id,"original"));}
        catch(IOException error){Files.deleteIfExists(marker);throw error;}
    }
}
