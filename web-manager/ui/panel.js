function mountVPNPanel({logic,bridge,css,hostDocument=document}) {
  if(hostDocument.getElementById('u30pro-vpn-panel')) return;
  const host=hostDocument.createElement('div');
  host.id='u30pro-vpn-panel';
  const root=host.attachShadow({mode:'open'});
  root.innerHTML=`<style>${css}</style><article class="panel" aria-label="U30 Pro VPN 管理">
    <header class="header"><div class="brand"><span class="device-icon" aria-hidden="true">${icon('router',25)}</span><div><h2>U30 Pro VPN</h2><p class="subtitle">随身 Wi-Fi 的网络出口</p></div></div><a class="standalone" href="#u30-vpn">独立页</a><button class="expand" type="button" aria-pressed="false">展开</button><button class="refresh" type="button" aria-label="刷新 VPN 状态">${icon('refresh',16)}<span>刷新</span></button></header>
    <div class="connection"><div class="power-wrap"><button class="power off" type="button" aria-label="开启 VPN" disabled aria-pressed="false">${icon('power',37)}</button><span class="power-label">点击开启 VPN</span></div><div><p class="state-line" aria-live="polite"><span class="state-dot"></span><span class="state-text">正在读取</span></p><p class="state-help">正在连接设备管理服务…</p><div class="route"><span>当前出口</span><strong class="route-name">—</strong></div></div></div>
    <div class="summary" aria-label="当前策略">
      <span>选择<strong class="selection"></strong></span><span>分流<strong class="mode"></strong></span>
      <span>组内切换<strong class="failover-state"></strong></span><span>策略后台<strong class="watch-state"></strong></span>
    </div>
    <div class="error" role="alert" hidden><span aria-hidden="true">!</span><span class="error-text"></span></div><p class="notice" role="status" hidden></p>
    <div class="tabs" role="tablist" aria-label="管理选项"><button class="tab" type="button" role="tab" id="nodes-tab" aria-controls="nodes-section" aria-selected="true">${icon('nodes',16)}节点<span class="count">0</span></button><button class="tab" type="button" role="tab" id="routes-tab" aria-controls="routes-section" aria-selected="false">分流</button><button class="tab" type="button" role="tab" id="subscription-tab" aria-controls="subscription-section" aria-selected="false">${icon('subscription',16)}订阅</button><button class="tab" type="button" role="tab" id="policy-tab" aria-controls="policy-section" aria-selected="false">策略</button><button class="tab" type="button" role="tab" id="events-tab" aria-controls="events-section" aria-selected="false">记录</button></div>
    <section class="section" id="nodes-section" role="tabpanel" aria-labelledby="nodes-tab">
      <div class="tools">
        <label class="search">${icon('search',17)}<input type="search" placeholder="搜索节点或备注" aria-label="搜索节点或备注" autocomplete="off"></label>
        <select class="group-filter" aria-label="按策略分组筛选" hidden></select>
        <select class="sort" aria-label="节点排序"><option value="asc">延迟从低到高</option><option value="desc">延迟从高到低</option><option value="name">按名称</option><option value="source">订阅原序</option></select>
        <select class="protocol" aria-label="按协议筛选"><option value="">全部协议</option></select>
      </div>
      <div class="node-actions">
        <button class="favorites minor" type="button" aria-pressed="false">☆ 只看收藏</button>
        <button type="button" class="probe" disabled>全部测速</button>
        <button type="button" class="probe-filtered" disabled>测筛选结果</button>
      </div>
      <p class="probe-hint field-hint" hidden></p>
      <dialog id="note-dialog">
        <form id="note-form">
          <h3 class="section-title">编辑备注</h3>
          <p class="field-hint note-name"></p>
          <label class="field-label" for="note-text">备注（最多 40 字，留空删除）</label>
          <input id="note-text" class="url-input" autocomplete="off" maxlength="80">
          <p class="field-hint">保存在设备上，仅用于显示和搜索。请勿填写密码或链接。</p>
          <p class="reason note-error" role="alert"></p>
          <div class="actions"><button class="minor cancel-note" type="button">取消</button><button class="note-save" type="submit">保存备注</button></div>
        </form>
      </dialog>
      <div class="workspace">
        <nav class="regions" aria-label="自动识别地区"></nav>
        <div class="node-main">
          <div class="list-heading"><span class="matches"></span><button class="auto" type="button" disabled>内核 Auto</button></div>
          <div class="node-list" aria-label="VPN 节点"><div class="empty">读取状态后显示节点</div></div>
          <div class="pager" hidden><button class="previous">上一页</button><span class="page-number"></span><button class="next">下一页</button></div>
        </div>
      </div>
    </section>
    <section class="section" id="routes-section" role="tabpanel" aria-labelledby="routes-tab" hidden>
      <div class="node-top"><h3 class="section-title">分流规则</h3><button type="button" class="minor route-reload">重新读取</button></div>
      <div class="route-mode">
        <label for="route-mode">未命中前置及自定义规则时</label>
        <select id="route-mode" disabled>
          <option value="cn">国内直连，其他走 VPN</option>
          <option value="vpn">其余走当前 VPN</option>
        </select>
        <button type="button" class="minor mode-save" disabled>应用模式</button>
      </div>
      <div class="builtin-summary" hidden>
        <div class="node-top"><h4 class="section-title">规则匹配顺序</h4><span class="builtin-state"></span></div>
        <div class="rule-order"></div>
        <p class="order-note field-hint"></p>
      </div>
      <h4 class="section-title">自定义规则</h4>
      <p class="field-hint">自定义规则按拦截 → 走 VPN → 直连匹配，无法覆盖排在前面的内置规则。国内 DNS 策略保持不变。</p>
      <div class="route-choices" aria-label="自定义规则优先级">
        <button data-bucket="reject">拦截</button><button data-bucket="vpn">走 VPN</button><button data-bucket="direct">直连</button>
      </div>
      <label for="route-lines" class="field-label route-label">规则列表</label>
      <textarea id="route-lines" rows="7" spellcheck="false" autocapitalize="off" disabled placeholder="example.org&#10;=api.example.com&#10;192.0.2.0/24"></textarea>
      <p class="field-hint">每行一条，最多 128 条。example.org 含子域名，=api.example.com 只匹配该域名。支持 IPv4 地址和 CIDR 网段。清空后保存可移除本组规则。</p>
      <div class="actions"><button class="route-save" type="button" disabled>保存当前列表</button><button class="minor route-reset" type="button" disabled>撤销编辑</button></div>
      <p class="route-result" role="status"></p>
    </section>
    <section class="section" id="subscription-section" role="tabpanel" aria-labelledby="subscription-tab" hidden>
      <div class="profile-top">
        <h3 class="section-title">我的订阅 <span class="profile-count"></span></h3>
        <button class="new-profile" type="button">＋ 添加订阅</button>
      </div>
      <p class="profile-summary field-hint">只定时更新当前订阅。校验备用订阅不会更换出口。</p>
      <div class="profiles" aria-live="polite"></div>
      <p class="job-line" aria-live="polite"></p>
      <dialog id="profile-dialog" aria-labelledby="editor-title">
        <form id="profile-form" autocomplete="off">
          <h3 id="editor-title">添加订阅</h3>
          <p class="field-hint editor-source"></p>
          <label for="profile-name" class="field-label">订阅名称</label>
          <input class="url-input" id="profile-name" placeholder="例如：日本常用" maxlength="40" required>
          <label for="subscription-url" class="field-label editor-link">HTTPS 订阅链接</label>
          <input class="url-input" id="subscription-url" type="password" autocomplete="new-password" autocapitalize="off" spellcheck="false" placeholder="粘贴 HTTPS 订阅链接">
          <p class="field-hint editor-help"></p>
          <p class="editor-feedback" role="alert"></p>
          <div class="actions"><button type="button" class="minor cancel-edit">取消</button><button type="submit" class="update">保存</button></div>
        </form>
      </dialog>
    </section>
    <section class="section" id="events-section" role="tabpanel" aria-labelledby="events-tab" hidden>
      <div class="node-top"><h3 class="section-title">故障切换与订阅更新</h3><span class="hint">最近 40 条</span></div>
      <div class="events"></div>
    </section>
    <section class="section" id="policy-section" role="tabpanel" aria-labelledby="policy-tab" hidden>
      <div class="policy-status" role="status"></div>
      <label class="field-label" for="hours">订阅更新间隔（小时，0 表示关闭）</label>
      <input id="hours" class="url-input" type="number" min="0" max="168" required>
      <label class="field-label" for="minutes">正常时检查间隔（1–15 分钟）</label>
      <input class="url-input" id="minutes" type="number" min="1" max="15" required>
      <label class="field-label"><input type="checkbox" id="failover"> 连续两次失败后切换到同组可用节点</label>
      <p class="field-hint">首次失败后 1 分钟复查。请在节点页手选组内节点。选择“自动选择”或未分组节点时暂停切换。</p>
      <label class="field-label" for="groups">节点分组</label>
      <textarea id="groups" class="url-input" rows="4" placeholder="日本 = 日本, 东京, 🇯🇵"></textarea>
      <p class="field-hint">每行一组，组名后加等号，再用逗号分隔名称关键词。按顺序匹配第一组。</p>
      <label class="field-label" for="block">屏蔽关键词</label>
      <input class="url-input" id="block" placeholder="到期, 剩余流量, 维护">
      <p class="field-hint">匹配的节点从默认列表和组内候选中排除。原版 Auto 和圆屏手选仍可使用这些节点。</p>
      <div class="actions"><button type="button" class="save-policy" disabled>保存策略</button></div>
      <p class="policy-message" role="status"></p>
    </section>
    <footer class="footer">${icon('check',14)}<span>开关状态和节点选择将在设备重启后保留。</span></footer>
  </article>`;
  const parent=hostDocument.querySelector('.container')||hostDocument.body;
  // UFI scrolls a centered, max-width flex column. Move its gutters inside
  // the scrollport so native wheel and trackpad scrolling work at both edges.
  const gutterStyle=hostDocument.createElement('style');
  if(parent.matches('#BG_OVERLAY > .container')){
    const limit=hostDocument.defaultView.getComputedStyle(parent).maxWidth;
    if(/^\d+(?:\.\d+)?px$/.test(limit)){
      gutterStyle.textContent=`#BG_OVERLAY > .container {
        max-width:none;
        box-sizing:border-box;
        padding-inline:max(0px, (100% - ${limit}) / 2);
      }`;
      hostDocument.head.append(gutterStyle);
    }
  }
  parent.prepend(host);
  const q=s=>root.querySelector(s);
  let status=null,refreshing=false,pending=false,pollTimer=null,lastJob='',pendingSince=0,destroyed=false;
  const power=q('.power'),refresh=q('.refresh'),search=q('input[type=search]'),url=q('#subscription-url'),profileName=q('#profile-name');
  const protocol=q('.protocol'),favorites=q('.favorites'),noteDialog=q('#note-dialog');
  let lastPolicy='',policy=null,policyDirty=false,onlyFavorites=false,targets=[],markBusy=false,noteEdit=null;
  const marks=()=>status?.panel?.marks||{};
  const currentMark=id=>marks()[id]||{favorite:false,note:''};
  const canMark=()=>!!status?.panel?.profile&&!!status.panel.marks;
  function renderSummary(){
    if(!status)return;
    const {selection,mode,reason,watch}=logic.policyState(status,policy);
    text(q('.selection'),selection);text(q('.mode'),mode);
    text(q('.failover-state'),reason);text(q('.watch-state'),watch);
    q('.watch-state').classList.toggle('reason',watch!=='运行中');
    const details=q('.policy-status');
    const hours=policy?.hours;
    const update=policy?(hours?'每 '+hours+' 小时更新活动订阅':'定时更新已关闭'):'策略读取失败';
    details.replaceChildren(make('strong','',selection+' · 组内切换'+(reason.startsWith('暂停')?'':' · ')+reason),
      make('p','',update+' · 策略后台'+watch));
    if(status.panel)details.append(make('p','','手选节点在更新后缺失时保留原配置。组内故障切换仍按已保存的策略执行。'));
    const totals=new Map();
    if(policy?.groups.length)for(const node of status.nodes){
      const name=group(node);
      if(name&&!blocked(node))totals.set(name,(totals.get(name)||0)+1);
    }
    for(const g of policy?.groups||[]){
      const count=totals.get(g.name)||0;
      details.append(make('span','group-total',g.name+' · '+count+' 个匹配'));
    }
  }
  q('#policy-section').addEventListener('input',()=>{policyDirty=true;});
  const filter=q('.group-filter');
  const hit=(name,words)=>words.some(w=>name.toLowerCase().includes(w.toLowerCase()));
  const blocked=n=>!!policy && hit(n.name,policy.block);
  const group=n=>policy?.groups.find(g=>hit(n.name,g.match))?.name;
  async function loadPolicy(saved){
    try{
      const value=saved||await bridge.policy();
      policy={...value,groups:value.groups||[],block:value.block||[]};
      if(!policyDirty){
        q('#hours').value=policy.hours;
        q('#minutes').value=policy.minutes||1;
        q('#failover').checked=policy.failover;
        q('#groups').value=policy.groups.map(g=>g.name+' = '+g.match.join(', ')).join('\n');
        q('#block').value=policy.block.join(', ');
      }
      const previous=filter.selectedOptions[0]?.textContent;
      filter.replaceChildren();
      for(const [i,label] of ['全部未屏蔽',...policy.groups.map(g=>g.name),'已屏蔽'].entries()){
        const opt=hostDocument.createElement('option');opt.value=String(i);text(opt,label);filter.append(opt);if(label===previous)opt.selected=true;
      }
      filter.hidden=false;
      q('.save-policy').disabled=false;
      lastList='';renderNodes();renderSummary();
    }catch(_){text(q('.policy-message'),'无法读取策略，请确认设备已安装 vpnwatch 并登录 UFI。');}
  }
  filter.addEventListener('change',resetList);
  q('.probe').onclick=()=>{
    if(win.confirm('将测试当前订阅的全部节点，包括筛选范围外的节点，并可能更换 Auto 出口。继续吗？'))submit('probe-nodes',{});
  };
  protocol.onchange=resetList;
  favorites.onclick=()=>{onlyFavorites=!onlyFavorites;favorites.setAttribute('aria-pressed',String(onlyFavorites));resetList();};
  q('.probe-filtered').onclick=()=>{
    if(!status?.panel?.profile||!targets.length||targets.length>logic.maxFiltered)return;
    if(targets.length>12&&!win.confirm('测试所有分页中的 '+targets.length+' 个匹配节点？不会切换出口。'))return;
    submit('probe-filtered',{profile:status.panel.profile,ids:targets.slice()});
  };
  q('.save-policy').addEventListener('click',async()=>{
    const words=s=>s.split(/[,，]/).map(w=>w.trim()).filter(Boolean);
    q('.save-policy').disabled=true;
    try{
      const groups=q('#groups').value.split('\n').filter(s=>s.trim()).map(line=>{
        const [name,list,...extra]=line.split('=');
        if(!name.trim()||!list||extra.length||!words(list).length)throw Error();
        return {name:name.trim(),match:words(list)};
      });
      const minutes=q('#minutes').valueAsNumber,hours=q('#hours').valueAsNumber,failover=q('#failover').checked;
      if(!q('#minutes').checkValidity()||!q('#hours').checkValidity()||(failover&&!groups.length)||new Set(groups.map(g=>g.name)).size!==groups.length)throw Error();
      await bridge.savePolicy({hours,minutes,failover,groups,block:words(q('#block').value)});
      text(q('.policy-message'),'策略已保存，下次检查时生效。');
      policyDirty=false;lastPolicy='';await loadPolicy();await read(true);
    }catch(_){text(q('.policy-message'),'保存失败，请检查间隔、分组格式和重复组名，或稍后重试。');}
    finally{q('.save-policy').disabled=false;}
  });
  function text(el,value){el.textContent=value;}
  function showError(message){text(q('.error-text'),message);q('.error').hidden=!message;}
  function showNotice(message){text(q('.notice'),message);q('.notice').hidden=!message;}
  function isBusy(){return markBusy||pending||!!(status&&status.job&&status.job.status==='running')||!!(status&&['busy','starting'].includes(status.state));}
  function renderControls(){
    const busy=isBusy()||refreshing;
    power.disabled=!status||busy;
    power.classList.toggle('off',!status?.running);
    power.setAttribute('aria-pressed',String(!!status?.desiredEnabled));
    const action=status?.desiredEnabled?'关闭':'开启';
    power.setAttribute('aria-label',action+' VPN');text(q('.power-label'),'点击'+action+' VPN');
    q('.probe').disabled=!status?.running||busy;
    updateProbe();
    favorites.disabled=!canMark();
    root.querySelectorAll('.star,.note-edit').forEach(b=>b.disabled=busy||!canMark());
    profileControls(busy);
    q('.auto').disabled=!status||busy||status.selectedId==='Auto';
    text(q('.auto'),status?.selectedId==='Auto'?'内核 Auto 已开启':'切换到内核 Auto');
    root.querySelectorAll('.single').forEach(b=>b.disabled=!status?.running||busy);
    root.querySelectorAll('.node').forEach(b=>b.disabled=!status||busy||b.dataset.blocked==='true');
    refresh.disabled=refreshing;
  }
  const make=(tag,cls,value)=>{
    const el=hostDocument.createElement(tag);
    el.className=cls;
    if(value!==undefined)text(el,value);
    return el;
  };
  function button(label,fn,cls='minor'){
    const b=make('button',cls,label);b.type='button';b.addEventListener('click',fn);return b;
  }
  function updateProbe(){
    const b=q('.probe-filtered'),tooMany=targets.length>logic.maxFiltered;
    b.disabled=!status?.running||!status?.panel?.profile||refreshing||isBusy()||!targets.length||tooMany;
    text(b,'测筛选结果 · '+targets.length);
    const hint=q('.probe-hint');
    hint.hidden=!tooMany;
    text(hint,tooMany?'一次最多测试 '+logic.maxFiltered+' 个节点，请缩小筛选范围。':'');
  }
  async function saveMark(edit,after){
    if(isBusy()||refreshing)return;
    if(edit.profile!==status?.panel?.profile){showError(logic.safeMessage('profile_stale'));noteDialog.close();return;}
    markBusy=true;renderControls();showError('');
    q('#note-form button[type=submit]').disabled=true;
    try{
      await bridge.saveMark(status,{...edit,after});
      if(status?.panel?.profile===edit.profile&&canMark()){
        status.panel.marks[edit.id]=after;
        lastList='';renderNodes();
      }
      if(noteDialog.open)noteDialog.close();
    }catch(e){
      const msg=logic.safeMessage(e.message);
      if(noteDialog.open)text(q('.note-error'),msg);else showError(msg);
    }finally{markBusy=false;q('#note-form button[type=submit]').disabled=false;renderControls();}
  }
  q('.cancel-note').onclick=()=>noteDialog.close();
  q('#note-form').onsubmit=e=>{
    e.preventDefault();
    const note=q('#note-text').value.trim();
    if([...note].length>40||note.includes('://')){text(q('.note-error'),'请输入 40 字以内的备注，不含链接。');return;}
    saveMark(noteEdit,{...noteEdit.before,note});
  };
  function editFor(id){return {id,profile:status.panel.profile,before:currentMark(id)};}
  function noteFor(n){
    noteEdit=editFor(n.id);
    text(q('.note-name'),n.name);text(q('.note-error'),'');
    q('#note-text').value=noteEdit.before.note;
    noteDialog.showModal();q('#note-text').focus();
  }
  let currentRegion='',page=0,visibleTab='nodes',lastList='',lastRegions='';
  const pageSize=48;
  function resetList(){page=0;renderNodes();}
  function renderNodes(){
    const list=q('.node-list');
    if(!status){list.replaceChildren(make('p','empty','请登录 UFI 后刷新状态'));return;}
    const needle=search.value.trim().toLowerCase();
    const index=Number(filter.value);
    const protocols=[...new Set(status.nodes.map(n=>n.type).filter(Boolean))].sort();
    if(protocol.dataset.key!==JSON.stringify(protocols)){
      const selected=protocol.value;
      protocol.replaceChildren(make('option','','全部协议'));protocol.firstChild.value='';
      for(const type of protocols){
        const opt=make('option','',type.toUpperCase());opt.value=type;protocol.append(opt);
      }
      protocol.dataset.key=JSON.stringify(protocols);
      protocol.value=protocols.includes(selected)?selected:'';
    }
    const nodes=logic.filterNodes(status.nodes,marks(),protocol.value,onlyFavorites,needle).filter(n=>{
      if(!policy)return true;
      if(index===policy.groups.length+1)return blocked(n);
      return !blocked(n)&&(!index||group(n)===policy.groups[index-1]?.name);
    });
    const counts=new Map();
    for(const n of nodes){
      n.region??=logic.region(n.name);
      counts.set(n.region,(counts.get(n.region)||0)+1);
    }
    if(currentRegion&&!counts.has(currentRegion))counts.set(currentRegion,0);
    const regionKey=JSON.stringify([currentRegion,...counts]);
    if(lastRegions!==regionKey){
      lastRegions=regionKey;
      const regions=q('.regions');regions.replaceChildren();
      for(const [label,count] of [['',nodes.length],...counts]){
        const b=button('',()=>{currentRegion=label;resetList();},'region');
        b.append(make('span','',label||'全部地区'),make('small','',count));
        b.setAttribute('aria-pressed',String(label===currentRegion));
        regions.append(b);
      }
    }
    const all=logic.sortNodes(nodes.filter(n=>!currentRegion||n.region===currentRegion),q('.sort').value);
    all.sort((a,b)=>Number(!!marks()[b.id]?.favorite)-Number(!!marks()[a.id]?.favorite));
    targets=all.map(n=>n.id);
    updateProbe();
    const pages=Math.max(1,Math.ceil(all.length/pageSize));
    page=Math.min(page,pages-1);
    const items=all.slice(page*pageSize,(page+1)*pageSize);
    const key=JSON.stringify([currentRegion,index,needle,q('.sort').value,page,pages,all.length,items,items.map(n=>marks()[n.id]),status.panel?.profile,status.activeId,status.selectedId]);
    if(lastList===key)return;
    lastList=key;
    list.replaceChildren();
    const pager=q('.pager');pager.hidden=pages===1;
    text(q('.page-number'),(page+1)+' / '+pages);
    q('.previous').disabled=!page;q('.next').disabled=page>=pages-1;
    text(q('.matches'),all.length+' 个节点');
    for(const n of items){
      const row=make('div','node-row');
      const mark=currentMark(n.id);
      const star=button(mark.favorite?'★':'☆',()=>saveMark(editFor(n.id),{...mark,favorite:!mark.favorite}),'star');
      star.setAttribute('aria-label',(mark.favorite?'取消收藏 ':'收藏 ')+n.name);
      star.setAttribute('aria-pressed',String(mark.favorite));
      const noteButton=button('备注',()=>noteFor(n),'note-edit');
      noteButton.setAttribute('aria-label','备注 '+n.name);
      star.disabled=noteButton.disabled=isBusy()||!canMark();
      const b=button('',()=>{if(n.id!==status.selectedId)submit('select',{id:n.id});},'node');
      b.setAttribute('aria-pressed',String(n.id===status.selectedId));
      b.dataset.blocked=String(blocked(n));b.disabled=isBusy()||blocked(n);
      const detail=make('span','node-detail');detail.title=n.name;
      detail.append(make('span','node-name',n.name),make('span','node-sub',
        [n.region,n.type.toUpperCase(),n.id===status.activeId?'当前出口':''].filter(Boolean).join(' · ')));
      if(mark.note)detail.append(make('span','node-note',mark.note));
      const ok=n.delay>0&&n.alive!==false;
      const delay=make('span','node-delay '+(!ok?'unavailable':n.delay>500?'slow':''),ok?n.delay+' ms':n.alive===false?'超时':'未测');
      b.append(make('span','radio'),detail,delay);
      const probe=button('测速',()=>submit('probe-node',{id:n.id}),'single');
      probe.setAttribute('aria-label','测速 '+n.name);probe.disabled=!status.running||isBusy();
      row.append(star,b,noteButton,probe);list.append(row);
    }
    if(!items.length)list.append(make('p','empty','没有匹配的节点，请调整筛选条件'));
  }
  q('.previous').onclick=()=>{page--;renderNodes();q('.node-list').scrollTop=0;};
  q('.next').onclick=()=>{page++;renderNodes();q('.node-list').scrollTop=0;};
  q('.sort').onchange=resetList;
  q('.auto').onclick=()=>{if(win.confirm('切换到 Auto 后可能更换地区，手选保护和组内切换将暂停。继续吗？'))submit('select',{id:'Auto'});};
  const routeNames={reject:'拦截',vpn:'走 VPN',direct:'直连'};
  const routeLines=q('#route-lines'),routeMode=q('#route-mode');
  let routeData=null,bucket='vpn',routeBusy=false;
  const entry=k=>routeData?.find(r=>r.bucket===k);
  const dirty=()=>routeData&&routeLines.value!==entry(bucket).lines.join('\n');
  function routeMessage(msg,failed=false){
    text(q('.route-result'),msg);
    q('.route-result').classList.toggle('reason',failed);
  }
  function routeControls(){
    const locked=routeBusy||!routeData;
    routeMode.disabled=routeLines.disabled=locked;
    q('.route-save').disabled=locked||!dirty();
    q('.route-reset').disabled=locked||!dirty();
    q('.route-reload').disabled=routeBusy;
    q('.mode-save').disabled=locked||routeMode.value===(entry('all')?.lines.length?'vpn':'cn');
    for(const b of root.querySelectorAll('[data-bucket]')){
      const k=b.dataset.bucket;
      b.disabled=locked;b.setAttribute('aria-pressed',String(bucket===k));
      text(b,routeNames[k]+' · '+(entry(k)?.lines.length||0));
    }
  }
  function showBucket(k){
    bucket=k;
    text(q('.route-label'),routeNames[k]+' 规则');
    routeLines.value=entry(k)?.lines.join('\n')||'';
    routeMessage('');routeControls();
  }
  function renderRoutes({items,builtins,order}){
    routeData=items;
    const saved=entry('all').lines.length?'vpn':'cn';
    routeMode.value=saved;
    if(status?.panel){status.panel.mode=saved;renderSummary();}
    q('.builtin-summary').hidden=false;
    text(q('.builtin-state'),saved==='vpn'?'已保存 · 其余走 VPN':'已保存 · 国内直连');
    const list=q('.rule-order');
    list.replaceChildren();
    const live=Array.isArray(order)&&order.length;
    const labels={'ggc':'Google Play 国内缓存','cn':'.cn 后缀','cn-domains':'国内域名库',
      'cn-addresses':'国内 IPv4 网段','u30-reject':'自定义拦截','u30-vpn':'自定义走 VPN',
      'u30-direct':'自定义直连','u30-all':'其余走 VPN 模式','match':'其余流量','unknown':'未识别规则'};
    const actions={VPN:'当前 VPN',DIRECT:'直连',REJECT:'拦截',unknown:'未知'};
    let bypass=false,mismatch=false;
    if(live){
      for(let i=0;i<order.length;i++){
        const r=order[i];
        const row=make('div','builtin-row');
        const custom=r.key.startsWith('u30-');
        const provider=custom||r.key.startsWith('cn-');
        const play=!labels[r.key];
        let amount=provider?(Number.isSafeInteger(r.count)?r.count.toLocaleString('zh-CN')+' 条':'数量未知'):'1 条';
        if(r.key==='match')amount='默认';
        const skipped=bypass&&['cn','cn-domains','cn-addresses','match'].includes(r.key);
        if(custom){
          const k=r.key.slice(4);
          const count=k==='all'?(saved==='vpn'?2:0):entry(k)?.lines.length;
          if(Number.isInteger(r.count)&&count!==r.count)mismatch=true;
        }
        const start=i+1;
        let label;
        if(play){
          // Fold adjacent download rules only when the kernel uses the same action.
          while(i+1<order.length&&!labels[order[i+1].key]&&order[i+1].action===r.action)i++;
          const end=i+1;
          label=make('details','rule-label');
          label.append(make('summary','',(start===end?start:start+'–'+end)+'. Google Play 下载'));
          for(let j=start-1;j<end;j++)label.append(make('small','',(j+1)+'. '+order[j].key));
          amount=(end-start+1)+' 条';
        }else label=make('span','rule-label',start+'. '+labels[r.key]);
        const inactive=skipped||r.count===0;
        row.classList.toggle('inactive',inactive);
        row.append(label,make('span','',amount),make('strong','',skipped?'已跳过':r.count===0?'未启用':actions[r.action]||'未知'));
        list.append(row);
        if(r.key==='u30-all'&&r.action==='VPN'&&r.count===2)bypass=true;
      }
    }else{
      for(const k of ['cn-domains','cn-addresses']){
        const row=make('div','builtin-row');
        const count=builtins?.[k];
        row.append(make('span','',labels[k]),make('span','',Number.isInteger(count)?count.toLocaleString('zh-CN')+' 条':'数量未知'),make('strong','','—'));
        list.append(row);
      }
    }
    const note=q('.order-note');
    note.classList.toggle('reason',!!mismatch);
    text(note,!live?'暂时无法读取内核顺序。上方模式和下方列表仅表示设备保存的配置。':
      mismatch?'内核加载数量与已保存配置不一致，请重新读取。':'按内核顺序从上到下匹配，命中后停止。数量为当前加载值。');
    showBucket(bucket);
  }
  async function loadRoutes(){
    if(routeBusy||dirty()&&!win.confirm('重新读取将丢弃未保存的规则，继续吗？'))return;
    routeBusy=true;routeControls();
    try{
      renderRoutes(await bridge.routes());
    }catch(e){routeMessage(logic.safeMessage(e.message),true);}
    finally{routeBusy=false;routeControls();}
  }
  async function saveRoute(k,lines){
    if(!status||isBusy()||routeBusy){routeMessage('设备正在处理其他操作，请稍后再试。',true);return;}
    if(lines.length>128||new Set(lines).size!==lines.length){routeMessage('每组最多 128 条，请检查是否有重复。',true);return;}
    if(k==='direct'&&lines.length&&!win.confirm('直连流量会使用本地网络出口。确认应用这组规则？'))return;
    if(k==='all'&&dirty()){routeMessage('请先保存当前列表或撤销编辑。',true);return;}
    routeBusy=true;routeControls();routeMessage('正在应用…');
    try{
      renderRoutes(await bridge.saveRoutes(status,{bucket:k,lines,revision:entry(k).revision}));
      routeMessage(status.running?'已应用，新连接按新规则转发。':'已保存，下次开启 VPN 时生效。');
    }catch(e){routeMessage(logic.safeMessage(e.message),true);}
    finally{routeBusy=false;routeControls();}
  }
  for(const b of root.querySelectorAll('[data-bucket]'))b.onclick=()=>{
    if(!dirty()||win.confirm('切换列表将丢弃未保存的编辑，继续吗？'))showBucket(b.dataset.bucket);
  };
  routeLines.oninput=routeControls;routeMode.onchange=routeControls;
  q('.route-reload').onclick=loadRoutes;
  q('.route-reset').onclick=()=>showBucket(bucket);
  q('.mode-save').onclick=()=>saveRoute('all',routeMode.value==='vpn'?['vpn']:[]);
  q('.route-save').onclick=()=>saveRoute(bucket,routeLines.value.split(/\r?\n/).map(s=>s.trim().toLowerCase()).filter(Boolean));
  routeControls();
  const editor=q('#profile-dialog'),form=q('#profile-form');
  let editing=null,knownProfiles=[],profileLoad=0,editorJob='';
  function profileControls(busy){
    const locked=!status||busy;
    q('.new-profile').disabled=locked||knownProfiles.length>=16;
    root.querySelectorAll('.profiles button').forEach(b=>b.disabled=locked);
    profileName.disabled=url.disabled=q('.cancel-edit').disabled=busy;
    const name=profileName.value.trim(),link=url.value.trim();
    q('#profile-form .update').disabled=locked||!name||(!link&&(!editing||editing.name===name));
    text(q('#profile-form .update'),busy?'处理中…':!editing?'添加订阅':link?'校验并保存':'保存名称');
  }
  const subscriptionPorts=['443','8443','2096'];
  const portHint='仅支持 HTTPS 端口 '+subscriptionPorts.join('、')+'。';
  function openEditor(p){
    editing=p;editorJob='';
    profileName.value=p?.name||'';url.value='';
    text(q('#editor-title'),p?'编辑订阅':'添加订阅');
    text(q('.editor-source'),p?[(p.active?'使用中':'备用'),p.host].filter(Boolean).join(' · '):'添加后保存在设备上，不会自动切换出口。');
    text(q('.editor-link'),p?'替换订阅链接（可选）':'HTTPS 订阅链接');
    url.placeholder=p?'留空保留原链接':'https://';
    text(q('.editor-help'),p?'只改名称无需下载。新链接会先下载并校验。'+(p.active?'当前手选节点不存在时保留原订阅。':'校验不会切换当前出口。'):portHint+'保存后可以单独校验。');
    text(q('.editor-feedback'),'');
    profileControls(isBusy());editor.showModal();profileName.focus();profileName.select();
  }
  function closeEditor(){
    editor.close();editing=null;editorJob='';form.reset();
  }
  editor.addEventListener('cancel',e=>{e.preventDefault();if(!isBusy())closeEditor();});
  q('.new-profile').onclick=()=>openEditor(null);
  q('.cancel-edit').onclick=closeEditor;
  form.onsubmit=e=>{
    e.preventDefault();
    if(isBusy()||refreshing)return;
    const name=profileName.value.trim(),link=url.value.trim();
    const warn=msg=>text(q('.editor-feedback'),msg);
    if(!name||name.includes('://'))return warn('请填写订阅名称，不要在名称中放入链接。');
    if(knownProfiles.some(p=>p.id!==editing?.id&&p.name.toLowerCase()===name.toLowerCase()))return warn('该名称已使用，请换一个名称。');
    if(link||!editing){
      let u;
      try{u=new URL(link);}catch(_){return warn('请粘贴完整的 HTTPS 订阅链接。');}
      if(u.protocol!=='https:'||u.username||u.password||u.hash||!subscriptionPorts.includes(u.port||'443')||/^https:\/\/[^/?#]*:(?:[/?#]|$)/i.test(link)||link.length>8192)return warn(portHint+'链接不能包含用户名、密码或片段。');
      if(editing?.active&&!win.confirm('校验通过后会更新正在使用的订阅。若当前为 Auto，实际出口可能变化。继续吗？'))return;
    }
    warn('');
    if(editing)submit('profile-edit',{id:editing.id,edit:{name,revision:editing.revision},url:link});
    else submit('profile-add',{id:name,url:link});
  };
  async function loadProfiles(){
    const list=q('.profiles'),seq=++profileLoad;
    try{
      const profiles=await bridge.profiles();
      if(seq!==profileLoad)return;
      knownProfiles=profiles;
      list.replaceChildren();
      text(q('.profile-count'),profiles.length+' / 16');
      for(const p of profiles.slice().sort((a,b)=>Number(b.active)-Number(a.active))){
        const row=make('div','profile-row'+(p.active?' current-profile':''));
        const meta=make('div','profile-meta'),head=make('div','profile-head');
        head.append(make('strong','',p.name));
        if(p.active)head.append(make('span','active-badge','使用中'));
        const count=p.active?status?.nodes.length:p.count;
        const checked=p.active?status?.subscription.updatedAt:p.checked;
        const detail=[p.host,count?count+' 个节点':'待校验',checked?(p.active?'更新于 ':'校验于 ')+formatDate(checked):''].filter(Boolean);
        meta.append(head,make('p','profile-detail',detail.join(' · ')));
        const actions=make('div','profile-actions');
        actions.append(button(p.active?'立即更新':'切换',()=>{
          if(p.active||win.confirm('切换到「'+p.name+'」？将恢复上次选择，首次使用或原节点缺失时可能切换到其他地区。'))submit(p.active?'profile-refresh':'profile-use',{id:p.id});
        }));
        if(!p.active)actions.append(button('校验',()=>submit('profile-check',{id:p.id}),'profile-check'));
        actions.append(button('编辑',()=>openEditor(p),'profile-edit'));
        if(!p.active)actions.append(button('移除',()=>{
          if(win.confirm('从设备移除「'+p.name+'」？保存的链接也会删除。'))submit('profile-remove',{id:p.id});
        },'remove'));
        row.append(meta,actions);list.append(row);
      }
      if(!profiles.length)list.append(make('p','empty','还没有订阅，点击右上角添加。'));
      renderControls();
    }catch(_){if(seq===profileLoad)list.replaceChildren(make('p','empty','读取订阅失败，请稍后刷新。'));}
  }
  async function loadEvents(){
    const list=q('.events');
    const names={switch:'故障切换',scheduled:'定时更新',subscription:'订阅更新',retry:'候选不可用'};
    try{
      const events=await bridge.events();list.replaceChildren();
      for(const e of events){
        const row=make('div','event-row');
        const details=make('div','');
        details.append(make('strong','',names[e.kind]||'后台任务'),make('p','',e.from+(e.to?' → '+e.to:'')));
        if(e.changes)details.append(make('p','',logic.changesText(e)));
        if(e.code)details.append(make('p','reason',e.kind==='retry'?'本轮未找到可用备选，保留原节点。':logic.safeMessage(e.code)));
        row.append(make('time','',formatDate(e.at)),details,make('span',e.code?'reason':'active-badge',e.code==='profile_exit'?'已阻止':e.code?'失败':'成功'));
        list.append(row);
      }
      if(!events.length)list.append(make('p','empty','尚无事件。发生自动切换或更新订阅后会显示记录。'));
    }catch(_){list.replaceChildren(make('p','empty','无法读取运行记录，请稍后再试。'));}
  }
  function formatDate(input){if(!input)return'尚未更新';const date=new Date(input);return Number.isNaN(date.getTime())?'已更新':date.toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false});}
  function render(){
    if(!status)return;
    q('.connection').classList.toggle('running',status.running);
    text(q('.state-text'),pending?'正在处理':logic.STATES[status.state]);
    text(q('.state-help'),status.state==='error'?'网关未就绪，请检查启动状态和配置校验。':status.running?(!status.panel?'请升级策略后台以启用手选保护。':status.panel.watch!=='running'?'策略后台异常，请检查 vpnwatch。定时更新和组内切换可能已暂停。':policy?.hours?'每 '+policy.hours+' 小时更新当前订阅':'定时更新已关闭'):status.desiredEnabled?'设备正在恢复 VPN 连接':'设备使用原来的网络转发方式');
    const active=status.nodes.find(n=>n.id===status.activeId);
    const ms=active?.delay>0&&active.alive!==false?' · '+active.delay+' ms':'';
    text(q('.route-name'),status.running?logic.displayNode(status)+ms:'—');
    text(q('.count'),String(status.nodes.length));
    text(q('.profile-summary'),(policy?.hours?'每 '+policy.hours+' 小时更新当前订阅。':'')+'备用订阅可单独校验，不会更换出口。');
    const j=status.job;
    const jobNames={'profile-add':'添加订阅','profile-edit':'保存修改','profile-check':'校验备用订阅','profile-use':'切换订阅','profile-refresh':'更新订阅','profile-remove':'移除订阅'};
    if(!jobNames[j?.kind])text(q('.job-line'),'');
    else if(j&&j.status==='running'){q('.job-line').replaceChildren();const spin=hostDocument.createElement('span');spin.className='spinner';q('.job-line').append(spin,hostDocument.createTextNode(jobNames[j.kind]+'中…'));}
    else {text(q('.job-line'),j&&j.status==='succeeded'?jobNames[j.kind]+'成功':j&&j.status==='failed'?logic.jobFailureMessage(j):'');}
    renderSummary();renderNodes();renderControls();
  }
  function schedule(ms){clearTimeout(pollTimer);if(!destroyed&&!hostDocument.hidden)pollTimer=setTimeout(()=>read(false),ms);}
  async function read(manual=false){
    if(refreshing||markBusy)return;
    refreshing=true;renderControls();
    try{
      const initial=!status;
      status=logic.cleanStatus(await bridge.status());
      if(status.panel?.policy){
        if(JSON.stringify(status.panel.policy)!==lastPolicy){
          lastPolicy=JSON.stringify(status.panel.policy);
          await loadPolicy(status.panel.policy);
        }
      }else if(initial||manual)loadPolicy();
      if((manual||pending||initial||status.job?.id!==lastJob)&&visibleTab==='subscription'&&status.job?.status!=='running')loadProfiles();
      if(visibleTab==='events')loadEvents();
      showError('');
      if(status.job&&status.job.status!=='running'&&status.job.id!==lastJob){
        lastJob=status.job.id;
        if(editor.open&&editorJob===lastJob){
          if(status.job.status==='succeeded')closeEditor();
          else text(q('.editor-feedback'),logic.jobFailureMessage(status.job));
        }
        if(pending){pending=false;showNotice(status.job.status==='succeeded'?(status.job.kind.startsWith('probe-')?'测速已完成。':'设置已应用。'):'');}
      }
      if(status.job&&status.job.status==='failed')showError(logic.jobFailureMessage(status.job));
      if(pending&&Date.now()-pendingSince>120000){pending=false;showError('设备仍在处理，请稍后点击刷新查看结果。');}
      if(status.message)showNotice(status.message);
      render();if(isBusy())schedule(2500);else clearTimeout(pollTimer);
    }catch(e){
      pending=false;clearTimeout(pollTimer);showError(logic.safeMessage(e.message));
      if(!status){text(q('.state-text'),'等待读取');text(q('.state-help'),'请确认 UFI 已登录。15 秒后自动重试。');renderNodes();}
      if(!status||isBusy())schedule(15000);
    }finally{refreshing=false;renderControls();}
  }
  async function submit(action,data){
    if(!status||isBusy()||refreshing)return;
    clearTimeout(pollTimer);
    pending=true;pendingSince=Date.now();showError('');showNotice('');renderControls();
    try{
      const result=await bridge.request(status,action,data);
      if(result.job)status.job=result.job;
      if(editor.open)editorJob=result.job?.id||'';
      schedule(250);render();
    }catch(e){pending=false;if(editor.open)text(q('.editor-feedback'),logic.safeMessage(e.message));showError(logic.safeMessage(e.message));renderControls();if(!status||isBusy())schedule(15000);}
  }
  function expand(open){
    host.toggleAttribute('data-expanded',open);
    q('.expand').setAttribute('aria-pressed',String(open));
    text(q('.expand'),open?'收起':'展开');
  }
  const win=hostDocument.defaultView;
  function locationChanged(){
    const standalone=win.location.hash==='#u30-vpn';
    host.toggleAttribute('data-page',standalone);
    if(standalone)hostDocument.body.prepend(host);else parent.prepend(host);
    text(q('.standalone'),standalone?'返回控制台':'独立页');
    q('.standalone').href=standalone?'#':'#u30-vpn';
    q('.expand').hidden=standalone;
    expand(standalone);
  }
  win.addEventListener('hashchange',locationChanged);
  locationChanged();
  q('.expand').onclick=()=>expand(!host.hasAttribute('data-expanded'));
  root.addEventListener('keydown',e=>{if(e.key==='Escape'&&!editor.open&&!noteDialog.open&&!host.hasAttribute('data-page'))expand(false);});
  refresh.addEventListener('click',()=>{showNotice('');read(true);});
  power.addEventListener('click',()=>submit('set-enabled',{enabled:!status.desiredEnabled}));
  profileName.addEventListener('input',renderControls);search.addEventListener('input',resetList);url.addEventListener('input',renderControls);
  const tabs=['nodes','routes','subscription','policy','events'];
  function selectTab(which){
    visibleTab=which;
    for(const name of tabs){
      q('#'+name+'-tab').setAttribute('aria-selected',String(name===which));
      q('#'+name+'-section').hidden=name!==which;
    }
    if(which==='routes'&&!routeData)loadRoutes();
    if(which==='subscription')loadProfiles();
    if(which==='events')loadEvents();
    if(which==='policy'&&!policy)loadPolicy();
  }
  for(const tab of tabs)q('#'+tab+'-tab').addEventListener('click',()=>selectTab(tab));
  hostDocument.addEventListener('visibilitychange',()=>{if(hostDocument.hidden)clearTimeout(pollTimer);else read(false);});
  read(false);
  return {host,root,refresh:()=>read(true),destroy(){destroyed=true;win.removeEventListener('hashchange',locationChanged);clearTimeout(pollTimer);gutterStyle.remove();host.remove();}};
  function icon(name,size){
    const shapes={router:'<rect x="3" y="10" width="18" height="10" rx="3"/><path d="M7 10V5m10 5V5M7 15h.01M11 15h.01M16 15h2M6 4h2m8 0h2"/>',refresh:'<path d="M20 7v5h-5M4 17v-5h5"/><path d="M6.1 7a7 7 0 0 1 11.55-2L20 8M4 16l2.35 3A7 7 0 0 0 17.9 17"/>',power:'<path d="M12 3v8"/><path d="M7 5.7a8 8 0 1 0 10 0"/>',nodes:'<circle cx="5" cy="5" r="2"/><circle cx="19" cy="7" r="2"/><circle cx="10" cy="19" r="2"/><path d="m7 5 10 2M6 7l3 10m8-8-6 8"/>',subscription:'<path d="M9 8H7a4 4 0 0 0 0 8h3m5-8h2a4 4 0 0 1 0 8h-3M8 12h8"/>',search:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',check:'<path d="m5 12 4 4L19 6"/>'};
    return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${shapes[name]||''}</svg>`;
  }
}
