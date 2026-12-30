package site;

import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Controller;
import org.springframework.ui.Model;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;
import static site.Library.*;

@Controller
public class Pages {
    private final Library library;
    Pages(Library library) { this.library = library; }

    @Value("${AUTHOR_NAME:Книги автора}") String author;
    @ModelAttribute("author") String author() { return author; }

    @GetMapping("/login") String login() { return "login"; }
    @GetMapping("/admin") String admin() { return "admin"; }

    @GetMapping({"/","/books/{id}"})
    String home(@PathVariable(required=false) Long id, Model model) {
        var books = library.books(false);
        model.addAttribute("books", books);
        if (id == null && books.isEmpty()) return "home";
        var book = id == null ? books.getFirst() : books.stream().filter(b -> b.id()==id)
            .findFirst().orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
        var items = library.items(book.id(), false);
        if (items.isEmpty()) throw new ResponseStatusException(NOT_FOUND);
        var windows = new HashMap<Integer,Item>();
        items.forEach(item -> windows.put(item.position(), item));
        model.addAttribute("book",book).addAttribute("items",items)
            .addAttribute("first",items.getFirst()).addAttribute("last",items.getLast())
            .addAttribute("windows",windows).addAttribute("formats",library.formats(book.id()));
        return "home";
    }

    @GetMapping("/read/{id}")
    String read(@PathVariable long id, Model model) {
        var chapter = library.chapter(id,false);
        for (var item : library.items(chapter.bookId(),false)) {
            if (item.position()<chapter.position()) model.addAttribute("prev",item);
            if (item.position()>chapter.position()) {
                model.addAttribute("next",item);
                break;
            }
        }
        return render(chapter,model,false);
    }

    @GetMapping("/admin/preview/{id}")
    String preview(@PathVariable long id, Model model) {
        return render(library.chapter(id,true),model,true);
    }

    private String render(Chapter chapter, Model model, boolean preview) {
        model.addAttribute("preview",preview).addAttribute("chapter",chapter)
            .addAttribute("book",library.book(chapter.bookId()))
            .addAttribute("paragraphs",chapter.body().lines().map(String::strip)
                .filter(s -> !s.isEmpty()).toList());
        return "reader";
    }
}
