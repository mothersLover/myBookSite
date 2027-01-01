package site;

import java.io.*;
import java.nio.file.*;
import java.security.*;
import java.util.*;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;
import java.util.zip.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

@Component
class SiteArchive {
    static final Path FILES=Path.of("/files"), ROOT=Path.of("/backups");
    static final Pattern NAME=Pattern.compile("(manual|daily|safety|deploy)-[0-9]{13}-[a-f0-9]{64}\\.zip");
    private static final Pattern OBJECT=Pattern.compile("[a-f0-9-]{36}(-original|-thumb|-display|-stream|-card|-archived)?");
    private final JdbcClient db;
    private final String password;

    SiteArchive(JdbcClient db,@Value("${spring.datasource.password}") String password) {
        this.db=db;
        this.password=password;
    }

    private void postgres(String tool,Path dump,String... options) throws Exception {
        var command=new ArrayList<>(List.of("/usr/libexec/postgresql17/"+tool,"-h","db","-U","books","-d","books","-w"));
        command.addAll(List.of(options));
        command.add(dump.toString());
        var builder=new ProcessBuilder(command).redirectError(ProcessBuilder.Redirect.INHERIT);
        builder.environment().clear();
        builder.environment().put("PGPASSWORD",password);
        var process=builder.start();
        try {
            if(!process.waitFor(2,TimeUnit.HOURS)||process.exitValue()!=0)
                throw new IOException(tool+" failed");
        } finally {
            if(process.isAlive()) process.destroyForcibly();
        }
    }

    private String dumpName() {
        return "postgres-"+db.sql("select max(installed_rank) from flyway_schema_history")
            .query(Integer.class).single()+".dump";
    }

    // Only immutable assets referenced by the database. Social card caches regenerate on demand.
    List<String> objects() {
        var assets=db.sql("""
            select object_key::text from downloads
            union all select id::text || '-original' from video_jobs
            union all select id::text || '-' || variant from media,
              lateral unnest(case kind when 'video' then array['original','thumb','display','stream']
                when 'image' then array['original','thumb','display'] else array['original'] end) variant
            """).query(String.class).list();
        return assets.stream().map(name->{
            if(name.endsWith("-original")&&Files.notExists(FILES.resolve(name))){
                String marker=name.substring(0,36)+"-archived";
                if(Files.isRegularFile(FILES.resolve(marker),LinkOption.NOFOLLOW_LINKS))return marker;
            }
            return name;
        }).toList();
    }

    private static void add(ZipOutputStream zip,String name,Path file) throws IOException {
        zip.putNextEntry(new ZipEntry(name));
        Files.copy(file,zip);
        zip.closeEntry();
    }

    private static String hash(MessageDigest digest) {
        return HexFormat.of().formatHex(digest.digest());
    }

    Path create(String type) throws Exception {
        Path dump=ROOT.resolve(".database"), tmp=ROOT.resolve(".partial");
        try {
            var assets=objects();
            if(type.equals("safety")) {
                // Recovery must remain possible if a referenced file has already been lost.
                try(var paths=Files.list(FILES)) {
                    assets=paths.map(p->p.getFileName().toString()).filter(OBJECT.asMatchPredicate()).toList();
                }
            }
            long needed=db.sql("select pg_database_size(current_database())").query(Long.class).single()+512L*1024*1024;
            for(String asset:assets) needed+=Files.size(FILES.resolve(asset));
            if(Files.getFileStore(ROOT).getUsableSpace()<needed) throw new IOException("Недостаточно места для копии.");
            postgres("pg_dump",dump,"-Fc","--no-owner","--no-acl","-f");
            var digest=MessageDigest.getInstance("SHA-256");
            try(var zip=new ZipOutputStream(new BufferedOutputStream(
                    new DigestOutputStream(Files.newOutputStream(tmp),digest)))) {
                zip.setLevel(0);
                add(zip,dumpName(),dump);
                for(String name:assets) add(zip,"files/"+name,FILES.resolve(name));
            }
            String name=type+"-"+System.currentTimeMillis()+"-"+hash(digest)+".zip";
            return Files.move(tmp,ROOT.resolve(name),StandardCopyOption.ATOMIC_MOVE);
        } finally {
            Files.deleteIfExists(tmp);
            Files.deleteIfExists(dump);
        }
    }

    void restore(String name) throws Exception {
        Path archive=ROOT.resolve(name);
        var digest=MessageDigest.getInstance("SHA-256");
        try(var stream=new DigestInputStream(Files.newInputStream(archive),digest)) {
            stream.transferTo(OutputStream.nullOutputStream());
        }
        if(!name.endsWith("-"+hash(digest)+".zip"))
            throw new IOException("Повреждён архив. Проверьте контрольную сумму.");
        try(var zip=new ZipFile(archive.toFile())) {
            var database=zip.getEntry(dumpName());
            if(database==null) throw new IOException("Не совпадает версия базы данных.");
            create("safety");
            Path dump=ROOT.resolve(".restore"), temp=FILES.resolve(".incoming");
            var keep=new HashSet<String>();
            try {
                try(var in=zip.getInputStream(database)) {
                    Files.copy(in,dump,StandardCopyOption.REPLACE_EXISTING);
                }
                // Files are keyed by UUID and never edited in place. Install before DB commit.
                for(var entry:Collections.list(zip.entries())) {
                    if(entry.getName().equals(database.getName())) continue;
                    String key=entry.getName().substring("files/".length());
                    if(!entry.getName().startsWith("files/")||!OBJECT.matcher(key).matches()||!keep.add(key))
                        throw new IOException("Invalid entry");
                    Path target=FILES.resolve(key);
                    try(var in=zip.getInputStream(entry)) {
                        Files.copy(in,temp,StandardCopyOption.REPLACE_EXISTING);
                    }
                    Files.move(temp,target,StandardCopyOption.ATOMIC_MOVE,StandardCopyOption.REPLACE_EXISTING);
                }
                postgres("pg_restore",dump,"--single-transaction","--clean","--if-exists","--no-owner","--no-acl");
                db.sql("update social_channels set chapters=false,news=false,notes=false").update();
                db.sql("update social_queue set state='cancelled',detail='Восстановление из архива' where state in ('queued','sending')").update();
            } finally {
                Files.deleteIfExists(dump);
                Files.deleteIfExists(temp);
            }
            try(var paths=Files.list(FILES)) {
                for(Path p:paths.toList()) {
                    String key=p.getFileName().toString();
                    if(OBJECT.matcher(key).matches()&&!keep.contains(key)) Files.deleteIfExists(p);
                }
            }
        }
    }
}
