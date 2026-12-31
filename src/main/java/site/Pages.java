package site;

import java.util.*;
import org.springframework.stereotype.Controller;
import org.springframework.ui.Model;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;
import static site.Library.*;

@Controller
public class Pages {
    private final Library library;
    private final MediaLibrary media;
    private final Cycles cycles;
    private final Galleries galleries;
    private final Publications publications;
    Pages(Publications publications,Galleries galleries,Library library,MediaLibrary media,Cycles cycles) {
        this.publications=publications;
        this.galleries=galleries;
        this.library=library;
        this.media=media;
        this.cycles=cycles;
    }

    @ModelAttribute void profile(Model model){
        var profile=publications.profile();
        var links=library.links(false);
        model.addAttribute("profile",profile).addAttribute("author",profile.author())
            .addAttribute("socialLinks",links)
            .addAttribute("schema",new StructuredData(publications.base,profile,links));
    }
    private StructuredData schema(Model model){return (StructuredData)model.getAttribute("schema");}
    @ModelAttribute("site") String site(){return publications.base;}

    private void metadata(Model model,String path,String description){
        String text=description.strip().replaceAll("(?U)\\s+"," ");
        if(text.codePointCount(0,text.length())>200){
            int cut=text.offsetByCodePoints(0,199);
            int space=text.lastIndexOf(' ',cut);
            text=text.substring(0,space>cut*3/4?space:cut).stripTrailing()+"…";
        }
        model.addAttribute("canonicalPath",path).addAttribute("metaDescription",text);
    }

    @GetMapping("/login") String login() { return "login"; }
    @GetMapping("/admin") String admin() { return "admin"; }

    @GetMapping({"/","/books/{id}"})
    String home(@PathVariable(required=false) Long id, Model model) {
        var catalog=cycles.list(false);
        model.addAttribute("cycles",catalog);
        var books = library.books(false);
        model.addAttribute("books", books).addAttribute("news",library.news(5));
        var profile=(Settings)model.getAttribute("profile");
        if(id==null){
            metadata(model,"/",profile.bio().isBlank()
                ?"Книги, новые главы, новости и видео. Автор — "+profile.author()+".":profile.bio());
            if(books.isEmpty())return "home";
        }
        Long selected = id == null ? profile.featured() : id;
        var book = books.stream().filter(b -> Objects.equals(b.id(),selected))
            .findFirst().orElseGet(() -> {
                if (id != null) throw new ResponseStatusException(NOT_FOUND);
                return books.getFirst();
            });
        if(id!=null){
            String title="«"+book.title()+"» · "+profile.author();
            model.addAttribute("pageTitle",title);
            metadata(model,"/books/"+book.id(),book.description().isBlank()
                ?title+". Читать книгу онлайн бесплатно, выбрать главу в оглавлении.":book.description());
        }
        var cycle=catalog.stream().filter(c->c.volumes().stream().anyMatch(v->v.bookId()==book.id()))
            .findFirst().orElse(null);
        if(cycle!=null)model.addAttribute("cycle",cycle);
        var slides=galleries.images(book.id());
        var cover=media.find(book.cover(),false);
        var trailer=media.find(book.trailer(),false);
        model.addAttribute("slides",slides)
            .addAttribute("seconds",galleries.seconds(book.id()));
        model.addAttribute("cover",cover).addAttribute("trailer",trailer);
        var items = library.items(book.id(), false);
        if (items.isEmpty()) throw new ResponseStatusException(NOT_FOUND);
        schema(model).catalog(book,cycle==null?null:cycle.series(),id==null,items,
            slides.isEmpty()?cover:slides.getFirst(),trailer);
        var windows = new HashMap<Integer,Item>();
        items.forEach(item -> windows.put(item.position(), item));
        model.addAttribute("book",book).addAttribute("items",items)
            .addAttribute("first",items.getFirst()).addAttribute("last",items.getLast())
            .addAttribute("windows",windows).addAttribute("formats",library.formats(book.id()));
        return "home";
    }

    @GetMapping("/cycles/{id}")
    String cycle(@PathVariable long id,@RequestParam(required=false) Long book,Model model){
        var cycle=cycles.list(false).stream().filter(c->c.series().id()==id)
            .findFirst().orElseThrow(()->new ResponseStatusException(NOT_FOUND));
        model.addAttribute("cycle",cycle);
        var series=cycle.series();
        schema(model).series(series);
        metadata(model,"/cycles/"+series.id(),series.description().isBlank()
            ?"Книжный цикл «"+series.title()+"». Порядок чтения и доступные главы.":series.description());
        var selected=cycle.volumes().stream().filter(v->v.released()>0 && (book==null || v.bookId()==book))
            .findFirst();
        if(selected.isEmpty()){
            if(book!=null)throw new ResponseStatusException(NOT_FOUND);
            return "cycle";
        }
        var volume=library.book(selected.get().bookId());
        var chapters=library.items(volume.id(),false);
        if(chapters.isEmpty())throw new ResponseStatusException(NOT_FOUND);
        model.addAttribute("volume",volume).addAttribute("items",chapters)
            .addAttribute("first",chapters.getFirst())
            .addAttribute("cover",media.find(volume.cover(),false))
            .addAttribute("formats",library.formats(volume.id()));
        return "cycle";
    }

    @GetMapping("/videos")
    String videos(Model model){
        metadata(model,"/videos","Видео и трейлеры к книгам. Автор — "+model.getAttribute("author")+".");
        var videos=media.videos();
        model.addAttribute("videos",videos);
        schema(model).crumb("/videos","Видео");
        videos.forEach(schema(model)::video);
        return "videos";
    }

    @GetMapping("/videos/{id}")
    String video(@PathVariable UUID id,Model model){
        var video=media.find(id,false);
        if(video==null||video.listedAt()==null)throw new ResponseStatusException(NOT_FOUND);
        model.addAttribute("video",video).addAttribute("card",publications.get("/videos/"+id));
        schema(model).crumb("/videos","Видео");
        schema(model).crumb("/videos/"+id,video.title());
        schema(model).video(video);
        return "videos";
    }

    @GetMapping("/news")
    String news(Model model) {
        schema(model).crumb("/news","Новости и заметки");
        metadata(model,"/news","Новости, заметки и анонсы новых глав. Автор — "+model.getAttribute("author")+".");
        model.addAttribute("news",library.news(Integer.MAX_VALUE));
        return "news";
    }

    @GetMapping("/news/{id}")
    String post(@PathVariable long id,Model model) {
        var post=library.post(id,false);
        model.addAttribute("card",publications.get("/news/"+id));
        var attachment=media.find(post.attachment(),false);
        model.addAttribute("post",post).addAttribute("attachment",attachment);
        schema(model).crumb("/news","Новости и заметки");
        schema(model).crumb("/news/"+id,post.title());
        if(attachment!=null&&attachment.kind().equals("video"))schema(model).video(attachment);
        return "news";
    }

    @GetMapping("/read/{id}")
    String read(@PathVariable long id, Model model) {
        var chapter = library.chapter(id,false);
        var card=publications.get("/read/"+id);
        model.addAttribute("card",card);
        metadata(model,card.path(),chapter.teaser().isBlank()
            ?card.headline()+". Читать онлайн бесплатно.":chapter.teaser());
        for (var item : library.items(chapter.bookId(),false)) {
            if (item.position()<chapter.position()) model.addAttribute("prev",item);
            if (item.position()>chapter.position()) {
                model.addAttribute("next",item);
                break;
            }
        }
        for(var cycle:cycles.list(false)){
            var volumes=cycle.volumes();
            for(int i=0;i<volumes.size();i++){
                var current=volumes.get(i);
                if(current.bookId()!=chapter.bookId())continue;
                model.addAttribute("series",cycle.series());
                if(!model.containsAttribute("next")&&current.released()==current.planned()&&i+1<volumes.size()){
                    var following=volumes.get(i+1);
                    if(following.released()>0&&following.position()==current.position()+1)
                        model.addAttribute("following",following);
                }
            }
        }
        return render(chapter,model,false);
    }

    @GetMapping("/admin/preview/{id}")
    String preview(@PathVariable long id, Model model) {
        return render(library.chapter(id,true),model,true);
    }

    private String render(Chapter chapter, Model model, boolean preview) {
        var book=library.book(chapter.bookId());
        if(!preview)schema(model).chapter(book,(Cycles.Series)model.getAttribute("series"),chapter);
        model.addAttribute("preview",preview).addAttribute("chapter",chapter)
            .addAttribute("book",book)
            .addAttribute("illustrated",media.illustrate(chapter,preview))
            .addAttribute("paragraphs",chapter.rich()?List.of():chapter.body().lines().map(String::strip)
                .filter(s -> !s.isEmpty()).toList());
        return "reader";
    }
}
