package site;

import org.jsoup.Jsoup;
import org.jsoup.safety.Cleaner;
import org.jsoup.safety.Safelist;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.BAD_REQUEST;

final class ChapterHtml {
    private static final Cleaner CLEANER = new Cleaner(new Safelist()
        .addTags("p","br","strong","em","s","u","sup","sub","h2","h3","h4","blockquote",
                 "ul","ol","li","a","img","hr","span")
        .addAttributes("a","href").addProtocols("a","href","https","http","mailto")
        .addAttributes("img","src","alt","title")
        .addAttributes("span","data-note").addAttributes("hr","data-line")
        .addAttributes("ol","start")
        .addAttributes("p","style","data-indent").addAttributes("h2","style")
        .addAttributes("h3","style").addAttributes("h4","style"));

    static String sanitize(String html) {
        if (html.length()>12_000_000)
            throw new ResponseStatusException(BAD_REQUEST,"Глава слишком велика. Уменьшите иллюстрации.");
        var doc=CLEANER.clean(Jsoup.parseBodyFragment(html));
        doc.outputSettings().prettyPrint(false);
        for (var el:doc.select("[style]")) {
            if (!el.attr("style").matches("text-align: ?(left|right|center|justify);?"))
                el.removeAttr("style");
        }
        for (var img:doc.select("img")) {
            String src=img.attr("src");
            if(src.matches("/media/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/display"))continue;
            if (!(src.startsWith("data:image/png;base64,iVBOR") ||
                  src.startsWith("data:image/jpeg;base64,/9j/") ||
                  src.startsWith("data:image/webp;base64,UklG")) ||
                src.length()>4_200_000 || !src.substring(src.indexOf(',')+1).matches("[A-Za-z0-9+/]+=*"))
                throw new ResponseStatusException(BAD_REQUEST,"Допустимы встроенные PNG, JPEG и WebP до 3 МБ.");
        }
        if (doc.text().isBlank() && doc.select("img").isEmpty())
            throw new ResponseStatusException(BAD_REQUEST,"Добавьте текст главы.");
        return doc.body().html();
    }
}
