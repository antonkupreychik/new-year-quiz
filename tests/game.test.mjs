import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {GET,POST} from '../worker/game.ts';
import {qrMatrix} from '../src/qr.ts';
function database(){
 const db=new DatabaseSync(':memory:');
 db.exec(readFileSync(new URL('../migrations/0001_rooms.sql',import.meta.url),'utf8'));
 return {prepare(sql){const stmt=db.prepare(sql);return {bind(...params){return {async first(){return stmt.get(...params)||null},async run(){const r=stmt.run(...params);return {meta:{changes:r.changes}}}}}}}};
}
const qs=[{text:'Test 1',image:'',options:['a','b','c','d'],correct:1,seconds:25,explanation:'b'}, {text:'Test 2',image:'',options:['a','b','c','d'],correct:3,seconds:25,explanation:'d'}];
test('Room, 5 phones, answers, reveal, leaderboard and replay',async()=>{
 const db=database();
 const send=async(action,body={},token='')=>{const r=await POST(new Request('https://test/api/game',{method:'POST',headers:{'x-quiz-token':token},body:JSON.stringify({action,...body})}),db);return [r.status,await r.json()]};
 const get=async(code,token='',include=false)=>{const r=await GET(new Request('https://test/api/game?code='+code+(include?'&editor=1':''),{headers:{'x-quiz-token':token}}),db);return await r.json()};
 const [status,c]=await send('create',{title:'Test',limit:5,questions:qs,speedBonus:false});
 assert.equal(status,200);const code=c.code,host=c.token;assert.equal(c.state.phase,'lobby');
 assert.equal((await get(code,host,true)).questions.length,2);
 assert.equal((await get(code,host)).questions,undefined);
 assert.equal((await get(code)).questions,undefined);
 assert.equal((await send('start',{code},host))[0],400);
 const all=await Promise.all(Array.from({length:5},(_,i)=>send('join',{code,name:'Player '+i})));
 assert.ok(all.every(([s])=>s===200));const tokens=all.map(([,r])=>r.token);
 assert.equal((await send('join',{code,name:'Extra'}))[0],400);
 assert.equal((await send('start',{code},tokens[0]))[0],403);
 assert.equal((await send('start',{code},host))[1].state.phase,'intro');
 assert.equal((await get(code)).question,null);
 assert.equal((await send('open',{code},host))[0],200);
 const publicQ=(await get(code)).question;assert.equal(publicQ.correct,undefined);assert.equal(publicQ.explanation,undefined);
 assert.equal((await get(code,host,true)).question.correct,1);
 assert.equal((await send('answer',{code,index:1,choice:1},tokens[0]))[0],400);
 const answers=await Promise.all(tokens.map((t,i)=>send('answer',{code,index:0,choice:i%2===0?1:3},t)));
 assert.ok(answers.every(([s])=>s===200));
 assert.equal((await get(code)).answered,5);
 assert.equal((await send('answer',{code,index:0,choice:0},tokens[0]))[1].state.me.answer.choice,1);
 const reveal=await send('reveal',{code},host);
 assert.equal(reveal[1].state.question.correct,1);
 assert.equal(reveal[1].state.players.map(p=>p.score).sort().join(','),'0,0,1000,1000,1000');
 assert.equal((await send('reveal',{code},host))[0],400);
 assert.equal((await send('answer',{code,index:0,choice:1},tokens[0]))[0],400);
 assert.equal((await send('scores',{code},host))[1].state.phase,'scores');
 assert.equal((await send('next',{code},host))[1].state.index,1);
 assert.equal((await get(code,tokens[0])).me.answer,null);
 await send('answer',{code,index:1,choice:3},tokens[0]);
 await send('reveal',{code},host);
 assert.equal((await send('next',{code},host))[1].state.phase,'finished');
 assert.equal((await get(code,tokens[0])).me.score,2000);
 const restart=await send('restart',{code},host);assert.equal(restart[1].state.phase,'lobby');assert.ok(restart[1].state.players.every(p=>p.score===0));
});
test('QR matrix supports expected short link and rejects oversized input',()=>{
 const m=qrMatrix('https://new-year-quiz.example.workers.dev/?role=player&code=123456');
 assert.equal(m.length,37);assert.ok(m.every(row=>row.length===37));
 assert.equal(m[3][3],true);assert.equal(m[3][1],false);assert.equal(qrMatrix('a'.repeat(107)),null);
});

test('block CRUD, reordered rounds, no time limit, answer image hidden until reveal',async()=>{
 const db=database();
 const send=async(action,body={},token='')=>{const r=await POST(new Request('https://test/api/game',{method:'POST',headers:{'x-quiz-token':token},body:JSON.stringify({action,...body})}),db);return [r.status,await r.json()]};
 const get=async(code,token='',include=false)=>{const r=await GET(new Request('https://test/api/game?code='+code+(include?'&editor=1':''),{headers:{'x-quiz-token':token}}),db);return await r.json()};
 const qa={...qs[0],id:'qa',text:'First question',image:'https://example.test/question.jpg',answerImage:'https://example.test/answer.jpg',video:'/api/media/11111111-1111-4111-8111-111111111111',answerVideo:'/api/media/22222222-2222-4222-8222-222222222222'};
 const qb={...qs[1],id:'qb',text:'Second question',answerImage:'https://example.test/answer-b.jpg'};
 const qc={...qs[0],id:'qc',text:'Third question'};
 const draft=[{id:'a',title:'Round A',questions:[qa,qb]},{id:'empty',title:'Empty draft',questions:[]},{id:'b',title:'Round B',questions:[qc]}];
 const [status,c]=await send('create',{title:'Grouped quiz',limit:5,blocks:draft,speedBonus:true});
 assert.equal(status,200);const code=c.code,host=c.token;
 assert.equal(c.state.total,3);assert.equal(c.state.blockCount,2);assert.equal(c.state.blocks.length,3);
 assert.equal((await get(code)).blocks,undefined);
 // Edit: rename, reorder, move, add, delete; empty block is preserved, not played.
 const changed=[{id:'b',title:'Renamed B',questions:[qc,qb]},{id:'new',title:'New block',questions:[]},{id:'a',title:'Round A',questions:[qa]}];
 assert.equal((await send('update',{code,blocks:changed,title:'Grouped quiz',limit:5},host))[0],200);
 assert.deepEqual((await get(code,host,true)).blocks.map(b=>b.title),['Renamed B','New block','Round A']);
 assert.equal((await send('update',{code,blocks:[{id:'same',title:'x',questions:[qa]},{id:'same',title:'y',questions:[qb]}]},host))[0],400);
 assert.equal((await send('update',{code,blocks:[{id:'x',title:'x',questions:[qa,qa]}]},host))[0],400);
 const [,p]=await send('join',{code,name:'Player'});
 const intro=await send('start',{code},host);assert.equal(intro[1].state.phase,'intro');assert.equal(intro[1].state.question,null);
 const started=await send('open',{code},host);assert.equal(started[0],200);
 assert.equal(started[1].state.block.title,'Renamed B');
 assert.equal(started[1].state.question.text,'Third question');assert.equal(started[1].state.block.questionIndex,0);
 assert.equal(started[1].state.deadline,0);
 assert.equal((await get(code,p.token)).question.answerImage,undefined);
 // With deadline = 0 (long past), answers still accepted until host reveals.
 assert.equal((await send('answer',{code,index:0,choice:qc.correct},p.token))[0],200);
 assert.equal((await send('reveal',{code},host))[1].state.players[0].score,1000);
 assert.equal((await send('answer',{code,index:0,choice:qc.correct},p.token))[0],400);
 const next=await send('next',{code},host);
 assert.equal(next[1].state.question.text,'Second question');assert.equal(next[1].state.block.questionIndex,1);assert.equal(next[1].state.nextBlockTitle,'Round A');
 const publicQuestion=(await get(code)).question;
 assert.equal(publicQuestion.correct,undefined);assert.equal(publicQuestion.explanation,undefined);assert.equal(publicQuestion.answerImage,undefined);
 await send('answer',{code,index:1,choice:qb.correct},p.token);
 const revealed=await send('reveal',{code},host);
 assert.equal(revealed[1].state.question.answerImage,qb.answerImage);
 assert.equal((await get(code,p.token)).question.answerImage,qb.answerImage);
 const nextBlock=await send('next',{code},host);assert.equal(nextBlock[1].state.phase,'intro');assert.equal(nextBlock[1].state.question,null);
 const last=await send('open',{code},host);
 assert.equal(last[1].state.block.title,'Round A');
 assert.equal(last[1].state.block.index,1);
 assert.equal(last[1].state.block.total,2);
 assert.equal(last[1].state.question.image,qa.image);
 assert.equal(last[1].state.nextBlockTitle,null);
 assert.equal((await send('update',{code,blocks:draft},host))[0],400);
});
test('legacy room with flat questions can be read and converted on update',async()=>{
 const db=database();const code='123456',host='legacy-host';
 await db.prepare('INSERT INTO rooms (code,revision,data,updated) VALUES (?,0,?,?)').bind(code,JSON.stringify({code,host,title:'Old',limit:5,questions:qs,players:[],phase:'lobby',index:-1,started:0,deadline:0,answers:{},speedBonus:true}),Date.now()).run();
 const res=await GET(new Request('https://test/api/game?code='+code+'&editor=1',{headers:{'x-quiz-token':host}}),db);
 const s=await res.json();
 assert.equal(s.blocks[0].title,'Основной блок');assert.equal(s.total,2);assert.equal(s.blocks[0].questions[0].answerImage,'');
 const edit=await POST(new Request('https://test/api/game',{method:'POST',headers:{'x-quiz-token':host},body:JSON.stringify({action:'update',code,blocks:s.blocks,title:'Old',limit:5})}),db);
 assert.equal(edit.status,200);
 const stored=await db.prepare('SELECT data FROM rooms WHERE code=?').bind(code).first();
 assert.ok(JSON.parse(stored.data).blocks);assert.equal(JSON.parse(stored.data).questions,undefined);
});

test('reconnect after a lost join response, skip, stale commands, and conditional polling',async()=>{
 const db=database();
 const send=async(action,body={},token='')=>{const r=await POST(new Request('https://test/api/game',{method:'POST',headers:{'x-quiz-token':token},body:JSON.stringify({action,...body})}),db);return [r.status,await r.json()]};
 const get=async(code,token='',since)=>GET(new Request('https://test/api/game?code='+code+(since===undefined?'':'&since='+since),{headers:{'x-quiz-token':token}}),db);
 const [,c]=await send('create',{questions:qs});const code=c.code,host=c.token;
 const token=crypto.randomUUID()+crypto.randomUUID().slice(0,8);
 const [j,p]=await send('join',{code,name:'Alex'},token);assert.equal(j,200);assert.equal(p.token,token);
 const retry=await send('join',{code,name:'Alex'},token);assert.equal(retry[1].state.players.length,1);assert.equal(retry[1].state.me.id,p.state.me.id);
 const rev=retry[1].state.revision;assert.equal((await get(code,token,rev)).status,304);
 const intro=await send('start',{code},host);assert.equal(intro[1].state.phase,'intro');assert.equal((await get(code,token,rev)).status,200);
 assert.equal((await send('answer',{code,index:0,choice:1},token))[0],400);
 assert.equal((await send('open',{code},token))[0],403);
 await send('open',{code},host);
 assert.equal((await send('join',{code,name:'Alex'},token))[0],200);
 assert.equal((await send('join',{code,name:'New'}))[0],400);
 assert.equal((await send('answer',{code,index:0,choice:1},token))[0],200);
 const reconnect=await (await get(code,token)).json();assert.equal(reconnect.me.answer.choice,1);
 const skipped=await send('skip',{code,expectedPhase:'question',expectedIndex:0},host);
 assert.equal(skipped[1].state.index,1);assert.equal(skipped[1].state.players[0].score,0);assert.equal(skipped[1].state.answered,0);
 assert.equal((await send('skip',{code,expectedPhase:'question',expectedIndex:0},host))[0],409);
 assert.equal((await send('answer',{code,index:0,choice:1},token))[0],400);
 assert.equal((await send('skip',{code},token))[0],403);
 await send('skip',{code,expectedPhase:'question',expectedIndex:1},host);
 const end=await (await get(code,token)).json();
 assert.equal(end.phase,'finished');assert.equal(end.question,null);assert.equal(end.me.score,0);
});

test('question and reveal videos stay separate and private until reveal',async()=>{
 const db=database();
 const send=async(action,body={},token='')=>{const r=await POST(new Request('https://test/api/game',{method:'POST',headers:{'x-quiz-token':token},body:JSON.stringify({action,...body})}),db);return [r.status,await r.json()]};
 const video='/api/media/11111111-1111-4111-8111-111111111111',answerVideo='/api/media/22222222-2222-4222-8222-222222222222';
 const [status,c]=await send('create',{title:'Media',limit:5,questions:[{...qs[0],video,answerVideo}]});assert.equal(status,200);const code=c.code,host=c.token;
 await send('join',{code,name:'Player'});await send('start',{code},host);await send('open',{code},host);
 const get=async()=>await (await GET(new Request('https://test/api/game?code='+code),db)).json();
 const before=(await get()).question;assert.equal(before.video,video);assert.equal(before.answerVideo,undefined);
 await send('reveal',{code},host);assert.equal((await get()).question.answerVideo,answerVideo);
 assert.equal((await send('create',{title:'Bad',limit:5,questions:[{...qs[0],video:'javascript:alert(1)'}]}))[0],400);
});


test('29 questions: 5 concurrent phones, host and TV, retry lost replies and retain exact totals',async()=>{
 const db=database();
 const send=async(action,body={},auth='')=>{
   const r=await POST(new Request('https://test/api/game',{method:'POST',headers:{'x-quiz-token':auth},body:JSON.stringify({action,...body})}),db);
   return {status:r.status,...await r.json()};
 };
 const questions=Array.from({length:29},(_,i)=>({...qs[0],id:'q'+i,text:'Question '+(i+1),correct:i%4,image:'/api/media/11111111-1111-4111-8111-111111111111',answerImage:'/api/media/22222222-2222-4222-8222-222222222222',...(i===15?{answerVideo:'/api/media/33333333-3333-4333-8333-333333333333'}:{})}));
 const blocks=[0,6,12,18,24].map((start,i)=>({id:'block-'+i,title:'Block '+i,questions:questions.slice(start,start+6)}));
 const host=await send('create',{blocks,limit:5,title:'Stress'}),{code,token}=host;
 assert.equal(host.status,200);
 const phones=await Promise.all(Array.from({length:5},(_,i)=>send('join',{code,name:'Player '+i,requestId:crypto.randomUUID()},crypto.randomUUID()+crypto.randomUUID().slice(0,8))));
 assert.ok(phones.every(p=>p.status===200));
 const auths=[token,'',...phones.map(p=>p.token)];
 const poll=async(auth,since)=>{
   const r=await GET(new Request('https://test/api/game?code='+code+(since===undefined?'':'&since='+since),{headers:{'x-quiz-token':auth}}),db);
   return r.status===304?{status:304}:{status:r.status,...await r.json()};
 };
 const allPoll=async(since)=>Promise.all(auths.map(auth=>poll(auth,since)));
 let state=(await send('start',{code,requestId:crypto.randomUUID(),expectedPhase:'lobby',expectedIndex:-1},token)).state;
 for(let i=0;i<questions.length;i++){
   if(state.phase==='intro')state=(await send('open',{code,requestId:crypto.randomUUID(),expectedPhase:'intro',expectedIndex:i},token)).state;
   assert.equal(state.phase,'question');assert.equal(state.index,i);
   const initial=await allPoll();
   assert.ok(initial.every(s=>s.status===200&&s.index===i&&s.phase==='question'));
   assert.equal(initial[1].question.correct,undefined);
   assert.ok((await allPoll(state.revision)).every(s=>s.status===304));
   const voteIds=phones.map(()=>crypto.randomUUID());
   const votes=await Promise.all(phones.map((p,j)=>send('answer',{code,index:i,choice:j<4?i%4:(i+1)%4,requestId:voteIds[j]},p.token)));
   assert.ok(votes.every(v=>v.status===200));
   const voted=await allPoll();
   assert.ok(voted.every(s=>s.answered===5));
   const revealId=crypto.randomUUID(),revealBody={code,requestId:revealId,expectedPhase:'question',expectedIndex:i};
   const revealed=await send('reveal',revealBody,token);assert.equal(revealed.status,200);
   // Simulate the HTTP response being lost after D1 commits.
   const replay=await send('reveal',revealBody,token);assert.equal(replay.status,200);assert.equal(replay.state.revision,revealed.state.revision);
   assert.ok(replay.state.players.filter(p=>p.name!=="Player 4").every(p=>p.score===(i+1)*1000));
   assert.equal(replay.state.players.find(p=>p.name==="Player 4").score,0);
   const shown=await allPoll();assert.ok(shown.every(s=>s.phase==='reveal'&&s.question.correct===i%4));
   const nextBody={code,requestId:crypto.randomUUID(),expectedPhase:'reveal',expectedIndex:i};
   const next=await send('next',nextBody,token);assert.equal(next.status,200);state=next.state;
   const repeated=await send('next',nextBody,token);assert.equal(repeated.status,200);assert.equal(repeated.state.revision,state.revision);assert.equal(repeated.state.index,state.index);
   // An old answer received after advancing must not be counted on the next question.
   const late=await send('answer',{code,index:i,choice:i%4,requestId:voteIds[0]},phones[0].token);
   assert.equal(late.status,200);assert.equal(late.state.revision,state.revision);
 }
 assert.equal(state.phase,'finished');assert.deepEqual(state.players.map(p=>p.score).sort((a,b)=>a-b),[0,29000,29000,29000,29000]);
 const final=await allPoll();
 assert.ok(final.every(s=>s.status===200&&s.phase==='finished'));
});

test('database failure is a retryable service error, not an invalid request',async()=>{
 const db={prepare(){throw Error('D1 transient outage')}};
 const read=await GET(new Request('https://test/api/game?code=123456'),db);
 assert.equal(read.status,503);assert.equal((await read.json()).retryable,true);
 const vote=await POST(new Request('https://test/api/game',{method:'POST',body:JSON.stringify({action:'answer',code:'123456',index:0,choice:1})}),db);
 assert.equal(vote.status,503);assert.equal((await vote.json()).retryable,true);
});
