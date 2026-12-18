import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import vm from 'node:vm';
import * as crypto from 'node:crypto';
import {loadPinnedForge} from './forge-package.mjs';
const dir=path.dirname(fileURLToPath(import.meta.url));
const context={module:{exports:{}},Uint8Array,ArrayBuffer,setTimeout,clearTimeout,setImmediate,console,crypto:crypto.webcrypto};context.exports=context.module.exports;context.window=context;context.self=context;
vm.createContext(context);
vm.runInContext((await loadPinnedForge()).source,context);
const forge=context.module.exports;
vm.runInContext(await readFile(path.join(dir,'logic.js'),'utf8'),context);
const logic=context.createVPNLogic(forge,n=>new Uint8Array(crypto.randomBytes(n)));
const keys=crypto.generateKeyPairSync('rsa',{modulusLength:2048,publicKeyEncoding:{type:'spki',format:'pem'},privateKeyEncoding:{type:'pkcs8',format:'pem'}});
const LABEL=Buffer.from('u30pro-vpn-web-v1');
function decrypt(envelope){const e=JSON.parse(Buffer.from(envelope,'base64url'));const key=crypto.privateDecrypt({key:keys.privateKey,padding:crypto.constants.RSA_PKCS1_OAEP_PADDING,oaepHash:'sha256',oaepLabel:LABEL},Buffer.from(e.key,'base64'));const data=Buffer.from(e.data,'base64');const d=crypto.createDecipheriv('aes-256-gcm',key,Buffer.from(e.iv,'base64'));d.setAAD(LABEL);d.setAuthTag(data.subarray(-16));return JSON.parse(Buffer.concat([d.update(data.subarray(0,-16)),d.final()]).toString('utf8'));}
let passed=0;
function test(name,fn){fn();passed++;console.log('PASS '+name);}
test('RSA OAEP SHA256 and AES GCM interoperability with independent Node crypto',()=>{const sealed=logic.envelope(keys.publicKey,'update-subscription',{url:'https://private.example/订阅?token=never-print'},1700000000123);const r=decrypt(sealed);assert.equal(r.url,'https://private.example/订阅?token=never-print');assert.equal(r.issuedAt,1700000000123);assert.equal(r.action,'update-subscription');assert.equal(r.v,1);assert.equal(Buffer.from(r.nonce,'base64url').length,16);assert.match(sealed,/^[A-Za-z0-9_-]+$/);});
test('Each envelope has independent random IV/key and nonce',()=>{const a=logic.envelope(keys.publicKey,'set-enabled',{enabled:false},1),b=logic.envelope(keys.publicKey,'set-enabled',{enabled:false},1);assert.notEqual(a,b);assert.notEqual(decrypt(a).nonce,decrypt(b).nonce);});
test('Input validation rejects shell-shaped node IDs and non HTTPS URLs',()=>{assert.throws(()=>logic.envelope(keys.publicKey,'select',{id:"n-'; touch /oops"},1),/INVALID_INPUT/);assert.throws(()=>logic.envelope(keys.publicKey,'update-subscription',{url:'file:///data/secret'},1),/INVALID_INPUT/);assert.throws(()=>logic.validateAction('root',{command:'id'}),/INVALID_INPUT/);});
test('Bridge errors never surface raw logs or private response details',()=>{assert.throws(()=>logic.unwrap({success:false,content:'https://secret.example/token'}),/BRIDGE_ERROR/);assert.equal(logic.safeMessage('https://secret.example/token').includes('secret'),false);assert.throws(()=>logic.unwrap({success:true,content:'{"ok":false,"error":{"code":"BUSY","message":"private raw error"}}'}),/BUSY/);});
test('Lowercase backend error codes distinguish failed control and incomplete rollback',()=>{assert.match(logic.safeMessage('busy'),/上一项操作/);assert.match(logic.safeMessage('control_failed'),/目标状态可能已保存/);assert.match(logic.safeMessage('rollback_failed'),/恢复尚未完成/);assert.doesNotMatch(logic.safeMessage('storage_failed'),/保留|恢复原配置/);assert.equal(logic.safeMessage('unexpected'),'操作未完成，请查看提示并刷新状态。');});
test('Unconfigured enable errors direct users to add a subscription in direct and asynchronous replies',()=>{assert.match(logic.safeMessage('not_configured'),/订阅/);assert.match(logic.safeMessage('not_configured'),/VPN/);assert.match(logic.jobFailureMessage({message:'请先添加有效订阅，再开启 VPN'}),/订阅/);assert.match(logic.jobFailureMessage({code:'not_configured',message:'ignored'}),/订阅/);});
test('Job failure messages allow only known safe semantics and do not promise universal rollback',()=>{assert.match(logic.jobFailureMessage({message:'订阅下载失败，已保留原配置'}),/已保留原配置/);assert.match(logic.jobFailureMessage({message:'恢复未完成，请查看运行状态后重试'}),/恢复尚未完成/);assert.doesNotMatch(logic.jobFailureMessage({message:'节点应用失败，已恢复原配置'}),/已恢复|已保留/);assert.equal(logic.jobFailureMessage({message:'https://secret.example/token'}),'操作未完成，请查看提示并刷新状态。');assert.match(logic.jobFailureMessage({code:'control_failed',message:'ignored'}),/目标状态可能已保存/);});
test('Status filters malformed node IDs without interpreting node display markup',()=>{const r=logic.cleanStatus({ok:true,running:true,desiredEnabled:true,state:'running',nodes:[{id:'n-12345678',name:'<img src=x onerror=alert(1)>',type:'vless'},{id:'../../secret',name:'bad'}],selectedId:'missing',subscription:{configured:false}});assert.equal(r.nodes.length,1);assert.equal(r.nodes[0].name,'<img src=x onerror=alert(1)>');assert.equal(r.selectedId,'Auto');});
test('Missing cryptographic randomness fails closed',()=>{const broken=context.createVPNLogic(forge,()=>null);assert.throws(()=>broken.envelope(keys.publicKey,'set-enabled',{enabled:false},1),/ENCRYPTION_UNAVAILABLE/);});
const commands=[];
const fakeStatus={ok:true,installed:true,running:true,desiredEnabled:true,state:'running',selectedId:'Auto',activeId:'n-12345678',nodes:[{id:'n-12345678',name:'Example',type:'vless',delay:42,alive:true}],subscription:{configured:true,updatedAt:'',host:'private.example'},publicKeyPem:keys.publicKey,job:null,serverTime:Date.now()+600000};
const bridge=logic.createBridge(async(command)=>{commands.push(command);if(command.endsWith(' status'))return{success:true,content:JSON.stringify(fakeStatus)};return{success:true,content:'{"ok":true,"job":{"id":"job-1","status":"running"}}'};});
const status=await bridge.status();await bridge.request(status,'update-subscription',{url:'https://private.example/secret?token=for-test'});
test('Normal UFI helper bridge sends only fixed command plus encrypted validated argument',()=>{assert.equal(commands[0],'/data/adb/u30pro-vpn/vpnwatch status');const m=commands[1].match(/^\/data\/adb\/u30pro-vpn\/webctl request '([A-Za-z0-9_-]+)'$/);assert.ok(m);assert.equal(commands[1].includes('private.example'),false);assert.equal(commands[1].includes('for-test'),false);assert.ok(decrypt(m[1]).issuedAt>Date.now()+590000);});
vm.runInContext(await readFile(path.join(dir,'preview-mock.js'),'utf8'),context);
const mock=context.createVPNPreviewTransport(forge),mockLogic=context.createVPNLogic(forge,n=>new Uint8Array(crypto.randomBytes(n))),mockBridge=mockLogic.createBridge(c=>mock.rootShell(c));
let s=await mockBridge.status();await mockBridge.request(s,'set-enabled',{enabled:false});await new Promise(r=>setTimeout(r,1250));s=await mockBridge.status();
test('Mock bridge exercises encrypted power-off and persistent desired state',()=>{assert.equal(s.running,false);assert.equal(s.desiredEnabled,false);assert.equal(s.job.status,'succeeded');});
const oldCount=s.nodes.length;await mockBridge.request(s,'update-subscription',{url:'https://fail.example/test'});await new Promise(r=>setTimeout(r,1250));s=await mockBridge.status();
test('Mock failed subscription update preserves earlier node list',()=>{assert.equal(s.job.status,'failed');assert.equal(s.nodes.length,oldCount);});
const prefs={hours:6,failover:true,groups:[{name:'日本',match:['日本','🇯🇵']}],block:["test'$(echo)"]};
await mockBridge.savePolicy(prefs);
const saved=await mockBridge.policy();
test('Policy supports Unicode and shell metacharacters as literal data',()=>assert.equal(JSON.stringify(saved),JSON.stringify(prefs)));
test('Full probe has no caller-supplied target',()=>assert.equal(JSON.stringify(logic.validateAction('probe-nodes',{url:'unused'})),'{}'));
test('Region matching recognises names, codes and flags',()=>{
 for(const [name,expected] of [['JP08','日本'],['🇭🇰01','香港'],['新加坡','新加坡'],['US 03','美国'],['未知','其他']])assert.equal(logic.region(name),expected);
});
test('Both delay orders put missing and failed measurements last',()=>{
 const nodes=[{delay:null},{delay:40},{delay:5,alive:false},{delay:10}];
 assert.equal(logic.sortNodes(nodes,'asc').map(n=>n.delay).join(','),'10,40,,5');
 assert.equal(logic.sortNodes(nodes,'desc').map(n=>n.delay).join(','),'40,10,,5');
});
await bridge.request(status,'profile-add',{id:'备用',url:'https://example.org/private?token=secret'});
test('Profile credentials only reach the encrypted worker',()=>{
 const m=commands.at(-1).match(/^\/data\/adb\/u30pro-vpn\/vpnwatch request '([A-Za-z0-9_-]+)'$/);
 assert.ok(m);assert.equal(decrypt(m[1]).id,'备用');
 assert.throws(()=>logic.validateAction('profile-use',{id:'unknown'}),/INVALID_INPUT/);
});
const rules=await mockBridge.routes();
test('Route summary keeps built-in counts separate from custom rules',()=>{
 assert.deepEqual({...rules.builtins},{'cn-domains':110177,'cn-addresses':5431});
 assert.equal(rules.items.length,4);
});
const updated=await mockBridge.saveRoutes(s,{...rules.items[1],lines:['=test.invalid','192.0.2.0/24']});
test('Encrypted route edit round trip is scoped to one provider',()=>{
 assert.equal(updated.items[1].lines[0],'=test.invalid');
 assert.equal(updated.items[0].lines.length,0);
 assert.throws(()=>logic.validateAction('routes-save',{bucket:'../config',lines:[],revision:'1'}),/INVALID_INPUT/);
});
const editTarget=(await mockBridge.profiles())[1];
const editInput={id:editTarget.id,edit:{name:'备用新名称',revision:editTarget.revision},url:'https://backup.example:8443/private?token=hidden'};
await bridge.request(status,'profile-edit',editInput);
test('Editing a subscription wraps the new URL and revision in the encrypted worker request',()=>{
 const m=commands.at(-1).match(/^\/data\/adb\/u30pro-vpn\/vpnwatch request '([A-Za-z0-9_-]+)'$/);
 assert.ok(m);
 const request=decrypt(m[1]);
 assert.equal(request.edit.name,editInput.edit.name);
 assert.equal(request.url,editInput.url);
 assert.equal(commands.at(-1).includes('token=hidden'),false);
 assert.equal(logic.validateAction('profile-edit',{...editInput,url:''}).url,'');
 assert.throws(()=>logic.validateAction('profile-edit',{...editInput,url:'http://backup.example/'}),/INVALID_INPUT/);
});
const panelStatus=await mockBridge.status();
const profile=panelStatus.panel.profile;
const mark={profile,id:panelStatus.nodes[0].id,before:{favorite:false,note:''},after:{favorite:true,note:'常用'}};
await mockBridge.saveMark(panelStatus,mark);
const marked=await mockBridge.status();
test('Favorites and note searches use active profile without changing selection',()=>{
 assert.equal(marked.selectedId,panelStatus.selectedId);
 assert.equal(marked.panel.marks[mark.id].note,'常用');
 assert.equal(logic.filterNodes(marked.nodes,marked.panel.marks,'hysteria2',true,'常用').length,1);
 assert.equal(logic.filterNodes(marked.nodes,marked.panel.marks,'vless',true,'').length,0);
 assert.throws(()=>logic.validateAction('mark-save',{...mark,after:{favorite:true,note:'a'.repeat(41)}}),/INVALID_INPUT/);
});
await bridge.request(status,'probe-filtered',{profile,ids:[mark.id]});
test('Filtered probe binds a deduplicated bounded set to one profile',()=>{
 const arg=commands.at(-1).match(/^\/data\/adb\/u30pro-vpn\/vpnwatch request '([A-Za-z0-9_-]+)'$/);
 assert.ok(arg);
 const r=decrypt(arg[1]);assert.equal(r.profile,profile);assert.deepEqual(r.ids,[mark.id]);
 for(const ids of [[],['Auto'],[mark.id,mark.id],Array.from({length:81},(_,i)=>'n-'+i.toString(16).padStart(16,'0'))]){
   assert.throws(()=>logic.validateAction('probe-filtered',{profile,ids}),/INVALID_INPUT/);
 }
});
test('Manual US node outside Japan pauses switching while updates stay enabled',()=>{
 const us=marked.nodes[3].id;
 const status={...marked,running:true,desiredEnabled:true,selectedId:us,activeId:us};
 const p=marked.panel.policy;
 const view=logic.policyState(status,p);
 assert.match(view.reason,/未分组/);assert.match(view.selection,/保护/);
 assert.equal(view.mode,'国内直连');
 assert.match(logic.policyState({...status,panel:{...status.panel,watch:'offline'}},p).reason,/未运行/);
 assert.match(logic.policyState({...status,selectedId:'Auto'},p).reason,/Auto/);
});
test('Loaded rules follow the live order and events distinguish skips from rejected updates',()=>{
 assert.equal(rules.order.length,16);assert.equal(rules.order[0].key,'ggc');assert.equal(rules.order[8].key,'u30-reject');
 assert.match(logic.changesText({changes:{before:2,after:2,unchanged:true}}),/未重新加载/);
 assert.match(logic.changesText({code:'profile_exit',changes:{before:2,after:1,added:0,removed:1}}),/移除 1/);
 assert.equal(logic.changesText({}),'');
});
console.log(JSON.stringify({passed,realDeviceCalls:0}));
