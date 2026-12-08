interface Env { UNIVERSAL_SOURCES?: KVNamespace }
type Source = { id:string; url:string; host:string; title:string; kind:string; status:string; playbackMode:string; createdAt:string; connector:string; embedUrl?:string; privateInvite?:boolean; };
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
function safeUrl(value:unknown):URL|null {
 if(typeof value!=="string"||value.length>2048)return null;
 try{
  const u=new URL(value.trim());
  if(u.protocol!=="https:"||u.username||u.password||u.port||u.hash)return null;
  const h=u.hostname.toLowerCase();
  if(h==="localhost"||h.endsWith(".localhost")||h.endsWith(".local")||h.endsWith(".internal")||/^\d+(?:\.\d+){3}$/.test(h)||h.includes(":"))return null;
  if([...u.searchParams.keys()].some(k=>/^(token|access_token|api_key|key|secret|password|auth)$/i.test(k)))return null;
  return u;
 }catch{return null;}
}
function classify(u:URL){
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
 let kind="webpage";
 if(/\.(json|xml|php)$/.test(p)||/\/api(?:\/|$)/.test(p))kind="api-endpoint";
 else if(/(list|category|categories|movie-category|the-loai|all)(?:[-_/]|$)/.test(p))kind="category-page";
 else if(/(channel|channels|user|profile)(?:[-_/]|$)/.test(p))kind="channel-page";
 else if(/(playlist|collection|series|episodes)(?:[-_/]|$)/.test(p))kind="playlist-page";
 else if(/(watch|video|clip|movie|vod|detail)(?:[-_/]|$)/.test(p))kind="video-page";
 return {kind,connector:"universal-resolver",status:"scan_ready",playbackMode:"unified"};
}
async function list(env:Env):Promise<Source[]>{if(!env.UNIVERSAL_SOURCES)return [];return await env.UNIVERSAL_SOURCES.get("sources:index","json") as Source[]||[];}
export const onRequestGet=async({env}:{env:Env})=>{
 if(!env.UNIVERSAL_SOURCES)return json({ok:false,error:"Preview source storage is not configured."},503);
 const sources=await list(env),items=sources.map(({url,embedUrl,...item})=>item);
 const ready=sources.filter(x=>x.status==="ready"||x.status==="scan_ready").length;
 return json({ok:true,total:sources.length,ready,items});
};
export const onRequestPost=async({request,env}:{request:Request;env:Env})=>{
 if(!env.UNIVERSAL_SOURCES)return json({ok:false,error:"Preview source storage is not configured."},503);
 if(request.headers.get("Origin")!==new URL(request.url).origin)return json({ok:false,error:"Same-origin request required."},403);
 let body:any;try{body=await request.json();}catch{return json({ok:false,error:"Invalid JSON."},400);}
 if(body?.authorized!==true)return json({ok:false,error:"Confirm that you own this source or have permission to access and play it."},400);
 const url=safeUrl(body.url);if(!url)return json({ok:false,error:"Only safe HTTPS URLs without embedded credentials or token query parameters are accepted."},400);
 const resolution=body.kind==="embed"?{kind:"embed",connector:"external-embed",status:"ready",playbackMode:"unified",embedUrl:url.href}:classify(url),sources=await list(env),existing=sources.find(s=>s.url===url.href);
 if(existing)return json({ok:true,duplicate:true,source:existing});
 if(sources.length>=250)return json({ok:false,error:"Preview source limit reached (250)."},429);
 const source:Source={id:crypto.randomUUID(),url:url.href,host:url.hostname.toLowerCase(),title:typeof body.title==="string"?body.title.trim().slice(0,120):url.pathname.split("/").filter(Boolean).pop()||url.hostname,...resolution,createdAt:new Date().toISOString()};
 const next=[source,...sources];await env.UNIVERSAL_SOURCES.put("sources:index",JSON.stringify(next));
 return json({ok:true,source,total:next.length},201);
};
