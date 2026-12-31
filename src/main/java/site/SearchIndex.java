package site;

import java.io.StringWriter;
import javax.xml.stream.XMLOutputFactory;
import javax.xml.stream.XMLStreamException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.NOT_FOUND;

@RestController
class SearchIndex {
    private static final String NS="http://www.sitemaps.org/schemas/sitemap/0.9";
    private static final int LIMIT=50000;
    // Use the same publication and cycle visibility rules as the public pages.
    private static final String PATHS="""
        select path from (
            values ('/'),('/news'),('/videos')
            union all select path from publications
            union all select '/books/' || b.id from books b where exists
                (select 1 from chapters c where c.book_id=b.id and c.published)
            union all select '/cycles/' || s.id from cycles s where s.visible and exists
                (select 1 from volume_status v where v.cycle_id=s.id
                    and (v.released>0 or v.announcement<>'hidden'))
        ) as pages(path)
        """;

    private final JdbcClient db;
    private final String base;

    SearchIndex(JdbcClient db,Publications publications){
        this.db=db;
        this.base=publications.base;
    }

    @GetMapping(value="/robots.txt",produces="text/plain;charset=UTF-8")
    String robots(){
        return """
            User-agent: *
            Disallow: /admin$
            Disallow: /admin/
            Disallow: /login
            Disallow: /logout

            Sitemap: %s/sitemap.xml
            """.formatted(base);
    }

    @GetMapping(value="/sitemap.xml",produces="application/xml;charset=UTF-8")
    String sitemap(@RequestParam(required=false) Integer page) throws XMLStreamException {
        if(page!=null && page<1)throw new ResponseStatusException(NOT_FOUND);
        long offset=page==null?0:(page-1L)*LIMIT;
        var paths=db.sql(PATHS+" order by path limit ? offset ?")
            .params(page==null?LIMIT+1:LIMIT,offset).query(String.class).list();
        if(paths.isEmpty())throw new ResponseStatusException(NOT_FOUND);
        boolean index=paths.size()>LIMIT;
        var out=new StringWriter();
        var xml=XMLOutputFactory.newFactory().createXMLStreamWriter(out);
        xml.writeStartDocument("UTF-8","1.0");
        xml.writeStartElement(index?"sitemapindex":"urlset");
        xml.writeDefaultNamespace(NS);
        if(index){
            long total=db.sql("select count(*) from ("+PATHS+") as urls").query(Long.class).single();
            for(long i=1;i<=(total+LIMIT-1)/LIMIT;i++)
                location(xml,"sitemap","/sitemap.xml?page="+i);
        }else{
            for(String path:paths)location(xml,"url",path);
        }
        xml.writeEndElement();
        xml.writeEndDocument();
        xml.close();
        return out.toString();
    }

    private void location(javax.xml.stream.XMLStreamWriter xml,String tag,String path) throws XMLStreamException {
        xml.writeStartElement(tag);
        xml.writeStartElement("loc");
        xml.writeCharacters(base+path);
        xml.writeEndElement();
        xml.writeEndElement();
    }
}
