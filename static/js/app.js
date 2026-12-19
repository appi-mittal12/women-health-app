'use strict';
/* PeriodEase — local-first. Optional cloud features (account, encrypted backup, partner links) live in js/backend.js.
   Everything you enter is stored in this browser (localStorage) unless you turn those on. No analytics. */
const KEY='periodease_v1';
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const todayISO=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')};
const fmtDate=iso=>new Date(iso+'T12:00:00').toLocaleDateString('en-IN',{weekday:'short',day:'numeric',month:'short',year:'numeric'});
const hash=s=>{let h=0;for(const c of String(s))h=((h<<5)-h+c.charCodeAt(0))|0;return 'h'+h};
let db;
try{db=JSON.parse(localStorage.getItem(KEY))||{}}catch(e){db={}}
db=Object.assign({onboarded:false,name:'',guide:'rose',pads:0,cycleLength:28,periodLength:5,logs:{},plans:[],codeWord:'',contacts:[],hideHash:'',pinHash:'',partner:{cycle:true,plans:false,mood:false}},db);
const save=()=>localStorage.setItem(KEY,JSON.stringify(db));
let toastTimer,undoFn=null;
function toast(msg,undo){const t=$('#toast');t.innerHTML=esc(msg)+(undo?' <button id="undoBtn">Undo</button>':'');t.classList.add('show');undoFn=undo||null;
 const b=$('#undoBtn');if(b)b.onclick=()=>{if(undoFn)undoFn();t.classList.remove('show')};
 clearTimeout(toastTimer);toastTimer=setTimeout(()=>t.classList.remove('show'),4500)}
const NAV=[['home','🏠','Home'],['rescue','🆘','Rescue'],['cycle','🌙','Cycle'],['explore','🧭','Explore'],['profile','👤','Profile']];
const PARENT={plans:'cycle',calm:'explore',code:'explore',places:'explore',hide:'explore',library:'explore',article:'explore',calculators:'explore',pregnancy:'explore',partner:'explore',settings:'profile',privacy:'profile',terms:'profile'};
const MENU=[['home','🏠','Home'],['rescue','🆘','Rescue'],['cycle','🌙','Cycle'],['plans','🗓️','Plans'],['calm','🌿','Calm Space'],['code','🤫','Code Word'],['places','📍','Safe Places'],['hide','🙈','Hide'],['library','📚','Health Library'],['calculators','🧮','Calculators'],['pregnancy','🤰','Pregnancy'],['partner','💌','Partner Sharing'],['explore','🧭','Explore'],['profile','👤','Profile'],['settings','⚙️','Settings'],['privacy','🔒','Privacy'],['terms','📄','Terms']];
let menuOpen=false,hideMode=false;
function layout(route,title,body){
 const active=PARENT[route]||route;
 document.title=(title?title+' · ':'')+'PeriodEase';
 $('#app').innerHTML=`<div class="shell">
 <header class="top"><button class="iconbtn" id="menuBtn" aria-label="Open menu" aria-expanded="${menuOpen}">☰</button>
 <div class="logo">Period<span>Ease</span></div><div class="spacer"></div><span class="label">🔒 On this device</span></header>
 ${menuOpen?`<div class="drawer" id="drawer"><div class="panel" role="dialog" aria-label="Menu">
   <div class="row"><div class="logo">Period<span>Ease</span></div><button class="iconbtn" id="closeMenu" aria-label="Close menu">✕</button></div>
   ${MENU.map(m=>`<a href="#/${m[0]}">${m[1]} ${m[2]}</a>`).join('')}
   <p class="muted small">Your data stays in this browser unless you turn on the optional encrypted backup.</p></div></div>`:''}
 <main id="main">${body}</main>
 <nav class="bottom" aria-label="Main">${NAV.map(n=>`<a href="#/${n[0]}" class="${active===n[0]?'active':''}" ${route===n[0]?'aria-current="page"':''}><span class="ic">${n[1]}</span>${n[2]}</a>`).join('')}</nav></div>`;
 $('#menuBtn').onclick=()=>{menuOpen=true;render()};
 const c=$('#closeMenu');if(c)c.onclick=()=>{menuOpen=false;render()};
 const d=$('#drawer');if(d)d.onclick=e=>{if(e.target===d){menuOpen=false;render()}};
 $$('.drawer a').forEach(a=>a.onclick=()=>menuOpen=false);
 window.scrollTo(0,0);
}
const tile=(route,ic,t,s)=>`<a class="tile" href="#/${route}"><span class="ic">${ic}</span><b>${t}</b><span>${s}</span></a>`;
const back=(route,label)=>`<p><a href="#/${route}">← ${label}</a></p>`;

function vWelcome(){
 layout('welcome','Welcome',`<section class="hero"><div class="art" aria-hidden="true">🌸</div>
 <p class="eyebrow">Welcome to</p><h1>PeriodEase</h1>
 <p>A calm companion for your cycle, your plans and the moments in between.</p>
 <p><span class="badge">🔒 Private by design</span></p>
 <p class="muted">No account needed. Everything you enter stays in this browser on this device. An account is optional, only for an encrypted backup you can restore on another phone. Export or delete everything any time in Settings.</p>
 <button class="btn" id="start">Let's start</button>
 <a class="btn secondary" href="#/privacy">Privacy</a> <a class="btn secondary" href="#/terms">Terms</a></section>`);
 $('#start').onclick=()=>{db.onboarded=true;save();location.hash='#/home';toast('Welcome to PeriodEase 🌸')};
}
function vHome(){
 const next=db.plans.filter(p=>p.date>=todayISO()).sort((a,b)=>a.date.localeCompare(b.date))[0];
 layout('home','Home',`
 <p class="eyebrow">Hello${db.name?', '+esc(db.name):''} 👋</p><h1>How are you today?</h1>
 <div class="rescue-card"><h2 style="margin-top:0">Caught off guard?</h2>
 <p>Period started unexpectedly? Breathe. Rescue gives you five quick steps and helps you find a safe place near you.</p>
 <a class="btn" href="#/rescue">🆘 Open Rescue</a></div>
 <div class="grid">
 ${tile('cycle','🌙','Cycle','Log & predict')}${tile('plans','🗓️','Plans','Be ready')}
 ${tile('calm','🌿','Calm Space','Breathe & reset')}${tile('code','🤫','Code Word','Ask discreetly')}
 ${tile('places','📍','Safe Places','Help near you')}${tile('hide','🙈','Hide','Quick privacy')}
 ${tile('library','📚','Health Library','Guides & answers')}${tile('explore','🧭','Explore','All features')}
 </div>
 <section class="card"><h3>🗓️ My next plan</h3>
 ${next?`<p><b>${esc(next.title)}</b><br>${fmtDate(next.date)}</p><div class="progress" aria-label="Packing progress"><i style="width:${packPct(next)}%"></i></div><p class="muted small">${packPct(next)}% packed — tick items in Plans to fill this bar.</p>`
 :`<p class="muted">No plan yet. Add one so you are ready before a trip, exam or event.</p>`}
 <a class="btn secondary" href="#/plans">Add a plan</a></section>
 <section class="card"><h3>🎒 Pads in my bag: <span id="pads">${db.pads}</span></h3>
 <p class="muted small">Keep count so you are never caught without one.</p>
 <div class="row"><button class="btn secondary" id="padMinus" aria-label="One less pad">−</button>
 <button class="btn secondary" id="padPlus" aria-label="One more pad">+</button></div></section>`);
 const upd=d=>{db.pads=Math.max(0,db.pads+d);save();$('#pads').textContent=db.pads};
 $('#padPlus').onclick=()=>upd(1);$('#padMinus').onclick=()=>upd(-1);
}
const packPct=p=>p.items.length?Math.round(100*p.items.filter(i=>i.done).length/p.items.length):0;
const RESCUE={
 Class:['Step out calmly — you can say you need the washroom.','Check your bag for a pad, or use your Code Word with a friend.','Go to the nearest washroom (Safe Places can help you find one).','Change, wash hands, take three slow breaths.','Come back when ready. You have got this.'],
 Exam:['Raise your hand and ask to step out — invigilators understand.','Take your pouch/bag if allowed.','Nearest washroom first; change and breathe.','Sip water if you can.','Return and refocus — one question at a time.'],
 Travel:['Find the nearest washroom, pharmacy or rest stop below.','Change and keep a spare pad in your pocket.','Drink water and eat something small if you feel faint.','Sit for two minutes and breathe slowly.','Continue your journey when you feel steady.'],
 Office:['Step away to the washroom — no explanation needed.','Change; keep a spare in your desk for next time.','Cold water on your face can help cramps and stress.','Take a short walk or stretch.','Return when ready; consider a quieter task first.'],
 Event:['Slip to the washroom or a quiet corner.','Change; check your outfit in the mirror, tie a layer if needed.','Ask a trusted friend using your Code Word if you need help.','Breathe, sip water.','Rejoin and enjoy — nobody is watching as much as you think.'],
 Home:['You are in a safe place. Change into something comfortable.','Use a hot-water bottle for cramps.','Drink something warm and rest.','Log today in Cycle so predictions improve.','Be kind to yourself today.']};
let rescueCtx='Class';
function vRescue(){
 layout('rescue','Rescue',`<p class="eyebrow">Rescue</p><h1>Where are you?</h1>
 <p class="muted">It's started? Breathe. Choose where you are — five quick steps and you'll be sorted.</p>
 <div class="chips" role="group" aria-label="Where are you">
 ${Object.keys(RESCUE).map(k=>`<button class="chip" data-ctx="${k}" aria-pressed="${k===rescueCtx}">${k}</button>`).join('')}</div>
 <section class="card"><h3>Your 5 steps — ${rescueCtx}</h3><ol>${RESCUE[rescueCtx].map(s=>`<li style="margin:10px 0">${s}</li>`).join('')}</ol>
 <a class="btn" href="#/places">📍 Find a safe place near me</a>
 <a class="btn secondary" href="#/calm">🌿 Calm Space breathing</a></section>
 <section class="card"><h3>⚠️ When should I see a doctor?</h3>
 <p>Seek medical help promptly if you soak a pad/tampon every hour for several hours, feel faint or dizzy, have severe pain that painkillers don't ease, bleed between periods, or your period lasts more than 7 days.</p>
 <p class="muted small">General information only, not medical advice. Source: NHS, “Heavy periods” & “Period pain”, nhs.uk — checked Dec 2026. PeriodEase cannot diagnose anything.</p></section>`);
 $$('[data-ctx]').forEach(b=>b.onclick=()=>{rescueCtx=b.dataset.ctx;render()});
}
function vExplore(){
 layout('explore','Explore',`<h1>Explore</h1><p class="muted">Everything in PeriodEase, in one place.</p>
 <div class="grid">
 ${tile('rescue','🆘','Rescue','Where are you?')}${tile('cycle','🌙','Cycle','Log & predict')}
 ${tile('plans','🗓️','Plans','Be ready')}${tile('calm','🌿','Calm Space','Breathe')}
 ${tile('code','🤫','Code Word','Ask discreetly')}${tile('places','📍','Safe Places','Help near you')}
 ${tile('hide','🙈','Hide','Quick privacy')}${tile('library','📚','Health Library','Guides & answers')}
 ${tile('calculators','🧮','Calculators','Ovulation & due date')}${tile('pregnancy','🤰','Pregnancy','Week by week')}
 ${tile('partner','💌','Partner Sharing','Share only what you choose')}${tile('settings','⚙️','Settings','PIN, export, delete')}
 </div>`);
}
let calCursor=new Date();calCursor.setDate(1);let selDate=todayISO();
function vCycle(){
 const y=calCursor.getFullYear(),m=calCursor.getMonth();
 const first=new Date(y,m,1).getDay(),days=new Date(y,m+1,0).getDate(),today=todayISO();
 const log=db.logs[selDate]||{};
 let cells=['SUN','MON','TUE','WED','THU','FRI','SAT'].map(d=>`<div class="dow">${d}</div>`).join('');
 for(let i=0;i<first;i++)cells+='<div></div>';
 for(let d=1;d<=days;d++){const iso=`${y}-${String(m+1).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
  cells+=`<button class="day ${iso===today?'today':''} ${db.logs[iso]?'logged':''} ${iso===selDate?'selected':''}" data-date="${iso}" ${iso>today?'disabled title="Future date"':''} aria-label="${fmtDate(iso)}${db.logs[iso]?' logged':''}">${d}</button>`}
 const chipGroup=(name,opts,val)=>`<label>${name}</label><div class="chips">${opts.map(o=>`<button type="button" class="chip" data-g="${name}" data-v="${o}" aria-pressed="${val===o}">${o}</button>`).join('')}</div>`;
 layout('cycle','Cycle',`<h1>Cycle</h1><p class="muted">Tap a day, log how you feel, then press Save. Estimates only — not contraception, and PeriodEase cannot diagnose anything.</p>
 <section class="card"><div class="row"><button class="btn secondary smallbtn" id="prevM">← Prev</button>
 <h3 style="text-align:center">${calCursor.toLocaleDateString('en-IN',{month:'long',year:'numeric'})}</h3>
 <button class="btn secondary smallbtn" id="nextM">Next →</button></div>
 <div class="calendar">${cells}</div>
 <p class="muted small">Terracotta = logged · outline = today · grey = future (cannot log yet)</p></section>
 <section class="card"><h3>Log — ${fmtDate(selDate)}</h3>
 ${chipGroup('Flow',['Spotting','Light','Medium','Heavy'],log.flow)}
 ${chipGroup('Mood',['Happy','Calm','Low','Anxious','Irritable','Tired'],log.mood)}
 <label>Symptoms</label><div class="chips">${['Cramps','Headache','Bloating','Back pain','Fatigue','Cravings','Acne','Nausea'].map(s=>`<button type="button" class="chip" data-sym="${s}" aria-pressed="${(log.symptoms||[]).includes(s)}">${s}</button>`).join('')}</div>
 <label for="pain">Pain level (0–10): <span id="painVal">${log.pain||0}</span></label>
 <input id="pain" type="range" min="0" max="10" value="${log.pain||0}">
 <label for="note">Note (private, stays on this device)</label>
 <textarea id="note" placeholder="Anything you want to remember…">${esc(log.note||'')}</textarea>
 <p class="error" id="cycleErr"></p>
 <button class="btn" id="saveLog">Save log</button>
 ${db.logs[selDate]?'<button class="btn secondary" id="delLog">Delete this log</button>':''}</section>
 <section class="card"><h3>Your settings</h3><p class="muted">Cycle length ${db.cycleLength} days · Period length ${db.periodLength} days. Change these in <a href="#/settings">Settings</a>. Predictions improve as you log more cycles.</p></section>`);
 const draft={flow:log.flow||'',mood:log.mood||'',symptoms:[...(log.symptoms||[])]};
 $$('[data-date]').forEach(b=>b.onclick=()=>{selDate=b.dataset.date;render()});
 $('#prevM').onclick=()=>{calCursor.setMonth(m-1);render()};$('#nextM').onclick=()=>{calCursor.setMonth(m+1);render()};
 $$('[data-g]').forEach(b=>b.onclick=()=>{draft[b.dataset.g.toLowerCase()]=b.dataset.v;$$('[data-g="'+b.dataset.g+'"]').forEach(x=>x.setAttribute('aria-pressed',x===b))});
 $$('[data-sym]').forEach(b=>b.onclick=()=>{const s=b.dataset.sym,i=draft.symptoms.indexOf(s);i>=0?draft.symptoms.splice(i,1):draft.symptoms.push(s);b.setAttribute('aria-pressed',i<0)});
 $('#pain').oninput=e=>$('#painVal').textContent=e.target.value;
 $('#saveLog').onclick=()=>{if(!draft.flow&&!draft.mood&&!draft.symptoms.length&&!$('#note').value.trim()){$('#cycleErr').textContent='Choose at least one thing to log, or write a note.';return}
  const prev=db.logs[selDate];db.logs[selDate]={...draft,pain:+$('#pain').value,note:$('#note').value.trim()};save();render();
  toast('Saved on this device ✓',()=>{prev?db.logs[selDate]=prev:delete db.logs[selDate];save();render()})};
 const del=$('#delLog');if(del)del.onclick=()=>{const prev=db.logs[selDate];delete db.logs[selDate];save();render();toast('Log deleted',()=>{db.logs[selDate]=prev;save();render()})};
}

function vPlans(){
 layout('plans','Plans',`${back('cycle','Cycle')}<h1>Plans</h1>
 <p class="muted">Plan ahead for a trip, exam or event so your period never catches you off guard.</p>
 <section class="card"><h3>Add a plan</h3>
 <label for="pTitle">Plan name</label><input id="pTitle" placeholder="e.g. College trip">
 <label for="pDate">Date (required)</label><input id="pDate" type="date">
 <p class="error" id="pErr"></p><button class="btn" id="addPlan">Add plan</button></section>
 ${db.plans.length?db.plans.slice().sort((a,b)=>a.date.localeCompare(b.date)).map((p,i)=>`
 <section class="card"><h3>${esc(p.title)}</h3><p class="muted">${fmtDate(p.date)} · ${packPct(p)}% packed</p>
 <div class="progress"><i style="width:${packPct(p)}%"></i></div>
 <ul class="list">${p.items.map((it,j)=>`<li><input class="check" type="checkbox" data-plan="${p.id}" data-item="${j}" ${it.done?'checked':''} aria-label="Packed: ${esc(it.name)}"><span style="flex:1">${esc(it.name)}</span>
 <button class="iconbtn" data-delitem="${p.id}:${j}" aria-label="Remove ${esc(it.name)}">✕</button></li>`).join('')}</ul>
 <div class="row"><input id="newItem-${p.id}" placeholder="Add item, e.g. spare pads" aria-label="New packing item">
 <button class="btn secondary smallbtn" data-additem="${p.id}">Add</button></div>
 <button class="btn secondary" data-delplan="${p.id}">Delete plan</button></section>`).join('')
 :'<section class="card"><p class="muted">No plans yet. Add your first plan above.</p></section>'}`);
 $('#addPlan').onclick=()=>{const t=$('#pTitle').value.trim(),d=$('#pDate').value;
  if(!t){$('#pErr').textContent='Please write a plan name.';return}
  if(!d){$('#pErr').textContent='Please pick a date — a plan needs a date.';return}
  const plan={id:Date.now(),title:t,date:d,items:['Pads','Spare underwear','Pain relief','Water bottle','Tissues'].map(name=>({name,done:false}))};
  db.plans.push(plan);save();render();toast('Plan added ✓',()=>{db.plans=db.plans.filter(p=>p.id!==plan.id);save();render()})};
 $$('[data-plan]').forEach(c=>c.onchange=()=>{const p=db.plans.find(x=>x.id==c.dataset.plan);p.items[c.dataset.item].done=c.checked;save();render()});
 $$('[data-additem]').forEach(b=>b.onclick=()=>{const inp=$('#newItem-'+b.dataset.additem);if(!inp.value.trim()){toast('Write an item name first');return}
  db.plans.find(x=>x.id==b.dataset.additem).items.push({name:inp.value.trim(),done:false});save();render()});
 $$('[data-delitem]').forEach(b=>b.onclick=()=>{const[id,j]=b.dataset.delitem.split(':');const p=db.plans.find(x=>x.id==id);const[removed]=p.items.splice(j,1);save();render();
  toast('Item removed',()=>{p.items.splice(j,0,removed);save();render()})});
 $$('[data-delplan]').forEach(b=>b.onclick=()=>{const p=db.plans.find(x=>x.id==b.dataset.delplan);
  if(!confirm('Delete plan "'+p.title+'"?'))return;db.plans=db.plans.filter(x=>x.id!==p.id);save();render();
  toast('Plan deleted',()=>{db.plans.push(p);save();render()})});
}
let calmTimer=null;
function vCalm(){
 clearInterval(calmTimer);
 layout('calm','Calm Space',`${back('explore','Explore')}<h1>Calm Space</h1>
 <p class="muted">Box breathing: breathe in 4s, hold 4s, breathe out 6s. Five breaths = 70 seconds. Press Start when you are ready — nothing starts on its own.</p>
 <div class="breath" id="breath"><span id="breathTxt">Ready?</span></div>
 <p style="text-align:center" class="muted"><span id="calmTime">01:10</span> left · Breath <span id="calmCount">0</span> of 5</p>
 <button class="btn" id="calmStart">▶ Start breathing</button>
 <div class="row"><button class="btn secondary" id="calmPause" disabled>Pause</button>
 <button class="btn secondary" id="calmReset">Reset</button></div>
 <section class="card"><h3>How it works</h3><p>Slow breathing can help you feel calmer and ease tension. Stop any time if you feel dizzy. This is a relaxation exercise, not medical treatment.</p></section>`);
 let elapsed=0,running=false;const total=70;
 const draw=()=>{const left=total-elapsed;$('#calmTime').textContent=String(Math.floor(left/60)).padStart(2,'0')+':'+String(left%60).padStart(2,'0');
  const cyc=elapsed%14,breath=Math.min(5,Math.floor(elapsed/14)+ (elapsed?1:0));
  $('#calmCount').textContent=elapsed?breath:0;
  const phase=elapsed>=total?'Done 🌿':cyc<4?'Breathe in…':cyc<8?'Hold…':'Breathe out…';
  $('#breathTxt').textContent=elapsed?phase:'Ready?';
  $('#breath').style.transform='scale('+(cyc<4?1.18:cyc<8?1.18:1)+')'};
 const stop=()=>{running=false;clearInterval(calmTimer);$('#calmPause').disabled=true;$('#calmStart').textContent=elapsed&&elapsed<total?'▶ Resume':'▶ Start breathing'};
 $('#calmStart').onclick=()=>{if(running)return;if(elapsed>=total)elapsed=0;running=true;$('#calmPause').disabled=false;$('#calmStart').textContent='Breathing…';
  calmTimer=setInterval(()=>{elapsed++;draw();if(elapsed>=total){stop();toast('Well done 🌿')}},1000);draw()};
 $('#calmPause').onclick=stop;
 $('#calmReset').onclick=()=>{stop();elapsed=0;draw()};
 draw();
}
function vCode(){
 layout('code','Code Word',`${back('explore','Explore')}<h1>Code Word</h1>
 <p class="muted">Your discreet signal. Choose a word only you and your trusted people understand — for example, a colour or a fruit. There is no default word; you choose your own.</p>
 <section class="card"><h3>Your code word</h3>
 <label for="cw">Code word</label>
 <div class="row"><input id="cw" type="password" value="${esc(db.codeWord)}" placeholder="Choose your own word" autocomplete="off">
 <button class="btn secondary smallbtn" id="cwShow" type="button">Show</button></div>
 <p class="error" id="cwErr"></p><button class="btn" id="cwSave">Save code word</button></section>
 <section class="card"><h3>Trusted people</h3>
 <p class="muted small">🔒 Names and numbers are stored only in this browser. They are never sent anywhere unless <b>you</b> tap WhatsApp/SMS below — then the message and number leave PeriodEase and go to that app.</p>
 <label for="cName">Name</label><input id="cName" placeholder="e.g. Priya">
 <label for="cPhone">Phone (with country code)</label><input id="cPhone" inputmode="tel" placeholder="e.g. +91 98765 43210">
 <p class="error" id="cErr"></p><button class="btn" id="cAdd">Add trusted person</button>
 <ul class="list">${db.contacts.map((c,i)=>`<li><span style="flex:1"><b>${esc(c.name)}</b><br><span class="muted">${esc(c.phone)}</span></span>
 <button class="btn secondary smallbtn" data-wa="${i}">WhatsApp</button>
 <button class="btn secondary smallbtn" data-sms="${i}">SMS</button>
 <button class="iconbtn" data-delc="${i}" aria-label="Remove ${esc(c.name)}">✕</button></li>`).join('')||'<li class="muted">No trusted people yet.</li>'}</ul></section>`);
 $('#cwShow').onclick=e=>{const i=$('#cw');i.type=i.type==='password'?'text':'password';e.target.textContent=i.type==='password'?'Show':'Hide'};
 $('#cwSave').onclick=()=>{const v=$('#cw').value.trim();if(v.length<3){$('#cwErr').textContent='Choose a word of at least 3 characters.';return}
  db.codeWord=v;save();toast('Code word saved ✓')};
 $('#cAdd').onclick=()=>{const n=$('#cName').value.trim(),p=$('#cPhone').value.trim();
  if(!n){$('#cErr').textContent='Please write their name.';return}
  if(!/^\+?[0-9 ]{8,16}$/.test(p)){$('#cErr').textContent='Please write a valid phone number with country code, e.g. +91 98765 43210.';return}
  db.contacts.push({name:n,phone:p});save();render();toast(n+' added ✓')};
 const send=(i,app)=>{if(!db.codeWord){toast('Save your code word first');return}
  const c=db.contacts[i],msg=encodeURIComponent(db.codeWord);
  if(!confirm('This will open '+app+' and send "'+db.codeWord+'" to '+c.name+'. The message leaves PeriodEase. Continue?'))return;
  const num=c.phone.replace(/[^0-9]/g,'');
  window.open(app==='WhatsApp'?`https://wa.me/${num}?text=${msg}`:`sms:${c.phone}?body=${msg}`,'_blank')};
 $$('[data-wa]').forEach(b=>b.onclick=()=>send(b.dataset.wa,'WhatsApp'));
 $$('[data-sms]').forEach(b=>b.onclick=()=>send(b.dataset.sms,'SMS'));
 $$('[data-delc]').forEach(b=>b.onclick=()=>{const[c]=db.contacts.splice(b.dataset.delc,1);save();render();toast('Removed '+c.name,()=>{db.contacts.push(c);save();render()})});
}
let placeCat='washroom';
function vPlaces(){
 const cats=[['washroom','🚻 Washroom'],['pharmacy','💊 Pharmacy'],['store pads','🛍️ Store for pads'],['cafe','☕ Quiet place to rest'],['hospital','🏥 Hospital']];
 layout('places','Safe Places',`${back('rescue','Rescue')}<h1>Safe Places</h1>
 <p class="muted">Find help near you. Choose what you need and your area — we don't guess your city.</p>
 <div class="chips" role="group" aria-label="What do you need">
 ${cats.map(c=>`<button class="chip" data-cat="${c[0]}" aria-pressed="${placeCat===c[0]}">${c[1]}</button>`).join('')}</div>
 <label for="area">Your area / city</label><input id="area" placeholder="e.g. Indiranagar, Bengaluru">
 <p class="error" id="plErr"></p>
 <button class="btn" id="findPlace">📍 Search near me</button>
 <section class="card"><h3>Before you go</h3>
 <p class="muted">⚠️ Search opens <b>Google Maps</b> in a new tab — your search (and location, if you allow it there) goes to Google, not PeriodEase. Places are map results, not verified by us, so use your judgement and prefer busy, well-lit places.</p></section>`);
 $$('[data-cat]').forEach(b=>b.onclick=()=>{placeCat=b.dataset.cat;render()});
 $('#findPlace').onclick=()=>{const area=$('#area').value.trim();
  const q=encodeURIComponent(placeCat+(area?' near '+area:' near me'));
  if(!confirm('This opens Google Maps in a new tab to search "'+placeCat+(area?' near '+area:' near me')+'". Continue?'))return;
  window.open('https://www.google.com/maps/search/'+q,'_blank')};
}
function vHide(){
 layout('hide','Hide',`${back('explore','Explore')}<h1>Hide</h1>
 <p class="muted">One tap turns PeriodEase into a plain grocery list — no PeriodEase header, no menu, nothing to see. Set a return code first.</p>
 <section class="card"><h3>${db.hideHash?'Change your Hide code':'Set your Hide code'}</h3>
 <label for="hCode">Return code (4–8 characters)</label><input id="hCode" type="password" autocomplete="new-password" placeholder="••••">
 <label for="hCode2">Type it again to confirm</label><input id="hCode2" type="password" autocomplete="new-password" placeholder="••••">
 <p class="muted small">Pick something you will remember under pressure, but others won't guess. There is no recovery — if you forget it, clearing browser data resets the app.</p>
 <p class="error" id="hErr"></p>
 <button class="btn secondary" id="hSave">Save code</button></section>
 <button class="btn" id="hideNow" ${db.hideHash?'':'disabled style="opacity:.5"'}>🙈 Hide now</button>
 ${db.hideHash?'':'<p class="muted small">Save a code first, then Hide now becomes available.</p>'}`);
 $('#hSave').onclick=()=>{const a=$('#hCode').value,b=$('#hCode2').value;
  if(a.length<4||a.length>8){$('#hErr').textContent='Code must be 4–8 characters.';return}
  if(a!==b){$('#hErr').textContent='Codes do not match. Try again.';return}
  db.hideHash=hash(a);save();render();toast('Hide code saved ✓')};
 const hn=$('#hideNow');if(hn)hn.onclick=()=>{hideMode=true;renderHide()};
}
function renderHide(){
 document.title='Grocery List';
 const items=['Milk','Eggs','Bread','Rice','Vegetables','Fruit','Tea'];
 $('#app').innerHTML=`<div class="hide-screen"><h1>Grocery List</h1>
 <ul class="list">${items.map(i=>`<li><input class="check" type="checkbox" aria-label="${i}"><span>${i}</span></li>`).join('')}</ul>
 <div class="row"><input id="gItem" placeholder="Add item" aria-label="Add grocery item"><button class="btn secondary smallbtn" id="gAdd">Add</button></div>
 <p style="margin-top:40px"><button class="btn secondary" id="allLists">All lists</button></p></div>`;
 $('#gAdd').onclick=()=>{const v=$('#gItem').value.trim();if(!v)return;
  const li=document.createElement('li');li.innerHTML=`<input class="check" type="checkbox" aria-label="${esc(v)}"><span>${esc(v)}</span>`;
  $('.hide-screen .list').appendChild(li);$('#gItem').value=''};
 $('#allLists').onclick=()=>{
  const box=document.createElement('div');box.className='modal';
  box.innerHTML=`<div class="box" role="dialog" aria-label="Enter code"><h3>Enter code</h3>
  <label for="retCode">Code</label><input id="retCode" type="password" autocomplete="off" placeholder="••••">
  <p class="error" id="retErr"></p>
  <button class="btn" id="retGo">Open</button><button class="btn secondary" id="retCancel">Cancel</button></div>`;
  document.body.appendChild(box);$('#retCode').focus();
  $('#retCancel').onclick=()=>box.remove();
  $('#retGo').onclick=()=>{if(hash($('#retCode').value)===db.hideHash){box.remove();hideMode=false;location.hash='#/home';render()}
   else{$('#retErr').textContent='Wrong code. Try again.';$('#retCode').value='';$('#retCode').focus()}}};
}

const ARTICLES=[
 {id:'cramps',t:'Period pain: what helps?',s:'Guides',src:'NHS — Period pain (nhs.uk)',date:'Checked Dec 2026',body:'Mild cramps are common. Heat (hot-water bottle), gentle movement, rest and painkillers such as ibuprofen or paracetamol (as directed on the packet) can help. See a doctor if pain is severe, gets worse over time, or stops your daily life.'},
 {id:'heavy',t:'Heavy periods: when to get help',s:'Guides',src:'NHS — Heavy periods (nhs.uk)',date:'Checked Dec 2026',body:'Bleeding that soaks a pad or tampon every hour, lasts more than 7 days, includes large clots, or makes you feel tired, dizzy or breathless should be checked by a doctor. You do not have to just live with it.'},
 {id:'myths',t:'Period myths, answered',s:'Myths',src:'NHS — Periods (nhs.uk)',date:'Checked Dec 2026',body:'You can exercise, shower, wash your hair and swim (with a tampon or cup) during your period. Period blood is not dirty, and a regular cycle can be anywhere from about 21 to 35 days.'},
 {id:'first',t:'Your first period',s:'Basics',src:'NHS — Starting your periods (nhs.uk)',date:'Checked Dec 2026',body:'Most people start between ages 10 and 16. Keep a pad in your bag, track dates in Cycle, and talk to a trusted adult or doctor with any worry. Irregular periods are common in the first years.'},
 {id:'pms',t:'PMS and mood changes',s:'Wellbeing',src:'NHS — PMS (nhs.uk)',date:'Checked Dec 2026',body:'Mood, sleep, appetite and energy can change before a period. Regular sleep, movement, and tracking mood in Cycle can help you spot patterns. If low mood is severe or lasts, please talk to a doctor.'}];
function vLibrary(){
 layout('library','Health Library',`${back('explore','Explore')}<h1>Health Library</h1>
 <label for="q">Search guides</label>
 <div class="row"><input id="q" placeholder="e.g. cramps"><button class="btn secondary smallbtn" id="clearQ">Clear</button></div>
 <p class="muted" id="qCount"></p><div id="results"></div>
 <p class="muted small">General information only — not medical advice, diagnosis or treatment.</p>`);
 const draw=()=>{const q=$('#q').value.trim().toLowerCase();
  const list=ARTICLES.filter(a=>!q||(a.t+' '+a.s+' '+a.body).toLowerCase().includes(q));
  $('#qCount').textContent=list.length+' guide'+(list.length===1?'':'s')+' found';
  $('#results').innerHTML=list.length?list.map(a=>`<section class="card"><span class="badge">${a.s}</span>
   <h3 style="margin-top:8px"><a href="#/article/${a.id}">${a.t}</a></h3>
   <p class="muted small">Source: ${a.src} · ${a.date}</p></section>`).join('')
  :`<section class="card"><h3>No guides found</h3><p class="muted">Try “cramps”, “heavy”, “myths” or “first period”.</p></section>`};
 $('#q').oninput=draw;$('#clearQ').onclick=()=>{$('#q').value='';draw();$('#q').focus()};draw();
}
function vArticle(id){
 const a=ARTICLES.find(x=>x.id===id)||ARTICLES[0];
 layout('article',a.t,`${back('library','Health Library')}<span class="badge">${a.s}</span>
 <h1 style="font-size:28px">${a.t}</h1><p>${a.body}</p>
 <section class="card"><p class="muted small">Source: ${a.src}<br>${a.date}<br>General information only — not medical advice. Talk to a doctor about your own health.</p></section>`);
}
function vCalculators(){
 layout('calculators','Calculators',`${back('explore','Explore')}<h1>Calculators</h1>
 <p class="muted">Estimates only. These are not contraception and cannot diagnose pregnancy or any condition.</p>
 <section class="card"><h3>Ovulation estimate</h3>
 <label for="lmp">First day of last period</label><input id="lmp" type="date">
 <label for="cl">Cycle length (days)</label><input id="cl" type="number" min="20" max="45" value="${db.cycleLength}">
 <p class="error" id="ovErr"></p><button class="btn" id="ovGo">Estimate ovulation</button><p id="ovOut" aria-live="polite"></p></section>
 <section class="card"><h3>Due date estimate</h3>
 <label for="lmp2">First day of last period</label><input id="lmp2" type="date">
 <p class="error" id="ddErr"></p><button class="btn" id="ddGo">Estimate due date</button><p id="ddOut" aria-live="polite"></p></section>`);
 const addDays=(iso,n)=>{const d=new Date(iso+'T12:00:00');d.setDate(d.getDate()+n);return d.toISOString().slice(0,10)};
 $('#ovGo').onclick=()=>{if(!$('#lmp').value){$('#ovErr').textContent='Pick the first day of your last period.';return}
  $('#ovErr').textContent='';const ov=addDays($('#lmp').value,(+$('#cl').value||28)-14);
  $('#ovOut').innerHTML=`Estimated ovulation: <b>${fmtDate(ov)}</b><br><span class="muted small">Fertile window is roughly ${fmtDate(addDays(ov,-5))} to ${fmtDate(addDays(ov,1))}. Estimate only.</span>`};
 $('#ddGo').onclick=()=>{if(!$('#lmp2').value){$('#ddErr').textContent='Pick the first day of your last period.';return}
  $('#ddErr').textContent='';$('#ddOut').innerHTML=`Estimated due date: <b>${fmtDate(addDays($('#lmp2').value,280))}</b><br><span class="muted small">Confirm with a doctor and ultrasound.</span>`};
}
function vPregnancy(){
 layout('pregnancy','Pregnancy',`${back('explore','Explore')}<h1>Pregnancy</h1>
 <p class="muted">Week-by-week support, gently. This does not replace antenatal care — please see a doctor regularly in pregnancy.</p>
 <section class="card"><label for="plmp">First day of last period</label><input id="plmp" type="date">
 <p class="error" id="pErr2"></p><button class="btn" id="pGo">Show my week</button><p id="pOut" aria-live="polite"></p></section>
 <section class="card"><h3>Every week</h3><ul><li>Take folic acid as advised by your doctor.</li>
 <li>Rest, hydrate, and eat regularly.</li><li>Note baby movements once they start; seek help if they reduce.</li>
 <li>Seek urgent help for bleeding, severe pain, severe headache, swelling or reduced movements.</li></ul>
 <p class="muted small">Source: NHS — Pregnancy (nhs.uk), checked Dec 2026.</p></section>`);
 $('#pGo').onclick=()=>{if(!$('#plmp').value){$('#pErr2').textContent='Pick the first day of your last period.';return}
  $('#pErr2').textContent='';const days=Math.floor((Date.now()-new Date($('#plmp').value+'T12:00:00'))/864e5);
  const wk=Math.floor(days/7);$('#pOut').innerHTML=days<0?'That date is in the future.':`You are about <b>${wk} weeks</b> pregnant (week ${wk+1}).<br><span class="muted small">Estimate only — confirm with your doctor.</span>`};
}
function vPartner(){
 layout('partner','Partner Sharing',`${back('explore','Explore')}<h1>Partner Sharing</h1>
 <p class="muted">Share only what you choose. Nothing is sent automatically — you copy a summary and send it yourself, to whom you choose.</p>
 <section class="card"><h3>Include in summary</h3>
 ${[['cycle','Cycle dates'],['plans','Upcoming plans'],['mood','Recent mood']].map(([k,l])=>`
 <label style="font-weight:600"><input class="check" type="checkbox" id="sh-${k}" ${db.partner[k]?'checked':''}> ${l}</label>`).join('')}
 <button class="btn" id="shMake">Make my summary</button>
 <label for="shOut">Your summary</label><textarea id="shOut" readonly placeholder="Your summary will appear here"></textarea>
 <button class="btn secondary" id="shCopy">Copy summary</button></section>`);
 $('#shMake').onclick=()=>{['cycle','plans','mood'].forEach(k=>db.partner[k]=$('#sh-'+k).checked);save();
  let lines=['Hi, sharing a little update from PeriodEase 💗'];
  const logged=Object.keys(db.logs).sort().slice(-1)[0];
  if(db.partner.cycle)lines.push(logged?('Last logged period day: '+fmtDate(logged)):'Cycle: not logged yet.');
  if(db.partner.plans){const n=db.plans.filter(p=>p.date>=todayISO()).sort((a,b)=>a.date.localeCompare(b.date))[0];
   lines.push(n?('Next plan: '+n.title+' on '+fmtDate(n.date)):'No upcoming plans.')}
  if(db.partner.mood&&logged&&db.logs[logged].mood)lines.push('Recent mood: '+db.logs[logged].mood);
  lines.push('Please be patient and kind — thank you.');
  $('#shOut').value=lines.join('\n');toast('Summary ready ✓')};
 $('#shCopy').onclick=async()=>{if(!$('#shOut').value){toast('Make your summary first');return}
  try{await navigator.clipboard.writeText($('#shOut').value);toast('Copied ✓')}catch(e){$('#shOut').select();toast('Select and copy the text')}};
}
const GUIDES=[['rose','🌸','Rose'],['sun','🌻','Sunshine'],['moon','🌙','Moon'],['leaf','🌿','Leaf']];
function vProfile(){
 const logs=Object.keys(db.logs).length,plans=db.plans.length;
 layout('profile','Profile',`<h1>Profile</h1>
 <section class="card"><label for="pname">Your name (optional, stays on device)</label>
 <input id="pname" value="${esc(db.name)}" placeholder="e.g. Arpita">
 <button class="btn" id="saveName">Save name</button></section>
 <section class="card"><h3>Your guide</h3><p class="muted small">Choose the guide style you like. The selected one is outlined and labelled.</p>
 <div class="grid">${GUIDES.map(g=>`<button class="tile" data-guide="${g[0]}" aria-pressed="${db.guide===g[0]}" style="${db.guide===g[0]?'border:3px solid var(--terra)':''}">
 <span class="ic">${g[1]}</span><b>${g[2]}</b><span>${db.guide===g[0]?'✓ Selected':'Tap to select'}</span></button>`).join('')}</div></section>
 <section class="card"><h3>Your badges</h3>
 <p><span class="badge">🌙 Logger</span> ${logs} day${logs===1?'':'s'} logged — earned by logging in Cycle.</p>
 <p><span class="badge">🗓️ Planner</span> ${plans} plan${plans===1?'':'s'} — earned by adding plans.</p>
 <p><span class="badge">🔒 Private</span> Data stays on this device by default.</p></section>
 <a class="btn secondary" href="#/settings">⚙️ Settings</a>
 <a class="btn secondary" href="#/privacy">🔒 Privacy</a>`);
 $('#saveName').onclick=()=>{db.name=$('#pname').value.trim();save();toast('Name saved ✓');render()};
 $$('[data-guide]').forEach(b=>b.onclick=()=>{db.guide=b.dataset.guide;save();render();toast('Guide selected ✓')});
}
function vSettings(){
 layout('settings','Settings',`${back('profile','Profile')}<h1>Settings</h1>
 <section class="card"><h3>Cycle</h3>
 <label for="sCycle">Usual cycle length (days)</label><input id="sCycle" type="number" min="20" max="45" value="${db.cycleLength}">
 <label for="sPeriod">Usual period length (days)</label><input id="sPeriod" type="number" min="1" max="10" value="${db.periodLength}">
 <p class="error" id="sErr"></p><button class="btn" id="sSave">Save cycle settings</button></section>
 <section class="card"><h3>App PIN</h3>
 <p class="muted small">Optional extra lock for this device. Masked, with confirmation. There is no recovery — clearing browser data resets the app.</p>
 <label for="pin1">PIN (4–8 digits)</label><input id="pin1" type="password" inputmode="numeric" autocomplete="new-password" placeholder="••••">
 <label for="pin2">Type PIN again</label><input id="pin2" type="password" inputmode="numeric" autocomplete="new-password" placeholder="••••">
 <p class="error" id="pinErr"></p><button class="btn secondary" id="pinSave">Save PIN</button>
 ${db.pinHash?'<button class="btn secondary" id="pinRemove">Remove PIN</button>':''}</section>
 <section class="card"><h3>Your data</h3>
 <p class="muted">Everything is stored only in this browser. Export a backup, or delete everything.</p>
 <button class="btn secondary" id="exportBtn">⬇ Export my data (JSON)</button>
 <button class="btn danger" id="deleteBtn">🗑 Delete all my data</button></section>`);
 $('#sSave').onclick=()=>{const c=+$('#sCycle').value,p=+$('#sPeriod').value;
  if(!(c>=20&&c<=45)||!(p>=1&&p<=10)){$('#sErr').textContent='Cycle must be 20–45 days and period 1–10 days.';return}
  db.cycleLength=c;db.periodLength=p;save();toast('Settings saved ✓')};
 $('#pinSave').onclick=()=>{const a=$('#pin1').value,b=$('#pin2').value;
  if(!/^[0-9]{4,8}$/.test(a)){$('#pinErr').textContent='PIN must be 4–8 digits.';return}
  if(a!==b){$('#pinErr').textContent='PINs do not match.';return}
  db.pinHash=hash(a);save();render();toast('PIN saved ✓')};
 const pr=$('#pinRemove');if(pr)pr.onclick=()=>{db.pinHash='';save();render();toast('PIN removed')};
 $('#exportBtn').onclick=()=>{const blob=new Blob([JSON.stringify(db,null,2)],{type:'application/json'});
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='periodease-my-data.json';a.click();
  URL.revokeObjectURL(a.href);toast('Data exported ✓')};
 $('#deleteBtn').onclick=()=>{if(!confirm('Delete ALL PeriodEase data on this device? This cannot be undone.'))return;
  localStorage.removeItem(KEY);location.hash='#/welcome';location.reload()};
}
function vPrivacy(){
 layout('privacy','Privacy',`${back('profile','Profile')}<h1>Privacy</h1>
 <section class="card"><h3>Local-first, honestly</h3>
 <ul><li><b>No account needed.</b> An account (email and password) is optional and only used for the encrypted backup and partner links.</li>
 <li>Everything you enter is stored <b>only in this browser</b> (localStorage) on this device.</li>
 <li>By default nothing leaves this device. Only if you turn them on: your email for sign-in, an encrypted backup (we cannot read it), and partner links you create are sent to our server. There is no analytics and no tracking.</li>
 <li>Trusted contacts stay on this device unless <b>you</b> tap WhatsApp/SMS in Code Word — then that app handles the message.</li>
 <li>Safe Places opens Google Maps only when you tap search and confirm.</li>
 <li>Export or delete all data any time in Settings. Clearing browser data also deletes it.</li>
 <li>Anyone with access to this unlocked device/browser may see your data — use Hide, the app PIN, and your phone lock.</li></ul></section>`);
}
function vTerms(){
 layout('terms','Terms',`${back('profile','Profile')}<h1>Terms</h1>
 <section class="card"><ul>
 <li>PeriodEase gives general wellbeing information and estimates only.</li>
 <li>It is <b>not</b> medical advice, diagnosis, treatment or contraception.</li>
 <li>Predictions can be wrong; cycles vary.</li>
 <li>Seek a qualified doctor for personal health concerns, severe pain, heavy bleeding, or in pregnancy.</li>
 <li>Safe Places results come from Google Maps and are not verified by PeriodEase.</li>
 <li>Use the app at your own discretion; keep your device and codes private.</li></ul></section>`);
}
const ROUTES={welcome:vWelcome,home:vHome,rescue:vRescue,explore:vExplore,cycle:vCycle,plans:vPlans,calm:vCalm,code:vCode,places:vPlaces,hide:vHide,library:vLibrary,calculators:vCalculators,pregnancy:vPregnancy,partner:vPartner,profile:vProfile,settings:vSettings,privacy:vPrivacy,terms:vTerms};
function render(){
 if(hideMode)return renderHide();
 const parts=(location.hash.replace(/^#\//,'')||'').split('/');
 let route=parts[0];
 if(!db.onboarded&&!['welcome','privacy','terms'].includes(route))route='welcome';
 if(route==='article')return vArticle(parts[1]);
 if(!ROUTES[route])route=db.onboarded?'home':'welcome';
 ROUTES[route]();
}
window.addEventListener('hashchange',()=>{menuOpen=false;clearInterval(calmTimer);render()});
render();
