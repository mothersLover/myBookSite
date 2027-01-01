package site;

import jakarta.servlet.*;
import jakarta.servlet.http.*;
import java.io.IOException;
import java.util.concurrent.locks.ReentrantReadWriteLock;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

@Component
class Maintenance extends OncePerRequestFilter {
    private final Library library;
    private final Performance performance;
    Maintenance(Library library,Performance performance){this.library=library;this.performance=performance;}
    void invalidate(){library.invalidate();}
    final ReentrantReadWriteLock edits=new ReentrantReadWriteLock(true);
    final ReentrantReadWriteLock traffic=new ReentrantReadWriteLock(true);

    @Override protected void doFilterInternal(HttpServletRequest request,HttpServletResponse response,
                                               FilterChain chain) throws IOException,ServletException {
        if(request.getRequestURI().startsWith("/admin/api/system/")) {
            chain.doFilter(request,response);
            return;
        }
        var lock=switch(request.getMethod()) {
            case "GET","HEAD","OPTIONS" -> traffic.readLock();
            default -> edits.readLock();
        };
        if(!lock.tryLock()) {
            response.setStatus(503);
            response.setContentType("application/json;charset=UTF-8");
            response.getWriter().write("{\"message\":\"Идёт резервное копирование или восстановление. Повторите позже.\"}");
            return;
        }
        long start=System.nanoTime();
        try { chain.doFilter(request,response); }
        catch(IOException|ServletException|RuntimeException e){
            if(!request.getRequestURI().startsWith("/admin/"))performance.record(System.nanoTime()-start,500);
            throw e;
        }
        finally {
            if(lock==edits.readLock()&&request.getRequestURI().startsWith("/admin/"))invalidate();
            lock.unlock();
        }
        if(!request.getRequestURI().startsWith("/admin/"))performance.record(System.nanoTime()-start,response.getStatus());
    }
}
