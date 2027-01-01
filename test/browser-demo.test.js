import test from 'node:test';
import assert from 'node:assert/strict';
import { createDemoAPI } from '../docs/browser-api.js';

function fixture(){
 const map=new Map();let seq=0;
 const storage={getItem:key=>map.get(key)??null,setItem:(key,value)=>map.set(key,value)};
 return {storage,make:()=>createDemoAPI(storage,{makeId:()=>`test-${++seq}`})};
}
test('browser demo initializes, persists changes and supports full CRM cascade', async()=>{
 const {make}=fixture(), api=make();
 const seeded=await api('/api/snapshot');
 assert.equal(seeded.contacts.length,8);
 assert.equal(seeded.deals.length,8);
 assert.equal(seeded.ai_configured,false);
 const c=await api('/api/contacts','POST',{name:'Demo person',email:'demo@example.com'});
 const d=await api('/api/deals','POST',{contact_id:c.id,title:'Test deal',stage:'Novo',value:'100.42'});
 const t=await api('/api/tasks','POST',{deal_id:d.id,title:'Acompanhar',due_date:'2027-01-02',status:'Pendente'});
 const interaction=await api('/api/interactions','POST',{contact_id:c.id,channel:'E-mail',summary:'Demo interaction',occurred_date:'2027-01-01'});
 await api('/api/deals/'+d.id,'PATCH',{stage:'Proposta'});
 await api('/api/tasks/'+t.id,'PATCH',{status:'Concluída'});
 const resumed=make(), state=await resumed('/api/snapshot');
 assert.equal(state.deals.find(x=>x.id===d.id).stage,'Proposta');
 assert.equal(state.tasks.find(x=>x.id===t.id).status,'Concluída');
 assert.equal(state.interactions.find(x=>x.id===interaction.id).summary,'Demo interaction');
 await resumed('/api/contacts/'+c.id,'DELETE');
 const removed=await resumed('/api/snapshot');
 for(const [kind,id] of [['contacts',c.id],['deals',d.id],['tasks',t.id],['interactions',interaction.id]])assert(!removed[kind].some(x=>x.id===id));
});

test('browser demo validates records and rejects external AI without making a network request',async()=>{
 const {make}=fixture(),api=make();
 const state=await api('/api/snapshot'),d=state.deals[0];
 await assert.rejects(api('/api/deals/'+d.id,'PATCH',{value:-1}),{status:400});
 await assert.rejects(api('/api/contacts','POST',{name:'',email:'bad'}),{status:400});
 const {context}=await api('/api/assistant/preview','POST',{deal_id:d.id});
 assert.equal(context.stage,d.stage);
 assert(!Object.hasOwn(context,'name')&&!Object.hasOwn(context,'deal_notes'));
 const result=await api('/api/assistant','POST',{deal_id:d.id,use_ai:false});
 assert.equal(result.mode,'local');
 assert(result.title&&result.message);
 await assert.rejects(api('/api/assistant','POST',{deal_id:d.id,use_ai:true,consent:true}),{status:503});
 assert.equal((await api('/api/deals/'+d.id)).value,d.value);
});
