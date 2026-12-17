function createVPNPreviewTransport(forge) {
  'use strict';
  const keys=forge.pki.rsa.generateKeyPair({bits:2048,e:0x10001});
  const state={ok:true,installed:true,desiredEnabled:true,running:true,state:'running',selectedId:'Auto',activeId:'n-2222222222222222',nodes:[
    {id:'n-1111111111111111',name:'香港 · 轻量 01',type:'hysteria2',delay:39,alive:true},
    {id:'n-2222222222222222',name:'日本 · 东京 02',type:'vless',delay:58,alive:true},
    {id:'n-3333333333333333',name:'新加坡 · 标准 01',type:'hysteria2',delay:82,alive:true},
    {id:'n-4444444444444444',name:'美国 · 西海岸 03',type:'vless',delay:143,alive:true},
    {id:'n-5555555555555555',name:'英国 · 伦敦 01',type:'vless',delay:null,alive:false},
    {id:'n-6666666666666666',name:'德国 · 法兰克福 04',type:'vless',delay:null,alive:null}
  ],subscription:{configured:true,updatedAt:new Date().toISOString(),host:'subscription.example',nodeCount:6},job:null,publicKeyPem:forge.pki.publicKeyToPem(keys.publicKey),message:''};
  const routes=['reject','vpn','direct','all'].map(bucket=>({bucket,revision:'1',lines:[]}));
  let profiles=[{id:'1'.repeat(32),name:'日常线路',active:true,host:'daily.example',revision:'a'.repeat(64)},{id:'2'.repeat(32),name:'备用线路',active:false,host:'backup.example:8443',revision:'b'.repeat(64)}];
  const events=[{at:new Date().toISOString(),kind:'scheduled',from:'日常线路'},{at:new Date(Date.now()-3600000).toISOString(),kind:'switch',from:'日本 · 东京 01',to:'日本 · 东京 02'}];
  let policy={hours:6,failover:true,groups:[{name:'日本',match:['日本','🇯🇵']}],block:[]};
  let count=0;const nonces=new Set();
  function decrypt(arg){
    const padded=arg.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-arg.length%4)%4);
    const env=JSON.parse(forge.util.decodeUtf8(forge.util.decode64(padded)));
    const key=keys.privateKey.decrypt(forge.util.decode64(env.key),'RSA-OAEP',{md:forge.md.sha256.create(),mgf1:{md:forge.md.sha256.create()},label:'u30pro-vpn-web-v1'});
    const joined=forge.util.decode64(env.data),cipher=forge.cipher.createDecipher('AES-GCM',key);
    cipher.start({iv:forge.util.decode64(env.iv),additionalData:'u30pro-vpn-web-v1',tagLength:128,tag:forge.util.createBuffer(joined.slice(-16))});cipher.update(forge.util.createBuffer(joined.slice(0,-16)));
    if(!cipher.finish())throw Error('Authentication failed');
    const request=JSON.parse(forge.util.decodeUtf8(cipher.output.getBytes()));
    if(nonces.has(request.nonce))throw Error('Replay rejected');nonces.add(request.nonce);return request;
  }
  const copy=()=>JSON.parse(JSON.stringify({...state,serverTime:Date.now()}));
  return {state,decrypt,async rootShell(command){
    await new Promise(resolve=>setTimeout(resolve,110));
    if(command==='/data/adb/u30pro-vpn/vpnwatch routes')return {success:true,content:JSON.stringify({ok:true,items:routes,builtins:{"cn-domains":110177,"cn-addresses":5431}})};
    const edit=command.match(/^\/data\/adb\/u30pro-vpn\/vpnwatch routes-save '([A-Za-z0-9_-]+)'$/);
    if(edit){
      const {bucket,lines}=decrypt(edit[1]).routes;
      routes.find(r=>r.bucket===bucket).lines=lines;
      return {success:true,content:JSON.stringify({ok:true,items:routes,builtins:{"cn-domains":110177,"cn-addresses":5431}})};
    }
    if(command==='/data/adb/u30pro-vpn/vpnwatch show')return {success:true,content:JSON.stringify(policy)};
    if(command==='/data/adb/u30pro-vpn/vpnwatch profiles')return {success:true,content:JSON.stringify({ok:true,items:profiles})};
    if(command==='/data/adb/u30pro-vpn/vpnwatch events')return {success:true,content:JSON.stringify({ok:true,items:events})};
    const save=command.match(/^\/data\/adb\/u30pro-vpn\/vpnwatch save '([A-Za-z0-9_-]+)'$/);
    if(save){
      policy=JSON.parse(forge.util.decodeUtf8(forge.util.decode64(save[1].replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(save[1].length/4)*4,'='))));
      return {success:true,content:'OK'};
    }
    if(command==='/data/adb/u30pro-vpn/webctl status')return {success:true,content:JSON.stringify(copy())};
    const m=command.match(/^\/data\/adb\/u30pro-vpn\/(?:webctl|vpnwatch) request '([A-Za-z0-9_-]+)'$/);
    if(!m)return {success:false,content:'Unsupported command'};
    let r;try{r=decrypt(m[1]);}catch(_){return {success:true,content:JSON.stringify({ok:false,error:{code:'INVALID_INPUT',message:'Invalid encrypted request'}})};}
    const id='preview-job-'+(++count);state.job={id,kind:r.action,status:'running',message:r.action==='update-subscription'?'正在下载、校验并应用订阅…':'正在应用设置…'};
    setTimeout(()=>{
      if(r.action==='profile-add')profiles.push({id:(count+2).toString(16).padStart(32,'0'),name:r.id,active:false,host:new URL(r.url).host,revision:count.toString(16).padStart(64,"0")});
      if(r.action==='profile-edit'||r.action==='profile-check'){
        const p=profiles.find(x=>x.id===r.id);
        if(r.url?.includes('fail.example')){state.job={id,kind:r.action,status:'failed',message:'订阅下载失败，已保留原配置'};return;}
        if(r.edit)p.name=r.edit.name;
        if(r.url)p.host=new URL(r.url).host;
        if(r.url||!r.edit){p.count=4;p.checked=new Date().toISOString();}
      }
      if(r.action==='profile-remove')profiles=profiles.filter(p=>p.id!==r.id);
      if(r.action==='profile-use'){
        for(const p of profiles)p.active=p.id===r.id;
        state.subscription.updatedAt=new Date().toISOString();
        events.unshift({kind:'subscription',at:state.subscription.updatedAt,from:profiles.find(p=>p.active).name});
      }
      if(r.action==='set-enabled'){state.desiredEnabled=r.enabled;state.running=r.enabled;state.state=r.enabled?'running':'stopped';}
      else if(r.action==='select'){state.selectedId=r.id;state.activeId=r.id==='Auto'?'n-2222222222222222':r.id;}
      else if(r.action==='update-subscription'){
        if(r.url.includes('fail.example')){state.job={id,kind:r.action,status:'failed',message:'下载未完成，原有配置已保留。'};return;}
        state.subscription.configured=true;state.subscription.updatedAt=new Date().toISOString();if(r.url)state.subscription.host=new URL(r.url).hostname;
      }
      state.job={id,kind:r.action,status:'succeeded',message:'设置已应用。'};
    },1200);
    return {success:true,content:JSON.stringify({ok:true,job:{id,kind:r.action,status:'running'}})};
  }};
}
