type Question = { text: string; image: string; options: string[]; correct: number; seconds: number; explanation: string };
type Player = { id: string; name: string; token: string; score: number; correct: number };
type Answer = { choice: number; at: number; points?: number };
type Room = { code: string; host: string; title: string; limit: number; questions: Question[]; players: Player[]; phase: "lobby"|"question"|"reveal"|"scores"|"finished"; index: number; started: number; deadline: number; answers: Record<string, Answer>; speedBonus: boolean };
const token = () => crypto.randomUUID() + crypto.randomUUID().slice(0,8);
const fail = (message: string, status=400) => Response.json({ error:message }, { status, headers:{"Cache-Control":"no-store"} });
const ok = (value: unknown) => Response.json(value,{headers:{"Cache-Control":"no-store"}});
function validateQuestions(input: unknown): Question[] {
  if (!Array.isArray(input) || !input.length || input.length > 60) throw new Error("Нужно от 1 до 60 вопросов.");
  return input.map((q: any, i: number) => {
    if(typeof q.text!=="string" || !q.text.trim() || q.text.length>350) throw new Error("Заполни текст вопроса "+(i+1)+".");
    if(!Array.isArray(q.options) || q.options.length!==4 || q.options.some((v: unknown)=>typeof v!=="string"||!v.trim()||v.length>180)) throw new Error("Заполни четыре варианта вопроса "+(i+1)+".");
    if(!Number.isInteger(q.correct)||q.correct<0||q.correct>3) throw new Error("Выбери верный ответ вопроса "+(i+1)+".");
    const image = String(q.image || "");
    if(image && !(image.startsWith("/quiz-") || /^https:\/\//.test(image) || /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(image))) throw new Error("Используй HTTPS-ссылку или загрузи изображение.");
    if(image.length>180000) throw new Error("Слишком большое изображение вопроса "+(i+1)+".");
    return {text:q.text.trim(),image,options:q.options.map((x:string)=>x.trim()),correct:q.correct,seconds:Math.max(5,Math.min(120,Math.round(Number(q.seconds)||25))),explanation:String(q.explanation||"").slice(0,500)};
  });
}
const cleanTitle=(v:unknown)=>String(v||"Новогодний квиз").trim().slice(0,80)||"Новогодний квиз";
const cleanLimit=(v:unknown)=>Math.max(1,Math.min(20,Math.round(Number(v)||5)));
function view(room:Room, auth:string, includeQuestions=true, revision=0) {
  const host=auth===room.host, player=room.players.find(p=>p.token===auth), q=room.questions[room.index];
  const revealed=["reveal","scores","finished"].includes(room.phase);
  const showQ=q && room.phase!=="lobby";
  const question=showQ ? {text:q.text,image:q.image,options:q.options,seconds:q.seconds,...(host||revealed?{correct:q.correct,explanation:q.explanation}:{})}:null;
  const players=room.players.map(p=>({id:p.id,name:p.name,score:p.score,correct:p.correct,answered:!!room.answers[p.id],...(host||revealed?{choice:room.answers[p.id]?.choice,points:room.answers[p.id]?.points}:{})}));
  return {revision,code:room.code,title:room.title,limit:room.limit,phase:room.phase,index:room.index,total:room.questions.length,question,players,answered:players.filter(p=>p.answered).length,started:room.started,deadline:room.deadline,serverNow:Date.now(),speedBonus:room.speedBonus,me:player?{id:player.id,name:player.name,score:player.score,answer:room.answers[player.id]??null}:null,isHost:host,...(host&&includeQuestions?{questions:room.questions}:{})};
}
async function load(db:D1Database, code:string) { return db.prepare("SELECT data, revision FROM rooms WHERE code = ?").bind(code).first<{data:string,revision:number}>(); }
const codeOf=(v:unknown)=>String(v||"").trim().toUpperCase();
export async function GET(req:Request, db:D1Database) {
  try {
    const code=codeOf(new URL(req.url).searchParams.get("code"));
    const row=await load(db, code);
    if(!row)return fail("Комната не найдена. Проверь код.",404);
    return ok(view(JSON.parse(row.data),req.headers.get("x-quiz-token")||"",new URL(req.url).searchParams.get("editor")==="1",row.revision));
  } catch(e:any) {return fail(e.message,500);}
}
function openQuestion(r:Room,index:number) {
  r.index=index;r.phase="question";r.answers={};r.started=Date.now();r.deadline=r.started+r.questions[index].seconds*1000;
}
function reveal(r:Room) {
  if(r.phase!=="question")throw new Error("Вопрос уже закрыт.");
  const q=r.questions[r.index];
  for(const p of r.players) {
    const a=r.answers[p.id]; if(!a)continue;
    a.points=a.choice===q.correct?1000+(r.speedBonus?Math.round(500*Math.max(0,Math.min(1,(r.deadline-a.at)/(r.deadline-r.started)))):0):0;
    p.score+=a.points;if(a.choice===q.correct)p.correct++;
  }
  r.phase="reveal";
}
export async function POST(req:Request, db:D1Database) {
  try {
    const raw=await req.text();if(raw.length>1600000)return fail("Слишком большой объём данных.",413);
    const b=JSON.parse(raw);
    if(b.action==="create") {
      const questions=validateQuestions(b.questions);
      for(let i=0;i<8;i++) {
        const rand=crypto.getRandomValues(new Uint32Array(1))[0];
        const code=String(100000+rand%900000);
        const r:Room={code,host:token(),title:cleanTitle(b.title),limit:cleanLimit(b.limit),questions,players:[],phase:"lobby",index:-1,started:0,deadline:0,answers:{},speedBonus:b.speedBonus!==false};
        if(new TextEncoder().encode(JSON.stringify(r)).length>1550000)return fail("Слишком большой объём изображений. Используй HTTPS-ссылки.",413);
        const result=await db.prepare("INSERT OR IGNORE INTO rooms (code,revision,data,updated) VALUES (?,0,?,?)").bind(code,JSON.stringify(r),Date.now()).run();
        if(result.meta.changes)return ok({code,token:r.host,state:view(r,r.host)});
      }return fail("Не удалось создать комнату. Попробуй ещё раз.",503);
    }
    const code=codeOf(b.code), auth=String(req.headers.get("x-quiz-token")||"");
    for(let retry=0;retry<8;retry++) {
      const row=await load(db, code);if(!row)return fail("Комната не найдена.",404);
      const r:Room=JSON.parse(row.data);
      let newToken=auth;
      if(b.action==="join") {
        if(r.phase!=="lobby")return fail("Игра уже началась.");
        const name=String(b.name||"").trim().slice(0,30);
        if(!name)return fail("Введи имя.");
        if(r.players.length>=r.limit)return fail("Все места заняты.");
        if(r.players.some(p=>p.name.toLowerCase()===name.toLowerCase()))return fail("Это имя уже занято.");
        newToken=token();r.players.push({name,id:crypto.randomUUID().slice(0,12),token:newToken,score:0,correct:0});
      } else if(b.action==="answer") {
        const p=r.players.find(p=>p.token===auth);if(!p)return fail("Сначала подключись к игре.",403);
        if(r.phase!=="question" || r.index!==b.index || Date.now()>r.deadline)return fail("Приём ответов завершён.");
        if(r.answers[p.id])return ok({state:view(r,auth,true,row.revision)});
        if(!Number.isInteger(b.choice)||b.choice<0||b.choice>3)return fail("Выбери вариант ответа.");
        r.answers[p.id]={choice:b.choice,at:Date.now()};
      } else {
        if(auth!==r.host)return fail("Только ведущий управляет игрой.",403);
        switch(b.action) {
          case "update":
            if(r.phase!=="lobby")return fail("Редактирование доступно до старта.");
            r.questions=validateQuestions(b.questions);r.title=cleanTitle(b.title);r.limit=Math.max(r.players.length,cleanLimit(b.limit));r.speedBonus=b.speedBonus!==false;break;
          case "remove":
            if(r.phase!=="lobby")return fail("Игроков можно удалять только до старта.");
            r.players=r.players.filter(p=>p.id!==b.id);break;
          case "start":
            if(r.phase!=="lobby"||!r.players.length)return fail("Дождись хотя бы одного игрока.");
            openQuestion(r,0);break;
          case "reveal":reveal(r);break;
          case "scores":
            if(r.phase!=="reveal")return fail("Сначала покажи правильный ответ.");
            r.phase="scores";break;
          case "next":
            if(!["reveal","scores"].includes(r.phase))return fail("Сначала покажи правильный ответ.");
            if(r.index===r.questions.length-1)r.phase="finished";else openQuestion(r,r.index+1);
            break;
          case "restart":
            r.phase="lobby";r.index=-1;r.answers={};r.started=0;r.deadline=0;
            r.players.forEach(p=>{p.score=0;p.correct=0});break;
          default:return fail("Неизвестное действие.");
        }
      }
      const data=JSON.stringify(r);if(new TextEncoder().encode(data).length>1550000)return fail("Слишком большой объём данных.",413);
      const result=await db.prepare("UPDATE rooms SET data=?, revision=revision+1, updated=? WHERE code=? AND revision=?").bind(data,Date.now(),code,row.revision).run();
      if(result.meta.changes)return ok({token:newToken,state:view(r,newToken,true,row.revision+1)});
    }
    return fail("Комната обновляется. Попробуй ещё раз.",409);
  }catch(e:any){return fail(e?.message||"Ошибка сервера.");}
}
