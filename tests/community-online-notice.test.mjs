import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
const code=ts.transpileModule(fs.readFileSync('lib/community-online-notice.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
function load(extra={}){const ctx={exports:{},...extra};vm.runInNewContext(code,ctx);return ctx.exports;}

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
 for(const kind of ['admin','idle','online','message']){
   let pending;
   handlers.push({data:{json:()=>({kind,title:'ZYRAVA',body:'this is the test notification from zyrava team'})},waitUntil:promise=>{pending=promise}});
   await pending;
   assert.equal(notices.at(-1).body,'this is the test notification from zyrava team');
   assert.equal(notices.at(-1).data.action,['message','online'].includes(kind)?'zyrava:open-community':'zyrava:open-app');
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
