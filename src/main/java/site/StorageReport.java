package site;

import java.io.IOException;
import java.nio.file.*;
import java.util.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.*;
import static site.MediaLibrary.Asset;
import static site.SiteArchive.FILES;

@RestController
class StorageReport {
    record Entry(UUID id,String title,String filename,String kind,long bytes,boolean unused,boolean duplicate,boolean archived){}
    record Video(UUID id,String title,long bytes,String archive){}
    record Report(Map<String,Long> sizes,List<Entry> candidates,long unusedBytes,int missing,int count,List<Video> videos){}
    private final JdbcClient db;
    private final MediaStorage storage;
    StorageReport(JdbcClient db,MediaStorage storage){this.db=db;this.storage=storage;}

    @GetMapping("/admin/api/storage")
    synchronized Report inspect() throws IOException {
        var assets=db.sql("select * from media order by bytes desc,created").query(Asset.class).list();
        var used=new HashSet<>(db.sql("select distinct media_id from media_usage").query(UUID.class).list());
        used.addAll(db.sql("""
            select distinct m.id from media m join chapter_versions v
            on v.rich and strpos(v.body,'/media/'||m.id::text||'/display')>0
            """).query(UUID.class).list());
        var sizes=new LinkedHashMap<String,Long>();
        var objects=new HashMap<String,Long>();
        try(var stream=Files.list(FILES)){
            for(Path path:stream.toList()){
                if(Files.isRegularFile(path,LinkOption.NOFOLLOW_LINKS))objects.put(path.getFileName().toString(),Files.size(path));
            }
        }
        int missing=0;
        for(var id:db.sql("select id from video_jobs").query(UUID.class).list()){
            for(String suffix:List.of("original","thumb","display","stream")){
                Long bytes=objects.remove(id+"-"+suffix);
                if(bytes!=null)sizes.merge("queue",bytes,Long::sum);
                else if(suffix.equals("original"))missing++;
            }
        }
        for(var name:db.sql("select object_key::text from downloads").query(String.class).list()){
            var bytes=objects.remove(name);
            if(bytes==null)missing++;
            else sizes.merge("books",bytes,Long::sum);
        }
        var totals=new HashMap<UUID,Long>();
        var originals=new HashMap<Long,List<UUID>>();
        var videos=new ArrayList<Video>();
        for(var asset:assets){
            if(asset.kind().equals("video")){
                String name=null;
                if(asset.archived()){
                    name=Files.readAllLines(storage.path(asset.id(),"archived")).getFirst();
                    objects.remove(asset.id()+"-archived");
                }
                videos.add(new Video(asset.id(),asset.title(),asset.bytes(),name));
            }
            var variants=switch(asset.kind()){
                case "video" -> List.of("original","thumb","display","stream","card");
                case "image" -> List.of("original","thumb","display","card");
                default -> List.of("original");
            };
            for(String variant:variants){
                Long bytes=objects.remove(asset.id()+"-"+variant);
                if(bytes==null){
                    if(!variant.equals("card")&&!(variant.equals("original")&&asset.archived()))missing++;
                    continue;
                }
                if(variant.equals("original"))originals.computeIfAbsent(bytes,k->new ArrayList<>()).add(asset.id());
                String group=switch(variant){
                    case "original" -> asset.kind();
                    case "stream","card" -> variant;
                    default -> "preview";
                };
                sizes.merge(group,bytes,Long::sum);
                totals.merge(asset.id(),bytes,Long::sum);
            }
        }
        if(!objects.isEmpty())sizes.put("other",objects.values().stream().mapToLong(Long::longValue).sum());
        var hashes=new HashMap<String,UUID>();
        var duplicate=new HashSet<UUID>();
        for(var group:originals.values()){
            if(group.size()<2)continue;
            for(var id:group){
                var previous=hashes.putIfAbsent(storage.fingerprint(id),id);
                if(previous!=null){duplicate.add(previous);duplicate.add(id);}
            }
        }
        var candidates=new ArrayList<Entry>();
        long freeable=0;
        for(var asset:assets){
            boolean unused=!used.contains(asset.id());
            long bytes=totals.getOrDefault(asset.id(),0L);
            if(unused)freeable+=bytes;
            if(unused||duplicate.contains(asset.id()))candidates.add(new Entry(asset.id(),asset.title(),
                asset.filename(),asset.kind(),bytes,unused,duplicate.contains(asset.id()),asset.archived()));
        }
        candidates.sort(Comparator.comparingLong(Entry::bytes).reversed());
        return new Report(sizes,candidates,freeable,missing,assets.size(),videos);
    }
}
