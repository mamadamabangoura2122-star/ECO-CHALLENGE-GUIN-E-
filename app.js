// MPMIR DIGITAL — configuration Supabase
// Utilise uniquement la Project URL et la Publishable key (jamais la clé secret/service_role).
const SUPABASE_URL = "https://nxvyxjfdwtwjcuxygosu.supabase.co";
const SUPABASE_KEY = "sb_publishable_WNjR3COKMr6CTTUQfYRbRA_lOjjUmBa";
const BUCKET = "mpmir-files";
let db=null,currentUser=null,currentProfile=null;
const $=id=>document.getElementById(id);
const say=(id,msg)=>{const el=$(id);if(el)el.textContent=msg||""};
const configured=()=>SUPABASE_URL.startsWith("https://")&&!SUPABASE_KEY.includes("COLLE_ICI");
function init(){
  if(!configured()){$("setup").hidden=false;return;}
  if(!window.supabase){say("authmsg","Impossible de charger Supabase. Vérifie ta connexion Internet.");return;}
  $("setup").hidden=true;db=window.supabase.createClient(SUPABASE_URL,SUPABASE_KEY);
  db.auth.getSession().then(({data,error})=>{if(error)say("authmsg",error.message);if(data.session)loadApp(data.session.user)});
}
async function auth(mode){
  if(!configured())return say("authmsg","Configuration Supabase manquante dans app.js.");
  const email=$("email").value.trim(),password=$("password").value;
  if(!email||!password)return say("authmsg","Renseigne ton e-mail et ton mot de passe.");
  if(password.length<6)return say("authmsg","Le mot de passe doit contenir au moins 6 caractères.");
  const r=mode==="signup"?await db.auth.signUp({email,password}):await db.auth.signInWithPassword({email,password});
  if(r.error)return say("authmsg",r.error.message);
  if(mode==="signup")say("authmsg","Compte créé. Vérifie ton e-mail si une confirmation est demandée, puis connecte-toi.");
  else await loadApp(r.data.user);
}
async function loadApp(user){
  currentUser=user;
  const {data:profile,error}=await db.from("profiles").select("display_name,role").eq("id",user.id).single();
  if(error){say("authmsg","Profil introuvable. Le script SQL doit être installé dans Supabase.");return;}
  currentProfile=profile;$("auth").hidden=true;$("app").hidden=false;
  $("hello").textContent="Bienvenue, "+(profile.display_name||user.email);
  $("role").textContent=profile.role==="admin"?"Administrateur":"Partenaire";
  $("partner").hidden=profile.role==="admin";$("admin").hidden=profile.role!=="admin";
  await refreshLists();
}
async function submitFile(){
  const file=$("file").files[0],title=$("title").value.trim(),kind=$("kind").value;
  if(!file||!title)return say("submitmsg","Ajoute un titre et sélectionne un fichier.");
  if(file.size>15*1024*1024)return say("submitmsg","Fichier trop volumineux (maximum 15 Mo).");
  const id=crypto.randomUUID(),safe=file.name.replace(/[^a-zA-Z0-9._-]/g,"_"),path=`${currentUser.id}/${id}/${safe}`;
  say("submitmsg","Envoi en cours…");
  const up=await db.storage.from(BUCKET).upload(path,file,{upsert:false});
  if(up.error)return say("submitmsg",up.error.message);
  const ins=await db.from("submissions").insert({id,owner_id:currentUser.id,title,kind,file_path:path,file_name:file.name,status:"pending"});
  if(ins.error){say("submitmsg","Fichier envoyé mais enregistrement impossible : "+ins.error.message);return;}
  $("title").value="";$("file").value="";say("submitmsg","Soumission envoyée. Elle est en attente de validation.");
  await refreshLists();
}
async function openFile(path){
  const r=await db.storage.from(BUCKET).createSignedUrl(path,300);
  if(r.error){alert(r.error.message);return;}
  window.open(r.data.signedUrl,"_blank","noopener");
}
async function refreshLists(){
  const mine=await db.from("submissions").select("*").eq("owner_id",currentUser.id).order("created_at",{ascending:false});
  $("mine").replaceChildren();
  (mine.data||[]).forEach(x=>$("mine").append(makeItem(x)));
  const approved=await db.from("submissions").select("*").eq("status","approved").order("created_at",{ascending:false});
  $("library").replaceChildren();
  for(const x of approved.data||[]){const el=makeItem(x);const b=document.createElement("button");b.textContent="Ouvrir le fichier";b.onclick=()=>openFile(x.file_path);el.append(b);$("library").append(el);}
  if(!(approved.data||[]).length)$("library").textContent="Aucun contenu validé pour le moment.";
  if(currentProfile.role==="admin"){
    const pending=await db.from("submissions").select("*").eq("status","pending").order("created_at",{ascending:true});
    $("pending").replaceChildren();
    (pending.data||[]).forEach(x=>{
      const el=makeItem(x),open=document.createElement("button");open.textContent="Consulter";open.onclick=()=>openFile(x.file_path);
      const yes=document.createElement("button");yes.textContent="Valider";yes.onclick=()=>decide(x.id,"approved","");
      const no=document.createElement("button");no.textContent="Rejeter";no.className="secondary";no.onclick=()=>decide(x.id,"rejected","Soumission rejetée.");
      const edit=document.createElement("button");edit.textContent="Demander correction";edit.className="secondary";edit.onclick=()=>{const n=prompt("Indique la correction demandée :");if(n)decide(x.id,"changes_requested",n)};
      el.append(open,yes,no,edit);$("pending").append(el);
    });
    if(!(pending.data||[]).length)$("pending").textContent="Aucune soumission en attente.";
  }
}
function makeItem(x){
  const el=document.createElement("div");el.className="item";
  const t=document.createElement("strong");t.textContent=x.title;
  const m=document.createElement("div");m.className="status";m.textContent=`${x.kind} · ${x.file_name} · ${statusName(x.status)}`;
  el.append(t,m);if(x.admin_note){const n=document.createElement("p");n.textContent="Note : "+x.admin_note;el.append(n)}return el;
}
function statusName(s){return({pending:"En attente",approved:"Validé",rejected:"Rejeté",changes_requested:"Correction demandée"})[s]||s}
async function decide(id,status,note){
  const {error}=await db.from("submissions").update({status,admin_note:note,reviewed_at:new Date().toISOString()}).eq("id",id);
  if(error)alert(error.message);else await refreshLists();
}
$("login").onclick=()=>auth("login");$("signup").onclick=()=>auth("signup");$("submit").onclick=submitFile;
$("logout").onclick=async()=>{await db.auth.signOut();currentUser=null;$("app").hidden=true;$("auth").hidden=false};
if("serviceWorker"in navigator)window.addEventListener("load",()=>navigator.serviceWorker.register("./sw.js").catch(()=>{}));
init();
