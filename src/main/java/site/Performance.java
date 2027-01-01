package site;

import java.io.*;
import java.lang.management.ManagementFactory;
import java.nio.file.*;
import java.util.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.web.bind.annotation.*;

@RestController
class Performance {
    record Sample(long at,Integer cpu,Long memoryUsed,Long memoryTotal,long requests,Long averageMs,long errors){}
    record Report(List<Sample> samples,long uptime,long heapUsed,long heapMax,long database,int queued,int failed){}
    private final JdbcClient db;
    private final ArrayDeque<Sample> history=new ArrayDeque<>();
    private long previousTotal=-1,previousIdle,requests,nanos,errors;

    Performance(JdbcClient db){this.db=db;}

    synchronized void record(long duration,int status){
        requests++;
        nanos+=duration;
        if(status>=500)errors++;
    }

    private Integer cpu() throws IOException {
        try(var in=Files.newBufferedReader(Path.of("/proc/stat"))){
            var fields=in.readLine().trim().split("\\s+");
            long total=0,idle=Long.parseLong(fields[4])+Long.parseLong(fields[5]);
            for(int i=1;i<=8;i++)total+=Long.parseLong(fields[i]);
            long elapsed=total-previousTotal,rest=idle-previousIdle;
            boolean first=previousTotal<0;
            previousTotal=total;
            previousIdle=idle;
            if(first||elapsed<=0)return null;
            return (int)Math.clamp(Math.round(100.0*(elapsed-rest)/elapsed),0,100);
        }
    }

    @Scheduled(fixedDelay=10000)
    void sample(){
        Integer load=null;
        Long used=null,total=null;
        try {
            load=cpu();
            var fields=new HashMap<String,Long>();
            for(String line:Files.readAllLines(Path.of("/proc/meminfo"))){
                String[] parts=line.split("\\s+");
                if(parts[0].equals("MemTotal:")||parts[0].equals("MemAvailable:"))
                    fields.put(parts[0],Long.parseLong(parts[1])*1024);
            }
            if(fields.size()==2){
                total=fields.get("MemTotal:");
                used=total-fields.get("MemAvailable:");
            }
        }catch(IOException|RuntimeException ignored){ /* No Linux metrics on a standalone Windows JVM. */ }
        synchronized(this){
            history.addLast(new Sample(System.currentTimeMillis(),load,used,total,requests,
                requests==0?null:Math.round(nanos/1e6/requests),errors));
            while(history.size()>90)history.removeFirst();
            requests=errors=nanos=0;
        }
    }

    @GetMapping("/admin/api/performance")
    Report report(){
        List<Sample> samples;
        synchronized(this){samples=List.copyOf(history);}
        var runtime=Runtime.getRuntime();
        return new Report(samples,ManagementFactory.getRuntimeMXBean().getUptime(),
            runtime.totalMemory()-runtime.freeMemory(),runtime.maxMemory(),
            db.sql("select pg_database_size(current_database())").query(Long.class).single(),
            db.sql("select count(*) from video_jobs where state!='failed'").query(Integer.class).single(),
            db.sql("select count(*) from video_jobs where state='failed'").query(Integer.class).single());
    }
}
