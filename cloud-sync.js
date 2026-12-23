
 // Firebase Spark cloud sync for Punjab Krishi Bhandar.
 // Records are stored under users/{uid}/records/{collection}/{recordId}.
 // Firebase config is public client config; database security is enforced by Firestore rules.

import { initializeApp, getApps } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import { getFirestore, collection, doc, getDocs, setDoc, writeBatch } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';

const LOCAL_COLLECTIONS = {
  products:'pkb_products', customers:'pkb_customers', suppliers:'pkb_suppliers',
  sales:'pkb_sales', purchases:'pkb_purchases', expenses:'pkb_expenses',
  customerPayments:'pkb_customer_payments', observations:'pkb_observations'
};

const OWNER_EMAIL='punjabkrishibhandar@gmail.com';
let app=null, auth=null, firestore=null, activeUser=null, busy=false, debounceTimer=null, interval=null;

const authMessage = message => {
  window.dispatchEvent(new CustomEvent('pkb-auth-message',{detail:{message}}));
};

const status = (message, color='') => {
  // Retain the latest status even when the Cloud Sync settings panel is not mounted.
  window.pkbLatestCloudStatus={message,color};
  const el=document.getElementById('cloudStatus');
  if(el){el.textContent=message;el.style.color=color||'';}
  const sync=document.getElementById('syncStatus');
  if(sync)sync.textContent=message;
  window.dispatchEvent(new CustomEvent('pkb-cloud-status',{detail:{message,color}}));
};

const readLocal = key => {
  try{return JSON.parse(localStorage.getItem(key)||'[]')}
  catch{return []}
};

const DEFAULT_FIREBASE_CONFIG = {
  apiKey:'AIzaSyDe6QeCzugbvxoPaKOiUrXuBtTzcvuJuTw',
  authDomain:'punjab-krishi-bhandar.firebaseapp.com',
  projectId:'punjab-krishi-bhandar',
  storageBucket:'punjab-krishi-bhandar.firebasestorage.app',
  messagingSenderId:'535848179087',
  appId:'1:535848179087:web:9ebe2e24996b025ceea7fa'
};

const cfgFromLocal = () => ({
  apiKey:localStorage.getItem('pkb_fb_apiKey')||DEFAULT_FIREBASE_CONFIG.apiKey,
  authDomain:localStorage.getItem('pkb_fb_authDomain')||DEFAULT_FIREBASE_CONFIG.authDomain,
  projectId:localStorage.getItem('pkb_fb_projectId')||DEFAULT_FIREBASE_CONFIG.projectId,
  appId:localStorage.getItem('pkb_fb_appId')||DEFAULT_FIREBASE_CONFIG.appId,
  storageBucket:DEFAULT_FIREBASE_CONFIG.storageBucket,
  messagingSenderId:DEFAULT_FIREBASE_CONFIG.messagingSenderId
});

function initialize(){
  const cfg=cfgFromLocal();

  if(!cfg.apiKey||!cfg.authDomain||!cfg.projectId||!cfg.appId){
    const message='Cloud sync not configured. Add Firebase project config in Shop Settings.';
    status(message);
    authMessage(message);
    return false;
  }

  try{
    app=getApps().find(x=>x.name==='PKB')||initializeApp(cfg,'PKB');
    auth=getAuth(app);
    firestore=getFirestore(app);

    onAuthStateChanged(auth,user=>{
      activeUser=user;

      window.dispatchEvent(new CustomEvent('pkb-auth-state',{
        detail:{user:user?{uid:user.uid,email:user.email}:null}
      }));

      if(user&&String(user.email||'').toLowerCase()!==OWNER_EMAIL){
        status('Access denied: this is not the shop owner account.','#b94b43');
        signOut(auth).catch(()=>{});
        return;
      }

      if(user){
        status('Owner signed in: '+user.email+' · cloud sync ready','#326b3f');

        if(!interval){
          interval=setInterval(
            ()=>syncAll().catch(e=>status('Sync error: '+e.message,'#b94b43')),
            45000
          );
        }
      }else{
        status('Please sign in. Local offline data remains available.');

        if(interval){
          clearInterval(interval);
          interval=null;
        }
      }
    });

    return true;
  }catch(e){
    const message='Firebase setup error: '+e.message;
    status(message,'#b94b43');
    authMessage(message);
    return false;
  }
}

async function authenticate(mode,email,password){
  email=String(email||'').trim().toLowerCase();

  if(email!==OWNER_EMAIL){
    const message='Only the configured owner email can access this app.';
    status(message,'#b94b43');
    authMessage(message);
    return;
  }

  if(!password){
    const message='Please enter the owner password.';
    status(message,'#b94b43');
    authMessage(message);
    return;
  }

  if(!auth&&!initialize()){
    const message='Firebase setup is unavailable. Check Shop Settings.';
    authMessage(message);
    return;
  }

  try{
    if(mode==='create'){
      await createUserWithEmailAndPassword(auth,email,password);
      const message='Owner account created and signed in.';
      status(message,'#326b3f');
      authMessage(message);
    }else{
      await Promise.race([signInWithEmailAndPassword(auth,email,password),new Promise((_,reject)=>setTimeout(()=>reject(new Error('Sign-in request timed out after 15 seconds. Firebase Auth is not responding; check Firebase Console Authentication settings and authorized domain github.io, or network/content blockers.')),15000))]);
      const message='Sign-in successful.';
      status(message,'#326b3f');
      authMessage(message);
    }

    await syncAll();
  }catch(e){
    let message;

    if(e.code==='auth/invalid-credential'){
      message='Sign-in error: Email or password is incorrect.';
    }else if(e.code==='auth/email-already-in-use'){
      message='This owner account already exists. Please sign in.';
    }else if(e.code==='auth/weak-password'){
      message='Password is too weak. Please use a stronger password.';
    }else{
      message='Authentication error: '+e.message;
    }

    status(message,'#b94b43');
    authMessage(message);
  }
}

async function syncCollection(user,name,localKey){
  const path=collection(firestore,'users',user.uid,'records',name,'items');
  const remote=await getDocs(path);
  const remoteRecords=remote.docs.map(d=>d.data());
  const localRecords=readLocal(localKey);
  const tombstones=readLocal('pkb_deleted_records');
  const deletedIds=new Set(tombstones.filter(t=>t&&t.collection===name).map(t=>String(t.id)));

  // Persist soft-delete markers in the same record path. This prevents cloud records
  // from being merged back into local storage after reloads or on another device.
  for(const deletedId of deletedIds){
    await setDoc(
      doc(firestore,'users',user.uid,'records',name,'items',deletedId),
      {id:deletedId,deleted:true,deletedAt:new Date().toISOString()},
      {merge:true}
    );
  }

  // Existing cloud tombstones are authoritative too.
  for(const rec of remoteRecords){
    if(rec&&rec.id&&rec.deleted===true)deletedIds.add(String(rec.id));
  }

  const merged=new Map();

  for(const rec of remoteRecords){
    if(rec&&rec.id&&!rec.deleted&&!deletedIds.has(String(rec.id)))merged.set(String(rec.id),rec);
  }

  for(const rec of localRecords){
    if(rec&&rec.id&&!deletedIds.has(String(rec.id)))merged.set(String(rec.id),rec);
  }

  const values=[...merged.values()];
  localStorage.setItem(localKey,JSON.stringify(values));

  for(let i=0;i<values.length;i+=400){
    const batch=writeBatch(firestore);

    values.slice(i,i+400).forEach(rec=>{
      batch.set(
        doc(firestore,'users',user.uid,'records',name,'items',String(rec.id)),
        rec,
        {merge:true}
      );
    });

    await batch.commit();
  }

  if(deletedIds.size){
    const remaining=tombstones.filter(t=>!(t&&t.collection===name&&deletedIds.has(String(t.id))));
    localStorage.setItem('pkb_deleted_records',JSON.stringify(remaining));
  }
}

async function syncAll(){
  if(!activeUser||!firestore){
    status('Sign in first to sync.','#b94b43');
    return;
  }

  if(busy)return;
  busy=true;
  status('Syncing records…');

  try{
    for(const [name,key] of Object.entries(LOCAL_COLLECTIONS)){
      await syncCollection(activeUser,name,key);
    }

    const meta={
      shopName:localStorage.getItem('pkb_shop')||'Punjab Krishi Bhandar',
      phone:localStorage.getItem('pkb_phone')||'',
      gst:localStorage.getItem('pkb_gst')||'',
      address:localStorage.getItem('pkb_address')||'',
      language:localStorage.getItem('pkb_lang')||'en',
      updatedAt:new Date().toISOString()
    };

    await setDoc(
      doc(firestore,'users',activeUser.uid,'records','shopMeta','items','profile'),
      meta,
      {merge:true}
    );

    const snap=await getDocs(
      collection(firestore,'users',activeUser.uid,'records','shopMeta','items')
    );

    const remote=snap.docs.find(d=>d.id==='profile');

    if(remote){
      const m=remote.data();

      for(const [field,key] of [
        ['shopName','pkb_shop'],
        ['phone','pkb_phone'],
        ['gst','pkb_gst'],
        ['address','pkb_address'],
        ['language','pkb_lang']
      ]){
        if(m[field]&&!localStorage.getItem(key)){
          localStorage.setItem(key,m[field]);
        }
      }
    }

    status('Synced · '+new Date().toLocaleTimeString(),'#326b3f');

    if(typeof renderPage==='function')renderPage();
  }catch(e){
    status('Sync failed: '+e.message+' · local records retained','#b94b43');
  }finally{
    busy=false;
  }
}

window.addEventListener('pkb-firebase-config',()=>initialize());

window.addEventListener('pkb-cloud-auth',e=>{
  authenticate(e.detail.mode,e.detail.email,e.detail.password);
});

window.addEventListener('pkb-cloud-sync',()=>syncAll());

window.addEventListener('pkb-cloud-signout',async()=>{
  authMessage('Signing out…');

  if(auth){
    try{
      await signOut(auth);
      status('Signed out. Local data remains on this device.');
      authMessage('Please sign in to continue.');
    }catch(e){
      const message='Sign-out error: '+e.message;
      status(message,'#b94b43');
      authMessage(message);
    }
  }
});

window.addEventListener('pkb-record-delete',e=>{
  const detail=e.detail||{};
  if(!detail.collection||detail.id==null)return;
  const queued=readLocal('pkb_deleted_records');
  const entry={collection:String(detail.collection),id:String(detail.id)};
  if(!queued.some(t=>t&&t.collection===entry.collection&&String(t.id)===entry.id)){
    queued.push(entry);
    localStorage.setItem('pkb_deleted_records',JSON.stringify(queued));
  }
  if(activeUser){
    clearTimeout(debounceTimer);
    debounceTimer=setTimeout(()=>syncAll(),500);
  }
});

window.addEventListener('pkb-local-change',()=>{
  if(activeUser){
    clearTimeout(debounceTimer);
    debounceTimer=setTimeout(()=>syncAll(),1800);
  }
});

window.addEventListener('online',()=>{
  if(activeUser)syncAll();
});

window.addEventListener('DOMContentLoaded',()=>{
  initialize();
});
