"""Build test-only Docker image with local simulated social API responses, never used in production."""
import shutil
import pathlib
import tempfile
import subprocess

mock=r'''
        String payload=new String(body,UTF_8);
        if(type.startsWith("application/x-www-form-urlencoded"))payload=URLDecoder.decode(payload,UTF_8);
        String method=url.getPath().substring(url.getPath().lastIndexOf('/')+1);
        switch(method){
            case "sendPhoto","wall.post" -> {
                if(!payload.contains("https://book.invalid/")||
                    method.equals("sendPhoto")&&(!payload.contains("name=\"photo\"")||body.length<5000||!payload.contains("@test_book"))||
                    method.equals("wall.post")&&(!payload.contains("guid=")||!payload.contains("attachments=photo-123_42")||!payload.contains("owner_id=-123")))
                    throw new AssertionError("Wrong message");
                if(payload.contains("Reject-me"))return json.readTree("{\"ok\":false,\"error_code\":403}");
                if(payload.contains("Timeout-me"))throw new IOException();
                if(payload.contains("CheckChapter")&&!payload.contains("Chapter teaser"))throw new IOException();
                if(payload.contains("CheckNews")&&!payload.contains("Body of the news"))throw new IOException();
                return json.readTree("{\"ok\":true,\"result\":{\"message_id\":37},\"response\":{\"post_id\":42}}");
            }
            case "photos.getWallUploadServer" -> {
                return json.readTree("{\"response\":{\"upload_url\":\"https://upload.vk.com/mock\"}}");
            }
            case "mock" -> {
                if(!payload.contains("name=\"photo\"")||body.length<5000||payload.contains("access_token"))throw new IOException();
                return json.readTree("{\"server\":2,\"photo\":\"photo-data\",\"hash\":\"fixture\"}");
            }
            case "photos.saveWallPhoto" -> {
                return json.readTree("{\"response\":[{\"id\":42,\"owner_id\":-123}]}");
            }
            default -> throw new IOException("Unexpected method");
        }
'''
with tempfile.TemporaryDirectory() as d:
    tmp=pathlib.Path(d)
    for name in ['Dockerfile','pom.xml','.dockerignore']:
        shutil.copy(name,tmp/name)
    shutil.copytree('src',tmp/'src')
    shutil.copytree('frontend',tmp/'frontend',ignore=shutil.ignore_patterns('node_modules','dist'))
    path=tmp/'src/main/java/site/SocialClient.java'
    source=path.read_text(encoding='utf8')
    source=source[:source.index('        var request=HttpRequest')]+mock+source[source.index('    }\n\n    private JsonNode photo'):]
    assert 'http.send(' not in source
    path.write_text(source,encoding='utf8')
    subprocess.run(['docker','build','-t','kuzsocialmock-app:latest','.'],cwd=d,check=True)
