import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
const code=ts.transpileModule(fs.readFileSync('lib/community-online-notice.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
function load(extra={}){const ctx={exports:{},...extra};vm.runInNewContext(code,ctx);return ctx.exports;}

function communityEvents(selfId) {
 const source = ts.createSourceFile('community.tsx', fs.readFileSync('components/providers/CommunityProvider.tsx', 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
 const notices = [], handlers = {};
 const { createOnlineNoticeGate, ONLINE_NOTICE } = load();
 const ctx = {
   userIdRef: { current: selfId }, chatOpenRef: { current: false }, document: { hidden: false },
   onlineNoticeRef: { current: createOnlineNoticeGate(selfId) }, ONLINE_NOTICE,
   toast: { toast: ({title, description}) => notices.push([title, description]) },
   setOnlineIds() {}, updatePresence() {}, setRequests() {}, setRemoteRequests() {},
 };
 function visit(node) {
   if (ts.isCallExpression(node) && node.expression.getText(source) === 'onCommunityEvent') {
     const name = node.arguments[0].text;
     if (name.startsWith('presence:') || name.startsWith('request:')) {
       const callback = ts.transpile('(' + node.arguments[1].getText(source) + ')', {target: ts.ScriptTarget.ES2022});
       handlers[name] = vm.runInNewContext(callback, ctx);
     }
   }
   ts.forEachChild(node, visit);
 }
 visit(source);
 return { handlers, notices };
}

test('ordinary presence events stay silent and private announcements must match the current account', () => {
 const { handlers, notices } = communityEvents('owner');
 handlers['presence:init']({online: []});
 handlers['presence:update']({userId: 'visitor', online: true});
 handlers['presence:notice']({recipientId: 'different-account', userId: 'visitor'});
 assert.deepEqual(notices, []);
 handlers['presence:notice']({recipientId: 'owner', userId: 'visitor'});
 assert.equal(notices.length, 1);
 assert.equal(notices[0][0], load().ONLINE_NOTICE.title);
});

test('only new incoming requests produce a chat request alert', () => {
 const { handlers, notices } = communityEvents('listener');
 handlers['request:received']({request: {id: 'r', user: {name: 'Anu'}}});
 handlers['request:resolved']({requestId: 's', status: 'accepted'});
 handlers['request:resolved']({requestId: 't', status: 'declined'});
 assert.deepEqual(notices, [['Anu', 'New chat request']]);
});

test('online alerts ignore self, snapshots, duplicates, offline events and active Community',()=>{
 const {createOnlineNoticeGate}=load();const gate=createOnlineNoticeGate('self');
 assert.equal(gate.update('a',true,false,0),false);
 gate.snapshot(['self','a']);
 assert.equal(gate.update('self',true,false,0),false);
 assert.equal(gate.update('a',true,false,0),false);
 assert.equal(gate.update('b',true,true,0),false);
 assert.equal(gate.update('c',true,false,0),true);
 assert.equal(gate.update('c',true,false,200000),false);
 assert.equal(gate.update('c',false,false,200000),false);
 assert.equal(gate.update('c',true,false,200001),false);
 gate.snapshot(['a','b','c']);
 assert.equal(gate.update('c',true,false,1000000),false);
});
test('notices are limited across people and each repeated arrival',()=>{
 const gate=load().createOnlineNoticeGate('self');gate.snapshot([]);
 assert.equal(gate.update('a',true,false,0),true);
 assert.equal(gate.update('b',true,false,500),false);
 assert.equal(gate.update('c',true,false,120001),true);
 gate.update('a',false,false,200000);
 assert.equal(gate.update('a',true,false,900001),true);
});
test('a push displays the admin message verbatim and opens Community only for community alerts',async()=>{
 const handlers={},notices=[];
 const self={addEventListener:(name,fn)=>handlers[name]=fn,registration:{showNotification:async(title,options)=>notices.push({title,...options})}};
 vm.runInNewContext(fs.readFileSync('public/sw.js','utf8'),{self,importScripts(){ self.zyravaBuild = 'test'; }});
 for(const kind of ['admin','idle','online','message','request']){
   let pending;
   handlers.push({data:{json:()=>({kind,title:'ZYRAVA',body:'this is the test notification from zyrava team'})},waitUntil:promise=>{pending=promise}});
   await pending;
   assert.equal(notices.at(-1).body,'this is the test notification from zyrava team');
   assert.equal(notices.at(-1).data.action,['message','online','request'].includes(kind)?'zyrava:open-community':'zyrava:open-app');
 }
});
test('tapping a tray alert focuses the existing player and opens Community without navigating it',async()=>{
 const handlers={};const events=[];
 const self={addEventListener:(name,fn)=>handlers[name]=fn,clients:{matchAll:async()=>[{focused:true,focus:async()=>events.push('focus'),postMessage:msg=>events.push(msg.type)}],openWindow:async url=>events.push(url)}};
 vm.runInNewContext(fs.readFileSync('public/sw.js','utf8'),{self,importScripts(){ self.zyravaBuild = 'test'; }});
 let done;handlers.notificationclick({notification:{data:{action:'zyrava:open-community'},close:()=>events.push('close')},waitUntil:p=>done=p});await done;
 assert.deepEqual(events,['close','focus','zyrava:open-community']);
 self.clients.matchAll=async()=>[];
 handlers.notificationclick({notification:{data:{action:'zyrava:open-community'},close:()=>{}},waitUntil:p=>done=p});await done;
 assert.equal(events.at(-1),'/?community=1');
});
