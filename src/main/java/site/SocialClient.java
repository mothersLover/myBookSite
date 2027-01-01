package site;

import com.fasterxml.jackson.databind.*;
import java.io.*;
import java.net.*;
import java.net.http.*;
import java.time.Duration;
import java.util.*;
import java.util.stream.Collectors;
import org.springframework.stereotype.Component;
import static java.nio.charset.StandardCharsets.UTF_8;

@Component
class SocialClient {
    private static final String TG="https://api.telegram.org/bot";
    private static final String VK="https://api.vk.com/method/";
    private final HttpClient http=HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(8)).build();
    private final ObjectMapper json;
    SocialClient(ObjectMapper json){this.json=json;}

    static class Rejected extends IOException {
        Rejected(String reason){super(reason);}
    }
    private JsonNode post(URI url,String type,byte[] body) throws Exception {
        var request=HttpRequest.newBuilder(url).timeout(Duration.ofSeconds(25))
            .header("Content-Type",type).POST(HttpRequest.BodyPublishers.ofByteArray(body)).build();
        var result=http.send(request,HttpResponse.BodyHandlers.ofString(UTF_8));
        if(result.statusCode()>=500)throw new IOException();
        var response=json.readTree(result.body());
        if(response==null)throw new IOException();
        return response;
    }

    private JsonNode photo(URI url,Map<String,String> values,byte[] jpeg) throws Exception {
        String boundary="kuzbook"+UUID.randomUUID();
        var data=new ByteArrayOutputStream();
        for(var field:values.entrySet()){
            data.write(("--"+boundary+"\r\nContent-Disposition: form-data; name=\""+field.getKey()+
                "\"\r\n\r\n"+field.getValue()+"\r\n").getBytes(UTF_8));
        }
        data.write(("--"+boundary+"\r\nContent-Disposition: form-data; name=\"photo\"; filename=\"cover.jpg\"\r\n"+
            "Content-Type: image/jpeg\r\n\r\n").getBytes(UTF_8));
        data.write(jpeg);
        data.write(("\r\n--"+boundary+"--\r\n").getBytes(UTF_8));
        return post(url,"multipart/form-data; boundary="+boundary,data.toByteArray());
    }

    private JsonNode vk(String method,String token,Map<String,String> fields) throws Exception {
        var params=new HashMap<>(fields);
        params.put("access_token",token);
        params.put("v","5.199");
        String body=params.entrySet().stream().map(p->p.getKey()+"="+URLEncoder.encode(p.getValue(),UTF_8))
            .collect(Collectors.joining("&"));
        var result=post(URI.create(VK+method),"application/x-www-form-urlencoded",body.getBytes(UTF_8));
        if(result.has("error"))throw new Rejected("ВКонтакте отклонил запрос "+method+" (код "+
            result.path("error").path("error_code").asInt()+"). Проверьте права и токен.");
        if(!result.hasNonNull("response"))throw new IOException();
        return result.path("response");
    }

    static boolean trusted(URI uri){
        if(!"https".equals(uri.getScheme())||uri.getHost()==null||uri.getRawUserInfo()!=null||
            (uri.getPort()!=-1&&uri.getPort()!=443))return false;
        String host=uri.getHost().toLowerCase(Locale.ROOT);
        return List.of("vk.com","vk.ru","userapi.com","vkuserphoto.ru","vkuserimage.ru","vk-cdn.net")
            .stream().anyMatch(domain->host.equals(domain)||host.endsWith("."+domain));
    }

    private String savePhoto(String token,String group,byte[] jpeg) throws Exception {
        var server=vk("photos.getWallUploadServer",token,Map.of("group_id",group));
        var uri=URI.create(server.path("upload_url").asText());
        if(!trusted(uri))throw new Rejected("ВКонтакте вернул неизвестный адрес загрузки фото.");
        var upload=photo(uri,Map.of(),jpeg);
        if(!upload.hasNonNull("photo")||!upload.hasNonNull("hash")||!upload.hasNonNull("server"))
            throw new Rejected("ВКонтакте не принял обложку.");
        var saved=vk("photos.saveWallPhoto",token,Map.of("group_id",group,
            "server",upload.get("server").asText(),"photo",upload.get("photo").asText(),"hash",upload.get("hash").asText())).path(0);
        if(saved.path("id").asLong()<=0||saved.path("owner_id").asLong()==0)throw new IOException();
        return "photo"+saved.get("owner_id").asLong()+"_"+saved.get("id").asLong();
    }

    String send(String network,String token,String target,String text,byte[] jpeg,UUID id) throws Exception {
        if(network.equals("telegram")){
            var response=photo(URI.create(TG+token+"/sendPhoto"),Map.of("chat_id",target,"caption",text),jpeg);
            if(response.has("ok")&&!response.path("ok").asBoolean())
                throw new Rejected("Telegram отклонил запрос (код "+response.path("error_code").asInt()+
                    "). Проверьте токен, канал и право бота публиковать сообщения.");
            long message=response.path("result").path("message_id").asLong();
            if(message<=0)throw new IOException();
            return "Сообщение № "+message;
        }
        String attachment;
        try {attachment=savePhoto(token,target,jpeg);}
        catch(Rejected e){throw e;}
        catch(Exception e){throw new Rejected("Не удалось загрузить фото во ВКонтакте. Запись на стену не отправлялась.");}
        var response=vk("wall.post",token,Map.of("owner_id","-"+target,"from_group","1","message",text,
            "attachments",attachment,"guid",id.toString()));
        long post=response.path("post_id").asLong();
        if(post<=0)throw new IOException();
        return "Запись № "+post;
    }
}
