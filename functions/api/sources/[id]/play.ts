interface Env { UNIVERSAL_SOURCES_DB?: D1Database }
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
export const onRequestGet=async({params,env}:{params:{id:string};env:Env})=>{
 const db=env.UNIVERSAL_SOURCES_DB;
 if(!db)return json({ok:false,code:"D1_BINDING_MISSING",error:"Preview D1 source storage is not configured."},503);
 try{
  const source=await db.prepare("SELECT id,url,title,kind,status,connector,embed_url FROM universal_video_sources WHERE id = ? LIMIT 1").bind(params.id).first<any>();
  if(!source)return json({ok:false,code:"SOURCE_NOT_FOUND",error:"Không tìm thấy nguồn trong D1."},404);
  if(source.status!=="ready")return json({ok:false,code:source.status==="authorization_required"?"AUTHORIZATION_REQUIRED":"CONNECTOR_REQUIRED",error:source.status==="authorization_required"?"Nguồn này cần connector Telegram được cấp quyền. Hãy thêm bot vào nhóm/kênh hoặc kết nối tài khoản được phép.":"URL này cần connector nền tảng trước khi có thể phát."},409);
  if(source.connector==="html5"||source.connector==="hls"){
   const parsed=new URL(String(source.url));
   if(parsed.protocol!=="https:")return json({ok:false,code:"UNSAFE_PLAYBACK_URL",error:"Nguồn phát không dùng HTTPS."},409);
   return json({ok:true,mode:"unified",kind:source.connector,url:source.url,title:source.title});
  }
  if(["youtube","vimeo","dailymotion"].includes(String(source.connector))&&source.embed_url){
   const embed=new URL(String(source.embed_url));
   const allowed:Record<string,string>={youtube:"www.youtube-nocookie.com",vimeo:"player.vimeo.com",dailymotion:"www.dailymotion.com"};
   if(embed.protocol!=="https:"||embed.hostname!==allowed[String(source.connector)])return json({ok:false,code:"UNSAFE_EMBED_URL",error:"Embed URL không thuộc host được phép."},409);
   return json({ok:true,mode:"unified",kind:"embed",url:source.embed_url,title:source.title});
  }
  return json({ok:false,code:"PLAYER_ADAPTER_MISSING",error:"Chưa có adapter phát tương thích cho nguồn này."},409);
 }catch(e){return json({ok:false,code:"PLAYER_LOOKUP_FAILED",error:"Không truy vấn được nguồn phát từ D1.",detail:String(e)},503);}
};
