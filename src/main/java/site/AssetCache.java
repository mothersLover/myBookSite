package site;

import jakarta.servlet.http.*;
import java.io.*;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.io.ClassPathResource;
import org.springframework.web.context.request.ServletWebRequest;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.servlet.config.annotation.*;
import org.springframework.web.servlet.resource.ResourceHttpRequestHandler;

@Configuration
class AssetCache implements WebMvcConfigurer, HandlerInterceptor {
    private final ConcurrentHashMap<String,String> tags=new ConcurrentHashMap<>();

    @Override public void addInterceptors(InterceptorRegistry registry){
        registry.addInterceptor(this).addPathPatterns("/*.css","/*.js","/*.woff2","/*.woff","/square.jpg");
    }

    @Override public boolean preHandle(HttpServletRequest request,HttpServletResponse response,Object handler) throws IOException {
        if(!(handler instanceof ResourceHttpRequestHandler))return true;
        String path=request.getServletPath();
        if(!path.matches("/[\\w.-]+\\.(css|js|woff2?|jpg)")||path.equals("/admin.js"))return true;
        String tag=tags.get(path);
        if(tag==null){
            var file=new ClassPathResource("static"+path);
            if(!file.exists())return true;
            try(var stream=file.getInputStream()){
                tag="W/\""+MediaStorage.digest(stream)+"\"";
            }
            tags.put(path,tag);
        }
        // Only esbuild fonts with a content hash have permanent URLs.
        response.setHeader("Cache-Control",path.matches(".*-[A-Z0-9]{8}\\.woff2?")
            ?"public, max-age=31536000, immutable":"public, no-cache");
        return !new ServletWebRequest(request,response).checkNotModified(tag);
    }
}
