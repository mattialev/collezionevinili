"use strict";
const $=id=>document.getElementById(id);
const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n};
const show=(n,yes=true)=>n.hidden=!yes;
const labels={high:"Tra i più desiderati",normal:"In wishlist",discover:"Da scoprire"};
const norm=s=>String(s||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
const safeUrl=s=>{try{const u=new URL(s);return u.protocol==="https:"?u.href:""}catch{return ""}};
const searchLink=a=>"https://www.lafeltrinelli.it/search/?query="+encodeURIComponent(a.artist+" "+a.title+" vinile");
const amazonLink=a=>"https://www.amazon.it/s?k="+encodeURIComponent(a.artist+" "+a.title+" vinile");
function buyLink(label,url,cls=""){const a=el("a","buy-link "+cls,label);a.href=url;a.target="_blank";a.rel="noopener noreferrer";return a}
const retailerLogos={
  feltrinelli:{src:"https://veneziacomics.com/wp-content/uploads/2024/03/feltrinelli-logo-1.png",fallback:"Feltrinelli"},
  amazon:{src:"https://upload.wikimedia.org/wikipedia/commons/0/06/Amazon_2024.svg",fallback:"Amazon"}
};
function retailerLink(label,url,key){
  const a=buyLink("",url,key+" retailer-link");
  a.title=label;a.setAttribute("aria-label",label);
  const mark=el("span","retailer-mark"),img=el("img");
  img.alt="";img.loading="lazy";img.decoding="async";img.referrerPolicy="no-referrer";
  img.addEventListener("error",()=>{img.remove();mark.textContent=retailerLogos[key].fallback});
  img.src=retailerLogos[key].src;mark.append(img);a.append(mark);return a;
}
let catalog=null;
const stores=[
  {key:"cittafiera",label:"Feltrinelli CittàFiera"},
  {key:"udineCentro",label:"Feltrinelli Udine Centro"}
];
const availabilityTtl=24*60*60*1000;
let availabilitySnapshot=null;
function validEan(s){return typeof s==="string"&&/^\d{13}$/.test(s)&&[...s].reduce((n,c,i)=>n+Number(c)*(i%2===0?1:3),0)%10===0}
async function loadAvailability(){
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),6000);
  try{
    const res=await fetch("https://raw.githubusercontent.com/mattialev/collezionevinili/main/availability.json",{cache:"no-store",signal:controller.signal});
    if(!res.ok)return;
    const data=await res.json();
    if(data?.schemaVersion===1&&data.source==="verified"&&data.albums&&typeof data.albums==="object")availabilitySnapshot=data;
  }catch{}finally{clearTimeout(timer)}
}
function verifiedEntry(album,now=Date.now()){
  const entry=validEan(album.ean)?availabilitySnapshot?.albums?.[album.ean]:null;
  const checked=Date.parse(entry?.checkedAt||"");
  return entry&&stores.every(store=>typeof entry.stores?.[store.key]==="boolean")&&Number.isFinite(checked)&&checked<=now?entry:null;
}
function freshEntry(album,now=Date.now()){
  const entry=verifiedEntry(album,now);
  return entry&&now-Date.parse(entry.checkedAt)<availabilityTtl?entry:null;
}
function confirmedAvailability(album,key,now=Date.now()){
  const entry=freshEntry(album,now);
  return entry?.stores?.[key]===true?entry:null;
}
function matchesAvailability(album,filter,now=Date.now()){
  if(!filter)return true;
  return filter==="any"?stores.some(store=>confirmedAvailability(album,store.key,now)):!!confirmedAvailability(album,filter,now);
}
function formatAvailabilityDate(value){
  return new Intl.DateTimeFormat("it-IT",{dateStyle:"short",timeStyle:"short",timeZone:"Europe/Rome"}).format(new Date(value));
}
function availabilityStatus(albums,now=Date.now()){
  const wanted=albums.filter(a=>a.status==="wanted");
  const checked=wanted.map(a=>verifiedEntry(a,now)).filter(Boolean);
  const recent=wanted.filter(a=>freshEntry(a,now)).length;
  const last=checked.length?Math.max(...checked.map(a=>Date.parse(a.checkedAt))):null;
  const paused=Date.parse(availabilitySnapshot?.cooldownUntil||"")>now;
  let message=last===null?"Nessuna verifica registrata.":"Ultima verifica registrata: "+formatAvailabilityDate(last)+".";
  if(!availabilitySnapshot)message="Dati di disponibilità temporaneamente non accessibili.";
  else if(wanted.length)message+=" "+recent+"/"+wanted.length+" titoli con verifica nelle ultime 24 ore.";
  return message+" Aggiornamento automatico programmato ogni ora."+ (paused?" Verifiche temporaneamente sospese.":"")+" La disponibilità in negozio può cambiare.";
}
function storeBadges(album){
  const badges=el("div","store-badges");
  for(const store of stores){
    const entry=confirmedAvailability(album,store.key);
    if(!entry)continue;
    const badge=el("span","store-badge","Disponibile presso "+store.label);
    badge.title="Verificato il "+formatAvailabilityDate(entry.checkedAt)+(entry.note?" · "+entry.note:"")+". Disponibilità non garantita.";
    badges.append(badge);
  }
  return badges.childElementCount?badges:null;
}
function cover(a){const wrap=el("div","cover"),fallback=el("div","cover-fallback");fallback.append(el("span","",a.artist.slice(0,2).toUpperCase()));wrap.append(fallback);const url=safeUrl(a.cover);if(url){const img=el("img");img.alt="Copertina di "+a.title;img.loading="lazy";img.decoding="async";img.referrerPolicy="no-referrer";img.src=url;img.addEventListener("error",()=>img.remove());wrap.append(img)}return wrap}
function appleSource(s){try{const u=new URL(s);return u.protocol==="https:"&&["music.apple.com","itunes.apple.com"].includes(u.hostname)?u.href:""}catch{return ""}}
function albumArtwork(a){const art=cover(a),source=appleSource(a.coverSource);if(!source)return art;const wrap=el("div","artwork-source-wrap");const link=el("a","artwork-source","Apple Music");link.href=source;link.target="_blank";link.rel="noopener noreferrer";link.setAttribute("aria-label","Visualizza "+a.title+" su Apple Music");wrap.append(art,link);return wrap}
function tags(node,s){node.replaceChildren(...s.split(",").map(x=>x.trim()).filter(Boolean).map(x=>el("span","tag",x)))}
function card(a){
  const article=el("article","album");article.append(albumArtwork(a));
  const info=el("div","album-info");
  info.append(el("h3","",a.title),el("p","artist",a.artist+(a.year?" · "+a.year:"")));
  if(a.status==="wanted"){
    const meta=el("div","album-meta");
    meta.append(el("span","priority "+a.priority,labels[a.priority]||labels.normal));
    info.append(meta);
    if(a.note)info.append(el("p","note",a.note));
    const badges=storeBadges(a);if(badges)info.append(badges);
    if(safeUrl(a.link))info.append(buyLink("Link preferito",safeUrl(a.link),"preferred"));
    const links=el("div","buy-links");
    links.append(retailerLink("Cerca su Feltrinelli",searchLink(a),"feltrinelli"),retailerLink("Cerca su Amazon",amazonLink(a),"amazon"));
    info.append(links)
  }else if(a.note)info.append(el("p","note",a.note));
  article.append(info);return article
}
async function publicInit(){try{const availabilityLoad=loadAvailability();const res=await fetch("./catalogo.json",{cache:"no-store"});if(!res.ok)throw Error();catalog=await res.json();await availabilityLoad;$("owned-count").textContent=String(catalog.albums.filter(a=>a.status==="owned").length);$("wanted-count").textContent=String(catalog.albums.filter(a=>a.status==="wanted").length);$("artist-count").textContent=String(new Set(catalog.albums.map(a=>a.artist)).size);$("taste").textContent=catalog.taste;tags($("artists"),catalog.artists);tags($("genres"),catalog.genres);let current="owned";
const refresh=()=>{const q=norm($("search").value),artist=$("artist-filter").value,priority=$("priority-filter").value,availability=$("availability-filter").value,now=Date.now();let albums=catalog.albums.filter(a=>a.status===current&&(!artist||artist===a.artist)&&(current!=="wanted"||((!priority||a.priority===priority)&&matchesAvailability(a,availability,now)))&&norm(a.title+" "+a.artist).includes(q));if(current==="wanted")albums.sort((a,b)=>["high","normal","discover"].indexOf(a.priority)-["high","normal","discover"].indexOf(b.priority));$("album-grid").replaceChildren(...(albums.length?albums.map(card):[el("p","empty",current==="wanted"&&availability?"Nessun disco con disponibilità confermata per i filtri selezionati.":"Nessun disco trovato.")]));};
const setTab=tab=>{current=tab;document.querySelectorAll("[data-tab]").forEach(b=>{b.classList.toggle("selected",b.dataset.tab===tab);b.setAttribute("aria-current",b.dataset.tab===tab?"page":"false")});show($("catalog-section"),tab!=="tastes");show($("taste-section"),tab==="tastes");show($("availability-status"),tab==="wanted");if(tab==="tastes")return;$("section-title").textContent=tab==="owned"?"La mia collezione":"La mia wishlist";$("section-subtitle").textContent=tab==="owned"?"I dischi che ho già a casa.":"Idee regalo, dal mio prossimo acquisto alle nuove scoperte.";show($("priority-filter"),tab==="wanted");show($("availability-filter"),tab==="wanted");$("availability-filter").value="";if(tab==="wanted")$("availability-status").textContent=availabilityStatus(catalog.albums);$("priority-filter").value="";$("search").value="";const names=[...new Set(catalog.albums.filter(a=>a.status===tab).map(a=>a.artist))].sort((a,b)=>a.localeCompare(b,"it"));$("artist-filter").replaceChildren(new Option("Tutti gli artisti",""),...names.map(a=>new Option(a,a)));refresh()};
document.querySelectorAll("[data-tab]").forEach(b=>b.addEventListener("click",()=>{setTab(b.dataset.tab);history.replaceState(null,"","#"+b.dataset.tab)}));$("search").addEventListener("input",refresh);$("artist-filter").addEventListener("change",refresh);$("priority-filter").addEventListener("change",refresh);$("availability-filter").addEventListener("change",refresh);setTab(["owned","wanted","tastes"].includes(location.hash.slice(1))?location.hash.slice(1):"owned")
}catch{$("album-grid").replaceChildren();$("public-error").textContent="Non è stato possibile caricare il catalogo. Riprova tra poco.";show($("public-error"));}}
let githubToken="",repoName="",branch="",sha="",dirty=false,editingId=null;
function detectedRepo(){const m=location.hostname.match(/^([a-z0-9-]+)\.github\.io$/i);if(!m)return "";const first=location.pathname.split("/").filter(Boolean)[0];return m[1]+"/"+(first&&first!=="admin.html"&&first!=="index.html"?first:m[1]+".github.io")}
async function gh(path,opts={}){const res=await fetch("https://api.github.com"+path,{...opts,headers:{Accept:"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28",Authorization:"Bearer "+githubToken,...(opts.body?{"Content-Type":"application/json"}:{})}});if(!res.ok){let msg="GitHub: errore "+res.status;try{const j=await res.json();if(j.message)msg+=" · "+j.message}catch{};throw Error(msg)}return res.json()}
function decode(b64){const chars=atob(b64.replace(/\s/g,""));return new TextDecoder().decode(Uint8Array.from(chars,c=>c.charCodeAt(0)))}
function encode(s){const bytes=new TextEncoder().encode(s);let value="";for(let i=0;i<bytes.length;i+=8192)value+=String.fromCharCode(...bytes.slice(i,i+8192));return btoa(value)}
function setStatus(msg,style=""){const n=$("status");n.textContent=msg;n.className="notice "+style;show(n,!!msg)}
function changed(){dirty=true;setStatus("Modifiche non ancora salvate. Premi «Salva su GitHub» per pubblicarle.")}
function captureTastes(){const next={taste:$("edit-taste").value,artists:$("edit-artists").value,genres:$("edit-genres").value};if(Object.keys(next).some(k=>catalog[k]!==next[k])){Object.assign(catalog,next);changed()}}
function editAlbum(a){editingId=a?.id||null;selectedCoverSource=appleSource(a?.coverSource);$("dialog-title").textContent=a?"Modifica disco":"Aggiungi disco";for(const [field,defaultValue] of Object.entries({artist:"",title:"",year:"",status:"wanted",priority:"normal",cover:"",link:"",note:""}))$("edit-"+field).value=a?.[field]??defaultValue;if($("edit-ean"))$("edit-ean").value=a?.ean||"";resetLookup();$("album-dialog").showModal();if(!a)$("album-lookup").focus()}
let lookupTimer=null,lookupController=null,lookupGeneration=0,lookupLastStart=0,selectedCoverSource="";
const lookupCache=new Map();
function resetLookup(){
  clearTimeout(lookupTimer);lookupController?.abort();lookupController=null;lookupGeneration++;
  $("album-lookup").value="";$("album-lookup-status").textContent="Digita almeno 3 caratteri per cercare un album.";
  $("album-lookup-results").replaceChildren();show($("album-lookup-results"),false)
}
function parseAlbumResults(payload){
  const found=[];const seen=new Set();
  for(const item of Array.isArray(payload?.results)?payload.results:[]){
    if(item.wrapperType!=="collection"||item.collectionType!=="Album"||typeof item.collectionName!=="string"||typeof item.artistName!=="string"||!item.artistName.trim()||!item.collectionName.trim())continue;
    if(/(?:\s[-–]\s*single|\(single\))$/i.test(item.collectionName)||item.trackCount===1)continue;
    const id=String(item.collectionId??item.artistName+" "+item.collectionName);if(seen.has(id))continue;seen.add(id);
    const artwork=safeUrl(item.artworkUrl100||item.artworkUrl60);const coverUrl=artwork?artwork.replace(/\d+x\d+bb(?=\.)/,"600x600bb"):"";
    const date=String(item.releaseDate||"").match(/^\d{4}/)?.[0]||"";
    found.push({title:item.collectionName.trim(),artist:item.artistName.trim(),year:date,cover:coverUrl,coverSource:appleSource(item.collectionViewUrl)});
    if(found.length===10)break
  }
  return found
}
function showLookupResults(results){
  const box=$("album-lookup-results");box.replaceChildren();show(box,!!results.length);
  $("album-lookup-status").textContent=results.length?results.length+" risultati · Seleziona un album.":"Nessun album trovato. Prova a scrivere anche l’artista, oppure compila i dati manualmente.";
  for(const result of results){
    const row=el("div","lookup-row"),button=el("button","lookup-choice");button.type="button";
    const image=el("div","lookup-artwork");image.textContent=result.artist.slice(0,2).toUpperCase();
    if(result.cover){const img=el("img");img.src=result.cover;img.alt="";img.loading="lazy";img.referrerPolicy="no-referrer";img.addEventListener("error",()=>img.remove());image.append(img)}
    const info=el("div","lookup-info");info.append(el("strong","",result.title),el("span","",result.artist+(result.year?" · "+result.year:"")));
    const duplicate=catalog?.albums.some(a=>a.id!==editingId&&norm(a.title)===norm(result.title)&&norm(a.artist)===norm(result.artist));if(duplicate)info.append(el("span","lookup-existing","Già nel catalogo"));
    button.append(image,info,el("span","lookup-plus","+"));button.addEventListener("click",()=>pickLookupResult(result));
    row.append(button);
    if(result.coverSource){const source=el("a","lookup-source","Apple Music");source.href=result.coverSource;source.target="_blank";source.rel="noopener noreferrer";source.setAttribute("aria-label","Apri "+result.title+" su Apple Music");row.append(source)}
    box.append(row)
  }
}
function pickLookupResult(result){
  for(const field of ["artist","title","year","cover"])$("edit-"+field).value=result[field]||"";
  selectedCoverSource=result.coverSource;
  $("album-lookup").value=result.artist+" – "+result.title;
  $("album-lookup-results").replaceChildren();show($("album-lookup-results"),false);
  $("album-lookup-status").textContent="Album selezionato. Controlla i dati e scegli lo stato (wishlist o collezione).";
  $("edit-status").focus()
}
function validLookupPayload(payload){
  if(!Array.isArray(payload?.results))throw Error("Risposta iTunes non valida");
  return payload
}
async function fetchLookupPayload(url,signal){
  const controller=new AbortController();
  const cancel=()=>controller.abort();
  if(signal.aborted)throw new DOMException("Ricerca annullata","AbortError");
  signal.addEventListener("abort",cancel,{once:true});
  const timeout=setTimeout(cancel,15000);
  try{
    const res=await fetch(url,{signal:controller.signal,credentials:"omit",referrerPolicy:"no-referrer"});
    if(!res.ok){
      const error=Error("iTunes HTTP "+res.status);error.httpStatus=res.status;throw error
    }
    return validLookupPayload(await res.json())
  }finally{clearTimeout(timeout);signal.removeEventListener("abort",cancel)}
}
function jsonpLookupPayload(url,signal){
  // Apple supports JSONP for cross-origin searches. Keep its remote script in
  // an opaque-origin sandbox so it cannot read the admin page or GitHub token.
  return new Promise((resolve,reject)=>{
    if(signal.aborted){reject(new DOMException("Ricerca annullata","AbortError"));return}
    const frame=el("iframe");frame.hidden=true;frame.setAttribute("sandbox","allow-scripts");frame.referrerPolicy="no-referrer";
    const scriptUrl=new URL(url);scriptUrl.searchParams.set("callback","itunesAlbumCallback");
    let done=false;
    const finish=(error,payload)=>{
      if(done)return;done=true;
      clearTimeout(timeout);window.removeEventListener("message",receive);signal.removeEventListener("abort",cancel);frame.remove();
      if(error)reject(error);else resolve(payload)
    };
    const cancel=()=>finish(new DOMException("Ricerca annullata","AbortError"));
    const receive=event=>{
      if(event.source!==frame.contentWindow||event.origin!=="null"||event.data?.type!=="itunes-lookup")return;
      if(event.data.error){finish(Error("Ricerca iTunes alternativa non disponibile"));return}
      try{finish(null,validLookupPayload(event.data.payload))}catch(error){finish(error)}
    };
    const timeout=setTimeout(()=>finish(Error("Timeout ricerca iTunes alternativa")),15000);
    window.addEventListener("message",receive);signal.addEventListener("abort",cancel,{once:true});
    const parentOrigin=JSON.stringify(location.origin);
    const remoteUrl=JSON.stringify(scriptUrl.href).replace(/</g,"\\u003c");
    frame.srcdoc='<!doctype html><meta charset="utf-8"><meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\' https://itunes.apple.com"><script>'+
      'const send=(data)=>parent.postMessage({type:"itunes-lookup",...data},'+parentOrigin+');'+
      'let delivered=false;window.itunesAlbumCallback=payload=>{delivered=true;send({payload})};'+
      'const s=document.createElement("script");s.src='+remoteUrl+';s.referrerPolicy="no-referrer";s.onerror=()=>send({error:true});s.onload=()=>{if(!delivered)send({error:true})};document.head.append(s);<\/script>';
    document.body.append(frame)
  })
}
async function requestLookupPayload(url,signal,generation){
  try{return await fetchLookupPayload(url,signal)}
  catch(error){
    if(signal.aborted||error.httpStatus)throw error;
    if(generation!==lookupGeneration)throw new DOMException("Ricerca annullata","AbortError");
    $("album-lookup-status").textContent="Nuovo tentativo di ricerca nel catalogo iTunes…";
    lookupLastStart=Date.now();
    return jsonpLookupPayload(url,signal)
  }
}
function scheduleLookup(immediate=false){
  clearTimeout(lookupTimer);lookupController?.abort();lookupController=null;
  const query=$("album-lookup").value.trim(),key=norm(query);const generation=++lookupGeneration;
  $("album-lookup-results").replaceChildren();show($("album-lookup-results"),false);
  if(query.length<3){$("album-lookup-status").textContent="Digita almeno 3 caratteri per cercare un album.";return}
  if(lookupCache.has(key)){showLookupResults(lookupCache.get(key));return}
  $("album-lookup-status").textContent="Ricerca nel catalogo iTunes…";
  const delay=Math.max(immediate?0:600,3000-(Date.now()-lookupLastStart));
  lookupTimer=setTimeout(async()=>{
    if(generation!==lookupGeneration)return;
    const controller=new AbortController();lookupController=controller;lookupLastStart=Date.now();
    try{
      const url=new URL("https://itunes.apple.com/search");
      // Omitting media=music prevents Apple from redirecting iOS Safari requests to musics://.
      // entity=album still returns album collections; verified with an iPhone user-agent.
      url.searchParams.set("term",query);url.searchParams.set("entity","album");url.searchParams.set("country","IT");url.searchParams.set("limit","30");
      const results=parseAlbumResults(await requestLookupPayload(url,controller.signal,generation));
      if(generation!==lookupGeneration)return;
      if(results.length){
        if(lookupCache.size>=30)lookupCache.delete(lookupCache.keys().next().value);
        lookupCache.set(key,results)
      }
      showLookupResults(results)
    }catch(error){if(generation===lookupGeneration){
      console.warn("Ricerca iTunes:",error);
      $("album-lookup-status").textContent=error.httpStatus===429?"Troppe richieste a iTunes. Attendi circa un minuto e premi Invio per riprovare.":"Ricerca iTunes momentaneamente non disponibile. Premi Invio per riprovare oppure inserisci i dati manualmente.";
    }}
    finally{if(lookupController===controller)lookupController=null}
  },delay)
}
function initLookup(){
  $("album-lookup").addEventListener("input",()=>scheduleLookup());
  $("album-lookup").addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();scheduleLookup(true)}});
  $("edit-cover").addEventListener("input",()=>{selectedCoverSource=""});
  $("album-dialog").addEventListener("close",resetLookup)
}
function refreshManager(){let query=norm($("admin-search").value),filter=$("admin-filter").value;const list=catalog.albums.filter(a=>(!filter||a.status===filter)&&norm(a.artist+" "+a.title).includes(query));const rows=list.map(a=>{const row=el("div","manage-row");row.append(cover(a));const info=el("div","album-info");info.append(el("h3","",a.title),el("p","artist",a.artist+" · "+(a.status==="owned"?"In collezione":labels[a.priority]||"Wishlist")));const actions=el("div","actions");const move=el("button","secondary",a.status==="wanted"?"Ho acquistato":"Sposta in wishlist");move.addEventListener("click",()=>{a.status=a.status==="wanted"?"owned":"wanted";delete a.availability;changed();refreshManager()});const edit=el("button","secondary","Modifica");edit.addEventListener("click",()=>editAlbum(a));const remove=el("button","danger","Rimuovi");remove.addEventListener("click",()=>{if(confirm("Rimuovere “"+a.title+"” dal catalogo?")){catalog.albums=catalog.albums.filter(x=>x.id!==a.id);changed();refreshManager()}});actions.append(move,edit,remove);row.append(info,actions);return row});$("manage-list").replaceChildren(...(rows.length?rows:[el("p","empty","Nessun disco trovato.")]))}
function adminInit(){initLookup();repoName=detectedRepo();show($("repo-fields"),!repoName);$("repo").value=repoName;const loginForm=$("login-form");loginForm.addEventListener("submit",async e=>{e.preventDefault();show($("login-error"),false);githubToken=$("token").value.trim();repoName=$("repo").value.trim();if(!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repoName)){show($("login-error"));$("login-error").textContent="Inserisci proprietario/repository.";return}loginForm.classList.add("loading");try{const meta=await gh("/repos/"+repoName);if(meta.permissions&&meta.permissions.push===false)throw Error("Il token non dispone dei permessi di scrittura per questo repository.");branch=meta.default_branch;const file=await gh("/repos/"+repoName+"/contents/catalogo.json?ref="+encodeURIComponent(branch));catalog=JSON.parse(decode(file.content));sha=file.sha;dirty=false;$("token").value="";$("repo-label").textContent=repoName+" · "+branch;$("edit-taste").value=catalog.taste;$("edit-artists").value=catalog.artists;$("edit-genres").value=catalog.genres;show($("login"),false);show($("manager"));refreshManager();}catch(err){githubToken="";$("login-error").textContent=err.message+" Controlla il token e il repository.";show($("login-error"));}finally{loginForm.classList.remove("loading")}})
$("logout").addEventListener("click",()=>{captureTastes();if(dirty&&!confirm("Uscire senza salvare le modifiche?"))return;githubToken="";catalog=null;dirty=false;location.reload()});
$("add-album").addEventListener("click",()=>editAlbum(null));$("admin-search").addEventListener("input",refreshManager);$("admin-filter").addEventListener("change",refreshManager);
$("close-dialog").addEventListener("click",()=>$("album-dialog").close());$("cancel-dialog").addEventListener("click",()=>$("album-dialog").close());
$("album-form").addEventListener("submit",e=>{e.preventDefault();const a={...(catalog.albums.find(x=>x.id===editingId)||{}),id:editingId||crypto.randomUUID()};for(const field of ["artist","title","year","status","priority","cover","link","note"])a[field]=$("edit-"+field).value.trim();if(!a.artist||!a.title)return;if($("edit-ean")){const ean=$("edit-ean").value.trim();if(ean&&!validEan(ean)){alert("Inserisci un EAN-13 valido (13 cifre con cifra di controllo).");return}if(ean)a.ean=ean;else delete a.ean}delete a.availability;if(selectedCoverSource&&a.cover)a.coverSource=selectedCoverSource;else delete a.coverSource;if((a.cover&&!safeUrl(a.cover))||(a.link&&!safeUrl(a.link))){alert("Usa indirizzi HTTPS per copertina e link.");return}if(editingId)catalog.albums=catalog.albums.map(x=>x.id===editingId?a:x);else catalog.albums.unshift(a);$("album-dialog").close();changed();refreshManager()});
document.querySelectorAll("[data-admin-tab]").forEach(b=>b.addEventListener("click",()=>{captureTastes();document.querySelectorAll("[data-admin-tab]").forEach(x=>x.classList.toggle("selected",x===b));show($("edit-albums"),b.dataset.adminTab==="albums");show($("edit-tastes"),b.dataset.adminTab==="tastes")}));
$("taste-form").addEventListener("submit",e=>{e.preventDefault();captureTastes()});for(const id of ["edit-taste","edit-artists","edit-genres"])$(id).addEventListener("input",captureTastes);
$("export").addEventListener("click",()=>{captureTastes();const blob=new Blob([JSON.stringify(catalog,null,2)+"\n"],{type:"application/json"});const url=URL.createObjectURL(blob);const a=el("a");a.href=url;a.download="catalogo.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)});
$("save").addEventListener("click",async()=>{captureTastes();if(!dirty){setStatus("Nessuna modifica da salvare.");return}const btn=$("save");btn.disabled=true;$("manager").classList.add("loading");btn.textContent="Salvataggio…";try{const result=await gh("/repos/"+repoName+"/contents/catalogo.json",{method:"PUT",body:JSON.stringify({message:"Aggiorna collezione e wishlist",content:encode(JSON.stringify(catalog,null,2)+"\n"),sha,branch})});sha=result.content.sha;dirty=false;setStatus("Salvato su GitHub! La pagina pubblica si aggiornerà al termine del deploy di GitHub Pages.","success")}catch(err){setStatus(err.message+" · Le modifiche sono ancora in questa pagina. Se il file è stato modificato altrove, esporta i dati prima di ricaricare.","error");}finally{btn.disabled=false;$("manager").classList.remove("loading");btn.textContent="Salva su GitHub"}});
window.addEventListener("beforeunload",e=>{if(dirty){e.preventDefault();e.returnValue=""}});
}
if(document.body.dataset.page==="public")publicInit();else adminInit();
