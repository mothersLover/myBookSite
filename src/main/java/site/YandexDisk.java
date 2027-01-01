package site;

import com.fasterxml.jackson.databind.*;
import java.io.*;
import java.net.*;
import java.net.http.*;
import java.nio.file.*;
import java.nio.file.attribute.PosixFilePermissions;
import java.time.Duration;
import java.util.Locale;
import org.springframework.stereotype.Component;
import static java.nio.charset.StandardCharsets.UTF_8;
import static site.SiteArchive.ROOT;

@Component
class YandexDisk {
    private static final String API="https://cloud-api.yandex.net/v1/disk/resources";
    private static final Path KEY=ROOT.resolve(".yandex-token");
    private final HttpClient http=HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();
    private final ObjectMapper json;
    YandexDisk(ObjectMapper json){this.json=json;}

    boolean connected(){return Files.isRegularFile(KEY,LinkOption.NOFOLLOW_LINKS);}
    boolean copied(String name){return Files.isRegularFile(marker(name));}
    static Path marker(String name){return ROOT.resolve("."+name+".uploaded");}

    private JsonNode get(String token,String path) throws Exception {
        var request=HttpRequest.newBuilder(URI.create(API+path)).timeout(Duration.ofSeconds(20))
            .header("Authorization","OAuth "+token).GET().build();
        var result=http.send(request,HttpResponse.BodyHandlers.ofString());
        if(result.statusCode()!=200)throw new IOException("Disk API "+result.statusCode());
        return json.readTree(result.body());
    }

    void configure(String token) throws Exception {
        if(token.isEmpty()){Files.deleteIfExists(KEY);return;}
        if(!token.matches("[A-Za-z0-9._~-]{12,2048}")||
            !"dir".equals(get(token,"?path=app%3A%2F&fields=type").path("type").asText()))
            throw new IOException("Invalid application folder");
        var tmp=Files.createTempFile(ROOT,".key-",null,PosixFilePermissions.asFileAttribute(
            PosixFilePermissions.fromString("rw-------")));
        try {
            Files.writeString(tmp,token);
            Files.move(tmp,KEY,StandardCopyOption.ATOMIC_MOVE,StandardCopyOption.REPLACE_EXISTING);
        } finally {Files.deleteIfExists(tmp);}
    }

    static boolean trusted(URI uri){
        String host=uri.getHost();
        if(host==null||uri.getRawUserInfo()!=null||!"https".equals(uri.getScheme())||
            (uri.getPort()!=-1&&uri.getPort()!=443))return false;
        host=host.toLowerCase(Locale.ROOT);
        return host.endsWith(".yandex.net")||host.endsWith(".yandex.ru")||host.endsWith(".yandex.com");
    }

    boolean verified(Path file) throws Exception {
        String name=file.getFileName().toString();
        String query="?path="+URLEncoder.encode("app:/kuzbook-"+name,UTF_8);
        var info=get(Files.readString(KEY),query+"&fields=size,sha256");
        String hash=info.path("sha256").asText("").toLowerCase(Locale.ROOT);
        return info.path("size").asLong(-1)==Files.size(file)&&hash.matches("[a-f0-9]{64}")&&name.endsWith("-"+hash+".zip");
    }

    void upload(Path file) throws Exception {
        String token=Files.readString(KEY),name=file.getFileName().toString();
        String query="?path="+URLEncoder.encode("app:/kuzbook-"+name,UTF_8);
        var uri=URI.create(get(token,"/upload"+query+"&overwrite=true").path("href").asText());
        if(!trusted(uri))throw new IOException("Unexpected upload host");
        var request=HttpRequest.newBuilder(uri).timeout(Duration.ofMinutes(30))
            .header("Content-Type","application/zip").PUT(HttpRequest.BodyPublishers.ofFile(file)).build();
        int status=http.send(request,HttpResponse.BodyHandlers.discarding()).statusCode();
        if(status!=201&&status!=202)throw new IOException("Upload failed");
        for(int i=0;i<6;i++){
            if(i>0)Thread.sleep(2500);
            boolean ok;
            try {ok=verified(file);}
            catch(IOException e){continue;}
            if(ok){
                Files.writeString(marker(name),name.substring(name.length()-68,name.length()-4));
                return;
            }
        }
        throw new IOException("Unverified upload");
    }
}
