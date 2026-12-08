interface Env { UNIVERSAL_SOURCES?: KVNamespace }
type Source = { id:string; url:string; host:string; title:string; kind:string; status:string; playbackMode:string; createdAt:string; connector:string; embedUrl?:string; privateInvite?:boolean; };
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
type Resolution={kind:string;connector:string;status:string;playbackMode:string;embedUrl?:string;privateInvite?:boolean};
type Validation={url?:URL;code?:string;message?:string};
function safeUrl(value:unknown):Validation {
 if(typeof value!=="string"||!value.trim())return {code:"URL_EMPTY",message:"URL đang trống."};
 if(value.length>2048)return {code:"URL_TOO_LONG",message:"URL vượt quá 2.048 ký tự."};
 let u:URL;try{u=new URL(value.trim());}catch{return {code:"URL_INVALID",message:"URL không đúng định dạng. Cần nhập URL đầy đủ, ví dụ https://example.com/video."};}
 if(u.protocol!=="https:")return {code:"URL_SCHEME",message:"Chỉ chấp nhận HTTPS; HTTP không được phép."};
 if(u.username||u.password)return {code:"URL_CREDENTIALS",message:"Không chấp nhận URL chứa tên đăng nhập hoặc mật khẩu."};
 if(u.port)return {code:"URL_PORT",message:"URL có cổng tùy chỉnh không được chấp nhận."};
 if(u.hash)return {code:"URL_FRAGMENT",message:"Bỏ phần #fragment khỏi URL rồi thử lại."};
 const h=u.hostname.toLowerCase();
 if(h==="localhost"||h.endsWith(".localhost")||h.endsWith(".local")||h.endsWith(".internal")||/^\d+(?:\.\d+){3}$/.test(h)||h.includes(":"))return {code:"URL_HOST_BLOCKED",message:"Tên máy chủ/IP nội bộ không được phép."};
 if([...u.searchParams.keys()].some(k=>/^(token|access_token|api_key|key|secret|password|auth)$/i.test(k)))return {code:"URL_SECRET_QUERY",message:"URL chứa tham số bí mật; hãy dùng connector bảo mật thay vì dán token vào URL."};
 return {url:u};
}
function classify(u:URL):Resolution {
 const h=u.hostname.toLowerCase(),p=u.pathname.toLowerCase();
 if(/\.(mp4|webm|m4v|mov)$/.test(p))return {kind:"direct",connector:"html5",status:"ready",playbackMode:"unified"};
 if(/\.m3u8$/.test(p))return {kind:"hls",connector:"hls",status:"ready",playbackMode:"unified"};
 if(["youtube.com","www.youtube.com","youtu.be","m.youtube.com"].includes(h)){
  const id=h==="youtu.be"?u.pathname.slice(1):u.searchParams.get("v")||u.pathname.split("/").filter(Boolean).pop()||"";
  if(!/^[A-Za-z0-9_-]{6,20}$/.test(id))return {kind:"youtube",connector:"youtube",status:"connector_required",playbackMode:"unified"};
  return {kind:"embed",connector:"youtube",status:"ready",playbackMode:"unified",embedUrl:"https://www.youtube-nocookie.com/embed/"+id};
 }
 if(["vimeo.com","www.vimeo.com","player.vimeo.com"].includes(h)){
  const id=u.pathname.split("/").filter(Boolean).pop()||"";
  if(!/^\d{5,15}$/.test(id))return {kind:"vimeo",connector:"vimeo",status:"connector_required",playbackMode:"unified"};
  return {kind:"embed",connector:"vimeo",status:"ready",playbackMode:"unified",embedUrl:"https://player.vimeo.com/video/"+id};
 }
 if(["dailymotion.com","www.dailymotion.com","dai.ly"].includes(h)){
  const id=h==="dai.ly"?u.pathname.slice(1):u.pathname.split("/").filter(Boolean).pop()?.replace(/^video_?/,"")||"";
  if(!/^[A-Za-z0-9]{5,20}$/.test(id))return {kind:"dailymotion",connector:"dailymotion",status:"connector_required",playbackMode:"unified"};
  return {kind:"embed",connector:"dailymotion",status:"ready",playbackMode:"unified",embedUrl:"https://www.dailymotion.com/embed/video/"+id};
 }
 if(h==="t.me"||h==="telegram.me"){
  const parts=u.pathname.split("/").filter(Boolean),privateInvite=parts[0]?.startsWith("+")||parts[0]?.startsWith("joinchat");
  return {kind:"telegram",connector:"telegram-bot",status:"authorization_required",playbackMode:"unified",privateInvite};
 }
 if(/\/api\.php\/provide\/(vod|video)\/?$/.test(p)||/\/(vod|video)\.php$/.test(p)||/\/(api|rest)\/(vod|video)(\/|$)/.test(p)){
  return {kind:"video_catalog_api",connector:"cms-vod-api",status:"connector_required",playbackMode:"unified"};
 }
 if(/\.(json|xml)$/.test(p)||/[?&](ac|action)=((list|videolist|detail))/i.test(u.search)){
  return {kind:"video_catalog_api",connector:"generic-catalog-api",status:"connector_required",playbackMode:"unified"};
 }
 return {kind:"webpage",connector:"platform-adapter",status:"connector_required",playbackMode:"unified"};
}
async function list(env:Env):Promise<Source[]>{if(!env.UNIVERSAL_SOURCES)return [];return await env.UNIVERSAL_SOURCES.get("sources:index","json") as Source[]||[];}
export const onRequestGet=async({env}:{env:Env})=>{
 if(!env.UNIVERSAL_SOURCES)return json({ok:false,error:"Preview source storage is not configured."},503);
 const sources=await list(env),safeItems=sources.map(({url,embedUrl,...item})=>item);
 return json({ok:true,total:sources.length,ready:sources.filter(x=>x.status==="ready").length,items:safeItems});
};
export const onRequestPost=async({request,env}:{request:Request;env:Env})=>{
 if(!env.UNIVERSAL_SOURCES)return json({ok:false,error:"Preview source storage is not configured."},503);
 if(request.headers.get("Origin")!==new URL(request.url).origin)return json({ok:false,error:"Same-origin request required."},403);
 let body:any;try{body=await request.json();}catch{return json({ok:false,error:"Invalid JSON."},400);}
 if(body?.authorized!==true)return json({ok:false,error:"Confirm that you own this source or have permission to access and play it."},400);
 const batch=Array.isArray(body.urls),inputs:unknown[]=batch?body.urls:[body.url];
 if(inputs.length===0)return json({ok:false,error:"Danh sách URL đang trống."},400);
 if(inputs.length>100)return json({ok:false,error:"Mỗi batch tối đa 100 URL."},413);
 const sources=await list(env),known=new Map(sources.map(s=>[s.url,s]));
 const results:Array<{url:string;ok:boolean;duplicate?:boolean;source?:Source;code?:string;error?:string}>=[];
 let added=0;
 for(const input of inputs){
  const raw=typeof input==="string"?input:((input as any)?.url);
  const checked=safeUrl(raw);
  if(!checked.url){results.push({url:typeof raw==="string"?raw:"",ok:false,code:checked.code,error:checked.message});continue;}
  const url=checked.url.href,existing=known.get(url);
  if(existing){results.push({url,ok:true,duplicate:true,source:existing});continue;}
  if(sources.length+added>=250){results.push({url,ok:false,code:"SOURCE_LIMIT",error:"Đã đạt giới hạn 250 nguồn Preview."});continue;}
  const source:Source={id:crypto.randomUUID(),url,host:checked.url.hostname.toLowerCase(),title:checked.url.hostname,...classify(checked.url),createdAt:new Date().toISOString()};
  known.set(url,source);sources.unshift(source);added++;
  results.push({url,ok:true,source});
 }
 if(added){
  try{await env.UNIVERSAL_SOURCES.put("sources:index",JSON.stringify(sources));}
  catch(error){return json({ok:false,error:"Không thể ghi batch vào KV.",code:"KV_WRITE_FAILED",detail:String(error),results:results.map(r=>r.source?{url:r.url,ok:false,code:"KV_WRITE_FAILED",error:"KV không xác nhận lưu nguồn."}:r)} ,503);}
 }
 const succeeded=results.filter(r=>r.ok).length,failed=results.length-succeeded;
 return json({ok:failed===0, total:results.length, added, succeeded, failed, ready:sources.filter(s=>s.status==="ready").length, results},failed?207:200);
};
