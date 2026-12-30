package site;

import java.io.StringWriter;
import java.time.format.DateTimeFormatter;
import java.util.Locale;
import javax.xml.stream.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.util.HtmlUtils;
import static site.Publications.Entry;

@RestController
public class Feed {
    private static final DateTimeFormatter DATE=DateTimeFormatter.ofPattern("EEE, dd MMM yyyy HH:mm:ss Z",Locale.ENGLISH);
    private final Publications publications;

    Feed(Publications publications){this.publications=publications;}

    private void element(XMLStreamWriter xml,String tag,String value) throws XMLStreamException{
        xml.writeStartElement(tag);
        xml.writeCharacters(value.replaceAll("[\\x00-\\x08\\x0B\\x0C\\x0E-\\x1F\\uFFFE\\uFFFF]",""));
        xml.writeEndElement();
    }

    @GetMapping(value={"/rss.xml","/rss"},produces="application/rss+xml;charset=UTF-8")
    String feed() throws XMLStreamException{
        var output=new StringWriter();
        var xml=XMLOutputFactory.newFactory().createXMLStreamWriter(output);
        String site=publications.base;
        String atom="http://www.w3.org/2005/Atom";
        xml.writeStartDocument("UTF-8","1.0");
        xml.writeStartElement("rss");
        xml.writeAttribute("version","2.0");
        xml.writeNamespace("atom",atom);
        xml.writeStartElement("channel");
        element(xml,"title",publications.author()+" · Публикации");
        element(xml,"link",site+"/");
        element(xml,"description","Новые главы, новости, заметки и видео автора");
        element(xml,"language","ru");
        xml.writeEmptyElement("atom","link",atom);
        xml.writeAttribute("href",site+"/rss.xml");
        xml.writeAttribute("rel","self");
        xml.writeAttribute("type","application/rss+xml");
        for(Entry item:publications.latest()){
            xml.writeStartElement("item");
            element(xml,"title",item.headline());
            element(xml,"link",site+item.path());
            element(xml,"guid",site+item.path());
            element(xml,"category",item.kind());
            element(xml,"pubDate",DATE.format(item.date()));
            element(xml,"description",HtmlUtils.htmlEscape(item.description()));
            xml.writeEndElement();
        }
        xml.writeEndElement();
        xml.writeEndElement();
        xml.writeEndDocument();
        xml.close();
        return output.toString();
    }
}
