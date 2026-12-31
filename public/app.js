const $ = id => document.getElementById(id);
const esc = value => String(value ?? '').replace(/[&<>"']/g, x => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
const money = value => new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(value||0);
const today = () => new Date().toISOString().slice(0,10);
const day = v => v ? v.split('-').reverse().join('/') : 'Sem prazo';
const options = (arr,sel) => arr.map(v=>'<option value="'+esc(v.value??v)+'" '+((v.value??v)===sel?'selected':'')+'>'+esc(v.label??v)+'</option>').join('');
let state={contacts:[],deals:[],tasks:[],interactions:[],stages:[],channels:[],ai_configured:false};
const pages={pipeline:'Funil de vendas',contacts:'Contatos',tasks:'Tarefas',interactions:'Interações',assistant:'Assistente IA'};
let page=Object.hasOwn(pages,location.hash.slice(1))?location.hash.slice(1):'pipeline';
const filters={pipeline:{q:'',stage:''},contacts:{q:''},tasks:{q:'',status:''},interactions:{q:'',channel:''}};
let toastTimer, modalMeta, assistantDeal='', previewVersion=0, previewToken='', assistantBusy=false;
async function api(url,method='GET',body){
  const r=await fetch(url,{method,headers:body===undefined?{}:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
  const reply=await r.json();
  if(!r.ok)throw Error(reply.error??'Não foi possível concluir.');
  return reply;
}
async function reload(){state=await api('/api/snapshot');$('server-status').textContent='Dados salvos localmente';$('task-count').textContent=state.tasks.filter(t=>t.status==='Pendente').length;}
function toast(message,error=false){clearTimeout(toastTimer);$('toast').textContent=message;$('toast').className='show'+(error?' toast-warning':'');toastTimer=setTimeout(()=>$('toast').className='',3200);}
const contact=id=>state.contacts.find(x=>x.id===id);
const deal=id=>state.deals.find(x=>x.id===id);
const byId=(kind,id)=>state[kind].find(x=>x.id===id);
const sum=rows=>rows.reduce((a,x)=>a+Number(x.value),0);
const matches=(q,...vals)=>vals.some(v=>String(v??'').toLocaleLowerCase('pt-BR').includes(q.trim().toLocaleLowerCase('pt-BR')));
const btn=(text,kind,id='',cls='small-button')=>'<button class="'+cls+'" data-action="'+esc(kind)+'" data-id="'+esc(id)+'">'+text+'</button>';
const heading=(eyebrow,title,desc,action='')=>'<div class="page-head"><div><p class="eyebrow">'+eyebrow+'</p><h1>'+title+'</h1><p>'+desc+'</p></div>'+action+'</div>';
const metric=(label,icon,value,foot)=>'<article class="metric"><div class="metric-top"><span>'+label+'</span><span class="metric-icon">'+icon+'</span></div><strong>'+value+'</strong><small>'+foot+'</small></article>';
const filterInput=()=>'<input class="input" id="search-filter" type="search" aria-label="Pesquisar" placeholder="Pesquisar..." value="'+esc(filters[page]?.q??'')+'">';
function changePage(p){if(!Object.hasOwn(pages,p))return;page=p;location.hash=p;render();}
function render(){
  $('breadcrumb').textContent=pages[page];
  document.querySelectorAll('.nav').forEach(b=>b.classList.toggle('active',b.dataset.nav===page));
  if(page==='pipeline')renderPipeline(); else if(page==='contacts')renderContacts(); else if(page==='tasks')renderTasks(); else if(page==='interactions')renderInteractions(); else renderAssistant();
}
function filteredDeals(){
  const {q,stage}=filters.pipeline;
  return state.deals.filter(d=>(!stage||stage===d.stage)&&matches(q,d.title,contact(d.contact_id)?.name,contact(d.contact_id)?.company));
}
function renderPipeline(){
  const open=state.deals.filter(d=>!['Ganho','Perdido'].includes(d.stage));
  const won=state.deals.filter(d=>d.stage==='Ganho');
  const closed=state.deals.filter(d=>['Ganho','Perdido'].includes(d.stage));
  const tasks=state.tasks.filter(t=>t.status==='Pendente');
  $('view').innerHTML=heading('PAINEL COMERCIAL','Funil de vendas','Visão clara das oportunidades, da descoberta ao fechamento.',btn('+ Nova oportunidade','new-deal','','primary'))+
    '<div class="metric-grid">'+metric('Pipeline ativo','◈',money(sum(open)),open.length+' oportunidades abertas')+
    metric('Receita conquistada','↗',money(sum(won)),won.length+' negócios ganhos')+
    metric('Taxa de conversão','◎',closed.length?Math.round(won.length/closed.length*100)+'%':'—',closed.length+' negócios encerrados')+
    metric('Tarefas pendentes','☑',tasks.length,tasks.filter(t=>t.due_date<today()).length+' com atraso')+'</div>'+
    '<section class="panel"><div class="section-header"><div><h2>Pipeline principal</h2><p>Arraste cartões ou altere a etapa utilizando o seletor.</p></div><div class="toolbar">'+filterInput()+'<select id="stage-filter" aria-label="Filtrar etapa"><option value="">Todas as etapas</option>'+options(state.stages,filters.pipeline.stage)+'</select></div></div><div class="kanban" id="kanban"></div></section>'+
    '<section class="panel"><div class="section-header"><div><h2>Próximos passos</h2><p>Prioridades do seu pipeline.</p></div>'+btn('Todas as tarefas →','go-tasks')+'</div><div class="followup-rows">'+
    tasks.sort((a,b)=>a.due_date.localeCompare(b.due_date)).slice(0,4).map(t=>'<div class="followup"><div><b>'+esc(t.title)+'</b><small>'+esc(deal(t.deal_id)?.title??'')+' · '+day(t.due_date)+'</small></div><span class="badge '+(t.due_date<today()?'red':'amber')+'">'+(t.due_date<today()?'Atrasada':'Pendente')+'</span></div>').join('')+
    (!tasks.length?'<p class="empty">Nenhuma tarefa pendente.</p>':'')+'</div></section>';
  renderColumns();
}
function renderColumns(){
  const rows=filteredDeals();
  const visible=filters.pipeline.stage?[filters.pipeline.stage]:state.stages;
  $('kanban').innerHTML=visible.map(stage=>{
    const idx=state.stages.indexOf(stage), list=rows.filter(d=>d.stage===stage);
    return '<section class="column c-'+idx+'" data-stage="'+esc(stage)+'"><div class="col-header"><div class="col-title"><i class="col-dot"></i>'+esc(stage)+'</div><span class="col-count">'+list.length+'</span></div><div class="col-total">'+money(sum(list))+'</div>'+
      (list.length?list.map(d=>'<article class="deal" draggable="true" data-deal="'+esc(d.id)+'"><div class="deal-head"><h3>'+esc(d.title)+'</h3>'+btn('✎','edit-deal',d.id,'icon-button')+'</div><p class="company">'+esc(contact(d.contact_id)?.company||contact(d.contact_id)?.name||'Sem contato')+'</p><strong>'+money(d.value)+'</strong><div class="deal-actions"><small>'+day(d.expected_date)+'</small>'+btn('✦ IA','deal-ai',d.id,'')+'</div><select class="deal-stage" aria-label="Etapa de '+esc(d.title)+'" data-move="'+esc(d.id)+'">'+options(state.stages,d.stage)+'</select></article>').join(''):'<div class="empty-col">Sem oportunidades</div>')+
      '<button class="small-button" data-action="new-deal" data-stage="'+esc(stage)+'">+ Adicionar</button></section>';
  }).join('');
  $('kanban').querySelectorAll('.deal').forEach(el=>el.addEventListener('dragstart',e=>{e.dataTransfer.setData('text/plain',el.dataset.deal);e.dataTransfer.effectAllowed='move';}));
  $('kanban').querySelectorAll('.column').forEach(el=>{
    el.addEventListener('dragover',e=>{e.preventDefault();el.classList.add('drag-over')});
    el.addEventListener('dragleave',()=>el.classList.remove('drag-over'));
    el.addEventListener('drop',e=>{e.preventDefault();el.classList.remove('drag-over');const id=e.dataTransfer.getData('text/plain');if(deal(id))moveDeal(id,el.dataset.stage);});
  });
}
function table(head,body,empty='Nenhum registro encontrado.') {return body?'<div class="table-wrap"><table><thead><tr>'+head.map(h=>'<th>'+h+'</th>').join('')+'</tr></thead><tbody>'+body+'</tbody></table></div>':'<p class="empty">'+empty+'</p>';}
function renderContacts(){
  $('view').innerHTML=heading('RELACIONAMENTOS','Contatos','Gerencie clientes e mantenha uma visão organizada de cada relacionamento.',btn('+ Novo contato','new-contact','','primary'))+
    '<section class="panel"><div class="section-header"><div><h2>Base de contatos</h2><p>'+state.contacts.length+' registros no workspace</p></div><div class="toolbar">'+filterInput()+'</div></div><div id="records"></div></section>';
  renderContactRows();
}
function renderContactRows(){
 const rows=state.contacts.filter(c=>matches(filters.contacts.q,c.name,c.company,c.email,c.phone,c.source));
 $('records').innerHTML=table(['Nome / empresa','E-mail / telefone','Origem','Oportunidades','Ações'],rows.map(c=>'<tr><td><b>'+esc(c.name)+'</b><small>'+esc(c.company||'Sem empresa')+'</small></td><td>'+esc(c.email||'—')+'<small>'+esc(c.phone||'—')+'</small></td><td><span class="badge">'+esc(c.source||'Não informada')+'</span></td><td>'+state.deals.filter(d=>d.contact_id===c.id).length+'</td><td><div class="table-actions">'+btn('Editar','edit-contact',c.id)+btn('Excluir','delete-contact',c.id,'danger')+'</div></td></tr>').join(''));
}
function renderTasks(){
 $('view').innerHTML=heading('PRODUTIVIDADE','Tarefas','Planeje follow-ups e acompanhe os próximos passos de cada oportunidade.',btn('+ Nova tarefa','new-task','','primary'))+
   '<section class="panel"><div class="section-header"><div><h2>Lista de tarefas</h2><p>Prazo e status das atividades comerciais</p></div><div class="toolbar">'+filterInput()+'<select id="task-filter" aria-label="Filtrar status"><option value="">Todos os status</option>'+options(['Pendente','Concluída'],filters.tasks.status)+'</select></div></div><div id="records"></div></section>';
 renderTaskRows();
}
function renderTaskRows(){
 const {q,status}=filters.tasks; const rows=state.tasks.filter(t=>(!status||t.status===status)&&matches(q,t.title,deal(t.deal_id)?.title)).sort((a,b)=>a.due_date.localeCompare(b.due_date));
 $('records').innerHTML=table(['Tarefa','Oportunidade','Prazo','Status','Ações'],rows.map(t=>'<tr><td><b>'+esc(t.title)+'</b></td><td>'+esc(deal(t.deal_id)?.title??'—')+'</td><td>'+day(t.due_date)+'</td><td><span class="badge '+(t.status==='Concluída'?'green':t.due_date<today()?'red':'amber')+'">'+esc(t.status)+'</span></td><td><div class="table-actions">'+btn(t.status==='Pendente'?'Concluir':'Reabrir','toggle-task',t.id)+btn('Editar','edit-task',t.id)+btn('Excluir','delete-task',t.id,'danger')+'</div></td></tr>').join(''));
}
function renderInteractions(){
 $('view').innerHTML=heading('HISTÓRICO','Interações','Registre conversas e preserve o contexto das negociações.',btn('+ Nova interação','new-interaction','','primary'))+
   '<section class="panel"><div class="section-header"><div><h2>Histórico comercial</h2><p>Mensagens e reuniões registradas manualmente; não envia comunicações.</p></div><div class="toolbar">'+filterInput()+'<select id="channel-filter" aria-label="Filtrar canal"><option value="">Todos os canais</option>'+options(state.channels,filters.interactions.channel)+'</select></div></div><div id="records"></div></section>';
 renderInteractionRows();
}
function renderInteractionRows(){
 const {q,channel}=filters.interactions; const rows=state.interactions.filter(i=>(!channel||i.channel===channel)&&matches(q,i.summary,contact(i.contact_id)?.name,contact(i.contact_id)?.company)).sort((a,b)=>b.occurred_date.localeCompare(a.occurred_date));
 $('records').innerHTML=table(['Contato','Canal','Resumo','Data','Ações'],rows.map(i=>'<tr><td><b>'+esc(contact(i.contact_id)?.name??'—')+'</b></td><td><span class="badge">'+esc(i.channel)+'</span></td><td>'+esc(i.summary)+'</td><td>'+day(i.occurred_date)+'</td><td><div class="table-actions">'+btn('Editar','edit-interaction',i.id)+btn('Excluir','delete-interaction',i.id,'danger')+'</div></td></tr>').join(''));
}
function renderAssistant(){
 if(!deal(assistantDeal))assistantDeal=state.deals[0]?.id??'';
 $('view').innerHTML=heading('INTELIGÊNCIA COMERCIAL','Assistente IA','Próximos passos e rascunhos personalizados. Você mantém o controle de cada mensagem.')+
 '<div class="assistant-hero"><h2>✦ Recomendações com contexto</h2><p>Modo local usa regras transparentes — nenhuma informação sai deste workspace. Se configurado, o modo IA gera uma sugestão via provedor externo, apenas com autorização explícita.</p></div>'+
 '<div class="split"><section class="panel"><div class="section-header"><div><h2>1. Escolha a oportunidade</h2><p>Selecione o negócio e o tipo de análise.</p></div></div>'+
 '<label class="label">Oportunidade<select id="assistant-deal" '+(!state.deals.length||assistantBusy?'disabled':'')+'>'+options(state.deals.map(d=>({value:d.id,label:d.title+' · '+d.stage})),assistantDeal)+'</select></label>'+
 '<label class="checkline"><input type="checkbox" id="include-notes" '+(assistantBusy?'disabled':'')+'> Incluir observações e resumo da última interação (podem conter informações pessoais).</label>'+
 '<div class="toolbar"><button class="primary" data-action="local-assistant" '+(!assistantDeal||assistantBusy?'disabled':'')+'>✦ Gerar sugestão local</button></div>'+
 '<div id="ai-result" aria-live="polite"></div></section>'+
 '<section class="panel"><div class="section-header"><div><h2>2. IA externa opcional</h2><p>Pré-visualização dos dados comerciais enviados.</p></div><span class="badge '+(state.ai_configured?'green':'amber')+'">'+(state.ai_configured?'Configurada':'Não configurada')+'</span></div>'+
 '<pre class="preview" id="ai-preview">Nenhuma oportunidade selecionada.</pre>'+
 '<label class="checkline"><input type="checkbox" id="consent" '+(!state.ai_configured||assistantBusy?'disabled':'')+'> Autorizo enviar exatamente este contexto ao provedor de IA para gerar a sugestão.</label>'+
 '<button id="external-ai" class="secondary" data-action="external-assistant" disabled>✦ Analisar com IA externa</button>'+
 '<p class="muted">Nenhum nome ou e-mail é incluído por padrão. Dados com texto livre só entram se você marcar a opção. A chave fica no servidor.</p></section></div>';
 if (assistantDeal)updatePreview();
}
async function updatePreview(){
 const v=++previewVersion;
 $('consent').checked=false;$('consent').disabled=true;$('external-ai').disabled=true;previewToken='';
 try {
  const result=await api('/api/assistant/preview','POST',{deal_id:assistantDeal,include_notes:$('include-notes').checked});
  if(v!==previewVersion||page!=='assistant')return;
  $('ai-preview').textContent=JSON.stringify(result.context,null,2);previewToken=result.token;
  $('consent').disabled=!state.ai_configured||assistantBusy;
 }catch(e){if(page==='assistant'&&v===previewVersion)$('ai-preview').textContent=e.message;}
}
async function askAssistant(external){
 if(assistantBusy||!assistantDeal)return;
 const selected=assistantDeal, include=$('include-notes').checked, consent=$('consent').checked;
 if(external&&(!consent||!previewToken||!state.ai_configured))return;
 assistantBusy=true;
 const resultView=$('ai-result');resultView.innerHTML='<p class="muted">Gerando recomendação…</p>';
 for(const control of [$('assistant-deal'),$('include-notes'),$('consent'),$('external-ai'),resultView.parentElement.querySelector('[data-action="local-assistant"]')])control.disabled=true;
 $('consent').checked=false;
 try {
  const result=await api('/api/assistant','POST',{deal_id:selected,include_notes:include,use_ai:external,consent,preview_token:previewToken});
  if(page!=='assistant'||assistantDeal!==selected||!resultView.isConnected) return;
  resultView.innerHTML='<article class="result"><span class="badge '+(result.mode==='external'?'green':'')+'">'+(result.mode==='external'?'IA externa':result.mode==='fallback'?'Fallback local':'Regras locais')+'</span><h3>'+esc(result.title)+'</h3><p>'+esc(result.advice)+'</p>'+(result.warning?'<p class="muted">'+esc(result.warning)+'</p>':'')+'<p class="eyebrow">RASCUNHO DE FOLLOW-UP</p><blockquote id="draft-text">'+esc(result.message)+'</blockquote>'+btn('Copiar rascunho','copy-draft')+'</article>';
 }catch(e){if(page==='assistant'&&assistantDeal===selected&&resultView.isConnected)resultView.innerHTML='<p class="form-error">'+esc(e.message)+'</p>';}
 finally{
  assistantBusy=false;
  if(page==='assistant'){
   $('assistant-deal').disabled=!state.deals.length;
   $('include-notes').disabled=false;
   $('ai-result').parentElement.querySelector('[data-action="local-assistant"]').disabled=!assistantDeal;
   // New preview and a new explicit consent are needed for another paid call.
   if(assistantDeal)await updatePreview();
  }
 }
}

const field=(label,name,value='',type='text',required=false,cls='')=>'<label class="label '+cls+'">'+label+'<input class="input" name="'+name+'" type="'+type+'" value="'+esc(value??'')+'" '+(required?'required':'')+(type==='number'?' min="0" max="1000000000" step="0.01"':'')+'></label>';
const selectField=(label,name,arr,value,cls='')=>'<label class="label '+cls+'">'+label+'<select name="'+name+'" required>'+options(arr,value)+'</select></label>';
const area=(label,name,value)=>'<label class="label full">'+label+'<textarea name="'+name+'" maxlength="2000">'+esc(value??'')+'</textarea></label>';
function modal(kind,id='',stage='Novo'){
 const item=id?byId(kind,id):{}; if(!item)return;
 if(kind==='deals'&&!state.contacts.length){toast('Cadastre um contato primeiro.',true);modal('contacts');return;}
 if(kind==='tasks'&&!state.deals.length){toast('Cadastre uma oportunidade primeiro.',true);modal('deals');return;}
 if(kind==='interactions'&&!state.contacts.length){toast('Cadastre um contato primeiro.',true);modal('contacts');return;}
 const labels={contacts:'contato',deals:'oportunidade',tasks:'tarefa',interactions:'interação'};
 $('modal-title').textContent=(id?'Editar ':'Criar ')+labels[kind];
 const cOpts=state.contacts.map(c=>({value:c.id,label:c.name+(c.company?' · '+c.company:'')}));
 const dOpts=state.deals.map(d=>({value:d.id,label:d.title}));
 let inner='';
 if(kind==='contacts') inner=field('Nome completo','name',item.name,'text',true,'full')+field('Empresa','company',item.company)+field('Origem','source',item.source)+field('E-mail','email',item.email,'email')+field('Telefone','phone',item.phone,'tel');
 if(kind==='deals') inner=selectField('Contato','contact_id',cOpts,item.contact_id,'full')+field('Título','title',item.title,'text',true,'full')+selectField('Etapa','stage',state.stages,item.stage??stage)+field('Valor (R$)','value',item.value??0,'number',true)+field('Previsão de fechamento','expected_date',item.expected_date,'date',false,'full')+area('Observações','notes',item.notes);
 if(kind==='tasks') inner=selectField('Oportunidade','deal_id',dOpts,item.deal_id,'full')+field('Tarefa','title',item.title,'text',true,'full')+field('Prazo','due_date',item.due_date??today(),'date',true)+selectField('Status','status',['Pendente','Concluída'],item.status??'Pendente');
 if(kind==='interactions') inner=selectField('Contato','contact_id',cOpts,item.contact_id,'full')+selectField('Canal','channel',state.channels,item.channel??'E-mail')+field('Data','occurred_date',item.occurred_date??today(),'date',true)+area('Resumo','summary',item.summary);
 $('modal-body').innerHTML='<div class="form-grid">'+inner+'</div>'+(id&&kind==='deals'?btn('Excluir oportunidade','delete-deal',id,'danger'):'');
 $('form-error').textContent='';modalMeta={kind,id};
 if(!$('modal').open)$('modal').showModal();
}
const closeModal=()=>$('modal').close();
$('modal-close').addEventListener('click',closeModal);$('cancel-modal').addEventListener('click',closeModal);
$('record-form').addEventListener('submit',async e=>{
 e.preventDefault();const {kind,id}=modalMeta;const data=Object.fromEntries(new FormData(e.currentTarget));
 const submit=e.currentTarget.querySelector('[type=submit]');submit.disabled=true;
 try{await api('/api/'+kind+(id?'/'+id:''),id?'PATCH':'POST',data);closeModal();await reload();render();toast('Registro salvo com sucesso.')}
 catch(err){$('form-error').textContent=err.message;}finally{submit.disabled=false;}
});
async function deleteRecord(kind,id){
 const msg=kind==='contacts'?'Excluir este contato e suas oportunidades, tarefas e interações?':kind==='deals'?'Excluir esta oportunidade e suas tarefas?':'Excluir este registro?';
 if(!confirm(msg))return;
 await api('/api/'+kind+'/'+id,'DELETE');if($('modal').open)closeModal();await reload();render();toast('Registro excluído.');
}
async function moveDeal(id,stage){try{await api('/api/deals/'+id,'PATCH',{stage});await reload();render();toast('Etapa atualizada.');}catch(e){toast(e.message,true);render();}}
document.addEventListener('click',async e=>{
 const nav=e.target.closest('[data-nav]');if(nav){e.preventDefault();changePage(nav.dataset.nav);return;}
 const el=e.target.closest('[data-action]');if(!el)return;e.preventDefault();
 const {action,id,stage}=el.dataset;
 try {
  if(action==='go-tasks')changePage('tasks');
  else if(action==='deal-ai'){assistantDeal=id;changePage('assistant')}
  else if(action==='local-assistant'||action==='external-assistant')await askAssistant(action==='external-assistant');
  else if(action==='copy-draft'){ await navigator.clipboard.writeText($('draft-text').textContent);toast('Rascunho copiado.');}
  else if(action==='toggle-task'){const t=byId('tasks',id);await api('/api/tasks/'+id,'PATCH',{status:t.status==='Pendente'?'Concluída':'Pendente'});await reload();render();toast('Tarefa atualizada.')}
  else {const [verb,singular]=action.split('-');const kind={contact:'contacts',deal:'deals',task:'tasks',interaction:'interactions'}[singular];if(kind&&verb==='delete')await deleteRecord(kind,id);else if(kind)modal(kind,id,stage);}
 }catch(err){toast(err.message,true);}
});
document.addEventListener('input',e=>{
 if(e.target.id==='search-filter'&&filters[page]){filters[page].q=e.target.value;if(page==='pipeline')renderColumns();if(page==='contacts')renderContactRows();if(page==='tasks')renderTaskRows();if(page==='interactions')renderInteractionRows();}
});
document.addEventListener('change',e=>{
 const el=e.target;
 if(el.id==='stage-filter'){filters.pipeline.stage=el.value;renderColumns();}
 else if(el.id==='task-filter'){filters.tasks.status=el.value;renderTaskRows();}
 else if(el.id==='channel-filter'){filters.interactions.channel=el.value;renderInteractionRows();}
 else if(el.dataset.move)moveDeal(el.dataset.move,el.value);
 else if(el.id==='assistant-deal'){assistantDeal=el.value;$('ai-result').innerHTML='';updatePreview();}
 else if(el.id==='include-notes')updatePreview();
 else if(el.id==='consent')$('external-ai').disabled=!el.checked||!state.ai_configured||assistantBusy||!previewToken;
});
window.addEventListener('hashchange',()=>{const p=location.hash.slice(1);if(p!==page&&Object.hasOwn(pages,p)){page=p;render();}});
reload().then(render).catch(err=>{$('server-status').textContent='Offline';$('view').innerHTML='<section class="panel"><p class="form-error">'+esc(err.message)+'</p><p>Confira se o servidor local está em execução e recarregue a página.</p></section>';});
