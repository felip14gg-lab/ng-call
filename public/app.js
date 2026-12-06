const $ = s => document.querySelector(s);
let me=null, communities=[], currentCommunity=null, socket=null, authMode="login";
let callRoom=null, localStream=null, screenStream=null, peers={};

function toast(msg){const t=$("#toast");t.textContent=msg;t.classList.add("show");setTimeout(()=>t.classList.remove("show"),2600)}
async function api(url, options={}) {
  const r=await fetch(url,{credentials:"same-origin",headers:{"Content-Type":"application/json",...(options.headers||{})},...options});
  const data=await r.json().catch(()=>({}));
  if(!r.ok) throw new Error(data.error||"Algo deu errado.");
  return data;
}
function showAuth(mode="login"){authMode=mode;$("#authScreen").classList.remove("hidden");$("#app").classList.add("hidden");$("#usernameField").classList.toggle("hidden",mode!=="register");$("#authTitle").textContent=mode==="login"?"Entre na conversa.":"Crie sua conta.";$("#authSubtitle").textContent=mode==="login"?"Faça login para encontrar seus grupos e amigos.":"Seu espaço com seus amigos começa aqui.";$("#authSubmit").innerHTML=mode==="login"?"Entrar <span>↗</span>":"Criar minha conta <span>↗</span>";$("#switchText").textContent=mode==="login"?"Ainda não tem conta?":"Já tem uma conta?";$("#switchAuth").textContent=mode==="login"?"Criar conta":"Fazer login";}
$("#switchAuth").onclick=()=>showAuth(authMode==="login"?"register":"login");
$("#authForm").onsubmit=async e=>{e.preventDefault();const body={email:$("#email").value.trim(),password:$("#password").value};if(authMode==="register")body.username=$("#username").value.trim();try{const d=await api("/api/"+(authMode==="login"?"login":"register"),{method:"POST",body:JSON.stringify(body)});me=d.user;await boot();}catch(err){toast(err.message)}};
async function boot(){if(!me)me=(await api("/api/me")).user;$("#authScreen").classList.add("hidden");$("#app").classList.remove("hidden");$("#sideName").textContent=me.username;$("#sideId").textContent=me.public_id;$("#sideAvatar").textContent=me.username[0].toUpperCase();$("#topAvatar").textContent=me.username[0].toUpperCase();await loadCommunities();connectSocket();const params=new URLSearchParams(location.search);if(params.get("invite")){await joinCommunity(params.get("invite"));history.replaceState({}, "", "/");}if(params.get("call"))startCall(params.get("call"));showPage("home");}
async function loadCommunities(){const d=await api("/api/communities");communities=d.communities;renderCommunities();}
function renderCommunities(){const list=$("#communityList");list.innerHTML="";communities.forEach(c=>{const b=document.createElement("button");b.className="community-link";b.textContent="▦  "+c.name;b.onclick=()=>openCommunity(c.id);list.append(b)});const html=communities.length?communities.map(c=>`<div class="community-card" data-id="${c.id}"><div class="community-symbol">▦</div><b>${esc(c.name)}</b><p>${esc(c.description||"Seu espaço com a galera.")}</p><small>${c.members} membro(s) · Abrir comunidade ↗</small></div>`).join(""):`<div class="empty-state"><div class="empty-icon">▦</div><h3>Nenhuma comunidade ainda</h3><p>Crie uma ou entre usando um convite.</p></div>`;$("#homeCommunities").innerHTML=html;$("#allCommunities").innerHTML=html;document.querySelectorAll(".community-card").forEach(el=>el.onclick=()=>openCommunity(Number(el.dataset.id)));}
function esc(s){return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
function showPage(page){["home","communities","meetings","community","friends"].forEach(p=>$("#"+p+"Page").classList.toggle("hidden",p!==page));$("#pageTitle").textContent=({home:"Início",communities:"Comunidades",meetings:"Reuniões",community:currentCommunity?.name||"Comunidade",friends:"Amigos"})[page];document.querySelectorAll(".nav-item").forEach(b=>b.classList.toggle("active",b.dataset.page===page));}
document.querySelectorAll(".nav-item,[data-page]").forEach(b=>b.onclick=()=>showPage(b.dataset.page));
function connectSocket(){if(socket)socket.disconnect();socket=io();socket.on("connect_error",e=>toast(e.message));socket.on("chat:new",m=>{if(currentCommunity&&m.community_id===currentCommunity.id)addMessage(m)});}
async function openCommunity(id){try{currentCommunity=communities.find(c=>c.id===id);if(!currentCommunity)return;$("#communityTitle").textContent=currentCommunity.name;$("#communityDescription").textContent=currentCommunity.description||"Um espaço privado para sua galera.";showPage("community");socket.emit("community:join",id);const [m,meet]=await Promise.all([api(`/api/communities/${id}/messages`),api(`/api/communities/${id}/meetings`)]);$("#messages").innerHTML="";m.messages.forEach(addMessage);renderMeetings(meet.meetings); }catch(e){toast(e.message)}}
function addMessage(m){const el=document.createElement("div");el.className="message";const d=new Date(m.created_at);el.innerHTML=`<b>${esc(m.username)} <small>${d.toLocaleString("pt-BR",{hour:"2-digit",minute:"2-digit"})}</small></b><p>${esc(m.body)}</p>`;$("#messages").append(el);$("#messages").scrollTop=$("#messages").scrollHeight;}
$("#chatForm").onsubmit=e=>{e.preventDefault();const body=$("#chatInput").value.trim();if(body&&currentCommunity){socket.emit("chat:send",{communityId:currentCommunity.id,body});$("#chatInput").value="";}};
function renderMeetings(items){$("#meetingList").innerHTML=items.length?items.map(m=>`<div class="meeting-item"><b>${esc(m.title)}</b><small>${new Date(m.starts_at).toLocaleString("pt-BR",{dateStyle:"short",timeStyle:"short"})}</small></div>`).join(""):`<p style="color:#777;font-size:12px;padding:10px">Nenhuma reunião marcada.</p>`;}
function modal(html){$("#modalContent").innerHTML=html;$("#modal").classList.remove("hidden");}
function closeModal(){$("#modal").classList.add("hidden");}
$("#closeModal").onclick=closeModal;$("#modal").onclick=e=>{if(e.target.id==="modal")closeModal()};
function createCommunityModal(){modal(`<h2>Criar comunidade</h2><p>Um espaço para conversar e fazer chamadas com sua galera.</p><form id="communityForm"><div class="field"><label>Nome da comunidade</label><input id="cName" required maxlength="60" placeholder="Ex: Minha galera"></div><div class="field"><label>Descrição (opcional)</label><input id="cDesc" maxlength="180" placeholder="Sobre o que é o grupo?"></div><button class="primary full">Criar comunidade ↗</button></form>`);$("#communityForm").onsubmit=async e=>{e.preventDefault();try{const d=await api("/api/communities",{method:"POST",body:JSON.stringify({name:$("#cName").value,description:$("#cDesc").value})});closeModal();await loadCommunities();openCommunity(d.community.id);toast("Comunidade criada!");}catch(e){toast(e.message)}}}
$("#newCommunity").onclick=$("#createFromHome").onclick=$("#createCommunityBtn").onclick=createCommunityModal;
async function joinCommunity(code){try{const d=await api("/api/join/"+encodeURIComponent(code),{method:"POST"});await loadCommunities();openCommunity(d.community.id);toast("Você entrou na comunidade!");}catch(e){toast(e.message)}}
function joinModal(){modal(`<h2>Entrar por convite</h2><p>Cole o código ou o link de convite que recebeu.</p><form id="joinForm"><div class="field"><label>Link ou código</label><input id="inviteCode" required placeholder="https://seusite.onrender.com/?invite=..."></div><button class="primary full">Entrar na comunidade ↗</button></form>`);$("#joinForm").onsubmit=e=>{e.preventDefault();let v=$("#inviteCode").value.trim();try{if(v.includes("invite="))v=new URL(v).searchParams.get("invite")}catch{}closeModal();joinCommunity(v)}}
$("#joinFromHome").onclick=joinModal;
function scheduleModal(){if(!currentCommunity){toast("Abra uma comunidade primeiro.");return}modal(`<h2>Agendar reunião</h2><p>Marque um horário para todo mundo se organizar.</p><form id="meetingForm"><div class="field"><label>Nome da reunião</label><input id="meetingTitle" required maxlength="100" placeholder="Ex: Jogatina de sexta"></div><div class="field"><label>Data e horário</label><input id="meetingDate" type="datetime-local" required></div><button class="primary full">Agendar reunião ↗</button></form>`);$("#meetingForm").onsubmit=async e=>{e.preventDefault();try{await api(`/api/communities/${currentCommunity.id}/meetings`,{method:"POST",body:JSON.stringify({title:$("#meetingTitle").value,startsAt:new Date($("#meetingDate").value).toISOString()})});closeModal();openCommunity(currentCommunity.id);toast("Reunião agendada!")}catch(e){toast(e.message)}}}
$("#scheduleFromHome").onclick=()=>{if(!communities.length)return toast("Crie uma comunidade primeiro.");openCommunity(communities[0].id).then(scheduleModal)};
$("#scheduleInCommunity").onclick=scheduleModal;
$("#copyInvite").onclick=$("#copyInvite2").onclick=()=>{if(!currentCommunity)return;copyText(location.origin+"/?invite="+currentCommunity.invite_code)};
function copyText(s){navigator.clipboard?.writeText(s).then(()=>toast("Link copiado!")).catch(()=>toast(s));}
$("#friendsNav").onclick=()=>{showPage("friends");loadFriends()};
async function loadFriends(){
 try {
  const d=await api("/api/friends");
  const list=$("#friendsList");
  list.innerHTML=d.friends.length?d.friends.map(f=>{
   const incoming=f.status==="pending" && Number(f.requester_id)!==Number(me.id);
   const status=f.status==="accepted"?"Amigo":incoming?"Pedido recebido":"Pedido enviado";
   return `<div class="community-card friend-card"><div class="community-symbol">♧</div><b>${esc(f.username)}</b><p>${esc(f.public_id)}</p><small>${status}</small>${incoming?`<button class="primary friend-accept" data-accept="${f.id}">Aceitar pedido</button>`:""}</div>`;
  }).join(""):`<div class="empty-state"><h3>Você ainda não tem amigos</h3><p>Adicione alguém pelo nome de usuário ou ID VRTX.</p></div>`;
  list.querySelectorAll("[data-accept]").forEach(button=>button.onclick=async()=>{
   button.disabled=true;button.textContent="Aceitando...";
   try {
    await api("/api/friends/"+encodeURIComponent(button.dataset.accept)+"/accept",{method:"POST"});
    await loadFriends();
    toast("Pedido aceito! Vocês agora são amigos.");
   } catch(error) {
    button.disabled=false;button.textContent="Aceitar pedido";
    toast(error.message);
   }
  });
 } catch(error) { toast(error.message); }
}
function addFriendModal(){modal(`<h2>Adicionar amigo</h2><p>Pesquise pelo nome de usuário ou ID VRTX.</p><form id="friendSearchForm"><div class="field"><label>Usuário ou ID</label><input id="friendQuery" required minlength="2" placeholder="ex: vtx_1234 ou felipe"></div><button class="primary full">Pesquisar</button></form><div id="friendResults"></div>`);$("#friendSearchForm").onsubmit=async e=>{e.preventDefault();try{const d=await api("/api/users/search?q="+encodeURIComponent($("#friendQuery").value));const box=$("#friendResults");box.innerHTML=d.users.length?d.users.map(u=>`<div class="meeting-item"><b>${esc(u.username)}</b><small>${esc(u.public_id)}</small><button class="secondary" data-add="${esc(u.public_id)}">Adicionar</button></div>`).join(""):"<p>Nenhum usuário encontrado.</p>";box.querySelectorAll("[data-add]").forEach(b=>b.onclick=async()=>{try{const r=await api("/api/friends/request",{method:"POST",body:JSON.stringify({publicId:b.dataset.add})});toast(r.message);b.disabled=true;b.textContent="Enviado"}catch(e){toast(e.message)}})}catch(e){toast(e.message)}}}
$("#addFriendBtn").onclick=addFriendModal;
$("#logout").onclick=async()=>{await api("/api/logout",{method:"POST"});me=null;showAuth("login")};

function newRoom(){return "vtx-"+Math.random().toString(36).slice(2,10)}
function startCall(room=newRoom()){callRoom=room;$("#callRoomName").textContent=room;$("#callScreen").classList.remove("hidden");$("#videoGrid").innerHTML=`<div class="call-placeholder"><div class="call-avatar">ng</div><h2>Conectando sua sala...</h2><p>Compartilhe o link para chamar seus amigos.</p><button id="copyCallLink" class="secondary">Copiar link da call</button></div>`;$("#copyCallLink").onclick=()=>copyText(location.origin+"/?call="+room);history.replaceState({}, "", "/?call="+room);joinMedia().then(()=>socket.emit("call:join",room));}
$("#quickCall").onclick=$("#communityCall").onclick=()=>startCall();
async function joinMedia(){try{localStream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true},video:false});addVideo("Você",localStream,true);}catch(e){toast("Microfone não disponível. Você pode entrar sem áudio.");}
 socket.off("call:peers");socket.off("call:peer-joined");socket.off("call:signal");socket.off("call:peer-left");
 socket.on("call:peers",ids=>ids.forEach(id=>makePeer(id,true)));
 socket.on("call:peer-joined",p=>makePeer(p.id,false));
 socket.on("call:signal",async({from,signal})=>{let pc=peers[from]||makePeer(from,false);try{if(signal.description){await pc.setRemoteDescription(signal.description);if(signal.description.type==="offer"){await pc.setLocalDescription(await pc.createAnswer());socket.emit("call:signal",{to:from,signal:{description:pc.localDescription}})}}else if(signal.candidate)await pc.addIceCandidate(signal.candidate)}catch(e){console.error(e)}});
 socket.on("call:peer-left",id=>{peers[id]?.close();delete peers[id];document.querySelector(`[data-peer="${id}"]`)?.remove()});
}
function makePeer(id,initiator){
 const pc=new RTCPeerConnection({iceServers:[{urls:"stun:stun.l.google.com:19302"}]});
 peers[id]=pc;
 (localStream?.getAudioTracks()||[]).forEach(t=>pc.addTrack(t,localStream));
 pc.addTransceiver("video",{direction:"sendrecv"});
 pc.onicecandidate=e=>{if(e.candidate)socket.emit("call:signal",{to:id,signal:{candidate:e.candidate}})};
 pc.ontrack=e=>{const stream=e.streams[0]||new MediaStream([e.track]);addVideo("Participante",stream,false,id)};
 pc.onnegotiationneeded=async()=>{try{if(!initiator && pc.signalingState!=="stable")return;await pc.setLocalDescription(await pc.createOffer());socket.emit("call:signal",{to:id,signal:{description:pc.localDescription}})}catch(e){console.error("Falha ao negociar mídia:",e)}};
 return pc;
}
function addVideo(name,stream,local,id="local"){let tile=document.querySelector(`[data-peer="${id}"]`);if(!tile){tile=document.createElement("div");tile.className="video-tile";tile.dataset.peer=id;$("#videoGrid").innerHTML=$("#videoGrid").querySelector(".call-placeholder")?"":$("#videoGrid").innerHTML;$("#videoGrid").append(tile)}tile.innerHTML=`<video autoplay playsinline ${local?"muted":""}></video><div class="video-label">${name}</div>`;tile.querySelector("video").srcObject=stream;}
async function toggleMic(){if(!localStream)return toast("Entre na call com o microfone permitido.");const t=localStream.getAudioTracks()[0];if(!t)return;t.enabled=!t.enabled;$("#toggleMic").classList.toggle("off",!t.enabled);$("#toggleMic small").textContent=t.enabled?"Microfone":"Microfone desligado";}
$("#toggleMic").onclick=toggleMic;
$("#toggleCamera").onclick=async()=>{try{if(!localStream)localStream=await navigator.mediaDevices.getUserMedia({audio:true,video:true});else if(!localStream.getVideoTracks().length){const s=await navigator.mediaDevices.getUserMedia({video:true});s.getVideoTracks().forEach(t=>{localStream.addTrack(t);Object.values(peers).forEach(p=>p.addTrack(t,localStream))})}else{const t=localStream.getVideoTracks()[0];t.enabled=!t.enabled;$("#toggleCamera").classList.toggle("off",!t.enabled)}}catch(e){toast("Câmera não disponível ou permissão negada.")}};
async function setScreenTrack(track){
 const entries=Object.entries(peers);
 for(const [peerId,pc] of entries){
  if(pc.signalingState==="closed")continue;
  let transceiver=pc.getTransceivers().find(t=>t.sender && t.receiver && t.receiver.track && t.receiver.track.kind==="video");
  if(!transceiver) transceiver=pc.addTransceiver("video",{direction:"sendrecv"});
  try {
   await transceiver.sender.replaceTrack(track);
   if(transceiver.direction!=="sendrecv") transceiver.direction="sendrecv";
  } catch(error) {
   console.error("Não foi possível enviar a tela para",peerId,error);
   toast("Não foi possível enviar a tela para um participante.");
  }
 }
}
$("#shareScreen").onclick=async()=>{
 try{
  if(!navigator.mediaDevices?.getDisplayMedia) throw new Error("Seu navegador não permite compartilhar a tela.");
  screenStream=await navigator.mediaDevices.getDisplayMedia({video:{frameRate:{ideal:24,max:30}},audio:false});
  const track=screenStream.getVideoTracks()[0];
  if(!track) throw new Error("Nenhuma tela foi selecionada.");
  addVideo("Sua tela",screenStream,true,"screen");
  await setScreenTrack(track);
  toast("Tela compartilhada com a chamada.");
  track.onended=async()=>{
   await setScreenTrack(null);
   document.querySelector('[data-peer="screen"]')?.remove();
   screenStream=null;
   toast("Compartilhamento encerrado.");
  };
 }catch(error){
  console.error("Erro ao compartilhar tela:",error);
  screenStream?.getTracks().forEach(t=>t.stop());
  screenStream=null;
  toast(error.message||"Não foi possível compartilhar a tela.");
 }
};
async function leaveCall(){if(callRoom)socket.emit("call:leave",callRoom);Object.values(peers).forEach(p=>p.close());peers={};localStream?.getTracks().forEach(t=>t.stop());screenStream?.getTracks().forEach(t=>t.stop());localStream=null;screenStream=null;callRoom=null;$("#callScreen").classList.add("hidden");history.replaceState({}, "", "/");}
$("#leaveCall").onclick=$("#closeCall").onclick=leaveCall;
(async()=>{try{await boot()}catch{showAuth("login")}})();
