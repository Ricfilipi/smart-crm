import test from 'node:test';
import {request} from 'node:http';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createCRM } from '../src/crm.js';
import { app } from '../server.js';

const customer={name:'Test Person',company:'Example Ltd',email:'test@example.test',phone:'',source:'Demo'};
async function harness(t, opts={}) {
 const crm = createCRM(':memory:',{seed:false});
 const server=app({crm,env:opts.env??{},fetcher:opts.fetcher});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(async()=>{await new Promise(resolve=>server.close(resolve));crm.close()});
 const base='http://127.0.0.1:'+server.address().port;
 const req=async(path,method='GET',body,extraHeaders={})=>{
  const res=await fetch(base+path,{method,headers:{...(body===undefined?{}:{'Content-Type':'application/json'}),...extraHeaders},body:body===undefined?undefined:JSON.stringify(body)});
  return {status:res.status,body:await res.json()};
 };
 return {crm,server,req,base};
}
async function setup(req) {
 const c=await req('/api/contacts','POST',customer);
 assert.equal(c.status,201);
 const d=await req('/api/deals','POST',{contact_id:c.body.id,title:'Demo Deal',stage:'Novo',value:1250.5,expected_date:'2027-02-12',notes:'Private note'});
 assert.equal(d.status,201);
 return {c:c.body,d:d.body};
}

test('CRUD, partial update, stages, constraints, cascades',async t=>{
 const {req}=await harness(t);const {c,d}=await setup(req);
 assert.equal((await req('/api/contacts/'+c.id,'PATCH',{company:'New Co'})).body.company,'New Co');
 assert.equal((await req('/api/deals/'+d.id,'PATCH',{stage:'Ganho'})).body.stage,'Ganho');
 assert.equal((await req('/api/deals/'+d.id,'PATCH',{stage:'Invalid'})).status,400);
 assert.equal((await req('/api/deals/'+d.id,'PATCH',{value:-1})).status,400);
 assert.equal((await req('/api/deals/'+d.id,'PATCH',{expected_date:'2027-02-30'})).status,400);
 const task=await req('/api/tasks','POST',{deal_id:d.id,title:'Follow-up',due_date:'2027-01-01',status:'Pendente'});
 assert.equal(task.status,201);
 assert.equal((await req('/api/tasks/'+task.body.id,'PATCH',{status:'Concluída'})).body.status,'Concluída');
 const inter=await req('/api/interactions','POST',{contact_id:c.id,channel:'E-mail',summary:'Discussed proposal',occurred_date:'2026-12-31'});
 assert.equal(inter.status,201);
 assert.equal((await req('/api/interactions/'+inter.body.id,'PATCH',{summary:'Updated'})).body.summary,'Updated');
 const snapshot=await req('/api/snapshot');
 assert.equal(snapshot.body.deals.length,1);
 assert.equal(snapshot.body.tasks.length,1);
 assert.equal((await req('/api/contacts/'+c.id,'DELETE')).status,200);
 const empty=await req('/api/snapshot');
 for(const kind of ['contacts','deals','tasks','interactions'])assert.equal(empty.body[kind].length,0);
});

test('validation and no cross-origin mutation',async t=>{
 const {req,base}=await harness(t);
 assert.equal((await req('/api/contacts','POST',{name:'',email:'bad'})).status,400);
 assert.equal((await req('/api/contacts','POST',null)).status,400);
 assert.equal((await req('/api/contacts','POST',customer,{Origin:'https://evil.example'})).status,403);
 assert.equal((await req('/api/contacts','POST',customer,{Origin:'null'})).status,403);
 assert.equal((await req('/api/contacts','POST',customer,{Origin:base.replace('http:','https:')})).status,403);
 const rawStatus=await new Promise((resolve,reject)=>{const requestObject=request(base+'/api/snapshot',{headers:{Host:'evil.example'}},res=>{res.resume();res.on('end',()=>resolve(res.statusCode));});requestObject.on('error',reject);requestObject.end()});
 assert.equal(rawStatus,403);
 assert.equal((await req('/api/contacts/no-such-id')).status,404);
});

test('database survives reopen; seed is not duplicated',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'crm-test-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const path=join(dir,'store.sqlite');
 const first=createCRM(path);
 const count=first.list('contacts').length;
 const c=first.create('contacts',customer);
 first.close();
 const second=createCRM(path);assert.equal(second.list('contacts').length,count+1);
 assert.equal(second.get('contacts',c.id).name,customer.name);second.close();
});

test('local assistant never calls external provider; default preview excludes PII',async t=>{
 const {req}=await harness(t,{fetcher:()=>{throw Error('External call not expected')}});
 const {d}=await setup(req);
 const preview=await req('/api/assistant/preview','POST',{deal_id:d.id});
 assert.equal(preview.body.context.stage,'Novo');
 assert.ok(!JSON.stringify(preview.body).includes('test@example.test'));
 assert.ok(!JSON.stringify(preview.body).includes('Private note'));
 const local=await req('/api/assistant','POST',{deal_id:d.id});
 assert.equal(local.body.mode,'local');
 assert.match(local.body.title,/Qualifique/);
 assert.equal((await req('/api/assistant','POST',{deal_id:d.id,use_ai:true,consent:true,preview_token:preview.body.token})).status,503);
});

test('external AI is opt-in, uses only approved context, handles stale data and fallback',async t=>{
 let calls=0, sent, headers;
 let broken=false;
 const fetcher=async (url,init)=>{
  calls++;assert.equal(url,'https://api.openai.com/v1/chat/completions');
  sent=JSON.parse(init.body);headers=init.headers;
  if(broken)return new Response('error',{status:500});
  return new Response(JSON.stringify({choices:[{message:{content:JSON.stringify({title:'Test AI',advice:'Advice',message:'Draft'})}}]}),{status:200});
 };
 const {req}=await harness(t,{env:{OPENAI_API_KEY:'mock-only',OPENAI_MODEL:'mock-model'},fetcher});
 const {d}=await setup(req);const preview=(await req('/api/assistant/preview','POST',{deal_id:d.id})).body;
 assert.equal((await req('/api/assistant','POST',{deal_id:d.id,use_ai:true,consent:false,preview_token:preview.token})).status,400);
 assert.equal(calls,0);
 assert.equal((await req('/api/assistant','POST',{deal_id:d.id,use_ai:true,consent:true})).status,409);
 assert.equal(calls,0);
 const ai=await req('/api/assistant','POST',{deal_id:d.id,use_ai:true,consent:true,preview_token:preview.token});
 assert.equal(ai.body.mode,'external');assert.equal(calls,1);assert.equal(headers.Authorization,'Bearer mock-only');
 assert.equal(sent.model,'mock-model');assert.deepEqual(JSON.parse(sent.messages[1].content),preview.context);
 assert.ok(!JSON.stringify(sent).includes('Private note'));
 assert.equal((await req('/api/assistant','POST',{deal_id:d.id,use_ai:true,consent:true,preview_token:preview.token})).status,409);
 assert.equal(calls,1);
 await req('/api/deals/'+d.id,'PATCH',{stage:'Proposta'});
 assert.equal((await req('/api/assistant','POST',{deal_id:d.id,use_ai:true,consent:true,preview_token:preview.token})).status,409);
 broken=true;
 const next=(await req('/api/assistant/preview','POST',{deal_id:d.id,include_notes:true})).body;
 assert.equal(next.context.deal_notes,'Private note');
 const fallback=await req('/api/assistant','POST',{deal_id:d.id,use_ai:true,consent:true,include_notes:true,preview_token:next.token});
 assert.equal(fallback.body.mode,'fallback');assert.ok(fallback.body.warning);assert.equal(calls,2);
});

test('browser entry point returns frontend with security headers',async t=>{
 const {base}=await harness(t);
 const res=await fetch(base);assert.equal(res.status,200);assert.match(await res.text(),/Smart CRM Studio/);
 assert.match(res.headers.get('content-security-policy'),/script-src 'self'/);
 const script=await fetch(base+'/app.js');assert.equal(script.status,200);assert.match(await script.text(),/renderPipeline/);
 assert.equal((await fetch(base+'/server.js')).status,404);
});

test('one preview grants at most one provider call even under concurrent requests',async t=>{
 let calls=0;
 const fetcher=async()=>{calls++;await new Promise(r=>setTimeout(r,30));return new Response(JSON.stringify({choices:[{message:{content:JSON.stringify({title:'QA',advice:'QA',message:'QA'})}}]}),{status:200})};
 const {req}=await harness(t,{env:{OPENAI_API_KEY:'qa-mock',OPENAI_MODEL:'qa'},fetcher});
 const {d}=await setup(req);
 const preview=(await req('/api/assistant/preview','POST',{deal_id:d.id})).body;
 const payload={deal_id:d.id,use_ai:true,consent:true,preview_token:preview.token};
 const results=await Promise.all([req('/api/assistant','POST',payload),req('/api/assistant','POST',payload)]);
 assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);assert.equal(calls,1);
 const refreshed=(await req('/api/assistant/preview','POST',{deal_id:d.id})).body;
 assert.notEqual(refreshed.token,preview.token);
 assert.equal((await req('/api/assistant','POST',{...payload,preview_token:refreshed.token})).status,200);
 assert.equal(calls,2);
});
