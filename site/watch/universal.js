const params=new URLSearchParams(location.search),id=params.get("id"),root=document.querySelector("#player"),title=document.querySelector("#title"),status=document.querySelector("#status");
function fail(message){root.replaceChildren();const p=document.createElement("p");p.className="error";p.textContent=message;root.append(p);status.textContent=message;}
function playCandidate(candidate){
 root.replaceChildren();
 if(candidate.kind==="media"){
  const video=document.createElement("video");video.controls=true;video.playsInline=true;video.preload="metadata";video.src=candidate.url;root.append(video);
  status.textContent="Unified Player · "+String(candidate.mediaType||"video").toUpperCase()+" · nguồn trực tiếp. Nhấn Play để phát.";
 }else if(candidate.kind==="embed"){
  const frame=document.createElement("iframe");frame.src=candidate.url;frame.title=candidate.title||"Video nhúng";frame.allow="autoplay; encrypted-media; picture-in-picture; fullscreen";frame.allowFullscreen=true;frame.referrerPolicy="strict-origin-when-cross-origin";frame.loading="eager";frame.setAttribute("sandbox","allow-scripts allow-same-origin allow-presentation allow-forms");root.append(frame);
  status.textContent="Unified Player · iframe nhúng. Việc phát phụ thuộc chính sách nhúng của website nguồn.";
 }
}
async function resolvePage(url){
 const response=await fetch("/api/resolve",{method:"POST",headers:{"Content-Type":"application/json"},credentials:"same-origin",body:JSON.stringify({url})});
 const data=await response.json().catch(()=>({}));
 if(!response.ok||!data.ok)throw new Error(data.error||"Không phân tích được trang nguồn.");
 return data;
}
async function run(){
 if(!id){fail("Thiếu source ID.");return;}
 try{
  const response=await fetch("/api/sources/"+encodeURIComponent(id)+"/play",{cache:"no-store"}),data=await response.json();
  if(!response.ok||!data.ok)throw new Error(data.error||"Không thể mở nguồn.");
  title.textContent=data.title||"Video";
  if(data.kind==="page"){
   status.textContent="Đang quét HTML công khai và metadata video…";
   const result=await resolvePage(data.url),candidates=Array.isArray(result.candidates)?result.candidates:[];
   if(!candidates.length){fail(result.note||"Không tìm thấy video công khai. Trang JavaScript/login/DRM cần adapter riêng.");return;}
   root.replaceChildren();
   const list=document.createElement("div");list.className="candidate-list";
   for(const candidate of candidates){
    const row=document.createElement("div");row.className="candidate-row";
    const label=document.createElement("span");label.textContent=(candidate.title||"Video")+" · "+(candidate.kind==="embed"?"PLAYER NHÚNG":String(candidate.mediaType||"VIDEO").toUpperCase());
    const button=document.createElement("button");button.type="button";button.textContent="PHÁT";button.addEventListener("click",()=>playCandidate(candidate));
    row.append(label,button);list.append(row);
   }
   root.append(list);status.textContent="Tìm thấy "+candidates.length+" nguồn video. Chọn PHÁT để mở trong khung player.";
   if(candidates.length===1)playCandidate(candidates[0]);
  }else if(data.kind==="html5"||data.kind==="hls")playCandidate({kind:"media",url:data.url,mediaType:data.kind,title:data.title});
  else if(data.kind==="embed")playCandidate({kind:"embed",url:data.url,title:data.title});
  else throw new Error("Định dạng nguồn chưa hỗ trợ.");
 }catch(e){fail(e.message);}
}
run();
