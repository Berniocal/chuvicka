import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js";
import { getDatabase, ref, set, update, get, onValue, push, onChildAdded, remove, serverTimestamp, onDisconnect, runTransaction } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-database.js";

const $=id=>document.getElementById(id);
const show=(id,on=true)=>$(id).classList.toggle('hidden',!on);
const config={
  apiKey:"AIzaSyDs3JXVEver-fNjWINC_L2kMg9JoBCOtkw",authDomain:"chuvicka-87e23.firebaseapp.com",
  databaseURL:"https://chuvicka-87e23-default-rtdb.europe-west1.firebasedatabase.app",
  projectId:"chuvicka-87e23",storageBucket:"chuvicka-87e23.firebasestorage.app",
  messagingSenderId:"916750222483",appId:"1:916750222483:web:4b365e79b27f3eba207966"
};
const rtcCfg={iceServers:[{urls:"stun:stun.l.google.com:19302"},{urls:"stun:stun1.l.google.com:19302"}]};
const state={mode:'child',db:null,run:null,lock:null,awakeTimer:null,beepCtx:null};
const randomCode=()=>String(10000+crypto.getRandomValues(new Uint32Array(1))[0]%90000);
const uuid=()=>crypto.randomUUID();
const path=(r,s='')=>'babyMonitor/'+r.room+(s?'/'+s:'');
const db=()=>state.db??=(getDatabase(initializeApp(config)));
const alive=r=>state.run===r&&!r.stopped;
const peerAlive=(r,p)=>alive(r)&&r.peer===p&&!p.closed;
const say=(r,msg,detail='')=>{
  if(!alive(r))return;
  const status=$(r.mode==='child'?'connChild':'parentStatus');
  status.textContent=msg;
  status.classList.toggle('connection-warning',msg.startsWith('⚠'));
  $(r.mode==='child'?'childInfo':'parentInfo').textContent=detail;
};
function safeCode(value){const s=value.trim();if(!/^[A-Za-z0-9_-]{1,24}$/.test(s))throw Error('Zadej platný kód místnosti.');return s;}
function sub(r,unsub){if(alive(r))r.unsubs.push(unsub);else unsub();}
function peerSub(r,p,unsub){if(peerAlive(r,p))p.unsubs.push(unsub);else unsub();}
function interval(r,fn,ms){const id=setInterval(()=>{if(alive(r))fn();},ms);r.timers.push(id);return id;}
async function write(r,p,value){if(!alive(r))return;await set(ref(db(),path(r,p)),value);}
function callError(r,e){if(alive(r)){console.warn(e);say(r,'Spojení se nepodařilo',e.message||String(e));endRun(r,false);}}
function setMode(mode){if(state.run)return;state.mode=mode;for(const m of ['child','parent']){$(m+'Tab').classList.toggle('active',m===mode);show(m+'Panel',m===mode);}}
function setBusy(on){for(const id of ['childTab','parentTab','childRoom','parentRoom','mediaMode','startChild','joinParent'])$(id).disabled=on;for(const id of ['stopChild','stopParent'])$(id).disabled=!on;document.body.classList.toggle('monitoring',on);}
function begin(mode,room){if(state.run)return null;const r={mode,room,token:uuid(),unsubs:[],timers:[],peer:null,stream:null,owns:false,stopped:false,lastStatus:0,lost:false,everConnected:false};state.run=r;setBusy(true);startAwake();return r;}

async function holdScreen(){
  const r=state.run;
  if(!r||document.visibilityState!=='visible')return;
  const v=$('keepAwakeVideo');v.muted=true;
  if(v.paused)v.play().catch(()=>{});
  if('wakeLock'in navigator&&!state.lock&&!state.lockPending){
    state.lockPending=true;
    try{
      const lock=await navigator.wakeLock.request('screen');
      if(!alive(r)){await lock.release();return;}
      state.lock=lock;lock.addEventListener('release',()=>{if(state.lock===lock)state.lock=null;});
    }catch{}finally{state.lockPending=false;}
  }
  if(alive(r))$('awakeInfo').textContent=state.lock?'Ochrana proti automatickému uspání je aktivní.':!v.paused&&v.readyState>=2?'Běží záložní video proti uspání. Displej případně nastav, aby se automaticky nezamykal.':'Ochranu proti uspání se nepodařilo ověřit. Prodluž čas automatického uspání v nastavení zařízení.';
}
function startAwake(){holdScreen();clearInterval(state.awakeTimer);state.awakeTimer=setInterval(holdScreen,5000);}
function stopAwake(){$('blackScreenOverlay').classList.remove('warning');clearInterval(state.awakeTimer);state.awakeTimer=null;$('keepAwakeVideo').pause();const old=state.lock;state.lock=null;old?.release().catch(()=>{});$('awakeInfo').textContent='';$('blackScreenOverlay').classList.remove('active');}
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&state.run){holdScreen();if(state.run.mode==='parent')checkParent(state.run);}});

function disconnectBeep(){
  navigator.vibrate?.([350,120,350,120,600]);
  try{const ctx=state.beepCtx;if(!ctx||ctx.state!=='running')return;for(let i=0;i<3;i++){const o=ctx.createOscillator(),g=ctx.createGain(),t=ctx.currentTime+i*.27;o.frequency.value=650-i*100;g.gain.value=.001;o.connect(g).connect(ctx.destination);o.start(t);g.gain.exponentialRampToValueAtTime(.22,t+.02);g.gain.exponentialRampToValueAtTime(.001,t+.2);o.stop(t+.23);}}catch{}
}
function dimText(r){
  const overlay=$('blackScreenOverlay'),warning=r?.mode==='parent'&&r.health?.warning;
  overlay.classList.toggle('warning',!!warning);
  $('blackScreenText').textContent=warning?r.health.title+'\n'+r.health.detail+'\nKlepnutím se vrátíš.':r?.mode==='child'?'Chůvička běží • kamera / mikrofon podle zvoleného režimu\nKlepnutím se vrátíš.':r?.health?.key==='healthy'?'Chůvička běží • příjem obrazu / zvuku\nKlepnutím se vrátíš.':'Čekám na živý přenos.\nKlepnutím se vrátíš.';
}
function parentHealth(r,key,title,detail,warning=false,alarm=false){
  if(!alive(r)||r.mode!=='parent')return;
  const changed=r.health?.key!==key;
  r.health={key,title,detail,warning};
  say(r,title,detail);
  if(warning&&changed){
    // Make the warning visible even if sound or vibration is blocked.
    $('blackScreenOverlay').classList.remove('active');
    if(alarm)disconnectBeep();
  }
  dimText(r);
}
function markLost(r,reason){
  if(!alive(r))return;r.lost=true;
  parentHealth(r,'connection','⚠ Spojení přerušeno',reason,true,true);
  show('remoteVideoParent',false);show('parentVideoInfo',false);show('playMedia',false);
}
function clearPeerMedia(){for(const id of ['remoteVideoParent','remoteAudioParent']){const el=$(id);el.pause();el.srcObject=null;show(id,false);}show('playMedia',false);show('parentVideoInfo',false);show('parentVerifyBox',false);}
function closePeer(r){
  const p=r.peer;if(!p)return;
  p.closed=true;r.peer=null;clearTimeout(p.timeout);clearInterval(p.pingTimer);for(const off of p.unsubs){try{off();}catch{}}
  p.pc.ontrack=null;p.pc.onconnectionstatechange=null;p.pc.onicecandidate=null;p.pc.close();
  if(r.mode==='child'){show('childVerifyBox',false);$('childCapture').textContent=r.stream?'Kamera / mikrofon aktivní pouze na tomto zařízení.':'Kamera a mikrofon vypnuté.';}else clearPeerMedia();
}
function resetPeer(r,p,msg){
  if(!peerAlive(r,p))return;
  closePeer(r);if(r.mode==='child'){void runTransaction(ref(db(),path(r,'parentRequest')),v=>alive(r)&&v?.id===p.id?{...v,cancelled:true}:undefined).catch(()=>{});say(r,'Čekám na rodiče',msg);$('childCapture').textContent=r.stream?.getVideoTracks().length?'Kamera a mikrofon aktivní. Nepřenáším.':'Mikrofon aktivní. Nepřenáším.';}
  else{markLost(r,msg);endRun(r,false);}
}
async function verificationCode(offer,answer,id){
  const buf=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(id+'\n'+offer.sdp+'\n'+answer.sdp));
  return String(new DataView(buf).getUint32(0)%1000000).padStart(6,'0');
}
function newPeer(r,id){
  closePeer(r);
  const pc=new RTCPeerConnection(rtcCfg);
  const p={pc,id,unsubs:[],pending:[],remote:false,closed:false,approved:false,tracks:new Map(),unavailableSince:{},playError:{},attachedAt:{},lastFrameAt:Date.now(),lastMediaTime:-1};
  r.peer=p;
  const remoteRole=r.mode==='child'?'parent':'child';
  pc.onicecandidate=e=>{if(e.candidate&&peerAlive(r,p))push(ref(db(),path(r,'sessions/'+id+'/candidates/'+r.mode)),e.candidate.toJSON()).catch(console.warn);};
  peerSub(r,p,onChildAdded(ref(db(),path(r,'sessions/'+id+'/candidates/'+remoteRole)),snap=>{
    if(!peerAlive(r,p))return;const c=snap.val();if(!c)return;
    if(!p.remote)p.pending.push(c);else pc.addIceCandidate(c).catch(console.warn);
  }));
  pc.onconnectionstatechange=()=>{
    if(!peerAlive(r,p))return;
    if(pc.connectionState==='connected'){r.everConnected=true;p.connected=true;p.disconnectedAt=0;if(p.approved){if(r.mode==='child')say(r,'Rodič připojen','Přímý přenos je aktivní.');else refreshParent(r);}}
    else if(pc.connectionState==='disconnected'){p.disconnectedAt=Date.now();if(r.mode==='parent'&&p.approved)markLost(r,'Čekám na obnovení přímého spojení.');}
    else if(pc.connectionState==='failed'||pc.connectionState==='closed')resetPeer(r,p,'Přímé spojení selhalo. Zkus připojit obě zařízení znovu.');
  };
  p.timeout=setTimeout(()=>{if(peerAlive(r,p)&&!p.approved){if(r.mode==='child')void write(r,'sessions/'+p.id+'/decision',{approved:false,reason:'Vypršel čas ověření.'}).catch(()=>{});resetPeer(r,p,'Vypršel čas ověření spojení.');}},90000);
  return p;
}
async function remoteDescription(r,p,desc){
  if(!peerAlive(r,p))return;
  await p.pc.setRemoteDescription(desc);if(!peerAlive(r,p))return;p.remote=true;
  for(const candidate of p.pending.splice(0))await p.pc.addIceCandidate(candidate).catch(console.warn);
}

async function startChild(){
  if(state.run)return;
  let room;try{room=safeCode($('childRoom').value||randomCode());}catch(e){alert(e.message);return;}
  $('childRoom').value=room;const r=begin('child',room);if(!r)return;
  say(r,'Spouštím','Povol přístup ke kameře a mikrofonu.');
  try{
    const mode=$('mediaMode').value;
    const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:false,autoGainControl:true},video:mode==='audio'?false:{facingMode:{ideal:mode},width:{ideal:640,max:1280},height:{ideal:480,max:720},frameRate:{ideal:15,max:20}}});
    if(!alive(r)){stream.getTracks().forEach(t=>t.stop());return;}
    r.stream=stream;
    if(!stream.getAudioTracks().length||mode!=='audio'&&!stream.getVideoTracks().length)throw Error('Nepodařilo se získat vybrané zařízení.');
    if(mode!=='audio'){$('localPreview').srcObject=stream;show('localPreview');$('localPreview').play().catch(()=>{});}
    $('childCapture').textContent=mode==='audio'?'Mikrofon aktivní. Nepřenáším.':'Kamera a mikrofon aktivní. Nepřenáším.';
    for(const t of stream.getTracks())t.addEventListener('ended',()=>{if(alive(r)){say(r,'Přenos zastaven','Kamera nebo mikrofon přestaly fungovat.');endRun(r,false);}});
    const created=await runTransaction(ref(db(),path(r)),v=>v===null?{protocol:22,owner:r.token,createdAt:serverTimestamp(),status:{active:true,video:mode!=='audio',updatedAt:serverTimestamp()}}:undefined);
    if(!created.committed)throw Error('Místnost už existuje. Použij jiný kód.');
    if(!alive(r)){await runTransaction(ref(db(),path(r)),v=>v?.owner===r.token?null:undefined).catch(()=>{});return;}r.owns=true;
    r.disconnect=onDisconnect(ref(db(),path(r)));
    await r.disconnect.remove();if(!alive(r)){await r.disconnect.cancel().catch(()=>{});return;}
    sub(r,onValue(ref(db(),path(r,'parentRequest')),snap=>{
      if(!alive(r))return;const req=snap.val();
      if(!req||req.cancelled){if(r.peer&&(!req||r.peer.id===req.id)){closePeer(r);say(r,'Čekám na rodiče','Rodič se odpojil.');}return;}
      if(req.protocol!==22||typeof req.id!=='string'||!/^[a-f0-9-]{36}$/.test(req.id)||req.id===r.peer?.id||r.pendingIds?.has(req.id))return;
      if(r.peer){write(r,'sessions/'+req.id+'/decision',{approved:false,reason:'Jiný rodič se právě připojuje nebo už je připojen.'}).catch(()=>{});return;}
      r.pendingIds??=new Set();r.pendingIds.add(req.id);prepareChildPeer(r,req.id).catch(e=>{if(alive(r)){closePeer(r);say(r,'Čekám na rodiče',e.message);}});
    }));
    say(r,'Čekám na rodiče','Na rodičovském telefonu zadej kód '+room+'.');
  }catch(e){if(e.name==='NotAllowedError')e=Error('Povol kameru a mikrofon v prohlížeči. Pokud chceš jen zvuk, zvol Pouze zvuk.');callError(r,e);}
}
async function prepareChildPeer(r,id){
  const p=newPeer(r,id),pc=p.pc;
  // No camera or microphone track is attached until the local comparison is confirmed.
  const channel=pc.createDataChannel('monitor');
  const ping=()=>{if(peerAlive(r,p)&&channel.readyState==='open')channel.send('alive');};
  channel.onopen=ping;p.pingTimer=setInterval(ping,1000);
  channel.onclose=()=>{if(peerAlive(r,p))resetPeer(r,p,'Rodič se odpojil.');};
  p.senders=r.stream.getTracks().map(t=>({track:t,sender:pc.addTransceiver(t.kind,{direction:'sendonly',streams:[r.stream]}).sender}));
  const offer=await pc.createOffer();if(!peerAlive(r,p))return;await pc.setLocalDescription(offer);if(!peerAlive(r,p))return;
  p.offer={type:offer.type,sdp:offer.sdp};await write(r,'sessions/'+id+'/offer',p.offer);
  if(!peerAlive(r,p))return;
  peerSub(r,p,onValue(ref(db(),path(r,'sessions/'+id+'/answer')),async snap=>{
    const ans=snap.val();if(!ans||!peerAlive(r,p)||p.answer)return;p.answer=ans;
    try{await remoteDescription(r,p,ans);const code=await verificationCode(p.offer,ans,id);if(!peerAlive(r,p))return;
      $('blackScreenOverlay').classList.remove('active');$('childVerify').textContent=code;show('childVerifyBox');say(r,'Rodič žádá o připojení','Zkontroluj shodu bezpečnostního kódu.');
      $('allowParent').onclick=()=>approve(r,p);$('denyParent').onclick=async()=>{if(!peerAlive(r,p))return;await write(r,'sessions/'+id+'/decision',{approved:false,reason:'Připojení bylo odmítnuto.'}).catch(()=>{});resetPeer(r,p,'Připojení odmítnuto.');};
    }catch(e){resetPeer(r,p,e.message);}
  }));
}
async function approve(r,p){
  if(!peerAlive(r,p)||p.approved||p.approving)return;p.approving=true;show('childVerifyBox',false);
  try{
    for(const {track,sender} of p.senders){if(!peerAlive(r,p))return;await sender.replaceTrack(track);}
    if(!peerAlive(r,p))return;p.approved=true;clearTimeout(p.timeout);await write(r,'sessions/'+p.id+'/decision',{approved:true});
    $('childCapture').textContent=r.stream.getVideoTracks().length?'Kamera a mikrofon aktivní. Přenáším obraz a zvuk.':'Mikrofon aktivní. Přenáším zvuk.';
    say(r,p.connected?'Rodič připojen':'Připojuji rodiče','Přenos byl povolen.');
  }catch(e){resetPeer(r,p,e.message);}
}
async function joinParent(){
  if(state.run)return;let room;try{room=safeCode($('parentRoom').value);}catch(e){alert(e.message);return;}
  const r=begin('parent',room);if(!r)return;
  try{
    state.beepCtx=new (window.AudioContext||window.webkitAudioContext)();state.beepCtx.resume().catch(()=>{});
    say(r,'Připojuji…','Hledám dětskou jednotku.');
    const snap=await get(ref(db(),path(r)));if(!alive(r))return;
    if(!snap.exists())throw Error('Místnost neexistuje. Nejdřív spusť dětské zařízení.');
    if(snap.val().protocol!==22)throw Error('Na obou zařízeních otevři novou verzi chůvičky.');
    const busy=snap.val().parentRequest;if(busy&&!busy.cancelled)throw Error('Místnost už má rodičovské spojení. Na dětském zařízení použij Stop a znovu Spustit.');
    const id=uuid();r.requestId=id;r.hasVideo=!!snap.val().status?.video;
    const p=newPeer(r,id);
    p.pc.ondatachannel=e=>{
      if(!peerAlive(r,p)||e.channel.label!=='monitor')return;
      p.channel=e.channel;p.channel.onmessage=event=>{if(peerAlive(r,p)&&event.data==='alive'){r.lastStatus=Date.now();if(p.approved)refreshParent(r);}};
      p.channel.onclose=()=>{if(peerAlive(r,p)&&p.approved)markLost(r,'Dětská jednotka se odpojila.');};
    };
    p.pc.ontrack=e=>{
      if(!peerAlive(r,p))return;
      const t=e.track;p.tracks.set(t.kind,t);delete p.unavailableSince[t.kind];
      for(const event of ['mute','unmute','ended'])t.addEventListener(event,()=>{
        if(!peerAlive(r,p)||p.tracks.get(t.kind)!==t||!p.approved)return;
        if(event==='unmute'&&t.kind==='video'){p.lastFrameAt=Date.now();p.videoWarning=false;}
        refreshParent(r);
      });
      if(p.approved){attachMedia(r,p);refreshParent(r);}
    };
    peerSub(r,p,onValue(ref(db(),path(r,'sessions/'+id+'/offer')),async snap=>{
      const offer=snap.val();if(!offer||!peerAlive(r,p)||p.offer)return;p.offer=offer;
      try{await remoteDescription(r,p,offer);if(!peerAlive(r,p))return;
        const ans=await p.pc.createAnswer();await p.pc.setLocalDescription(ans);if(!peerAlive(r,p))return;p.answer={type:ans.type,sdp:ans.sdp};
        const code=await verificationCode(p.offer,p.answer,id);if(!peerAlive(r,p))return;
        $('parentVerify').textContent=code;show('parentVerifyBox');say(r,'Čekám na potvrzení','Porovnej kód na dětském zařízení.');
        await write(r,'sessions/'+id+'/answer',p.answer);
      }catch(e){callError(r,e);}
    }));
    peerSub(r,p,onValue(ref(db(),path(r,'sessions/'+id+'/decision')),snap=>{
      const decision=snap.val();if(!decision||!peerAlive(r,p))return;
      if(!decision.approved){callError(r,Error(decision.reason||'Připojení zamítnuto.'));return;}
      p.approved=true;p.approvedAt=Date.now();r.lastStatus=Date.now();p.lastFrameAt=Date.now();clearTimeout(p.timeout);show('parentVerifyBox',false);attachMedia(r,p);refreshParent(r);
    }));
    sub(r,onValue(ref(db(),path(r,'status')),snap=>{if(!alive(r))return;if(!snap.val()?.active&&!p.approved){markLost(r,'Dětská jednotka se odpojila.');return;}if(!p.approved)r.lastStatus=Date.now();}));
    const claimed=await runTransaction(ref(db(),path(r,'parentRequest')),v=>!v||v.cancelled?{protocol:22,id,requestedAt:serverTimestamp(),cancelled:false}:undefined);
    if(!claimed.committed)throw Error('K této místnosti se už připojuje jiný rodič.');
    if(!alive(r)){await runTransaction(ref(db(),path(r,'parentRequest')),v=>v?.id===id?{...v,cancelled:true}:undefined).catch(()=>{});return;}
    if(!alive(r))return;r.lastStatus=Date.now();interval(r,()=>checkParent(r),1000);
  }catch(e){callError(r,e);}
}
function mediaElement(kind){return $(kind==='audio'?'remoteAudioParent':'remoteVideoParent');}
function tryPlay(r,p,kind){
  const el=mediaElement(kind);p.playError[kind]=false;
  try{
    el.play().then(()=>{if(peerAlive(r,p)){p.playError[kind]=false;refreshParent(r);}}).catch(()=>{
      if(peerAlive(r,p)){p.playError[kind]=true;refreshParent(r);}
    });
  }catch{p.playError[kind]=true;}
}
function attachMedia(r,p,force=false){
  if(!peerAlive(r,p)||!p.approved)return;
  for(const kind of ['audio','video']){
    const t=p.tracks.get(kind),el=mediaElement(kind);
    if(!t)continue;
    const fresh=el.srcObject?.getTracks()[0]!==t;
    if(fresh){
      el.srcObject=new MediaStream([t]);p.attachedAt[kind]=Date.now();
      if(kind==='audio'){el.muted=false;el.volume=1;}else el.muted=true;
    }
    if(force){
      p.attachedAt[kind]=Date.now();
      if(kind==='audio'){el.muted=false;if(!el.volume)el.volume=1;}
    }
    if(fresh||force)tryPlay(r,p,kind);
  }
}
function sustained(p,key,bad,now){
  if(!bad){delete p.unavailableSince[key];return false;}
  p.unavailableSince[key]??=now;
  return now-p.unavailableSince[key]>=3000;
}
function mediaHealth(r,p,kind,now){
  const t=p.tracks.get(kind),el=mediaElement(kind);
  const title=kind==='audio'?'Zvuk':'Obraz';
  const unavailable=!t||t.readyState!=='live'||t.muted||!t.enabled;
  const unavailableLong=sustained(p,kind,unavailable,now);
  if(t?.readyState==='ended'||unavailableLong)return {key:kind+'-unavailable',warning:true,alarm:true,title:'⚠ '+title+' není dostupný',detail:(kind==='audio'?'Mikrofon':'Kamera')+' neposílá funkční stopu. Zkontroluj dětskou jednotku.',hide:kind==='video'};
  if(unavailable)return {key:kind+'-waiting',title:'Čekám na '+(kind==='audio'?'zvuk':'obraz'),detail:'Stopa se zatím neobnovila.',hide:kind==='video'};
  const paused=el.paused||p.playError[kind]||(kind==='audio'&&(el.muted||el.volume===0));
  const starting=now-(p.attachedAt[kind]??p.approvedAt??now)<3000;
  if(paused){
    if(starting&&!p.playError[kind])return {key:kind+'-waiting',title:'Čekám na '+(kind==='audio'?'zvuk':'obraz'),detail:'Spouštím přehrávač.'};
    return {key:kind+'-playback',warning:true,alarm:false,title:'⚠ '+title+' se nepřehrává',detail:'Klepni na Spustit obraz a zvuk.',play:true};
  }
  const buffering=el.readyState<2||!!el.error;
  const bufferingLong=sustained(p,kind+'-buffer',buffering,now);
  if(el.error||bufferingLong)return {key:kind+'-buffer',warning:true,alarm:true,title:'⚠ '+title+' se nenačítá',detail:'Zkus spustit přehrávač znovu, případně zkontroluj dětskou jednotku.',play:true,hide:kind==='video'};
  if(buffering)return {key:kind+'-waiting',title:'Čekám na '+(kind==='audio'?'zvuk':'obraz'),detail:'Načítám přenos.'};
  if(kind==='video'&&p.videoWarning)return {key:'video-stalled',warning:true,alarm:true,title:'⚠ Obraz se neobnovuje',detail:'Zkontroluj dětskou jednotku. Zvuk může dál fungovat.',hide:true,play:true};
  return null;
}
function refreshParent(r){
  const p=r.peer;if(!peerAlive(r,p)||!p.approved)return;
  const now=Date.now();
  if(now-r.lastStatus>7000){markLost(r,'Dětská jednotka déle než 7 sekund neodpovídá.');return;}
  if(p.pc.connectionState!=='connected'){
    if(r.everConnected||p.disconnectedAt)markLost(r,'Přímé spojení je přerušené.');
    else parentHealth(r,'connecting','Navazuji přenos','Čekám na obraz a zvuk.');
    return;
  }
  r.lost=false;
  const audio=mediaHealth(r,p,'audio',now),video=r.hasVideo?mediaHealth(r,p,'video',now):null;
  const issues=[audio,video].filter(Boolean);
  show('remoteAudioParent',!!p.tracks.get('audio'));
  show('remoteVideoParent',r.hasVideo&&!!p.tracks.get('video')&&!video?.hide);
  show('playMedia',issues.some(i=>i.play));
  if(r.hasVideo){
    show('parentVideoInfo');$('parentVideoInfo').textContent=video?video.title:'Živý obraz';
    $('parentVideoInfo').classList.toggle('connection-warning',!!video?.warning);
  }else show('parentVideoInfo',false);
  const main=issues.find(i=>i.warning)||issues[0];
  if(main){
    const detail=main.detail+(issues.length>1?' '+issues.find(i=>i!==main).title+'.':'');
    parentHealth(r,main.key,main.title,detail,!!main.warning,!!main.alarm);
  }else parentHealth(r,'healthy','● Připojeno',r.hasVideo?'Přímý přenos obrazu a zvuku.':'Přímý přenos zvuku.');
}
async function checkParent(r){
  if(!alive(r)||!r.peer?.approved)return;const p=r.peer,v=$('remoteVideoParent');
  refreshParent(r);
  if(r.lost||p.pc.connectionState!=='connected'||!r.hasVideo||p.checkingStats)return;
  // Decoded frames are a better sign of a moving stream than the media clock.
  // Never interpret silence or zero audio level as a failure.
  if(v.paused||p.tracks.get('video')?.muted){p.lastFrameAt=Date.now();return;}
  p.checkingStats=true;
  try{
    let frames=null;
    try{const stats=await p.pc.getStats();if(!peerAlive(r,p))return;for(const stat of stats.values())if(stat.type==='inbound-rtp'&&(stat.kind==='video'||stat.mediaType==='video')&&Number.isFinite(stat.framesDecoded))frames=(frames??0)+stat.framesDecoded;}catch{}
    if(!peerAlive(r,p))return;
    if(frames!==null?frames>(p.lastFrames??-1):v.currentTime>p.lastMediaTime+.01){p.lastFrames=frames;p.lastMediaTime=v.currentTime;p.lastFrameAt=Date.now();p.videoWarning=false;}
    else if(Date.now()-p.lastFrameAt>7000)p.videoWarning=true;
    refreshParent(r);
  }finally{p.checkingStats=false;}
}
async function endRun(r=state.run,reset=true){
  if(!r||!alive(r))return;r.stopped=true;state.run=null;
  // Release capture synchronously, before any network cleanup.
  closePeer(r);r.stream?.getTracks().forEach(t=>t.stop());$('localPreview').pause();$('localPreview').srcObject=null;show('localPreview',false);clearPeerMedia();show('childVerifyBox',false);
  for(const off of r.unsubs){try{off();}catch{}}for(const t of r.timers)clearInterval(t);
  state.beepCtx?.close().catch(()=>{});state.beepCtx=null;stopAwake();$('childCapture').textContent='Kamera a mikrofon vypnuté.';
  if(!state.run)setBusy(false);
  if(reset){$('connChild').textContent='Zastaveno';$('parentStatus').classList.remove('connection-warning');$('parentStatus').textContent='Odpojeno';$('childInfo').textContent='Přenos je vypnutý.';$('parentInfo').textContent='Přenos je vypnutý.';}
  try{
    if(r.owns){await runTransaction(ref(db(),path(r)),v=>v?.owner===r.token?null:undefined);await r.disconnect?.cancel();}
    else if(r.requestId){await runTransaction(ref(db(),path(r,'parentRequest')),v=>v?.id===r.requestId?{...v,cancelled:true}:undefined);await remove(ref(db(),path(r,'sessions/'+r.requestId)));}
  }catch(e){console.warn('Ukončení signalizace',e);}finally{if(!state.run)setBusy(false);}
}
$('childTab').onclick=()=>setMode('child');$('parentTab').onclick=()=>setMode('parent');$('startChild').onclick=startChild;$('joinParent').onclick=joinParent;$('stopChild').onclick=()=>endRun();$('stopParent').onclick=()=>endRun();
$('themeBtn').onclick=()=>{const dark=document.body.dataset.theme!=='dark';document.body.dataset.theme=dark?'dark':'light';$('themeBtn').textContent=dark?'☀️':'🌙';};
$('blackScreenBtn').onclick=()=>{dimText(state.run);$('blackScreenOverlay').classList.add('active');$('blackScreenOverlay').focus();};
$('blackScreenOverlay').onclick=()=>$('blackScreenOverlay').classList.remove('active');$('blackScreenOverlay').onkeydown=e=>{if(['Enter',' ','Escape'].includes(e.key)){e.preventDefault();$('blackScreenOverlay').classList.remove('active');}};
$('playMedia').onclick=()=>{const r=state.run;if(!r?.peer)return;show('playMedia',false);attachMedia(r,r.peer,true);refreshParent(r);};
for(const kind of ['audio','video'])for(const event of ['playing','pause','volumechange','waiting','error','loadeddata']){
  mediaElement(kind).addEventListener(event,()=>{const r=state.run;if(r?.mode==='parent'&&r.peer?.approved){if(event==='playing')r.peer.playError[kind]=false;refreshParent(r);}});
}
$('childRoom').value=randomCode();
if('serviceWorker'in navigator)navigator.serviceWorker.register('./service-worker.js').catch(console.warn);
