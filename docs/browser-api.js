// Browser-only demo adapter. No network requests, secrets or server-side state.
// Validation and local assistant rules match the self-hosted server.
export const STAGES = ['Novo', 'Qualificação', 'Proposta', 'Negociação', 'Ganho', 'Perdido'];
export const TASK_STATUSES = ['Pendente','Concluída'];
export const CHANNELS = ['E-mail','Ligação','Reunião','WhatsApp','Outro'];
export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const assert = (condition, message) => { if (!condition) throw new HttpError(400, message); };
const text = (value, label, max = 120, required = true) => {
  assert(typeof value === 'string' || (!required && value == null), label + ' inválido.');
  const v = (value ?? '').trim();
  assert(!required || v.length > 0, label + ' é obrigatório.');
  assert(v.length <= max, label + ' excede ' + max + ' caracteres.');
  return v;
};
const date = (value, label, required = false) => {
  const v = text(value, label, 10, required);
  if (v) assert(/^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0,10) === v, label + ' inválida.');
  return v || null;
};
const member = (value, options, label) => {
  assert(options.includes(value), label + ' inválido.'); return value;
};
const amount = value => {
  assert((typeof value === 'number' || (typeof value === 'string' && value.trim() !== '')), 'Valor inválido.');
  const n = Number(value);
  assert(Number.isFinite(n) && n >= 0 && n <= 1e9, 'Valor deve estar entre 0 e 1 bilhão.');
  return Math.round(n * 100) / 100;
};

const KEY = 'ricfilipi.smart-crm.demo.v1';
const today = () => new Date().toISOString().slice(0,10);
const shiftDay = days => { const d = new Date(); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0,10); };
const kinds = ['contacts','deals','tasks','interactions'];

export function dealContext(crm, dealId, includeNotes = false) {
  const d = crm.get('deals', dealId);
  const tasks = crm.list('tasks').filter(t => t.deal_id === d.id && t.status === 'Pendente');
  const contacts = crm.list('interactions').filter(i => i.contact_id === d.contact_id);
  const last = contacts.sort((a,b) => b.occurred_date.localeCompare(a.occurred_date))[0];
  // Default context is non-identifying sales metadata, not a full record.
  const context = { stage: d.stage, value_brl: d.value, expected_date: d.expected_date,
    pending_tasks: tasks.length, next_due_date: tasks.map(t=>t.due_date).sort()[0] ?? null,
    last_contact_date: last?.occurred_date ?? null, last_channel: last?.channel ?? null };
  // User must deliberately opt in to free-form notes and interaction summaries.
  if (includeNotes) {
    context.deal_notes = d.notes;
    context.last_interaction = last?.summary ?? '';
  }
  return context;
}
export function localSuggestion(context) {
  const actions = {
    'Novo':['Qualifique o lead','Envie uma mensagem breve para confirmar objetivo, prazo e orçamento.'],
    'Qualificação':['Agende uma conversa','Valide os requisitos prioritários, os decisores e as restrições do projeto.'],
    'Proposta':['Faça um follow-up','Pergunte se a proposta foi revisada e ofereça uma conversa sobre dúvidas.'],
    'Negociação':['Defina o próximo passo','Confirme critérios de aceite, termos e data de decisão sem comprometer condições ainda não aprovadas.'],
    'Ganho':['Prepare a entrega','Alinhe cronograma, critérios de sucesso e documentação de início.'],
    'Perdido':['Registre o aprendizado','Documente o motivo da perda e se faz sentido retomar futuramente.']
  };
  const [action,reason] = actions[context.stage];
  const overdue = context.next_due_date && context.next_due_date < new Date().toISOString().slice(0,10);
  return {mode:'local',title:action, advice: (overdue ? 'Há uma tarefa pendente com prazo vencido. Priorize essa pendência. ' : '') + reason,
    message: context.stage==='Perdido' ? 'Olá! Obrigado pela oportunidade. Fico à disposição para uma nova conversa no futuro.' :
      'Olá! Tudo bem? Gostaria de alinhar o próximo passo da nossa conversa. Você tem alguma dúvida ou preferência sobre o andamento? Estou à disposição.'};
}


function workspace(state,makeId) {
  const one = (table,key) => {
    const row = state[table].find(r=>r.id===key);
    if(!row) throw new HttpError(404,'Registro não encontrado.');
    return row;
  };
  function cleanContact(data) {
    const email = text(data.email, 'E-mail', 160, false);
    if (email) assert(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), 'E-mail inválido.');
    return { name: text(data.name,'Nome'), company:text(data.company,'Empresa',120,false), email,
      phone:text(data.phone,'Telefone',40,false), source:text(data.source,'Origem',80,false) };
  }
  function cleanDeal(data) {
    const contact_id = text(data.contact_id,'Contato',80); one('contacts',contact_id);
    return { contact_id,title:text(data.title,'Título'),stage:member(data.stage,STAGES,'Etapa'),value:amount(data.value),
      expected_date:date(data.expected_date,'Previsão'),notes:text(data.notes,'Observações',2000,false) };
  }
  function cleanTask(data) {
    const deal_id = text(data.deal_id,'Oportunidade',80); one('deals',deal_id);
    return {deal_id,title:text(data.title,'Tarefa',160),due_date:date(data.due_date,'Prazo',true),status:member(data.status,TASK_STATUSES,'Status')};
  }
  function cleanInteraction(data) {
    const contact_id = text(data.contact_id,'Contato',80); one('contacts',contact_id);
    return {contact_id,channel:member(data.channel,CHANNELS,'Canal'),summary:text(data.summary,'Resumo',2000),occurred_date:date(data.occurred_date,'Data',true)};
  }
  const validators = { contacts:cleanContact, deals:cleanDeal, tasks:cleanTask, interactions:cleanInteraction };

  function list(name) { return state[name]; }
  function create(name,data) {
    const clean = validators[name](data);
    const now = new Date().toISOString();
    const row = {id:makeId(), ...clean, ...(name==='deals'?{updated_at:now}:{created_at:now})};
    state[name].unshift(row);
    return row;
  }
  function update(name,key,data) {
    const old=one(name,key);
    const clean=validators[name]({...old,...data});
    Object.assign(old,clean);
    if(name==='deals')old.updated_at=new Date().toISOString();
    return old;
  }
  function remove(name,key) {
    one(name,key);
    if(name==='contacts') {
      for(const d of [...state.deals])if(d.contact_id===key)remove('deals',d.id);
      state.interactions=state.interactions.filter(i=>i.contact_id!==key);
    } else if(name==='deals')state.tasks=state.tasks.filter(t=>t.deal_id!==key);
    state[name]=state[name].filter(r=>r.id!==key);
  }
  return {create,update,remove,list,get:one};
}
function seedState(makeId) {
  const state={contacts:[],deals:[],tasks:[],interactions:[]};
  const {create}=workspace(state,makeId);
      const examples = [
        ['Lívia Costa','Studio Aurora','livia@aurora.example','Inbound','Redesign de site','Novo',3400,8],
        ['Rafael Dias','Nexo Digital','rafael@nexo.example','Indicação','Implantação CRM','Qualificação',5600,9],
        ['Ana Freitas','Verde Lab','ana@verde.example','Evento','Dashboard comercial','Proposta',2800,4],
        ['Mateus Lima','Atlas Foods','mateus@atlas.example','Inbound','Automação de pedidos','Negociação',8900,5],
        ['Clara Gomes','Pixel & Co','clara@pixel.example','Indicação','Portal do cliente','Ganho',6200,-3],
        ['Daniel Reis','Nova Forma','daniel@novaforma.example','Outbound','Consultoria de dados','Novo',1900,14],
        ['Marina Melo','Brisa Studio','marina@brisa.example','Inbound','Integração de leads','Proposta',4200,7],
        ['Igor Prado','Orbit Tech','igor@orbit.example','Outbound','Relatórios operacionais','Perdido',1600,-6],
      ];
      for (const [name,company,email,source,title,stage,value,offset] of examples) {
        const c = create('contacts',{name,company,email,source,phone:''});
        const d = create('deals',{contact_id:c.id,title,stage,value,expected_date:shiftDay(offset),notes:'Dados fictícios para demonstração.'});
        if (!['Ganho','Perdido','Novo'].includes(stage)) {
          create('tasks',{deal_id:d.id,title:stage==='Proposta'?'Acompanhar proposta enviada':stage==='Negociação'?'Confirmar dúvidas pendentes':'Agendar descoberta',due_date:shiftDay(stage==='Negociação'?-1:2),status:'Pendente'});
          create('interactions',{contact_id:c.id,channel:'E-mail',summary: 'Reunião inicial registrada. Cliente pediu detalhes sobre as próximas etapas.',occurred_date:shiftDay(-2)});
        }
      }

  return state;
}
export function createDemoAPI(storage,{makeId=()=>globalThis.crypto.randomUUID()}={}) {
  function load(){
    const saved=storage.getItem(KEY);
    if(saved!==null) {
      let parsed;
      try{parsed=JSON.parse(saved)}catch{throw new Error('Armazenamento da demo inválido. Limpe os dados deste site para reiniciar.');}
      if(!parsed||!kinds.every(name=>Array.isArray(parsed[name])))throw new Error('Armazenamento da demo inválido. Limpe os dados deste site para reiniciar.');
      return parsed;
    }
    const initial=seedState(makeId);
    save(initial);return initial;
  }
  function save(state){storage.setItem(KEY,JSON.stringify(state));}
  return async function api(url,method='GET',body){
    const state=load(); const crm=workspace(state,makeId);
    if(method==='GET'&&url==='/api/snapshot')return {...state,stages:[...STAGES],channels:[...CHANNELS],ai_configured:false};
    if(method==='POST'&&url==='/api/assistant/preview')return {context:dealContext(crm,body.deal_id,body.include_notes===true),token:'local-only',ai_configured:false};
    if(method==='POST'&&url==='/api/assistant'){
      if(body.use_ai)throw new HttpError(503,'IA externa indisponível na demo publicada. Use as regras locais; para IA externa, execute o servidor.');
      return localSuggestion(dealContext(crm,body.deal_id,body.include_notes===true));
    }
    const match=url.match(/^\/api\/(contacts|deals|tasks|interactions)(?:\/([^/]+))?$/);
    if(!match)throw new HttpError(404,'Recurso não encontrado.');
    const [,kind,key]=match;
    if(method==='GET')return key?crm.get(kind,key):crm.list(kind);
    let result;
    if(method==='POST'&&!key)result=crm.create(kind,body);
    else if((method==='PATCH'||method==='PUT')&&key)result=crm.update(kind,key,body);
    else if(method==='DELETE'&&key){crm.remove(kind,key);result={deleted:true};}
    else throw new HttpError(405,'Método não permitido.');
    save(state);return result;
  };
}
let browserAPI;
export async function api(...args) {
  if(!browserAPI)browserAPI=createDemoAPI(window.localStorage);
  return browserAPI(...args);
}
