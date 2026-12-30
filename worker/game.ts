import { MEDIA_PATH } from "../src/media.ts";
import { type Question, type QuizBlock, fromLegacyQuestions, flattenBlocks, playableBlocks, questionAt, MAX_BLOCKS, MAX_QUESTIONS } from "../src/quiz.ts";
type Player = { id: string; name: string; token: string; score: number; correct: number };
type Answer = { choice: number; at: number; points?: number };
type Room = { code: string; host: string; title: string; limit: number; blocks: QuizBlock[]; players: Player[]; phase: "lobby"|"intro"|"question"|"reveal"|"scores"|"finished"; index: number; started: number; deadline: number; answers: Record<string, Answer>; speedBonus: boolean; recentActions?: {id:string; auth:string; action:string}[] };
const token = () => crypto.randomUUID() + crypto.randomUUID().slice(0,8);
class InputError extends Error {}
const fail = (message: string, status=400, retryable=false) => Response.json({ error:message, ...(retryable?{retryable:true}:{}) }, { status, headers:{"Cache-Control":"no-store"} });
function backendError(route:string,code:string,action:string,err:unknown){
  console.error("quiz.database_error",{route,code,action,message:err instanceof Error?err.message.slice(0,300):"Unknown error"});
  return fail("Сервер временно недоступен. Восстанавливаем соединение.",503,true);
}
const ok = (value: unknown) => Response.json(value,{headers:{"Cache-Control":"no-store"}});
function validateQuestions(input:unknown, blockTitle:string, usedIds:Set<string>):Question[] {
  if(!Array.isArray(input))throw new InputError("Неверный список вопросов в блоке «"+blockTitle+"».");
  return input.map((q:any,i:number)=>{
    const where=" в блоке «"+blockTitle+"», вопрос "+(i+1)+".";
    if(!q||typeof q.text!=="string"||!q.text.trim()||q.text.length>350)throw new InputError("Заполни текст"+where);
    if(!Array.isArray(q.options)||q.options.length!==4||q.options.some((v:unknown)=>typeof v!=="string"||!v.trim()||v.length>180))throw new InputError("Заполни четыре варианта"+where);
    if(!Number.isInteger(q.correct)||q.correct<0||q.correct>3)throw new InputError("Выбери верный ответ"+where);
    const image=validateImage(q.image,where), answerImage=validateImage(q.answerImage,where), video=validateVideo(q.video,where), answerVideo=validateVideo(q.answerVideo,where);
    const id=validId(q.id)?q.id:crypto.randomUUID();
    if(usedIds.has(id))throw new InputError("Повторяется ID вопроса"+where);
    usedIds.add(id);
    return {id,text:q.text.trim(),image,answerImage,video,answerVideo,options:q.options.map((x:string)=>x.trim()),correct:q.correct,explanation:String(q.explanation||"").slice(0,500)};
  });
}
function validateImage(value:unknown,where:string):string{
  const image=String(value||"");
  if(image&&!(MEDIA_PATH.test(image)||image.startsWith("/quiz-")||/^https:\/\//.test(image)||/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(image)))throw new InputError("Используй HTTPS-ссылку или загрузи изображение"+where);
  if(image.length>180000)throw new InputError("Слишком большое изображение"+where);
  return image;
}
function validateVideo(value:unknown,where:string):string{
  const video=String(value||"");
  if(video&&(video.length>2048||!(MEDIA_PATH.test(video)||/^https:\/\//.test(video))))throw new InputError("Загрузи видео или укажи HTTPS-ссылку"+where);
  return video;
}
const validId=(id:unknown):id is string=>typeof id==="string"&&/^[a-zA-Z0-9_-]{1,100}$/.test(id);
function validateBlocks(input:unknown,legacy:unknown):QuizBlock[]{
  const data=input===undefined?[{id:"legacy-block",title:"Основной блок",questions:legacy}]:input;
  if(!Array.isArray(data)||!data.length||data.length>MAX_BLOCKS)throw new InputError("Нужно от 1 до "+MAX_BLOCKS+" блоков.");
  let total=0;const blockIds=new Set<string>(),questionIds=new Set<string>();
  const blocks=data.map((b:any,i:number)=>{
    if(!b||typeof b.title!=="string"||!b.title.trim()||b.title.length>80)throw new InputError("Укажи название блока "+(i+1)+".");
    const id=validId(b.id)?b.id:crypto.randomUUID();
    if(blockIds.has(id))throw new InputError("Повторяется ID блока.");blockIds.add(id);
    if(!Array.isArray(b.questions))throw new InputError("Неверный список вопросов в блоке «"+b.title+"».");
    total+=b.questions.length;if(total>MAX_QUESTIONS)throw new InputError("Можно добавить не более "+MAX_QUESTIONS+" вопросов.");
    return {id,title:b.title.trim(),questions:validateQuestions(b.questions,b.title.trim(),questionIds)};
  });
  if(!total)throw new InputError("Добавь хотя бы один вопрос в любой блок.");
  return blocks;
}
function parseRoom(raw:string):Room{
  const {questions,...room}=JSON.parse(raw);
  return {...room,blocks:Array.isArray(room.blocks)?room.blocks:fromLegacyQuestions(questions||[])};
}
const cleanTitle=(v:unknown)=>String(v||"Новогодний квиз").trim().slice(0,80)||"Новогодний квиз";
const cleanLimit=(v:unknown)=>Math.max(1,Math.min(20,Math.round(Number(v)||5)));
function view(room:Room, auth:string, includeQuestions=true, revision=0) {
  const host=auth===room.host, player=room.players.find(p=>p.token===auth), current=questionAt(room.blocks,room.index),q=current?.question;
  const revealed=["reveal","scores","finished"].includes(room.phase);
  const showQ=q && (room.phase==="question"||room.phase==="reveal");
  const question=showQ ? {text:q.text,image:q.image,video:q.video||"",options:q.options,...(host||revealed?{correct:q.correct,explanation:q.explanation,answerImage:q.answerImage||"",answerVideo:q.answerVideo||""}:{})}:null;
  const players=room.players.map(p=>({id:p.id,name:p.name,score:p.score,correct:p.correct,answered:!!room.answers[p.id],...(host||revealed?{choice:room.answers[p.id]?.choice,points:room.answers[p.id]?.points}:{})}));
  return {revision,code:room.code,title:room.title,limit:room.limit,phase:room.phase,index:room.index,total:flattenBlocks(room.blocks).length,block:current?.block??null,blockCount:playableBlocks(room.blocks).length,nextBlockTitle:current&&questionAt(room.blocks,room.index+1)?.block.id!==current.block.id?questionAt(room.blocks,room.index+1)?.block.title??null:null,question,players,answered:players.filter(p=>p.answered).length,started:room.started,deadline:room.deadline,serverNow:Date.now(),speedBonus:false,me:player?{id:player.id,name:player.name,score:player.score,answer:room.answers[player.id]??null}:null,isHost:host,...(host&&includeQuestions?{blocks:room.blocks,questions:flattenBlocks(room.blocks)}:{})};
}
async function load(db:D1Database, code:string) { return db.prepare("SELECT data, revision FROM rooms WHERE code = ?").bind(code).first<{data:string,revision:number}>(); }
const codeOf=(v:unknown)=>String(v||"").trim().toUpperCase();
export async function GET(req:Request, db:D1Database) {
  const params=new URL(req.url).searchParams, code=codeOf(params.get("code"));
  try {
    if(!/^\d{6}$/.test(code))return fail("Комната не найдена. Проверь код.",404);
    const editor=params.get("editor")==="1", since=params.get("since");
    // Unchanged polls transfer only the revision from D1, not the entire quiz.
    const row=!editor&&since!==null
      ? await db.prepare("SELECT revision, CASE WHEN CAST(revision AS TEXT) = ? THEN NULL ELSE data END AS data FROM rooms WHERE code = ?").bind(since,code).first<{data:string|null,revision:number}>()
      : await load(db,code);
    if(!row)return fail("Комната не найдена. Проверь код.",404);
    if(row.data===null)return new Response(null,{status:304,headers:{"Cache-Control":"no-store"}});
    const auth=req.headers.get("x-quiz-token")||"";
    return ok(view(parseRoom(row.data),auth,editor,row.revision));
  } catch(e) {return backendError("GET",code,"poll",e);}
}
function openQuestion(r:Room,index:number) {
  r.index=index;r.phase="question";r.answers={};r.started=Date.now();r.deadline=0;
}
// Block introductions and questions both require an explicit host action.
function enterBlock(r:Room,index:number){
  r.index=index;r.phase="intro";r.answers={};r.started=0;r.deadline=0;
}
function advance(r:Room){
  const next=questionAt(r.blocks,r.index+1);
  if(!next){r.phase="finished";return;}
  if(next.block.questionIndex===0)enterBlock(r,r.index+1);
  else openQuestion(r,r.index+1);
}
function reveal(r:Room) {
  if(r.phase!=="question")throw new InputError("Вопрос уже закрыт.");
  const q=questionAt(r.blocks,r.index)!.question;
  for(const p of r.players) {
    const a=r.answers[p.id]; if(!a)continue;
    a.points=a.choice===q.correct?1000:0;
    p.score+=a.points;if(a.choice===q.correct)p.correct++;
  }
  r.phase="reveal";
}
export async function POST(req:Request, db:D1Database) {
  let code="",action="";
  try {
    const raw=await req.text();if(raw.length>1600000)return fail("Слишком большой объём данных.",413);
    let b:any;
    try{b=JSON.parse(raw)}catch{return fail("Неверные данные запроса.")}
    if(!b||typeof b!=="object"||typeof b.action!=="string")return fail("Неверное действие.");
    action=b.action;
    const requestId=typeof b.requestId==="string"&&/^[a-zA-Z0-9_-]{16,80}$/.test(b.requestId)?b.requestId:"";
    if(b.action==="create") {
      const blocks=validateBlocks(b.blocks,b.questions);
      for(let i=0;i<8;i++) {
        const rand=crypto.getRandomValues(new Uint32Array(1))[0];
        const code=String(100000+rand%900000);
        const r:Room={code,host:token(),title:cleanTitle(b.title),limit:cleanLimit(b.limit),blocks,players:[],phase:"lobby",index:-1,started:0,deadline:0,answers:{},speedBonus:false};
        if(new TextEncoder().encode(JSON.stringify(r)).length>1550000)return fail("Слишком большой объём изображений. Используй HTTPS-ссылки.",413);
        const result=await db.prepare("INSERT OR IGNORE INTO rooms (code,revision,data,updated) VALUES (?,0,?,?)").bind(code,JSON.stringify(r),Date.now()).run();
        if(result.meta.changes)return ok({code,token:r.host,state:view(r,r.host)});
      }return fail("Не удалось создать комнату. Попробуй ещё раз.",503);
    }
    code=codeOf(b.code);
    const auth=String(req.headers.get("x-quiz-token")||"");
    if(!/^\d{6}$/.test(code))return fail("Комната не найдена.",404);
    for(let retry=0;retry<8;retry++) {
      const row=await load(db, code);if(!row)return fail("Комната не найдена.",404);
      const r:Room=parseRoom(row.data);
      let newToken=auth;
      // Check before phase/index guards: a response may be lost after commit.
      if(requestId&&r.recentActions?.some(a=>a.id===requestId&&a.auth===auth&&a.action===action))
        return ok({token:auth,state:view(r,auth,action==="update",row.revision)});
      if(b.action==="join") {
        // A valid stored player session can reconnect even after the game starts.
        // A client-generated random token also makes a lost join response retryable.
        const existing=r.players.find(p=>p.token===auth);
        if(existing)return ok({token:existing.token,state:view(r,auth,false,row.revision)});
        if(r.phase!=="lobby")return fail("Игра уже началась.");
        const name=String(b.name||"").trim().slice(0,30);
        if(!name)return fail("Введи имя.");
        if(r.players.length>=r.limit)return fail("Все места заняты.");
        if(r.players.some(p=>p.name.toLowerCase()===name.toLowerCase()))return fail("Это имя уже занято.");
        newToken=auth!==r.host&&/^[0-9a-f-]{36}[0-9a-f]{8}$/.test(auth)?auth:token();r.players.push({name,id:crypto.randomUUID().slice(0,12),token:newToken,score:0,correct:0});
      } else if(b.action==="answer") {
        const p=r.players.find(p=>p.token===auth);if(!p)return fail("Сначала подключись к игре.",403);
        if(r.phase!=="question" || r.index!==b.index)return fail("Приём ответов завершён.");
        if(r.answers[p.id])return ok({state:view(r,auth,true,row.revision)});
        if(!Number.isInteger(b.choice)||b.choice<0||b.choice>3)return fail("Выбери вариант ответа.");
        r.answers[p.id]={choice:b.choice,at:Date.now()};
      } else {
        if(auth!==r.host)return fail("Только ведущий управляет игрой.",403);
        if(b.expectedPhase!==undefined && (b.expectedPhase!==r.phase||b.expectedIndex!==r.index))return fail("Состояние игры изменилось. Проверь текущий экран.",409);
        switch(b.action) {
          case "update":
            if(r.phase!=="lobby")return fail("Редактирование доступно до старта.");
            r.blocks=validateBlocks(b.blocks,b.questions);r.title=cleanTitle(b.title);r.limit=Math.max(r.players.length,cleanLimit(b.limit));r.speedBonus=false;break;
          case "remove":
            if(r.phase!=="lobby")return fail("Игроков можно удалять только до старта.");
            r.players=r.players.filter(p=>p.id!==b.id);break;
          case "start":
            if(r.phase!=="lobby"||!r.players.length)return fail("Дождись хотя бы одного игрока.");
            enterBlock(r,0);break;
          case "open":
            if(r.phase!=="intro")return fail("Сначала перейди к блоку.");
            openQuestion(r,r.index);break;
          case "skip":
            if(r.phase!=="question")return fail("Пропустить можно только открытый вопрос.");
            r.answers={};advance(r);break;
          case "reveal":reveal(r);break;
          case "scores":
            if(r.phase!=="reveal")return fail("Сначала покажи правильный ответ.");
            r.phase="scores";break;
          case "next":
            if(!["reveal","scores"].includes(r.phase))return fail("Сначала покажи правильный ответ.");
            advance(r);
            break;
          case "restart":
            r.phase="lobby";r.index=-1;r.answers={};r.started=0;r.deadline=0;
            r.players.forEach(p=>{p.score=0;p.correct=0});break;
          default:return fail("Неизвестное действие.");
        }
      }
      if(requestId&&action!=="join"){
        r.recentActions=[...(r.recentActions||[]),{id:requestId,auth,action}].slice(-40);
      }
      const data=JSON.stringify(r);if(new TextEncoder().encode(data).length>1550000)return fail("Слишком большой объём данных.",413);
      const result=await db.prepare("UPDATE rooms SET data=?, revision=revision+1, updated=? WHERE code=? AND revision=?").bind(data,Date.now(),code,row.revision).run();
      if(result.meta.changes){
        if(auth===r.host)console.info("quiz.host_action",{code,action,phase:r.phase,index:r.index,revision:row.revision+1,playerCount:r.players.length,answered:Object.keys(r.answers).length});
        return ok({token:newToken,state:view(r,newToken,b.action==="update",row.revision+1)});
      }
      // Concurrent votes may lose the optimistic write; spread retries slightly.
      await new Promise(resolve=>setTimeout(resolve,15+Math.random()*35));
    }
    console.warn("quiz.write_conflict",{code,action});
    return fail("Комната обновляется. Попробуй ещё раз.",409,true);
  }catch(e){return e instanceof InputError?fail(e.message):backendError("POST",code,action,e);}
}

