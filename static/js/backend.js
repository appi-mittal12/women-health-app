'use strict';
/* PeriodEase optional cloud features. The app is local-first and works fully without any of this.
   When the server is reachable and Supabase is set up, this adds:
   - Settings: sign in / create account, encrypted backup and restore, sign out, delete account
   - Partner Sharing: a private web link that expires after 30 days and can be stopped any time
   Cycle data is only ever uploaded as ciphertext locked with a passphrase that never leaves this device. */
(()=>{
const AUK='periodease_auth',SHK='periodease_share',LBK='periodease_lastbackup',ITER=310000;
let CFG=null,AU=null;
try{AU=JSON.parse(localStorage.getItem(AUK))}catch(e){AU=null}
const saveAu=()=>{try{AU?localStorage.setItem(AUK,JSON.stringify(AU)):localStorage.removeItem(AUK)}catch(e){}};
const authOn=()=>!!(CFG&&CFG.auth);
const serverOn=()=>CFG!==null;
const sbPost=(path,body,tok)=>fetch(CFG.url+'/auth/v1'+path,{method:'POST',headers:{'Content-Type':'application/json',apikey:CFG.anon_key,...(tok?{Authorization:'Bearer '+tok}:{})},body:JSON.stringify(body)});
const setAu=(j,email)=>{AU={access:j.access_token,refresh:j.refresh_token,exp:j.expires_at?j.expires_at*1000:Date.now()+(j.expires_in||3600)*1000,email:email||(AU&&AU.email)||''};saveAu()};
let renewing=null;
const renew=()=>{if(!AU||!authOn())return Promise.resolve(false);
 return renewing=renewing||sbPost('/token?grant_type=refresh_token',{refresh_token:AU.refresh}).then(async r=>{
  if(r.ok){setAu(await r.json());return true}
  if(r.status>=400&&r.status<500){AU=null;saveAu()}return false}).catch(()=>false).finally(()=>{renewing=null})};
async function api(url,opts={}){
 if(AU&&AU.exp-Date.now()<60000)await renew();
 const send=()=>fetch(url,{...opts,headers:{'Content-Type':'application/json',...(opts.headers||{}),...(AU?{Authorization:'Bearer '+AU.access}:{})}});
 let r=await send();
 if(r.status===401&&AU&&await renew())r=await send();
 return r}

/* ---- encryption: AES-GCM, key from a passphrase (PBKDF2). Same format as earlier PeriodEase backups. ---- */
const toB64=buf=>{const a=new Uint8Array(buf);let s='';for(let i=0;i<a.length;i+=8192)s+=String.fromCharCode.apply(null,a.subarray(i,i+8192));return btoa(s)};
const fromB64=t=>Uint8Array.from(atob(t),c=>c.charCodeAt(0));
async function keyFor(pass,salt,it){const m=await crypto.subtle.importKey('raw',new TextEncoder().encode(pass),'PBKDF2',false,['deriveKey']);
 return crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:it,hash:'SHA-256'},m,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])}
const snapshot=()=>{const o=JSON.parse(JSON.stringify(db));delete o.pinHash;delete o.hideHash;return o}; /* PIN and Hide code stay on each device */
async function seal(pass){const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12)),key=await keyFor(pass,salt,ITER);
 const ct=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,new TextEncoder().encode(JSON.stringify(snapshot())));
 return JSON.stringify({v:1,it:ITER,s:toB64(salt),i:toB64(iv),c:toB64(ct)})}
async function unseal(blob,pass){const o=JSON.parse(blob),it=Math.min(Math.max(o.it|0,100000),2000000),key=await keyFor(pass,fromB64(o.s),it);
 const pt=await crypto.subtle.decrypt({name:'AES-GCM',iv:fromB64(o.i)},key,fromB64(o.c));return JSON.parse(new TextDecoder().decode(pt))}
async function getRemote(){const r=await api('/api/me/data');if(r.status===404)return null;if(!r.ok)throw new Error(r.status===401?'signin':'server');return r.json()}
const friendly=e=>e&&e.name==='OperationError'?'That passphrase does not match your backup.':e&&e.message==='signin'?'Please sign in again.':e&&e.message==='conflict'?'Another device saved a backup at the same moment. Try again.':'Could not reach the server. Check your connection and try again.';

/* ---- Settings: account and backup card ---- */
const EMAIL=/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
function accountHTML(){
 if(!serverOn())return `<section class="card" id="acct"><h3>Account &amp; encrypted backup <span class="badge">Optional</span></h3><p class="muted">Cloud features are not available right now. PeriodEase keeps working on this device.</p></section>`;
 if(!authOn())return `<section class="card" id="acct"><h3>Account &amp; encrypted backup <span class="badge">Optional</span></h3><p class="muted">Accounts are not switched on for this copy of PeriodEase. Everything works on this device.</p></section>`;
 if(!AU)return `<section class="card" id="acct"><h3>Account &amp; encrypted backup <span class="badge">Optional</span></h3>
  <p class="muted">Sign in only if you want a backup you can restore on another phone. Your email is used just to sign you in. There is no password-reset email, so keep your password safe.</p>
  <label for="aEmail">Email</label><input id="aEmail" type="email" autocomplete="email" inputmode="email">
  <label for="aPass">Password (8+ characters)</label><input id="aPass" type="password" autocomplete="current-password">
  <p class="error" id="aErr" role="alert"></p>
  <button class="btn" id="aIn">Sign in</button><button class="btn secondary" id="aUp">Create account</button></section>`;
 return `<section class="card" id="acct"><h3>Account &amp; encrypted backup <span class="badge">Signed in</span></h3>
  <p class="muted">Signed in as <b>${esc(AU.email||'your account')}</b>.</p>
  <p class="muted small">Your data is locked on this device with a passphrase only you know, then stored. We cannot read it and we cannot recover it if you forget the passphrase. Your PIN and Hide code are never backed up.</p>
  <label for="bPass">Backup passphrase (8+ characters)</label><input id="bPass" type="password" autocomplete="new-password">
  <p class="muted small" id="bMsg" role="status"></p>
  <button class="btn" id="bPush">Back up now</button><button class="btn secondary" id="bPull">Restore from backup</button><button class="btn secondary" id="aOut">Sign out</button></section>`}

function bindAccount(){
 const E=id=>document.getElementById(id);
 const auth=async create=>{const em=E('aEmail').value.trim().toLowerCase(),pw=E('aPass').value,err=E('aErr');err.textContent='';
  if(!EMAIL.test(em)){err.textContent='Enter a valid email address.';return}
  if(pw.length<8){err.textContent='Use a password of at least 8 characters.';return}
  try{const r=create?await sbPost('/signup',{email:em,password:pw}):await sbPost('/token?grant_type=password',{email:em,password:pw}),j=await r.json().catch(()=>({}));
   if(r.ok&&j.access_token){setAu(j,em);render();toast(create?'Account created ✓':'Signed in ✓');return}
   if(r.ok&&create){err.textContent='Account created. Check your email to confirm it, then sign in.';return}
   const c=j.error_code||j.code||j.error||'';
   err.textContent=c==='invalid_credentials'?'Wrong email or password.':c==='user_already_exists'?'That email already has an account. Tap Sign in.':c==='weak_password'?'Choose a stronger password.':c==='email_not_confirmed'?'This account needs email confirmation first.':(r.status===429||/rate_limit/.test(c))?'Too many attempts. Try again in a little while.':'Could not '+(create?'create the account':'sign in')+'. You can keep using PeriodEase without an account.'
  }catch(e){err.textContent='No connection. You can keep using PeriodEase without an account.'}};
 if(E('aIn')){E('aIn').onclick=()=>auth(false);E('aUp').onclick=()=>auth(true)}
 if(E('aOut'))E('aOut').onclick=()=>{const t=AU&&AU.access;AU=null;saveAu();try{localStorage.removeItem(LBK)}catch(e){}if(t&&authOn())sbPost('/logout',{},t).catch(()=>{});render();toast('Signed out')};
 const say=(t,bad)=>{const m=E('bMsg');m.textContent=t;m.className=(bad?'error':'muted')+' small'};
 const pass=()=>{const p=E('bPass').value;if(p.length<8){say('Use a passphrase of at least 8 characters.',true);return null}return p};
 if(E('bPush'))E('bPush').onclick=async()=>{const p=pass();if(!p)return;const b=E('bPush');b.disabled=true;say('Backing up…');
  try{const rem=await getRemote();let ver=0;
   if(rem){await unseal(rem.blob,p);ver=rem.version;
    if(String(rem.version)!==localStorage.getItem(LBK)&&!confirm('A backup from another device (or an earlier one) already exists. Replace it with the data on this device?')){say('Cancelled. Nothing was changed.');b.disabled=false;return}}
   const r=await api('/api/me/data',{method:'PUT',body:JSON.stringify({blob:await seal(p),version:ver})});
   if(r.status===409)throw new Error('conflict');if(!r.ok)throw new Error(r.status===401?'signin':'server');
   const j=await r.json();try{localStorage.setItem(LBK,String(j.version))}catch(e){}
   say('Backed up at '+new Date().toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})+'.');toast('Backed up ✓')
  }catch(e){say(friendly(e),true)}b.disabled=false};
 if(E('bPull'))E('bPull').onclick=async()=>{const p=pass();if(!p)return;const b=E('bPull');b.disabled=true;say('Looking for your backup…');
  try{const rem=await getRemote();if(!rem){say('No backup found for this account yet.',true);b.disabled=false;return}
   const st=await unseal(rem.blob,p);
   if(!confirm('Replace the data on this device with your backup'+(rem.updated?' from '+new Date(rem.updated).toLocaleString():'')+'? Your PIN and Hide code stay as they are.')){say('Cancelled. Nothing was changed.');b.disabled=false;return}
   const keep={pinHash:db.pinHash,hideHash:db.hideHash};Object.keys(db).forEach(k=>delete db[k]);Object.assign(db,st,keep,{onboarded:true});save();
   try{localStorage.setItem(LBK,String(rem.version))}catch(e){}render();toast('Backup restored ✓')
  }catch(e){say(friendly(e),true)}b.disabled=false};
}

/* delete everything, including the account and cloud copy when signed in */
function hookDelete(){const d=document.getElementById('deleteBtn');if(!d)return;
 d.onclick=async()=>{
  if(!confirm(AU?'Delete ALL PeriodEase data on this device, your account and your cloud backup? This cannot be undone.':'Delete ALL PeriodEase data on this device? This cannot be undone.'))return;
  if(AU){try{const r=await api('/api/me',{method:'DELETE'});if(!r.ok)throw 0}catch(e){alert('Could not delete your account and cloud backup, so nothing was deleted. Check your connection, sign in again if needed, and retry.');return}}
  try{const s=JSON.parse(localStorage.getItem(SHK));if(s&&s.token)await fetch('/api/share/'+s.token,{method:'DELETE',headers:{'X-Revoke-Key':s.key}}).catch(()=>{})}catch(e){}
  [KEY,AUK,SHK,LBK].forEach(k=>{try{localStorage.removeItem(k)}catch(e){}});location.hash='#/welcome';location.reload()}}

/* ---- Partner Sharing: private link ---- */
const iso=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
const addDays=(s,n)=>{const d=new Date(s+'T12:00:00');d.setDate(d.getDate()+n);return iso(d)};
const daysBetween=(a,b)=>Math.round((new Date(b+'T12:00:00')-new Date(a+'T12:00:00'))/864e5);
function lastPeriodStart(){const days=Object.keys(db.logs).filter(k=>db.logs[k]&&db.logs[k].flow&&k<=todayISO()).sort();let start=null;
 for(const k of days){if(!db.logs[addDays(k,-1)]||!db.logs[addDays(k,-1)].flow)start=k}return start}
const loadShare=()=>{try{const s=JSON.parse(localStorage.getItem(SHK));return s&&s.token&&Date.now()-s.at<30*864e5?s:null}catch(e){return null}};
function linkHTML(){
 if(!serverOn())return `<section class="card" id="lnk"><h3>Share as a link <span class="badge">Optional</span></h3><p class="muted">Links are not available right now. You can still copy a summary above.</p></section>`;
 const s=loadShare();
 return `<section class="card" id="lnk"><h3>Share as a link <span class="badge">Optional</span></h3>
  <p class="muted">Makes a private web page your partner can open. It expires after 30 days and you can stop sharing any time. Anyone who has the link can see what you choose, so send it only to people you trust.</p>
  ${s?`<label for="lkUrl">Your link</label><input id="lkUrl" readonly value="${esc(location.origin+s.url)}">
   <button class="btn" id="lkCopy">Copy link</button><button class="btn danger" id="lkStop">Stop sharing</button>`
  :`<label for="lkName">Your first name (shown on the page)</label><input id="lkName" maxlength="30" autocomplete="off">
   <label style="font-weight:600"><input class="check" type="checkbox" id="lkNext" checked> Next period dates</label>
   <label style="font-weight:600"><input class="check" type="checkbox" id="lkDay" checked> Today's cycle day</label>
   <p class="error" id="lkErr" role="alert"></p><button class="btn" id="lkMake">Create link</button>`}</section>`}
function bindLink(){const E=id=>document.getElementById(id);
 if(E('lkMake'))E('lkMake').onclick=async()=>{const err=E('lkErr');err.textContent='';
  const start=lastPeriodStart(),body={name:E('lkName').value.trim().slice(0,30)};
  if(!E('lkNext').checked&&!E('lkDay').checked){err.textContent='Choose at least one thing to share.';return}
  if(!start){err.textContent='Log a period day with Flow in Cycle first, so there is something to share.';return}
  if(E('lkNext').checked){const nx=addDays(start,db.cycleLength);body.next=nx;body.next_from=addDays(nx,-2);body.next_to=addDays(nx,2)}
  if(E('lkDay').checked){const cd=daysBetween(start,todayISO())+1;if(cd>=1&&cd<=90)body.cycle_day=cd}
  if(Object.keys(body).length<2){err.textContent='Nothing to share yet. Log your latest period first.';return}
  const b=E('lkMake');b.disabled=true;
  try{const r=await api('/api/share',{method:'POST',body:JSON.stringify(body)});if(!r.ok)throw 0;const j=await r.json();
   localStorage.setItem(SHK,JSON.stringify({token:j.token,key:j.revoke_key,url:j.url,at:Date.now()}));render();toast('Link created ✓')}
  catch(e){err.textContent='Could not create the link. Check your connection and try again.';b.disabled=false}};
 if(E('lkCopy'))E('lkCopy').onclick=async()=>{const u=E('lkUrl');try{await navigator.clipboard.writeText(u.value);toast('Link copied ✓')}catch(e){u.select();toast('Select and copy the link')}};
 if(E('lkStop'))E('lkStop').onclick=async()=>{const s=loadShare();if(!s)return;if(!confirm('Stop sharing? The link will stop working for everyone.'))return;
  try{const r=await fetch('/api/share/'+s.token,{method:'DELETE',headers:{'X-Revoke-Key':s.key}});if(!r.ok&&r.status!==404)throw 0;localStorage.removeItem(SHK);render();toast('Sharing stopped')}
  catch(e){toast('Could not stop sharing. Try again.')}}}

/* ---- hook into the existing screens ---- */
const _settings=ROUTES.settings,_partner=ROUTES.partner;
ROUTES.settings=()=>{_settings();const m=document.getElementById('main');if(!m)return;m.insertAdjacentHTML('beforeend',accountHTML());bindAccount();hookDelete()};
ROUTES.partner=()=>{_partner();const m=document.getElementById('main');if(!m)return;m.insertAdjacentHTML('beforeend',linkHTML());bindLink()};

/* find out what the server offers, then redraw the current screen once */
fetch('/api/config').then(r=>r.ok?r.json():null).then(j=>{CFG=j&&typeof j==='object'?j:null}).catch(()=>{CFG=null}).finally(()=>{
 const r=(location.hash.replace(/^#\//,'')||'').split('/')[0];if(['settings','partner'].includes(r)&&!hideMode)render()});
})();
