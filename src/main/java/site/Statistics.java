package site;

import jakarta.servlet.http.HttpServletRequest;
import java.util.*;
import java.util.regex.Pattern;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.web.bind.annotation.*;
import org.springframework.http.HttpStatus;

@RestController
class Statistics {
    private final JdbcClient db;
    Statistics(JdbcClient db){this.db=db;}

    record Visit(UUID visitor,String kind,String item,String source,int seconds,boolean finished){}
    private static final Pattern ROBOT=Pattern.compile(
        "bot|crawler|spider|slurp|headless|preview|monitor|lighthouse|phantom|curl|wget|python|scrapy|scanner|facebookexternalhit|selenium",Pattern.CASE_INSENSITIVE);
    private final Map<UUID,Integer> requests=new HashMap<>();
    private long minute;
    private synchronized boolean allowed(UUID visitor){
        long now=System.currentTimeMillis()/60000;
        if(now!=minute){requests.clear();minute=now;}
        if(requests.size()>=5000&&!requests.containsKey(visitor))return false;
        return requests.merge(visitor,1,Integer::sum)<=60;
    }

    @PostMapping(value="/visit",consumes="application/json",headers="X-Site-Visit=1")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void visit(@RequestBody Visit v,HttpServletRequest request){
        String ua=request.getHeader("User-Agent");
        if(request.getUserPrincipal()!=null||!"same-origin".equals(request.getHeader("Sec-Fetch-Site"))
            ||ua==null||!ua.contains("Mozilla/")||ROBOT.matcher(ua).find()
            ||"1".equals(request.getHeader("DNT"))||"1".equals(request.getHeader("Sec-GPC"))
            ||v.visitor()==null||v.visitor().version()!=4||v.kind()==null||v.item()==null
            ||v.source()==null||!v.source().matches("direct|internal|telegram|vk|search|other")
            ||v.seconds()<0||v.seconds()>30||!allowed(v.visitor()))return;
        String valid=switch(v.kind()){
            case "page" -> "? in ('home','news','cycles','videos')";
            case "chapter" -> "exists(select from chapters where id::text=? and published)";
            case "book" -> "exists(select from chapters where book_id::text=? and published)";
            case "pdf","epub" -> "exists(select from downloads where book_id::text=? and format='"+v.kind()+"')";
            case "video","file" -> "exists(select from media where id::text=? and visible and kind='"+
                    (v.kind().equals("video")?"video":"document")+"')";
            default -> null;
        };
        if(valid==null||v.item().length()>36)return;
        db.sql("""
            insert into reader_stats(day,visitor,kind,item,source,views,seconds,finished)
            select editorial_now()::date,?,?,?,?,?,?,? where
            """+valid+"""
             on conflict(day,visitor,kind,item) do update set
               views=reader_stats.views+excluded.views,
               seconds=least(86400,reader_stats.seconds+excluded.seconds),
               finished=reader_stats.finished or excluded.finished,seen=now()
            """).params(v.visitor(),v.kind(),v.item(),v.source(),v.seconds()==0?1:0,v.seconds(),
                v.kind().equals("chapter")&&v.seconds()>0&&v.finished(),v.item()).update();
    }

    @Scheduled(fixedDelay=86400000)
    void expire(){
        db.sql("delete from reader_stats where day<editorial_now()::date-364").update();
    }

    @GetMapping("/admin/api/stats")
    Map<String,Object> stats(@RequestParam(defaultValue="7") int days){
        int period=Set.of(1,7,30,365).contains(days)?days:7;
        String since=" where day>=editorial_now()::date-(? - 1) ";
        String pages="kind in ('page','chapter','book')";
        return Map.of(
            "online",db.sql("select count(distinct visitor) from reader_stats where seen>now()-interval '5 minutes'").query(Long.class).single(),
            "summary",db.sql("""
                select count(distinct visitor) as visitors,
                coalesce(sum(views) filter(where kind in ('page','chapter','book')),0) as views,
                count(distinct visitor) filter(where kind='chapter') as readers,
                coalesce(sum(seconds) filter(where kind='chapter'),0) as seconds,
                coalesce(sum(views) filter(where kind in ('file','epub','pdf')),0) as downloads,
                coalesce(sum(views) filter(where kind='video'),0) as videos
                from reader_stats
                """+since).param(period).query().singleRow(),
            "daily",db.sql("""
                select to_char(day,'YYYY-MM-DD') as date,count(distinct visitor) as visitors,sum(views) as views
                from reader_stats
                """+since+" and "+pages+" group by day order by day").param(period).query().listOfRows(),
            "sources",db.sql("select source,count(distinct visitor) as visitors from reader_stats"+since+
                " and "+pages+" and source<>'internal' group by source order by visitors desc").param(period).query().listOfRows(),
            "books",db.sql("""
                with reached as (
                    select c.book_id,visitor,max(c.position) as furthest
                    from reader_stats r join chapters c on c.id::text=r.item
                """+since+"""
                    and r.kind='chapter' group by c.book_id,visitor
                )
                select b.id,b.title,r.furthest,count(*) as readers
                from reached r join books b on b.id=r.book_id
                group by b.id,b.title,r.furthest order by b.title,r.furthest
                """).param(period).query().listOfRows(),
            "items",db.sql("""
                with totals as (
                  select kind,item,sum(views) as views,count(distinct visitor) as visitors,
                    count(distinct visitor) filter(where finished) as finished,sum(seconds) as seconds
                  from reader_stats
                """+since+"""
                  group by kind,item
                )
                select t.*,coalesce(b.title,m.title,t.item) as title,c.position,c.title as chapter
                from totals t left join chapters c on t.kind='chapter' and c.id::text=t.item
                left join books b on b.id=c.book_id or (t.kind in ('book','pdf','epub') and b.id::text=t.item)
                left join media m on t.kind in ('file','video') and m.id::text=t.item
                where t.kind<>'page' order by t.kind,b.title,c.position,t.views desc
                """).param(period).query().listOfRows()
        );
    }
}
