interface Env { UNIVERSAL_SOURCES?: KVNamespace }
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
export const onRequestGet=async({params,env}:{params:{id:string};env:Env})=>{
 if(!env.UNIVERSAL_SOURCES)return json({ok:false,error:"Preview source storage is not configured."},503);
 const items=await env.UNIVERSAL_SOURCES.get("sources:index","json") as any[]||[];
 const source=items.find(x=>x.id===params.id);if(!source)return json({ok:false,error:"Source not found."},404);
 if(source.status==="authorization_required")return json({ok:false,error:"Nguồn Telegram cần connector đã được cấp quyền. Không thể đọc nhóm/kênh riêng tư nếu chưa được mời."},409);
 if(source.connector==="universal-resolver"||source.status==="scan_ready"||source.kind==="webpage"||source.kind==="unknown")
  return json({ok:true,mode:"unified",kind:"page",url:source.url,title:source.title||source.host});
 if(source.status!=="ready")return json({ok:false,error:"Nguồn này cần connector nền tảng trước khi phát."},409);
 if(source.connector==="html5"||source.connector==="hls")return json({ok:true,mode:"unified",kind:source.connector,url:source.url,title:source.title});
 if(["youtube","vimeo","dailymotion","external-embed"].includes(source.connector))return json({ok:true,mode:"unified",kind:"embed",url:source.embedUrl,title:source.title});
 return json({ok:false,error:"Chưa có adapter phát tương thích cho nguồn này."},409);
};
