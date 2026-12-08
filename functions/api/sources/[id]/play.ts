interface Env { UNIVERSAL_SOURCES?: KVNamespace }
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
export const onRequestGet=async({params,env}:{params:{id:string};env:Env})=>{
 if(!env.UNIVERSAL_SOURCES)return json({ok:false,error:"Preview source storage is not configured."},503);
 const items=await env.UNIVERSAL_SOURCES.get("sources:index","json") as any[]||[];
 const source=items.find(x=>x.id===params.id);if(!source)return json({ok:false,error:"Source not found."},404);
 if(source.status!=="ready")return json({ok:false,error:source.status==="authorization_required"?"This source needs an authorized Telegram connector. Add the bot to the private group/channel or connect an account first.":"This URL needs a platform-specific connector before it can be played."},409);
 if(source.connector==="html5"||source.connector==="hls")return json({ok:true,mode:"unified",kind:source.connector,url:source.url,title:source.title});
 if(["youtube","vimeo","dailymotion"].includes(source.connector))return json({ok:true,mode:"unified",kind:"embed",url:source.embedUrl,title:source.title});
 return json({ok:false,error:"No compatible playback adapter is available."},409);
};
