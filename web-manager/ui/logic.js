function createVPNLogic(forge, randomBytes) {
  'use strict';
  const LABEL = 'u30pro-vpn-web-v1';
  const STATES = Object.freeze({running:'运行中',stopped:'已关闭',starting:'正在连接',error:'需要处理',busy:'正在处理'});
  const SAFE_MESSAGES = Object.freeze({
    mark_stale:'收藏或备注已被更改，请刷新后重试。',profile_stale:'订阅信息已变化，请取消后刷新再编辑。',profile_exit:'更新已阻止，手选节点已移除或连接参数有变。原配置已保留，请手选其他节点后重试。',
    duplicate_profile:'订阅名称或链接已存在。',profile_limit:'最多保存 16 个订阅。',
    probe_failed:'测速未完成，请重试。',
    route_invalid:'规则格式无效或重复，请检查域名和 IPv4 网段。',
    route_conflict:'另一列表已有相同规则，请先移除原规则。',
    route_stale:'设备上的规则已变化，请重新读取后再编辑。',
    route_unavailable:'设备尚未安装分流规则文件。',
    AUTH_REQUIRED:'请先在 UFI 页面登录，再点击刷新。',
    BRIDGE_ERROR:'暂时无法连接管理服务，请确认 UFI 已登录后重试。',
    INVALID_STATUS:'管理服务返回了无法识别的状态，请点击刷新。',
    BUSY:'设备正在处理上一项操作，请稍候。',
    ENCRYPTION_UNAVAILABLE:'当前浏览器无法安全提交操作，请换用较新的手机浏览器。',
    INVALID_INPUT:'输入格式不正确，请检查后重试。',
    root_required:'需要 UFI 的 Root 管理权限，请确认高级功能已开启。',
    not_initialized:'管理组件尚未初始化，请先完成安装。',
    not_configured:'请先添加有效订阅，再开启 VPN。',
    busy:'设备正在处理上一项操作，请稍候。',
    invalid_request:'请求无效或已过期，请刷新状态后重试。',
    replayed_request:'这项请求已经处理，请刷新状态。',
    download_failed:'订阅下载失败，已保留原配置。请检查网络或订阅链接。',
    invalid_subscription:'订阅格式或节点验证失败，已保留原配置。',
    apply_failed:'节点应用未完成，请刷新查看实际运行状态。',
    rollback_failed:'恢复尚未完成，请刷新查看运行状态后再操作。',
    invalid_node:'这个节点已经不存在，请刷新列表后重新选择。',
    control_failed:'VPN 开关操作未完成。目标状态可能已保存，请刷新查看实际状态。',
    storage_failed:'设备保存失败，请查看提示并刷新状态。',
    insecure_storage:'管理目录权限异常，操作已停止。',
    operation_failed:'操作未完成，请查看提示并刷新状态。',
    job_interrupted:'上次操作被中断，请刷新查看恢复结果。'
  });
  const SERVER_JOB_CODES=Object.freeze({
    '测速未完成，请重试':'probe_failed','请先开启 VPN 再测速':'vpn_stopped',
    '订阅已变化，请重新编辑':'profile_stale','新订阅缺少当前节点，已保留原订阅':'profile_exit',
    '订阅名称或链接已存在':'duplicate_profile','最多保存 16 个订阅':'profile_limit',
    '需要 UFI Root 权限':'root_required','管理组件尚未初始化':'not_initialized',
    '请先添加有效订阅，再开启 VPN':'not_configured',
    '正在处理上一项操作，请稍后重试':'busy','请求无效或已过期，请刷新页面后重试':'invalid_request',
    '请求已处理，请刷新页面':'replayed_request','订阅下载失败，已保留原配置':'download_failed',
    '订阅格式或节点验证失败，已保留原配置':'invalid_subscription','节点应用失败，已恢复原配置':'apply_failed',
    '恢复未完成，请查看运行状态后重试':'rollback_failed','该节点已不存在，请刷新列表':'invalid_node',
    'VPN 开关操作未完成，请刷新状态':'control_failed','设备保存失败':'storage_failed',
    '管理目录权限异常，操作已停止':'insecure_storage','操作未完成，请刷新状态':'operation_failed',
    '上次操作被中断，已尝试恢复原配置':'job_interrupted'
  });
  function binary(bytes) { return Array.from(bytes, x=>String.fromCharCode(x)).join(''); }
  function random(n) {
    const a = randomBytes(n);
    if (!(a instanceof Uint8Array) || a.length !== n) throw new Error('ENCRYPTION_UNAVAILABLE');
    return binary(a);
  }
  function b64url(s) { return forge.util.encode64(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,''); }
  function safeMessage(err) {
    const code = typeof err === 'string' ? err : err && err.code;
    return Object.prototype.hasOwnProperty.call(SAFE_MESSAGES,code)?SAFE_MESSAGES[code]:'操作未完成，请查看提示并刷新状态。';
  }
  function jobFailureMessage(job) {
    if(job && typeof job.code==='string' && Object.prototype.hasOwnProperty.call(SAFE_MESSAGES,job.code))return safeMessage(job.code);
    const message=job && job.message;
    const code=Object.prototype.hasOwnProperty.call(SERVER_JOB_CODES,message)?SERVER_JOB_CODES[message]:'operation_failed';
    return safeMessage(code);
  }
  function unwrap(reply) {
    if (!reply || reply.success !== true || typeof reply.content !== 'string') throw new Error('BRIDGE_ERROR');
    let parsed;
    try { parsed=JSON.parse(reply.content); } catch (_) { throw new Error('INVALID_STATUS'); }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('INVALID_STATUS');
    if (!parsed.ok) {
      const e=new Error(parsed.error && parsed.error.code || 'BRIDGE_ERROR');
      throw e;
    }
    return parsed;
  }
  function cleanStatus(value) {
    if (!value || value.ok !== true || typeof value.running !== 'boolean' || typeof value.desiredEnabled !== 'boolean' || !Array.isArray(value.nodes)) throw new Error('INVALID_STATUS');
    const s={...value};
    s.state=Object.prototype.hasOwnProperty.call(STATES,value.state) ? value.state : (value.running?'running':'stopped');
    s.nodes=value.nodes.filter(n=>n && typeof n.id==='string' && /^n-[a-f0-9]{8,128}$/.test(n.id) && typeof n.name==='string').slice(0,4096).map(n=>({id:n.id,name:n.name.slice(0,256),type:String(n.type||'').slice(0,32),delay:Number.isFinite(n.delay)&&n.delay>=0?Math.round(n.delay):null,alive:typeof n.alive==='boolean'?n.alive:null}));
    s.selectedId=value.selectedId==='Auto'||s.nodes.some(n=>n.id===value.selectedId)?value.selectedId:'Auto';
    s.activeId=typeof value.activeId==='string'?value.activeId:'';
    s.subscription={configured:value.subscription&&value.subscription.configured===true,updatedAt:typeof value.subscription?.updatedAt==='string'?value.subscription.updatedAt:'',host:typeof value.subscription?.host==='string'?value.subscription.host.slice(0,255):'',nodeCount:s.nodes.length};
    s.job=value.job&&typeof value.job==='object'?{id:String(value.job.id||'').slice(0,120),kind:String(value.job.kind||''),status:['running','succeeded','failed'].includes(value.job.status)?value.job.status:'failed',message:typeof value.job.message==='string'?value.job.message.slice(0,300):'',code:typeof value.job.code==='string'?value.job.code:''}:null;
    s.publicKeyPem=typeof value.publicKeyPem==='string'?value.publicKeyPem:'';
    s.serverTime=Number.isFinite(value.serverTime)?value.serverTime:null;
    s.message=typeof value.message==='string'?value.message.slice(0,300):'';
    return s;
  }
  function displayNode(status) { const n=status.nodes.find(n=>n.id===status.activeId)||status.nodes.find(n=>n.id===status.selectedId); return n?n.name:status.selectedId==='Auto'?'自动选择':'等待连接'; }
  const regions=[
    ['日本',/🇯🇵|日本|东京|東京|大阪|名古屋|福冈|japan|tokyo|osaka|\bjp(?=\d|\b)/i],
    ['香港',/🇭🇰|香港|港岛|hong[ -]?kong|\bhk(?=\d|\b)/i],
    ['台湾',/🇹🇼|台湾|台灣|台北|臺北|台中|taiwan|taipei|\btw(?=\d|\b)/i],
    ['新加坡',/🇸🇬|新加坡|狮城|新国|singapore|\bsg(?=\d|\b)/i],
    ['美国',/🇺🇸|美国|美國|洛杉矶|纽约|西雅图|硅谷|圣何塞|united states|los angeles|\busa?(?=\d|\b)/i],
    ['韩国',/🇰🇷|韩国|韓國|首尔|korea|seoul|\bkr(?=\d|\b)/i],
    ['英国',/🇬🇧|英国|伦敦|london|united kingdom|\b(uk|gb)(?=\d|\b)/i],
    ['德国',/🇩🇪|德国|法兰克福|germany|frankfurt|\bde(?=\d|\b)/i],
    ['澳大利亚',/🇦🇺|澳大利亚|澳洲|悉尼|australia|sydney|\bau(?=\d|\b)/i],
    ['加拿大',/🇨🇦|加拿大|温哥华|canada|\bca(?=\d|\b)/i],
    ['荷兰',/🇳🇱|荷兰|阿姆斯特丹|netherlands|\bnl(?=\d|\b)/i],
    ['法国',/🇫🇷|法国|巴黎|france|\bfr(?=\d|\b)/i],
    ['马来西亚',/🇲🇾|马来西亚|吉隆坡|malaysia|\bmy(?=\d|\b)/i],
    ['印度',/🇮🇳|印度(?!尼西亚)|孟买|\bindia\b/i],
    ['泰国',/🇹🇭|泰国|曼谷|thailand/i],['俄罗斯',/🇷🇺|俄罗斯|莫斯科|russia/i],
    ['土耳其',/🇹🇷|土耳其|turkey/i],['越南',/🇻🇳|越南|vietnam/i],
    ['巴西',/🇧🇷|巴西|brazil/i],['印度尼西亚',/🇮🇩|印尼|印度尼西亚|indonesia/i]
  ];
  function region(name){
    return regions.find(([,pattern])=>pattern.test(name))?.[0]||name.match(/[🇦-🇿]{2}/u)?.[0]||'其他';
  }
  function sortNodes(nodes,order){
    if(order==='source')return nodes;
    const rank=n=>n.alive===false?2:n.delay>0?0:1;
    return nodes.slice().sort((a,b)=>order==='name'?a.name.localeCompare(b.name,'zh-CN',{numeric:true}):
      rank(a)-rank(b)||(rank(a)===0?(a.delay-b.delay)*(order==='desc'?-1:1):0));
  }
  function policyState(status,policy) {
    const info=status?.panel;
    const watch=info?.watch==='running'?'运行中':info?.watch==='offline'?'未运行':'状态未知';
    const mode=info?.mode==='cn'?'国内直连':info?.mode==='vpn'?'其余走 VPN':'模式未知';
    const manual=status.selectedId!=='Auto';
    const selection=manual?(info?'手选 · 更新保护':'手选'):'内核 Auto';
    let reason='策略未知';
    if(policy){
      const matches=(n,words)=>words.some(w=>n.name.toLowerCase().includes(w.toLowerCase()));
      const group=n=>policy.groups.find(g=>matches(n,g.match));
      const node=status.nodes.find(n=>n.id===status.selectedId);
      const g=node&&group(node);
      if(!policy.failover)reason='已关闭';
      else if(watch!=='运行中')reason='后台'+watch;
      else if(!status.desiredEnabled)reason='暂停 · VPN 已关闭';
      else if(!status.running)reason='等待 VPN 就绪';
      else if(!manual)reason='暂停 · Auto';
      else if(!node||status.activeId!==status.selectedId)reason='等待出口同步';
      else if(!g)reason='暂停 · 未分组';
      else {
        const available=status.nodes.filter(n=>n!==node&&group(n)===g&&!matches(n,policy.block)).length;
        reason=g.name+'组 · '+available+' 个备选'+(matches(node,policy.block)?' · 当前被屏蔽':'');
      }
    }
    return {watch,mode,selection,reason};
  }
  function filterNodes(nodes,marks,protocol,favorites,needle) {
    return nodes.filter(n=>(!protocol||n.type===protocol)&&(!favorites||marks[n.id]?.favorite)&&
      (!needle||n.name.toLowerCase().includes(needle)||marks[n.id]?.note?.toLowerCase().includes(needle)));
  }
  function changesText(event){
    const c=event.changes;
    if(!c)return '';
    const total='节点 '+c.before+' → '+c.after;
    if(c.unchanged&&!event.code)return total+' · 无变化，未重新加载';
    return (event.code?'待应用 · ':'')+total+' · 新增 '+c.added+' / 移除 '+c.removed+(c.renamed?' / 改名 '+c.renamed:'');
  }
  const maxFiltered=80;
  function validateAction(action, data) {
    const profileOK=typeof data.profile==='string'&&/^[a-f0-9]{32}$/.test(data.profile);
    const validId=id=>typeof id==='string'&&/^n-[a-f0-9]{16,64}$/.test(id);
    if(action==='probe-filtered'&&profileOK&&Array.isArray(data.ids)&&data.ids.length&&data.ids.length<=maxFiltered&&
      data.ids.every(validId)&&new Set(data.ids).size===data.ids.length)return {profile:data.profile,ids:data.ids};
    if(action==='mark-save'&&profileOK&&validId(data.id)){
      const pair=[data.before,data.after];
      if(pair.every(m=>typeof m?.favorite==='boolean'&&typeof m.note==='string'&&[...m.note].length<=40&&!m.note.includes('://')&&!/[\u0000-\u001f\u007f-\u009f]/.test(m.note))){
        const clean=m=>({favorite:m.favorite,note:m.note});
        return {mark:{profile:data.profile,id:data.id,before:clean(data.before),after:clean(data.after)}};
      }
    }
    if(action==='routes-save'&&['reject','vpn','direct','all'].includes(data.bucket)&&Array.isArray(data.lines)&&data.lines.length<=128&&data.lines.every(line=>typeof line==='string')&&typeof data.revision==='string'){
      return {routes:{bucket:data.bucket,revision:data.revision,lines:data.lines}};
    }
    if (action==='profile-add' && typeof data.id==='string' && data.id.trim() && [...data.id].length<=40 && !data.id.includes('://') && typeof data.url==='string' && /^https:\/\//i.test(data.url) && data.url.length<=8192) return {id:data.id.trim(),url:data.url};
    if(action==='profile-edit'&&/^[a-f0-9]{32}$/.test(data.id)&&typeof data.edit?.name==='string'&&data.edit.name.trim()&&[...data.edit.name].length<=40&&!data.edit.name.includes('://')&&/^[a-f0-9]{64}$/.test(data.edit.revision)&&typeof data.url==='string'&&data.url.length<=8192&&(!data.url||/^https:\/\//i.test(data.url))){
      return {id:data.id,edit:{name:data.edit.name.trim(),revision:data.edit.revision},url:data.url};
    }
    if (['profile-refresh','profile-use','profile-remove','profile-check'].includes(action) && typeof data.id==='string' && /^[a-f0-9]{32}$/.test(data.id)) return {id:data.id};
    if (action==='probe-node' && typeof data.id==='string' && /^n-[a-f0-9]{16,64}$/.test(data.id))return {id:data.id};
    if (action==='probe-nodes') return {};
    if (action==='set-enabled' && typeof data.enabled==='boolean') return {enabled:data.enabled};
    if (action==='select' && typeof data.id==='string' && (data.id==='Auto'||/^n-[a-f0-9]{8,128}$/.test(data.id))) return {id:data.id};
    if (action==='update-subscription' && typeof data.url==='string' && data.url.length<=8192) {
      if (data.url && !/^https:\/\//i.test(data.url)) throw new Error('INVALID_INPUT');
      return {url:data.url};
    }
    throw new Error('INVALID_INPUT');
  }
  function envelope(publicKeyPem, action, data, now) {
    const fields=validateAction(action,data||{});
    const key=random(32),iv=random(12),nonce=b64url(random(16));
    const plain=forge.util.encodeUtf8(JSON.stringify({v:1,issuedAt:Math.round(now),nonce,action,...fields}));
    const cipher=forge.cipher.createCipher('AES-GCM',key);
    cipher.start({iv,additionalData:LABEL,tagLength:128});
    cipher.update(forge.util.createBuffer(plain));
    if (!cipher.finish()) throw new Error('ENCRYPTION_UNAVAILABLE');
    let pub;
    try {pub=forge.pki.publicKeyFromPem(publicKeyPem);} catch (_) {throw new Error('ENCRYPTION_UNAVAILABLE');}
    const wrapped=pub.encrypt(key,'RSA-OAEP',{md:forge.md.sha256.create(),mgf1:{md:forge.md.sha256.create()},label:LABEL,seed:random(32)});
    const wrappedEnvelope={v:1,key:forge.util.encode64(wrapped),iv:forge.util.encode64(iv),data:forge.util.encode64(cipher.output.getBytes()+cipher.mode.tag.getBytes())};
    return b64url(forge.util.encodeUtf8(JSON.stringify(wrappedEnvelope)));
  }
  function createBridge(rootShell, options={}) {
    let offset=0;
    return {
      async routes(){return unwrap(await rootShell('/data/adb/u30pro-vpn/vpnwatch routes',5000));},
      async saveRoutes(status,edit){
        const payload=envelope(status.publicKeyPem,'routes-save',edit,Date.now()+offset);
        if(!/^[A-Za-z0-9_-]{1,24576}$/.test(payload))throw Error('INVALID_INPUT');
        return unwrap(await rootShell("/data/adb/u30pro-vpn/vpnwatch routes-save '"+payload+"'",15000));
      },
      async profiles(){return unwrap(await rootShell('/data/adb/u30pro-vpn/vpnwatch profiles',5000)).items;},
      async events(){return unwrap(await rootShell('/data/adb/u30pro-vpn/vpnwatch events',5000)).items;},
      async policy(){
        const reply=await rootShell('/data/adb/u30pro-vpn/vpnwatch show',5000);
        if(!reply?.success)throw Error('BRIDGE_ERROR');
        const p=JSON.parse(reply.content);
        if(!Number.isInteger(p.hours))throw Error('INVALID_STATUS');
        return {...p,groups:p.groups||[],block:p.block||[]};
      },
      async savePolicy(p){
        const payload=b64url(forge.util.encodeUtf8(JSON.stringify(p)));
        if(!/^[A-Za-z0-9_-]{1,21846}$/.test(payload))throw Error('INVALID_INPUT');
        const reply=await rootShell("/data/adb/u30pro-vpn/vpnwatch save '"+payload+"'",5000);
        if(!reply?.success||reply.content.trim()!=='OK')throw Error('INVALID_INPUT');
      },
      async status(){
        let raw;
        try{raw=unwrap(await rootShell('/data/adb/u30pro-vpn/vpnwatch status',10000));}
        catch(e){
          if(!['BRIDGE_ERROR','INVALID_STATUS','invalid_request'].includes(e.message))throw e;
          raw=unwrap(await rootShell('/data/adb/u30pro-vpn/webctl status',10000));
        }
        const s=cleanStatus(raw);
        if(s.serverTime!==null)offset=s.serverTime-Date.now();
        return s;
      },
      async saveMark(status,data){
        const payload=envelope(status.publicKeyPem,'mark-save',data,Date.now()+offset);
        if(!/^[A-Za-z0-9_-]{1,24576}$/.test(payload))throw Error('INVALID_INPUT');
        return unwrap(await rootShell("/data/adb/u30pro-vpn/vpnwatch mark-save '"+payload+"'",5000));
      },
      async request(status,action,data){
        const payload=envelope(status.publicKeyPem,action,data,Date.now()+offset);
        if(!/^[A-Za-z0-9_-]+$/.test(payload)) throw new Error('ENCRYPTION_UNAVAILABLE');
        const tool=action.startsWith('profile-')||action==='probe-filtered'?'vpnwatch':'webctl';
        const raw=unwrap(await rootShell("/data/adb/u30pro-vpn/"+tool+" request '"+payload+"'",15000));
        return raw;
      }
    };
  }
  return Object.freeze({policyState,filterNodes,changesText,maxFiltered,region,sortNodes,STATES,safeMessage,jobFailureMessage,unwrap,cleanStatus,displayNode,validateAction,envelope,createBridge});
}
