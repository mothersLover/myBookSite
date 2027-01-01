package site;

import java.util.*;
import java.time.LocalDateTime;
import org.jsoup.Jsoup;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;

@Service
public class MediaLibrary {
    public record Asset(UUID id,String kind,String extension,String filename,long bytes,String title,
            String description,String caption,String credit,boolean ai,boolean visible,LocalDateTime created,LocalDateTime listedAt) {
        @com.fasterxml.jackson.annotation.JsonProperty
        public boolean archived(){
            return kind.equals("video")&&java.nio.file.Files.isRegularFile(SiteArchive.FILES.resolve(id+"-archived"))
                &&java.nio.file.Files.notExists(SiteArchive.FILES.resolve(id+"-original"));
        }
        public String attribution(){
            var lines=new ArrayList<String>();
            if(!caption.isBlank())lines.add(caption);
            if(ai)lines.add("Создано с помощью нейросети");
            if(!credit.isBlank())lines.add(credit);
            return String.join(" · ",lines);
        }
    }
    private final JdbcClient db;
    MediaLibrary(JdbcClient db){this.db=db;}

    Asset find(UUID id,boolean admin){
        if(id==null)return null;
        return db.sql("""
            select * from media where id=? and (? or (visible and
                exists(select 1 from media_usage where media_id=media.id and live)))
            """).params(id,admin).query(Asset.class).optional().orElse(null);
    }

    List<Asset> attachments(long post){
        return db.sql("""
            select m.* from post_assets a join media m on m.id=a.media_id
            join posts p on p.id=a.post_id where p.published and a.post_id=? and m.visible
            order by a.position
            """).param(post).query(Asset.class).list();
    }

    List<Asset> videos(){
        return db.sql("select * from media where listed_at is not null order by listed_at desc,id")
            .query(Asset.class).list();
    }

    void check(UUID id,String kind){
        if(id==null)return;
        var asset=db.sql("select * from media where id=? for share").param(id).query(Asset.class).optional();
        if(asset.isEmpty() || (kind!=null&&!asset.get().kind().equals(kind)))
            throw new ResponseStatusException(BAD_REQUEST,"Выберите подходящий файл из медиатеки.");
    }

    void bind(long chapter,String body,boolean rich){
        db.sql("delete from chapter_media where chapter_id=?").param(chapter).update();
        if(!rich||!body.contains("/media/"))return;
        var ids=new TreeSet<UUID>();
        for(var img:Jsoup.parseBodyFragment(body).select("img[src^=/media/]"))
            ids.add(UUID.fromString(img.attr("src").split("/")[2]));
        for(var id:ids){
            check(id,"image");
            db.sql("insert into chapter_media values (?,?)").params(chapter,id).update();
        }
    }

    String illustrate(Library.Chapter chapter,boolean preview){
        String body=chapter.body();
        if(!chapter.rich()||!body.contains("/media/"))return body;
        var assets=db.sql("""
            select m.* from media m join chapter_media c on m.id=c.media_id
            where chapter_id=? and (visible or ?)
            """).params(chapter.id(),preview).query(Asset.class).list();
        var doc=Jsoup.parseBodyFragment(body);
        doc.outputSettings().prettyPrint(false);
        for(var img:doc.select("img[src^=/media/]")){
            String src=img.attr("src");
            var item=assets.stream().filter(a->src.equals("/media/"+a.id()+"/display")).findFirst();
            if(item.isEmpty()){img.remove();continue;}
            var a=item.get();
            img.attr("alt",a.description()).attr("loading","lazy").attr("sizes","(max-width: 740px) 95vw, 700px")
                .attr("srcset","/media/"+a.id()+"/thumb 480w, "+src+" 1600w");
            if(!a.attribution().isBlank())img.after(new org.jsoup.nodes.Element("span")
                .addClass("attribution").text(a.attribution()));
        }
        return doc.body().html();
    }
}
