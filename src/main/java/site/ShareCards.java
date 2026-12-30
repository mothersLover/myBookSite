package site;

import java.awt.*;
import java.awt.image.BufferedImage;
import java.io.*;
import java.util.ArrayList;
import javax.imageio.ImageIO;
import org.springframework.core.io.ClassPathResource;
import org.springframework.web.bind.annotation.*;

@RestController
public class ShareCards {
    private final Publications publications;
    private final MediaLibrary library;
    private final MediaStorage storage;
    private static final Color GOLD=new Color(244,190,62);

    ShareCards(Publications publications, MediaLibrary library, MediaStorage storage){
        this.publications=publications;
        this.library=library;
        this.storage=storage;
    }

    private BufferedImage artwork(Publications.Entry entry) throws IOException {
        var asset=library.find(entry.artwork(),false);
        if(asset!=null){
            try{
                var image=ImageIO.read(storage.card(asset.id(),asset.extension()).toFile());
                if(image!=null)return image;
            }catch(IOException|org.springframework.web.server.ResponseStatusException ignored){
                // If a file is being removed or cannot be decoded, use the site illustration.
            }
        }
        try(var stream=new ClassPathResource("static/square.jpg").getInputStream()){
            return ImageIO.read(stream);
        }
    }

    private static void font(Graphics2D g,int style,int size){
        g.setFont(new Font("DejaVu Sans",style,size));
    }

    private static String fit(Graphics2D g,String value,int width){
        var metrics=g.getFontMetrics();
        if(metrics.stringWidth(value)<=width)return value;
        while(!value.isEmpty()&&metrics.stringWidth(value+"…")>width)
            value=value.substring(0,value.offsetByCodePoints(value.length(),-1));
        return value.stripTrailing()+"…";
    }

    private static void title(Graphics2D g,String text){
        var lines=new ArrayList<String>();
        int size=62;
        for(;size>=38;size-=4){
            lines.clear();
            font(g,Font.BOLD,size);
            String line="";
            for(String word:text.strip().split("\\s+")){
                String candidate=line.isEmpty()?word:line+" "+word;
                if(!line.isEmpty()&&g.getFontMetrics().stringWidth(candidate)>530){
                    lines.add(line);
                    line=word;
                }else line=candidate;
            }
            lines.add(line);
            if(lines.size()<=4&&lines.stream().allMatch(l->g.getFontMetrics().stringWidth(l)<=530))break;
        }
        int count=Math.min(4,lines.size());
        int step=g.getFont().getSize()+12;
        int y=310-(count-1)*step/2;
        for(int i=0;i<count;i++){
            String line=lines.get(i)+(i==3&&lines.size()>4?"…":"");
            g.drawString(fit(g,line,530),58,y+i*step);
        }
    }

    @GetMapping(value="/cards/{section:news|read|videos}/{id}.jpg",produces="image/jpeg")
    byte[] image(@PathVariable String section,@PathVariable String id) throws IOException {
        var entry=publications.get("/"+section+"/"+id);
        var photo=artwork(entry);
        var canvas=new BufferedImage(1200,630,BufferedImage.TYPE_INT_RGB);
        var g=canvas.createGraphics();
        try{
            g.setRenderingHint(RenderingHints.KEY_TEXT_ANTIALIASING,RenderingHints.VALUE_TEXT_ANTIALIAS_ON);
            g.setRenderingHint(RenderingHints.KEY_INTERPOLATION,RenderingHints.VALUE_INTERPOLATION_BICUBIC);
            g.setColor(new Color(29,34,37));
            g.fillRect(0,0,1200,630);
            double scale=Math.max(600d/photo.getWidth(),630d/photo.getHeight());
            int width=(int)Math.ceil(photo.getWidth()*scale),height=(int)Math.ceil(photo.getHeight()*scale);
            g.setClip(600,0,600,630);
            g.drawImage(photo,600+(600-width)/2,(630-height)/2,width,height,null);
            g.setClip(null);
            g.setColor(GOLD);
            g.fillRect(58,62,32,49);
            g.setColor(new Color(29,34,37));
            g.fillRect(73,62,3,49);
            g.fillRect(58,79,32,3);
            g.setColor(GOLD);
            font(g,Font.BOLD,26);
            g.drawString(entry.label().toUpperCase(java.util.Locale.ROOT),110,96);
            g.setColor(Color.WHITE);
            title(g,entry.title());
            if(entry.book()!=null){
                font(g,Font.PLAIN,27);
                g.drawString(fit(g,entry.book(),525),58,514);
            }
            font(g,Font.PLAIN,24);
            g.setColor(new Color(192,202,205));
            g.drawString(fit(g,publications.author(),525),58,570);
        }finally{g.dispose();}
        var output=new ByteArrayOutputStream();
        ImageIO.write(canvas,"jpeg",output);
        return output.toByteArray();
    }
}
