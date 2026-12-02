import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
function wait(ms){return new Promise(resolve=>setTimeout(resolve,ms));}
async function startServer(){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'repoarte-test-'));
  fs.mkdirSync(path.join(dir,'backend','src'),{recursive:true});
  fs.mkdirSync(path.join(dir,'frontend'),{recursive:true});
  fs.copyFileSync(path.join(root,'backend','src','server.js'),path.join(dir,'backend','src','server.js'));
  fs.copyFileSync(path.join(root,'package.json'),path.join(dir,'package.json'));
  for(const name of ['index.html','styles.css','app.js','favicon.svg'])fs.copyFileSync(path.join(root,'frontend',name),path.join(dir,'frontend',name));
  const port=38000+Math.floor(Math.random()*2000);
  const child=spawn(process.execPath,[path.join(dir,'backend','src','server.js')],{env:{...process.env,PORT:String(port)},stdio:'pipe'});
  let started=false;
  for(let i=0;i<80;i++){
    if(child.exitCode!==null)break;
    try{const r=await fetch(`http://127.0.0.1:${port}/api/health`);if(r.ok){started=true;break;}}catch{}
    await wait(50);
  }
  if(!started){child.kill();throw Error('No se pudo iniciar el servidor de pruebas.');}
  return {dir,child,base:`http://127.0.0.1:${port}`};
}
async function req(base,method,url,body,token){
  const r=await fetch(`${base}${url}`,{method,headers:{...(body?{'Content-Type':'application/json'}:{}),...(token?{Authorization:`Bearer ${token}`}:{})},body:body?JSON.stringify(body):undefined});
  return {status:r.status,data:await r.json()};
}
const PNG='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
test('Obras por categoría: publicación, filtro, búsqueda y conteo',async()=>{
  const {dir,child,base}=await startServer();
  try{
    const at=(await req(base,'POST','/api/auth/login',{username:'admin',password:'admin123'})).data.token;
    const cats=(await req(base,'GET','/api/categories')).data;
    const subs=(await req(base,'GET','/api/subcategories')).data;
    const pintura=cats.find(c=>c.name==='Pintura'), foto=cats.find(c=>c.name==='Fotografía');
    const subOf=c=>subs.find(s=>s.category_id===c.id);
    assert.equal(pintura.published_works,0);
    const artist=(await req(base,'POST','/api/artists',{name:'Ana Pérez',academic_status:'student'},at)).data;
    const mk=(title,cat,extra={})=>req(base,'POST','/api/works',{title,artist_id:artist.id,category_id:cat.id,subcategory_id:subOf(cat).id,status:'published',image_data:PNG,...extra},at);
    assert.equal((await mk('Atardecer',pintura)).status,201);
    assert.equal((await mk('Marea',pintura)).status,201);
    assert.equal((await mk('Retrato urbano',foto)).status,201);

    // Sin categoría no se puede publicar
    const sinCat=await req(base,'POST','/api/works',{title:'Sin clasificar',artist_id:artist.id,status:'published'},at);
    assert.equal(sinCat.status,400);assert.match(sinCat.data.error,/categoría/);

    // Filtro por categoría
    const soloPintura=(await req(base,'GET',`/api/works?category_id=${pintura.id}`)).data;
    assert.deepEqual(soloPintura.map(w=>w.title).sort(),['Atardecer','Marea']);
    assert.ok(soloPintura.every(w=>w.category_name==='Pintura'));
    const porSub=(await req(base,'GET',`/api/works?subcategory_id=${subOf(foto).id}`)).data;
    assert.deepEqual(porSub.map(w=>w.title),['Retrato urbano']);

    // Búsqueda por nombre de categoría y de subcategoría
    assert.equal((await req(base,'GET','/api/works?search=fotograf')).data.length,1);
    assert.equal((await req(base,'GET',`/api/works?search=${encodeURIComponent(subOf(pintura).name)}`)).data.length,2);

    // Conteo de obras publicadas por categoría
    const counts=Object.fromEntries((await req(base,'GET','/api/categories')).data.map(c=>[c.name,c.published_works]));
    assert.equal(counts.Pintura,2);assert.equal(counts['Fotografía'],1);assert.equal(counts.Escultura,0);

    // Los borradores no cuentan ni aparecen en el catálogo público
    assert.equal((await mk('Boceto',pintura,{status:'draft'})).status,201);
    assert.equal((await req(base,'GET',`/api/works?category_id=${pintura.id}`)).data.length,2);
    assert.equal((await req(base,'GET','/api/categories')).data.find(c=>c.id===pintura.id).published_works,2);

    // Un usuario no puede publicar en una categoría desactivada; el catálogo la oculta
    const ut=(await (async()=>{await req(base,'POST','/api/auth/register',{username:'artista02',full_name:'Luis Mora',email:'luis@ejemplo.com',password:'claveSegura123'});return req(base,'POST','/api/auth/login',{username:'artista02',password:'claveSegura123'});})()).data.token;
    assert.equal((await req(base,'PATCH',`/api/categories/${foto.id}`,{is_active:false},at)).status,200);
    const enInactiva=await req(base,'POST','/api/works',{title:'Prohibida',category_id:foto.id,subcategory_id:subOf(foto).id,image_data:PNG},ut);
    assert.equal(enInactiva.status,400);assert.match(enInactiva.data.error,/no está disponible/);
    assert.equal((await req(base,'GET',`/api/works?category_id=${foto.id}`)).data.length,0);
    assert.equal((await req(base,'POST','/api/works',{title:'Permitida',category_id:pintura.id,subcategory_id:subOf(pintura).id,image_data:PNG},ut)).status,201);
  }finally{child.kill();fs.rmSync(dir,{recursive:true,force:true});}
});
