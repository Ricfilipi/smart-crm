import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';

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
const id = () => randomUUID();
const today = () => new Date().toISOString().slice(0,10);
const shiftDay = days => { const d = new Date(); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0,10); };

export function createCRM(path = ':memory:', { seed = true } = {}) {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL;');
  db.exec(`
    CREATE TABLE IF NOT EXISTS contacts (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, company TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', source TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS deals (
      id TEXT PRIMARY KEY, contact_id TEXT NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
      title TEXT NOT NULL, stage TEXT NOT NULL CHECK(stage IN ('Novo','Qualificação','Proposta','Negociação','Ganho','Perdido')),
      value REAL NOT NULL CHECK(value >= 0), expected_date TEXT, notes TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY, deal_id TEXT NOT NULL REFERENCES deals(id) ON DELETE CASCADE,
      title TEXT NOT NULL, due_date TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('Pendente','Concluída')),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS interactions (
      id TEXT PRIMARY KEY, contact_id TEXT NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
      channel TEXT NOT NULL CHECK(channel IN ('E-mail','Ligação','Reunião','WhatsApp','Outro')), summary TEXT NOT NULL,
      occurred_date TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS idx_deals_contact ON deals(contact_id);
    CREATE INDEX IF NOT EXISTS idx_tasks_deal ON tasks(deal_id);
    CREATE INDEX IF NOT EXISTS idx_interactions_contact ON interactions(contact_id);
  `);
  const one = (table, key) => {
    const row = db.prepare('SELECT * FROM ' + table + ' WHERE id=?').get(key);
    if (!row) throw new HttpError(404, 'Registro não encontrado.');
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
  function table(name) { if (!Object.hasOwn(validators,name)) throw new HttpError(404,'Recurso não encontrado.'); return name; }
  const list = name => db.prepare('SELECT * FROM ' + table(name) + ' ORDER BY rowid DESC').all();
  function create(name, data) {
    table(name);
    assert(data && typeof data === 'object' && !Array.isArray(data),'Dados inválidos.');
    const clean = validators[name](data); const key = id();
    const cols = ['id',...Object.keys(clean)];
    db.prepare('INSERT INTO ' + name + ' (' + cols.join(',') + ') VALUES (' + cols.map(()=>'?').join(',') + ')').run(key,...Object.values(clean));
    return one(name,key);
  }
  function update(name, key, data) {
    table(name); const old = one(name,key);
    assert(data && typeof data === 'object' && !Array.isArray(data),'Dados inválidos.');
    const clean = validators[name]({...old,...data});
    const sets = Object.keys(clean).map(k=>k+'=?');
    if (name === 'deals') sets.push('updated_at=CURRENT_TIMESTAMP');
    db.prepare('UPDATE '+name+' SET '+sets.join(',')+' WHERE id=?').run(...Object.values(clean),key);
    return one(name,key);
  }
  function remove(name,key) { table(name); one(name,key); db.prepare('DELETE FROM '+name+' WHERE id=?').run(key); }
  function snapshot() { return { contacts:list('contacts'),deals:list('deals'),tasks:list('tasks'),interactions:list('interactions'),stages:STAGES,channels:CHANNELS }; }

  // Seed only once per DB; deleting all rows does not recreate demo records.
  if (seed && !db.prepare("SELECT 1 FROM meta WHERE key='seeded'").get()) {
    db.exec('BEGIN');
    try {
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
      db.prepare("INSERT INTO meta VALUES ('seeded',?)").run(today());
      db.exec('COMMIT');
    } catch (err) { db.exec('ROLLBACK'); throw err; }
  }
  return { create,update,remove,list,get:(name,key)=>one(table(name),key),snapshot,close:()=>db.close() };
}
