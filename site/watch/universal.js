const params=new URLSearchParams(location.search),id=params.get("id"),root=document.querySelector("#player"),title=document.querySelector("#title"),status=document.querySelector("#status");
function fail(message){root.replaceChildren();const p=document.createElement("p");p.className="error";p.textContent=message;root.append(p);status.textContent=message;}
async function run(){
 if(!id){fail("Thiếu source ID.");return;}
 try{
  const response=await fetch("/api/sources/"+encodeURIComponent(id)+"/play",{cache:"no-store"}),data=await response.json();
  if(!response.ok||!data.ok)throw new Error(data.error||"Không thể phát nguồn.");
  title.textContent=data.title||"Video";
  if(data.kind==="html5"||data.kind==="hls"){
   const video=document.createElement("video");video.controls=true;video.playsInline=true;video.preload="metadata";video.src=data.url;root.replaceChildren(video);
   status.textContent="Unified Player · "+(data.kind==="hls"?"HLS":"HTML5")+" · phát trực tiếp từ nguồn đã nhập.";
  }else if(data.kind==="embed"){
   const frame=document.createElement("iframe");frame.src=data.url;frame.title=data.title||"Video";frame.allow="autoplay; encrypted-media; picture-in-picture; fullscreen";frame.allowFullscreen=true;frame.referrerPolicy="no-referrer";frame.sandbox="allow-scripts allow-same-origin allow-presentation";root.replaceChildren(frame);
   status.textContent="Unified Player · official embed adapter.";
  }else throw new Error("Định dạng nguồn chưa hỗ trợ.");
 }catch(e){fail(e.message);}
}
run();