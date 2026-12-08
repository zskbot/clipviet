const $=id=>document.getElementById(id);
const root=$("source-rows"),status=$("source-status");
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
$("source-form").addEventListener("submit",async event=>{
 event.preventDefault();const url=$("source-url").value.trim();
 if(!$("source-authorized").checked){status.textContent="Cần xác nhận quyền truy cập và phát nguồn.";return;}
 status.textContent="Đang nhận diện URL…";
 try{const r=await fetch("/api/sources",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({url,authorized:true})});const d=await r.json();if(!r.ok||!d.ok)throw new Error(d.error||"HTTP "+r.status);status.textContent=d.duplicate?"Nguồn đã tồn tại.":d.source.status==="ready"?"Đã thêm nguồn và sẵn sàng phát.":"Đã nhận diện. Nguồn cần connector hoặc quyền truy cập bổ sung."; $("source-url").value="";await load();}
 catch(e){status.textContent="Không thêm được nguồn: "+e.message;}
});
load();