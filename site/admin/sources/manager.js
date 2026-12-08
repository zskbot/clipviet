const $=id=>document.getElementById(id);
const root=$("source-rows"),status=$("source-status"),batch=$("batch-results"),banner=$("success-banner"),submit=$("source-submit");
$("year").textContent=String(new Date().getFullYear());
function node(tag,text,className){const el=document.createElement(tag);if(text!==undefined)el.textContent=text;if(className)el.className=className;return el;}
function render(payload){
 const items=Array.isArray(payload.items)?payload.items:[];
 $("source-total").textContent=String(payload.total??items.length);
 $("source-ready").textContent=String(payload.ready??items.filter(x=>x.status==="ready").length);
 $("source-pending").textContent=String(items.length-(payload.ready??items.filter(x=>x.status==="ready").length));
 root.replaceChildren();
 if(!items.length){root.append(node("p","Chưa có nguồn nào. Dán URL đầu tiên để bắt đầu.","empty"));return;}
 for(const item of items){
  const row=node("article",undefined,"item"),info=node("div"),title=node("strong",item.title||item.host),detail=node("small",item.host+" · "+item.kind+" · "+new Date(item.createdAt).toLocaleString("vi-VN"));
  info.append(title,detail);
  const actions=node("div",undefined,"item-actions"),badge=node("span",String(item.status).replaceAll("_"," ").toUpperCase(),"state");badge.dataset.state=item.status;actions.append(badge);
  if(item.status==="ready"){const link=node("a","MỞ UNIFIED PLAYER");link.href="../../watch/universal.html?id="+encodeURIComponent(item.id);actions.append(link);}
  else actions.append(node("small",item.status==="authorization_required"?"Cần cấp quyền connector":"Cần connector nền tảng"));
  row.append(info,actions);root.append(row);
 }
}
async function load(){try{const r=await fetch("/api/sources",{cache:"no-store"}),d=await r.json();if(!r.ok||!d.ok)throw new Error(d.error||"HTTP "+r.status);render(d);}catch(e){root.replaceChildren(node("p","Không tải được nguồn: "+e.message,"empty"));}}
function parseUrls(markdown){
 const found=[];
 for(const raw of markdown.split(/\r?\n/)){
  const line=raw.trim().replace(/^\s*(?:[-*+]\s+|\d+[.)]\s+)/,"").trim();
  if(!line||line.startsWith("#"))continue;
  const match=line.match(/https?:\/\/[^\s<>]+/i);
  if(match)found.push(match[0].replace(/[),.;]+$/,""));
 }
 return [...new Set(found)];
}
function addBatchRow(url){
 const row=node("div",undefined,"batch-row");row.dataset.state="loading";
 const value=node("span",url),label=node("span","◌ ĐANG XỬ LÝ","batch-state");row.append(value,label);batch.append(row);
 return (state,message)=>{row.dataset.state=state;label.textContent=message;};
}
$("source-form").addEventListener("submit",async event=>{
 event.preventDefault();banner.hidden=true;batch.replaceChildren();
 if(!$("source-authorized").checked){status.textContent="Cần xác nhận quyền truy cập và phát nguồn.";return;}
 const urls=parseUrls($("source-urls").value);
 if(!urls.length){status.textContent="Chưa tìm thấy URL hợp lệ. Mỗi dòng cần có URL đầy đủ bắt đầu bằng https://.";return;}
 if(urls.length>100){status.textContent="Mỗi lượt hỗ trợ tối đa 100 URL.";return;}
 submit.disabled=true;status.textContent="Đang gửi batch "+urls.length+" URL…";
 const rows=urls.map(url=>({url,set:addBatchRow(url)}));
 try{
  const response=await fetch("/api/sources",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({urls,authorized:true})});
  let data;try{data=await response.json();}catch{throw new Error("API trả về dữ liệu không phải JSON (HTTP "+response.status+").");}
  if(!Array.isArray(data.results))throw new Error(data.error||"API không trả kết quả theo từng URL (HTTP "+response.status+").");
  const resultMap=new Map(data.results.map(item=>[item.url,item]));
  let succeeded=0,failed=0;
  for(const row of rows){
   const result=resultMap.get(new URL(row.url).href);
   if(!result){failed++;row.set("error","✕ API không trả kết quả cho URL này.");continue;}
   if(result.ok){succeeded++;row.set("success",result.duplicate?"✓ ĐÃ TỒN TẠI":"✓ ĐÃ GHI NHẬN · "+String(result.source?.status||"unknown").toUpperCase());}
   else{failed++;row.set("error","✕ "+(result.code||"API_ERROR")+" · "+(result.error||"Không thể xử lý URL."));}
  }
  status.textContent="Batch hoàn tất · "+succeeded+" thành công · "+failed+" lỗi.";
  banner.hidden=false;
  banner.textContent=failed===0?"Cập nhật thành công ✅ · "+succeeded+" URL đã được ghi nhận.":"Đã xử lý "+succeeded+"/"+urls.length+" URL · "+failed+" URL lỗi. Chỉ URL thành công được ghi nhận.";
 }catch(error){
  for(const row of rows)row.set("error","✕ "+error.message);
  status.textContent="Batch thất bại · Không xác nhận được dữ liệu lưu.";
  banner.hidden=false;banner.textContent="Không thể xác nhận lưu nguồn. Hãy tải lại danh sách trước khi gửi lại để tránh thêm trùng.";
 }finally{submit.disabled=false;await load();}
});
load();
