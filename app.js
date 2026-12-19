// CONFIGURATION : remplace ces deux valeurs par Project URL et Publishable key de TON projet Supabase.
const SUPABASE_URL = "https://nxvyxjfdwtwjcuxygosu.supabase.co";
const SUPABASE_KEY = "sb_publishable_WNjR3COKMr6CTTUQfYRbRA_lOjjUmBa";
const BUCKET = "mpmir-files";
let db = null, currentUser = null, currentProfile = null;
const $ = id => document.getElementById(id);
const say = (id, msg) => { $(id).textContent = msg || ""; };
const configured = () => SUPABASE_URL.startsWith("https://") && !SUPABASE_KEY.includes("COLLE_ICI");
function init(){
  if(!configured()){ $("setup").hidden=false; return; }
  $("setup").hidden=true;
  db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
  db.auth.getSession().then(({data})=>{ if(data.session) loadApp(data.session.user); });
}
async function auth(mode){
  if(!configured()) return say("authmsg","Configuration Supabase manquante dans app.js.");
  const email=$("email").value.trim(), password=$("password").value;
  if(!email || !password) return say("authmsg","Renseigne ton e-mail et ton mot de passe.");
  const result = mode==="signup" ? await db.auth.signUp({email,password}) : await db.auth.signInWithPassword({email,password});
  if(result.error) return say("authmsg",result.error.message);
  if(mode==="signup") say("authmsg","Compte créé. Vérifie ton e-mail si Supabase demande une confirmation, puis connecte-toi.");
  else await loadApp(result.data.user);
}
async function loadApp(user){
  currentUser=user;
  const {data:profile,error}=await db.from("profiles").select("display_name,role").eq("id",user.id).single();
  if(error){say("authmsg","Profil introuvable. Vérifie le script SQL d'installation.");return;}
  currentProfile=profile;
  $("auth").hidden=true;$("app").hidden=false;
  $("hello").textContent="Bienvenue, "+(profile.display_name||user.email);
  $("role").textContent=profile.role==="admin"?"Administrateur":"Partenaire";
  $("partner").hidden=profile.role==="admin";
  $("admin").hidden=profile.role!=="admin";
  await refreshLists();
}
async function submitFile(){
  const file=$("file").files[0], title=$("title").value.trim(), kind=$("kind").value;
  if(!file||!title) return say("submitmsg","Ajoute un titre et sélectionne un fichier.");
  if(file.size>15*1024*1024) return say("submitmsg","Fichier trop volumineux (maximum 15 Mo).");
  const id=crypto.randomUUID(), safe=file.name.replace(/[^a-zA-Z0-9._-]/g,"_"), path=`${currentUser.id}/${id}/${safe}`;
  say("submitmsg","Envoi en cours…");
  const up=await db.storage.from(BUCKET).upload(path,file,{upsert:false});
  if(up.error) return say("submitmsg",up.error.message);
  const ins=await db.from("submissions").insert({id,owner_id:currentUser.id,title,kind,file_path:path,file_name:file.name,status:"pending"});
  if(ins.error){say("submitmsg","Fichier envoyé mais enregistrement impossible : "+ins.error.message);return;}
  $("title").value="";$("file").value="";say("submitmsg","Soumission envoyée. Elle est en attente de validation.");
  await refreshLists();
}
async function refreshLists(){
  const {data:mine}=await db.from("submissions").select("*").eq("owner_id",currentUser.id).order("created_at",{ascending:false});
  $("mine").innerHTML="";
  (mine||[]).forEach(x=>$("mine").append(makeItem(x,false)));
  const {data:approved}=await db.from("submissions").select("*").eq("status","approved").order("created_at",{ascending:false});
  $("library").innerHTML="";
  for(const x of (approved||[])){
    const el=makeItem(x,false);
    const link=document.createElement("button");link.textContent="Ouvrir le fichier";
    link.onclick=async()=>{const r=await db.storage.from(BUCKET).createSignedUrl(x.file_path,300);if(r.error)alert(r.error.message);else window.open(r.data.signedUrl,"_blank","noopener");};
    el.append(link);$("library").append(el);
  }
  if(currentProfile.role==="admin"){
    const {data:pending}=await db.from("submissions").select("*").eq("status","pending").order("created_at",{ascending:true});
    $("pending").innerHTML="";
    (pending||[]).forEach(x=>{
      const el=makeItem(x,true);
      const open=document.createElement("button");open.textContent="Consulter";
      open.onclick=async()=>{const r=await db.storage.from(BUCKET).createSignedUrl(x.file_path,300);if(!r.error)window.open(r.data.signedUrl,"_blank","noopener");else alert(r.error.message);};
      const approve=document.createElement("button");approve.textContent="Valider";approve.onclick=()=>decide(x.id,"approved","");
      const reject=document.createElement("button");reject.textContent="Rejeter";reject.className="secondary";reject.onclick=()=>decide(x.id,"rejected","Soumission rejetée.");
      const revise=document.createElement("button");revise.textContent="Demander correction";revise.className="secondary";revise.onclick=()=>{const note=prompt("Indique la correction demandée :");if(note)decide(x.id,"changes_requested",note);};
      el.append(open,approve,reject,revise);$("pending").append(el);
    });
    if(!pending?.length) $("pending").textContent="Aucune soumission en attente.";
  }
}
function makeItem(x,admin){
  const el=document.createElement("div");el.className="item";
  const title=document.createElement("strong");title.textContent=x.title;
  const meta=document.createElement("div");meta.className="status";meta.textContent=`${x.kind} · ${x.file_name} · ${statusName(x.status)}`;
  el.append(title,meta);
  if(x.admin_note){const n=document.createElement("p");n.textContent="Note : "+x.admin_note;el.append(n);}
  return el;
}
function statusName(s){return ({pending:"En attente",approved:"Validé",rejected:"Rejeté",changes_requested:"Correction demandée"})[s]||s;}
async function decide(id,status,note){
  const {error}=await db.from("submissions").update({status,admin_note:note,reviewed_at:new Date().toISOString()}).eq("id",id);
  if(error) alert(error.message); else await refreshLists();
}
$("login").onclick=()=>auth("login");$("signup").onclick=()=>auth("signup");
$("submit").onclick=submitFile;
$("logout").onclick=async()=>{await db.auth.signOut();currentUser=null;$("app").hidden=true;$("auth").hidden=false;};
if("serviceWorker" in navigator) window.addEventListener("load",()=>navigator.serviceWorker.register("./sw.js").catch(()=>{}));
init();