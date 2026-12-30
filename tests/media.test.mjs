import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { handleMedia } from '../worker/media.ts';
import { MEDIA_CHUNK, MAX_VIDEO_BYTES } from '../src/media.ts';
function database(){
 const db=new DatabaseSync(':memory:');
 db.exec('PRAGMA foreign_keys=ON;');
 db.exec(readFileSync(new URL('../migrations/0002_media.sql',import.meta.url),'utf8'));
 return {prepare(sql){const stmt=db.prepare(sql);return {bind(...args){const params=args.map(a=>a instanceof ArrayBuffer?new Uint8Array(a):a);return {async first(){return stmt.get(...params)||null},async run(){return {meta:{changes:stmt.run(...params).changes}}}}}}}};
}
function client(){
 const db=database();
 return (path='/api/media',method='GET',body,headers={})=>handleMedia(new Request('https://test'+path,{method,body,headers}),db);
}
test('chunk upload, authorization, completion, full and ranged video reads',async()=>{
 const req=client(), payload=new Uint8Array(MEDIA_CHUNK+387);
 payload.set([0,0,0,24,102,116,121,112,109,112,52,50]); // MP4 header for transport validation
 for(let i=12;i<payload.length;i++)payload[i]=i%251;
 const start=await req('/api/media','POST',JSON.stringify({mime:'video/mp4',size:payload.length}));
 assert.equal(start.status,200);const {url,token}=await start.json(),headers={'x-upload-token':token};
 assert.equal((await req(url)).status,404);
 assert.equal((await req(url+'/0','PUT',payload.slice(0,MEDIA_CHUNK))).status,403);
 assert.equal((await req(url+'/finish','POST',null,headers)).status,409);
 assert.equal((await req(url+'/0','PUT',payload.slice(0,MEDIA_CHUNK),headers)).status,200);
 assert.equal((await req(url+'/1','PUT',payload.slice(MEDIA_CHUNK),headers)).status,200);
 assert.equal((await req(url+'/finish','POST',null,headers)).status,200);
 assert.equal((await req(url+'/finish','POST',null,headers)).status,200);
 const all=await req(url);assert.equal(all.status,200);assert.equal(all.headers.get('content-type'),'video/mp4');assert.deepEqual(new Uint8Array(await all.arrayBuffer()),payload);
 const r=await req(url,'GET',null,{range:'bytes='+(MEDIA_CHUNK-13)+'-'+(MEDIA_CHUNK+20)});
 assert.equal(r.status,206);assert.equal(r.headers.get('content-range'),`bytes ${MEDIA_CHUNK-13}-${MEDIA_CHUNK+20}/${payload.length}`);
 assert.deepEqual(new Uint8Array(await r.arrayBuffer()),payload.slice(MEDIA_CHUNK-13,MEDIA_CHUNK+21));
 const suffix=await req(url,'GET',null,{range:'bytes=-18'});assert.deepEqual(new Uint8Array(await suffix.arrayBuffer()),payload.slice(-18));
 const head=await req(url,'HEAD');assert.equal(head.headers.get('content-length'),String(payload.length));assert.equal(await head.text(),'');
 assert.equal((await req(url,'GET',null,{range:'bytes=999999999-'})).status,416);
 assert.equal((await req(url+'/0','PUT',payload.slice(0,MEDIA_CHUNK),headers)).status,409);
 assert.equal((await req(url,'DELETE',null,headers)).status,409);
});
test('rejects forbidden formats, oversized files, invalid signatures, and allows cancelling incomplete uploads',async()=>{
 const req=client(), start=(mime,size)=>req('/api/media','POST',JSON.stringify({mime,size}));
 assert.equal((await start('text/html',100)).status,413);
 assert.equal((await start('video/mp4',MAX_VIDEO_BYTES+1)).status,413);
 const {url,token}=await (await start('image/jpeg',6)).json(),headers={'x-upload-token':token};
 assert.equal((await req(url+'/0','PUT',new Uint8Array(6),headers)).status,400);
 assert.equal((await req(url,'DELETE',null,headers)).status,200);assert.equal((await req(url)).status,404);
 const jpg=new Uint8Array([255,216,255,3,4,5]), image=await (await start('image/jpeg',jpg.length)).json();
 assert.equal((await req(image.url+'/0','PUT',jpg,{'x-upload-token':image.token})).status,200);
 assert.equal((await req(image.url+'/finish','POST',null,{'x-upload-token':image.token})).status,200);
 assert.deepEqual(new Uint8Array(await (await req(image.url)).arrayBuffer()),jpg);
});

test('400 MiB media budget applies across uploads and cancellation releases reservations',async()=>{
 const req=client(), start=()=>req('/api/media','POST',JSON.stringify({mime:'video/mp4',size:MAX_VIDEO_BYTES}));
 const reservations=[];
 for(let i=0;i<20;i++){const res=await start();assert.equal(res.status,200);reservations.push(await res.json())}
 assert.equal((await start()).status,507);
 const first=reservations[0];assert.equal((await req(first.url,'DELETE',null,{'x-upload-token':first.token})).status,200);
 assert.equal((await start()).status,200);
});


test('large video: bounded browser ranges retain exact bytes and support seeking',async()=>{
 const req=client(),payload=new Uint8Array(3*MEDIA_CHUNK+91);
 payload.set([0,0,0,24,102,116,121,112,109,112,52,50]);
 for(let i=12;i<payload.length;i++)payload[i]=i%251;
 const {url,token}=await (await req('/api/media','POST',JSON.stringify({mime:'video/mp4',size:payload.length}))).json();
 for(let i=0;i<Math.ceil(payload.length/MEDIA_CHUNK);i++)assert.equal((await req(url+'/'+i,'PUT',payload.slice(i*MEDIA_CHUNK,(i+1)*MEDIA_CHUNK),{'x-upload-token':token})).status,200);
 assert.equal((await req(url+'/finish','POST',null,{'x-upload-token':token})).status,200);
 let offset=0;while(offset<payload.length){
   const response=await req(url,'GET',null,{range:'bytes='+offset+'-'});
   assert.equal(response.status,206);
   const length=Math.min(MEDIA_CHUNK,payload.length-offset);
   assert.equal(response.headers.get('content-range'),`bytes ${offset}-${offset+length-1}/${payload.length}`);
   assert.deepEqual(new Uint8Array(await response.arrayBuffer()),payload.slice(offset,offset+length));
   offset+=length;
 }
 const start=MEDIA_CHUNK-15,end=MEDIA_CHUNK+31;
 const seek=await req(url,'GET',null,{range:`bytes=${start}-${end}`});
 assert.deepEqual(new Uint8Array(await seek.arrayBuffer()),payload.slice(start,end+1));
 assert.deepEqual(new Uint8Array(await (await req(url)).arrayBuffer()),payload);
});
