import { createServer } from 'node:http';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCRM, HttpError } from './src/crm.js';
import { aiAvailability, dealContext, generateSuggestion } from './src/assistant.js';

const root = dirname(fileURLToPath(import.meta.url));
const assets = new Map([['/','index.html'],['/index.html','index.html'],['/styles.css','styles.css'],['/app.js','app.js'],['/favicon.svg','favicon.svg']]);
const mime = {'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.svg':'image/svg+xml'};
async function jsonBody(req) {
  if (!String(req.headers['content-type'] || '').startsWith('application/json')) throw new HttpError(415,'Use application/json.');
  let size=0; const chunks=[];
  for await (const c of req) {
    size += c.length; if (size > 100_000) throw new HttpError(413,'Requisição muito grande.'); chunks.push(c);
  }
  try { const data=JSON.parse(Buffer.concat(chunks).toString()); if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error('invalid body'); return data; } catch { throw new HttpError(400,'JSON inválido.'); }
}
const contextDigest = (dealId,context) => createHash('sha256').update(JSON.stringify([dealId,context])).digest('hex');
function json(res,status,value) {res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(value));}
export function app({ crm = createCRM(), env=process.env, fetcher=fetch } = {}) {
  // An authorization preview is a short-lived, one-use token, not a reusable hash.
  const previews=new Map();
  function issuePreview(dealId,context) {
    const now=Date.now();
    for(const [key,record] of previews)if(record.expires<=now)previews.delete(key);
    while(previews.size>=1000)previews.delete(previews.keys().next().value);
    const token=randomUUID();
    previews.set(token,{digest:contextDigest(dealId,context),expires:now+10*60*1000});
    return token;
  }
  return createServer(async (req,res)=>{
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('X-Frame-Options','DENY');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self'; script-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    try {
      // Local-only demo: reject arbitrary Host values to stop DNS rebinding.
      const host=(req.headers.host||'').toLowerCase();
      if(!/^(?:localhost|127\.0\.0\.1|\[::1\])(?::[0-9]{1,5})?$/.test(host))throw new HttpError(403,'Host não autorizado.');
      const url=new URL(req.url,'http://localhost');
      const method=req.method;
      if(!['GET','HEAD'].includes(method)&&req.headers.origin) {
        let origin;try{origin=new URL(req.headers.origin)}catch{throw new HttpError(403,'Origem não autorizada.');}
        if(origin.protocol!=='http:'||origin.host.toLowerCase()!==host)throw new HttpError(403,'Origem não autorizada.');
      }
      if (method==='GET' && url.pathname==='/api/snapshot') return json(res,200,{...crm.snapshot(),ai_configured:aiAvailability(env)});
      if (method==='POST' && url.pathname==='/api/assistant/preview') {
        const body=await jsonBody(req);
        const context=dealContext(crm,body.deal_id,body.include_notes===true);
        return json(res,200,{context,token:issuePreview(body.deal_id,context),ai_configured:aiAvailability(env)});
      }
      if (method==='POST' && url.pathname==='/api/assistant') {
        const body=await jsonBody(req);
        const context=dealContext(crm,body.deal_id,body.include_notes===true);
        if(body.use_ai===true) {
          if(body.consent!==true)throw new HttpError(400,'Confirme a autorização de envio dos dados selecionados.');
          const preview=previews.get(body.preview_token);
          if(!preview||preview.expires<=Date.now()||preview.digest!==contextDigest(body.deal_id,context)) {
            previews.delete(body.preview_token);
            throw new HttpError(409,'A prévia é inválida, expirou ou já foi usada. Atualize-a antes de autorizar.');
          }
          if(!aiAvailability(env))throw new HttpError(503,'IA externa não configurada. Use a sugestão local.');
          // Consume before the asynchronous provider call: simultaneous requests cannot reuse consent.
          previews.delete(body.preview_token);
        }
        return json(res,200,await generateSuggestion(context,{useAI:body.use_ai===true,consent:body.consent===true,env,fetcher}));
      }
      const match=url.pathname.match(/^\/api\/(contacts|deals|tasks|interactions)(?:\/([^/]+))?$/);
      if (match) {
        const [,name,key]=match;
        if (method==='GET') return json(res,200,key?crm.get(name,key):crm.list(name));
        if (method==='POST'&&!key) return json(res,201,crm.create(name,await jsonBody(req)));
        if ((method==='PATCH'||method==='PUT')&&key) return json(res,200,crm.update(name,key,await jsonBody(req)));
        if (method==='DELETE'&&key) {crm.remove(name,key); return json(res,200,{deleted:true});}
        throw new HttpError(405,'Método não permitido.');
      }
      if (method==='GET'&&assets.has(url.pathname)) {
        const file=assets.get(url.pathname);
        const data=await readFile(resolve(root,'public',file));
        res.writeHead(200,{'Content-Type':mime[file.slice(file.lastIndexOf('.'))],'Cache-Control':'no-cache'}); return res.end(data);
      }
      throw new HttpError(404,'Recurso não encontrado.');
    } catch(err) {
      if (!res.headersSent) json(res,err.status??500,{error:err.status?err.message:'Erro interno. Tente novamente.'});
      else res.end();
      if (!err.status) console.error('Request error:',err.message);
    }
  });
}
if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const path=process.env.CRM_DB_PATH ?? resolve(root,'data/crm.sqlite');
  if (path!==':memory:') await mkdir(dirname(resolve(path)),{recursive:true});
  const crm=createCRM(path);
  const server=app({crm});
  const port=Number(process.env.PORT ?? 3002), host=process.env.HOST ?? '127.0.0.1';
  server.listen(port,host,()=>console.log('Smart CRM Studio: http://'+host+':'+server.address().port));
  const stop=()=>server.close(()=>{crm.close();process.exit(0);});
  process.on('SIGINT',stop); process.on('SIGTERM',stop);
}
