package site;

import com.fasterxml.jackson.databind.node.*;
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.List;
import static site.Library.*;
import static site.MediaLibrary.Asset;

/** One graph per public page. Only pass records already filtered for public display. */
public final class StructuredData {
    private final String base;
    private final ObjectNode root=JsonNodeFactory.instance.objectNode().put("@context","https://schema.org");
    private final ArrayNode graph=root.putArray("@graph");
    private final ArrayNode trail=JsonNodeFactory.instance.arrayNode();

    StructuredData(String base,Settings profile,List<SocialLink> links){
        this.base=base;
        var person=entity("Person","/#author",profile.author()).put("url",base+"/");
        if(!profile.bio().isBlank())person.put("description",profile.bio());
        var profiles=links.stream().filter(SocialLink::visible).map(SocialLink::url)
            .filter(url->url.matches("(?i)https://(?:www\\.)?(?:(?:t\\.me|vk\\.com|vk\\.ru|instagram\\.com|x\\.com)/[\\w.-]+|youtube\\.com/(?:@|channel/)[\\w.-]+)/?"))
            .distinct().toList();
        if(!profiles.isEmpty())profiles.forEach(person.putArray("sameAs")::add);
    }

    private ObjectNode entity(String type,String id,String name){
        return graph.addObject().put("@type",type).put("@id",base+id).put("name",name);
    }

    private static String timestamp(LocalDateTime date){
        return date.atZone(ZoneId.of("Europe/Moscow")).format(DateTimeFormatter.ISO_OFFSET_DATE_TIME);
    }

    void crumb(String path,String title){
        if(trail.isEmpty()){
            graph.addObject().put("@type","BreadcrumbList").set("itemListElement",trail);
            trail.addObject().put("@type","ListItem").put("position",1).put("name","Главная").put("item",base+"/");
        }
        int position=trail.size()+1;
        trail.addObject().put("@type","ListItem").put("position",position).put("name",title).put("item",base+path);
    }

    void series(Cycles.Series series){
        String path="/cycles/"+series.id();
        entity("BookSeries",path+"#series",series.title()).put("url",base+path)
            .putObject("author").put("@id",base+"/#author");
        crumb(path,series.title());
    }

    private ObjectNode book(Book book,Cycles.Series series,boolean home){
        String path="/books/"+book.id();
        var node=entity("Book",path+"#book",book.title()).put("url",base+path).put("inLanguage","ru");
        node.putObject("author").put("@id",base+"/#author");
        if(series!=null){
            node.putObject("isPartOf").put("@type","BookSeries").put("@id",base+"/cycles/"+series.id()+"#series")
                .put("name",series.title());
            if(!home)crumb("/cycles/"+series.id(),series.title());
        }
        if(!home)crumb(path,book.title());
        return node;
    }

    void catalog(Book book,Cycles.Series series,boolean home,List<Item> items,Asset image,Asset trailer){
        var node=book(book,series,home);
        if(!book.description().isBlank())node.put("description",book.description());
        if(image!=null)node.put("image",base+"/media/"+image.id()+"/display");
        var parts=node.putArray("hasPart");
        for(var item:items){
            String url=base+"/read/"+item.id();
            parts.addObject().put("@type","Chapter").put("@id",url+"#chapter").put("url",url)
                .put("name",item.title()).put("position",item.position());
        }
        if(trailer!=null)node.putObject("trailer").put("@id",video(trailer));
    }

    void chapter(Book book,Cycles.Series series,Chapter chapter){
        var parent=book(book,series,false);
        String path="/read/"+chapter.id();
        var node=entity("Chapter",path+"#chapter",chapter.title()).put("url",base+path)
            .put("position",chapter.position()).put("inLanguage","ru").put("isAccessibleForFree",true);
        node.putObject("author").put("@id",base+"/#author");
        node.putObject("isPartOf").put("@id",parent.get("@id").asText());
        if(!chapter.teaser().isBlank())node.put("description",chapter.teaser());
        if(chapter.publishedAt()!=null)node.put("datePublished",timestamp(chapter.publishedAt()));
        crumb(path,chapter.title());
    }

    String video(Asset asset){
        String media="/media/"+asset.id();
        String id=media+"#video";
        var node=entity("VideoObject",id,asset.title())
            .put("thumbnailUrl",base+media+"/display").put("contentUrl",base+media+"/stream.mp4")
            .put("encodingFormat","video/mp4")
            .put("uploadDate",timestamp(asset.listedAt()!=null?asset.listedAt():asset.created()));
        if(!asset.description().isBlank())node.put("description",asset.description());
        if(asset.listedAt()!=null)node.put("url",base+"/videos/"+asset.id());
        return base+id;
    }

    public String json(){
        // Script data is raw HTML, so never allow a literal closing script tag.
        return root.toString().replace("<","\\u003c").replace(">","\\u003e").replace("&","\\u0026");
    }
}
