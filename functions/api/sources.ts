interface Env { UNIVERSAL_SOURCES?: KVNamespace; UNIVERSAL_SOURCES_DB?: D1Database }
type Source={id:string;url:string;host:string;title:string;kind:string;status:string;playbackMode:string;createdAt:string;connector:string;embedUrl?:string;privateInvite?:boolean};
type Resolution={kind:string;connector:string;status:string;playbackMode:string;embedUrl?:string;privateInvite?:boolean};
type Validation={url?:URL;code?:string;message?:string};
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
function safeUrl(value:unknown):Validation{
 if(typeof value!=="string"||!value.trim())return{code:"URL_EMPTY",message:"URL đang trống."};
 if(value.length>2048)return{code:"URL_TOO_LONG",message:"URL vượt quá 2.048 ký tự."};
 let u:URL;try{u=new URL(value.trim());}catch{return{code:"URL_INVALID",message:"URL không đúng định dạng. Cần nhập URL đầy đủ bắt đầu bằng https://."};}
 if(u.protocol!=="https:")return{code:"URL_SCHEME",message:"Chỉ chấp nhận HTTPS."};
 if(u.username||u.password)return{code:"URL_CREDENTIALS",message:"Không chấp nhận URL chứa thông tin đăng nhập."};
 if(u.port)return{code:"URL_PORT",message:"URL có cổng tùy chỉnh không được chấp nhận."};
 if(u.hash)return{code:"URL_FRAGMENT",message:"Bỏ phần #fragment khỏi URL rồi thử lại."};
 const h=u.hostname.toLowerCase();
 if(h==="localhost"||h.endsWith(".localhost")||h.endsWith(".local")||h.endsWith(".internal")||/^\d+(?:\.\d+){3}$/.test(h)||h.includes(":"))return{code:"URL_HOST_BLOCKED",message:"Tên máy chủ/IP nội bộ không được phép."};
 if([...u.searchParams.keys()].some(k=>/^(token|access_token|api_key|key|secret|password|auth)$/i.test(k)))return{code:"URL_SECRET_QUERY",message:"URL chứa tham số bí mật; hãy dùng connector bảo mật."};
 return{url:u};
}
function classify(u:URL):Resolution{
 const h=u.hostname.toLowerCase(),p=u.pathname.toLowerCase();
 if(/\.(mp4|webm|m4v|mov)$/.test(p))return{kind:"direct",connector:"html5",status:"ready",playbackMode:"unified"};
 if(/\.m3u8$/.test(p))return{kind:"hls",connector:"hls",status:"ready",playbackMode:"unified"};
 if(["youtube.com","www.youtube.com","youtu.be","m.youtube.com"].includes(h)){
  const id=h==="youtu.be"?u.pathname.slice(1):u.searchParams.get("v")||u.pathname.split("/").filter(Boolean).pop()||"";
  if(!/^[A-Za-z0-9_-]{6,20}$/.test(id))return{kind:"youtube",connector:"youtube",status:"connector_required",playbackMode:"unified"};
  return{kind:"embed",connector:"youtube",status:"ready",playbackMode:"unified",embedUrl:"https://www.youtube-nocookie.com/embed/"+id};
 }
 if(["vimeo.com","www.vimeo.com","player.vimeo.com"].includes(h)){
  const id=u.pathname.split("/").filter(Boolean).pop()||"";
  if(!/^\d{5,15}$/.test(id))return{kind:"vimeo",connector:"vimeo",status:"connector_required",playbackMode:"unified"};
  return{kind:"embed",connector:"vimeo",status:"ready",playbackMode:"unified",embedUrl:"https://player.vimeo.com/video/"+id};
 }
 if(["dailymotion.com","www.dailymotion.com","dai.ly"].includes(h)){
  const id=h==="dai.ly"?u.pathname.slice(1):u.pathname.split("/").filter(Boolean).pop()?.replace(/^video_?/,"")||"";
  if(!/^[A-Za-z0-9]{5,20}$/.test(id))return{kind:"dailymotion",connector:"dailymotion",status:"connector_required",playbackMode:"unified"};
  return{kind:"embed",connector:"dailymotion",status:"ready",playbackMode:"unified",embedUrl:"https://www.dailymotion.com/embed/video/"+id};
 }
 if(h==="t.me"||h==="telegram.me"){
  const parts=u.pathname.split("/").filter(Boolean),privateInvite=parts[0]?.startsWith("+")||parts[0]?.startsWith("joinchat");
  return{kind:"telegram",connector:"telegram-bot",status:"authorization_required",playbackMode:"unified",privateInvite};
 }
 if(/\/api\.php\/provide\/(vod|video)\/?$/.test(p)||/\/(vod|video)\.php$/.test(p)||/\/(api|rest)\/(vod|video)(\/|$)/.test(p)||/\/(vod|video)\/(index|list)(\.php)?$/i.test(p))
  return{kind:"video_catalog_api",connector:"cms-vod-api",status:"connector_required",playbackMode:"unified"};
 if(/\.(json|xml)$/.test(p)||/[?&](ac|action)=((list|videolist|detail))/i.test(u.search))
  return{kind:"video_catalog_api",connector:"generic-catalog-api",status:"connector_required",playbackMode:"unified"};
 return{kind:"webpage",connector:"platform-adapter",status:"connector_required",playbackMode:"unified"};
}
function rowToSource(row:any):Source{return{id:String(row.id),url:String(row.url),host:String(row.host),title:String(row.title),kind:String(row.kind),status:String(row.status),playbackMode:String(row.playback_mode),createdAt:String(row.created_at),connector:String(row.connector),...(row.embed_url?{embedUrl:String(row.embed_url)}:{}),...(row.private_invite?{privateInvite:true}:{})};}
function insertStatement(db:D1Database,s:Source){return db.prepare("INSERT INTO universal_video_sources (id,url,host,title,kind,status,playback_mode,connector,embed_url,private_invite,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(url) DO NOTHING").bind(s.id,s.url,s.host,s.title,s.kind,s.status,s.playbackMode,s.connector,s.embedUrl??null,s.privateInvite?1:0,s.createdAt);}
async function migrateLegacy(env:Env){
 const db=env.UNIVERSAL_SOURCES_DB;if(!db)throw new Error("D1_BINDING_MISSING");
 if(!env.UNIVERSAL_SOURCES)return;
 const legacy=await env.UNIVERSAL_SOURCES.get("sources:index","json") as any;
 if(!Array.isArray(legacy)||!legacy.length)return;
 const statements: D1PreparedStatement[]=[];
 for(const x of legacy){
  if(!x||typeof x.url!=="string"||typeof x.id!=="string")continue;
  const parsed=safeUrl(x.url);if(!parsed.url)continue;
  const s:Source={id:x.id,url:parsed.url.href,host:typeof x.host==="string"?x.host:parsed.url.hostname,title:typeof x.title==="string"?x.title:parsed.url.hostname,kind:typeof x.kind==="string"?x.kind:classify(parsed.url).kind,status:typeof x.status==="string"?x.status:classify(parsed.url).status,playbackMode:typeof x.playbackMode==="string"?x.playbackMode:"unified",connector:typeof x.connector==="string"?x.connector:classify(parsed.url).connector,createdAt:typeof x.createdAt==="string"?x.createdAt:new Date().toISOString(),...(typeof x.embedUrl==="string"?{embedUrl:x.embedUrl}:{}),...(x.privateInvite?{privateInvite:true}:{})};
  statements.push(insertStatement(db,s));
 }
 for(let i=0;i<statements.length;i+=100)await db.batch(statements.slice(i,i+100));
}
async function readSources(env:Env):Promise<Source[]>{
 const db=env.UNIVERSAL_SOURCES_DB;if(!db)throw new Error("D1_BINDING_MISSING");
 const {results}=await db.prepare("SELECT id,url,host,title,kind,status,playback_mode,connector,embed_url,private_invite,created_at FROM universal_video_sources ORDER BY created_at DESC").all();
 return (results||[]).map(rowToSource);
}
export const onRequestGet=async({env}:{env:Env})=>{
 try{if(!env.UNIVERSAL_SOURCES_DB)return json({ok:false,code:"D1_BINDING_MISSING",error:"Preview D1 storage is not bound."},503);
 await migrateLegacy(env);const sources=await readSources(env);
 return json({ok:true,total:sources.length,ready:sources.filter(s=>s.status==="ready").length,items:sources.map(({url,embedUrl,...item})=>item)});}
 catch(e){return json({ok:false,code:"SOURCE_READ_FAILED",error:"Không đọc được danh sách nguồn từ D1.",detail:String(e)},503);}
};
export const onRequestPost=async({request,env}:{request:Request;env:Env})=>{
 if(!env.UNIVERSAL_SOURCES_DB)return json({ok:false,code:"D1_BINDING_MISSING",error:"Preview D1 storage is not bound."},503);
 if(request.headers.get("Origin")!==new URL(request.url).origin)return json({ok:false,code:"ORIGIN_MISMATCH",error:"Same-origin request required."},403);
 let body:any;try{body=await request.json();}catch{return json({ok:false,code:"INVALID_JSON",error:"Request body không phải JSON hợp lệ."},400);}
 if(body?.authorized!==true)return json({ok:false,code:"AUTHORIZATION_REQUIRED",error:"Xác nhận mày có quyền truy cập và phát nguồn này."},400);
 const inputs:unknown[]=Array.isArray(body.urls)?body.urls:[body.url];
 if(!inputs.length)return json({ok:false,code:"EMPTY_BATCH",error:"Danh sách URL đang trống."},400);
 if(inputs.length>100)return json({ok:false,code:"BATCH_LIMIT",error:"Mỗi batch tối đa 100 URL."},413);
 try{
  await migrateLegacy(env);
  const parsed=inputs.map(input=>{const raw=typeof input==="string"?input:(input as any)?.url;const check=safeUrl(raw);return{raw:typeof raw==="string"?raw:"",check};});
  const unique=new Map<string,Source>(),results:Array<any>=new Array(inputs.length);
  parsed.forEach((p,i)=>{if(!p.check.url){results[i]={url:p.raw,ok:false,code:p.check.code,error:p.check.message};return;}
   const url=p.check.url.href;if(unique.has(url)){results[i]={url,ok:false,code:"DUPLICATE_IN_BATCH",error:"URL này xuất hiện nhiều lần trong cùng batch."};return;}
   const source:Source={id:crypto.randomUUID(),url,host:p.check.url.hostname.toLowerCase(),title:p.check.url.hostname,...classify(p.check.url),createdAt:new Date().toISOString()};
   unique.set(url,source);});
  const current=await env.UNIVERSAL_SOURCES_DB.prepare("SELECT COUNT(*) AS total FROM universal_video_sources").first<{total:number}>();
  const existingTotal=Number(current?.total||0);
  const candidates=[...unique.values()];
  const room=Math.max(0,250-existingTotal);
  const accepted=candidates.slice(0,room),overLimit=candidates.slice(room);
  for(const s of overLimit){const indexes=parsed.map((p,i)=>p.check.url?.href===s.url?i:-1).filter(i=>i>=0);for(const i of indexes)results[i]={url:s.url,ok:false,code:"SOURCE_LIMIT",error:"Đã đạt giới hạn 250 nguồn Preview."};}
  if(accepted.length){
   const insertResults=await env.UNIVERSAL_SOURCES_DB.batch(accepted.map(s=>insertStatement(env.UNIVERSAL_SOURCES_DB!,s)));
   const rows=await env.UNIVERSAL_SOURCES_DB.prepare("SELECT id,url,host,title,kind,status,playback_mode,connector,embed_url,private_invite,created_at FROM universal_video_sources WHERE url IN ("+accepted.map(()=>"?").join(",")+")").bind(...accepted.map(s=>s.url)).all();
   const stored=new Map((rows.results||[]).map((r:any)=>[String(r.url),rowToSource(r)]));
   const addedByUrl=new Map(accepted.map((s,i)=>[s.url,Number(insertResults[i]?.meta?.changes||0)>0]));
   for(const s of accepted){const saved=stored.get(s.url);if(!saved)throw new Error("D1_VERIFY_MISSING:"+s.url);
    const indexes=parsed.map((p,i)=>p.check.url?.href===s.url?i:-1).filter(i=>i>=0);
    for(const i of indexes){const added=addedByUrl.get(s.url)===true;results[i]={url:s.url,ok:true,duplicate:!added,source:saved};}
   }
  }
  const finalSources=await readSources(env),succeeded=results.filter(x=>x?.ok).length,failed=inputs.length-succeeded,added=accepted.filter(s=>results.find(x=>x?.url===s.url&&x.ok&&!x.duplicate)).length;
  return json({ok:failed===0,total:inputs.length,added,succeeded,failed,ready:finalSources.filter(s=>s.status==="ready").length,persistedTotal:finalSources.length,results},failed?207:200);
 }catch(e){return json({ok:false,code:"D1_BATCH_FAILED",error:"Batch chưa được xác nhận hoàn tất; không báo thành công.",detail:String(e)},503);}
};
