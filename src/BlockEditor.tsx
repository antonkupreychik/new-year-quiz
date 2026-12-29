import { useState, type Dispatch, type SetStateAction } from "react";
import { ArrowDown, ArrowUp, Check, Copy, Download, FolderOpen, ImagePlus, ListChecks, Plus, Trash2, Upload, X } from "lucide-react";
import { type Question, type QuizBlock, blankBlock, blankQuestion, fromLegacyQuestions, flattenBlocks, MAX_BLOCKS, MAX_QUESTIONS, newId, shiftItem } from "./quiz";

const letters=["A","B","C","D"],shapes=["▲","◆","●","■"],colors=["rose","blue","amber","green"];
type SetBlocks=Dispatch<SetStateAction<QuizBlock[]>>;
function isRecord(v:unknown):v is Record<string,unknown>{return !!v&&typeof v==="object"&&!Array.isArray(v)}
function importQuestion(value:unknown, ids:Set<string>):Question {
 if(!isRecord(value)||typeof value.text!=="string"||!Array.isArray(value.options)||value.options.length!==4||value.options.some(v=>typeof v!=="string")||typeof value.correct!=="number"||!Number.isInteger(value.correct)||value.correct<0||value.correct>3)throw Error("Неверный формат вопроса.");
 let id=typeof value.id==="string"&&/^[a-zA-Z0-9_-]{1,100}$/.test(value.id)&&!ids.has(value.id)?value.id:newId();ids.add(id);
 return {id,text:value.text.slice(0,350),options:(value.options as string[]).map(v=>v.slice(0,180)),correct:value.correct,image:typeof value.image==="string"?value.image.slice(0,180000):"",answerImage:typeof value.answerImage==="string"?value.answerImage.slice(0,180000):"",explanation:typeof value.explanation==="string"?value.explanation.slice(0,500):""};
}
export function importQuiz(value:unknown):QuizBlock[] {
 const raw=isRecord(value)&&Array.isArray(value.blocks)?value.blocks:value;
 if(!Array.isArray(raw))throw Error("Ожидался массив блоков или вопросов.");
 if(!raw.length)throw Error("Файл пуст.");
 const questionIds=new Set<string>(), blockIds=new Set<string>();
 // Older exports were a flat array of questions.
 if(raw.every(x=>isRecord(x)&&Array.isArray(x.options))){
   if(raw.length>MAX_QUESTIONS)throw Error("Слишком много вопросов.");
   return fromLegacyQuestions(raw.map(q=>importQuestion(q,questionIds)));
 }
 if(raw.length>MAX_BLOCKS)throw Error("Слишком много блоков.");
 let total=0;
 const blocks=raw.map(b=>{
   if(!isRecord(b)||typeof b.title!=="string"||!Array.isArray(b.questions))throw Error("В блоке нужны название и список вопросов.");
   total+=b.questions.length;if(total>MAX_QUESTIONS)throw Error("Слишком много вопросов.");
   const id=typeof b.id==="string"&&/^[a-zA-Z0-9_-]{1,100}$/.test(b.id)&&!blockIds.has(b.id)?b.id:newId();blockIds.add(id);
   return {id,title:b.title.slice(0,80)||"Новый блок",questions:b.questions.map(q=>importQuestion(q,questionIds))};
 });
 return blocks;
}
const iconClass="btn secondary iconbtn";
export default function BlockEditor({blocks,setBlocks,onSave,busy}:{blocks:QuizBlock[];setBlocks:SetBlocks;onSave?:()=>void;busy:boolean}){
 const [active,setActive]=useState(blocks[0]?.id??""),[selected,setSelected]=useState(""),[err,setErr]=useState("");
 const block=blocks.find(b=>b.id===active)??blocks[0],bi=blocks.findIndex(b=>b.id===block?.id);
 const q=block?.questions.find(v=>v.id===selected)??block?.questions[0],qi=block?.questions.findIndex(v=>v.id===q?.id)??-1;
 const count=flattenBlocks(blocks).length;
 const selectBlock=(id:string)=>{setActive(id);setSelected("");setErr("")};
 const updateBlock=(id:string,patch:Partial<QuizBlock>)=>setBlocks(prev=>prev.map(b=>b.id===id?{...b,...patch}:b));
 const updateQuestion=(id:string,patch:Partial<Question>)=>setBlocks(prev=>prev.map(b=>({...b,questions:b.questions.map(v=>v.id===id?{...v,...patch}:v)})));
 const addBlock=()=>{if(blocks.length>=MAX_BLOCKS)return;const b=blankBlock("Блок "+(blocks.length+1));setBlocks(prev=>[...prev,b]);selectBlock(b.id)};
 const addQuestion=()=>{if(!block||count>=MAX_QUESTIONS)return;const v=blankQuestion();setBlocks(prev=>prev.map(b=>b.id===block.id?{...b,questions:[...b.questions,v]}:b));setSelected(v.id)};
 const deleteBlock=()=>{if(!block||!confirm("Удалить блок «"+block.title+"» и все его вопросы?"))return;const next=blocks.filter(b=>b.id!==block.id);setBlocks(next);selectBlock(next[Math.max(0,bi-1)]?.id??"")};
 const deleteQuestion=()=>{if(!q||!block||!confirm("Удалить этот вопрос?"))return;const next=block.questions.filter(v=>v.id!==q.id);updateBlock(block.id,{questions:next});setSelected(next[Math.max(0,qi-1)]?.id??"")};
 const moveQuestion=(target:string)=>{if(!q||!block||target===block.id||!blocks.some(b=>b.id===target))return;setBlocks(prev=>prev.map(b=>b.id===block.id?{...b,questions:b.questions.filter(v=>v.id!==q.id)}:b.id===target?{...b,questions:[...b.questions,q]}:b));setActive(target);setSelected(q.id)};
 const duplicate=()=>{if(!q||!block||count>=MAX_QUESTIONS)return;const v={...q,id:newId(),options:[...q.options]};const next=[...block.questions];next.splice(qi+1,0,v);updateBlock(block.id,{questions:next});setSelected(v.id)};
 async function upload(f:File,id:string,field:"image"|"answerImage"){setErr("");try{const bitmap=await createImageBitmap(f);const c=document.createElement("canvas");const ratio=Math.min(1,900/Math.max(bitmap.width,bitmap.height));c.width=Math.round(bitmap.width*ratio);c.height=Math.round(bitmap.height*ratio);c.getContext("2d")!.drawImage(bitmap,0,0,c.width,c.height);bitmap.close();let quality=.78;let data=c.toDataURL("image/jpeg",quality);while(data.length>180000&&quality>.2){quality-=.1;data=c.toDataURL("image/jpeg",quality)}if(data.length>180000)throw Error();updateQuestion(id,{[field]:data})}catch{setErr("Не удалось загрузить изображение.")}}
 function exportBlocks(){const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([JSON.stringify({version:2,blocks},null,2)],{type:"application/json"}));a.download="quiz-blocks.json";a.click();URL.revokeObjectURL(a.href)}
 async function importFile(f:File){try{const next=importQuiz(JSON.parse(await f.text()));if(blocks.length&&!confirm("Заменить текущие блоки содержимым файла?"))return;setBlocks(next);selectBlock(next[0]?.id??"");setErr("")}catch(e){setErr(e instanceof Error?e.message:"Неверный JSON.")}}
 return <div className="block-editor">
  <div className="block-editor-sidebar">
   <div className="sectionhead"><h3>Блоки <span className="pill">{blocks.length}</span></h3><button className="btn iconbtn" disabled={busy||blocks.length>=MAX_BLOCKS} onClick={addBlock} aria-label="Добавить блок" title="Добавить блок"><Plus size={19}/></button></div>
   <div className="block-list">{blocks.map((b,i)=><button key={b.id} type="button" className={"block-listitem "+(block?.id===b.id?"selected":"")} onClick={()=>selectBlock(b.id)}><span className="block-number">{String(i+1).padStart(2,"0")}</span><span className="block-list-text"><strong>{b.title.trim()||"Без названия"}</strong><small>{b.questions.length} вопр.{!b.questions.length?" · пустой":""}</small></span><FolderOpen size={17}/></button>)}</div>
   {!blocks.length&&<p className="muted">Создай первый блок для квиза.</p>}
   {block&&<><div className="sectionhead questions-heading"><h3>Вопросы <span className="pill">{block.questions.length}</span></h3><button className="btn iconbtn" onClick={addQuestion} disabled={busy||count>=MAX_QUESTIONS} title="Добавить вопрос" aria-label="Добавить вопрос"><Plus size={19}/></button></div><div className="questions-list">{block.questions.map((v,i)=><button className={"qlistitem "+(q?.id===v.id?"selected":"")} key={v.id} onClick={()=>setSelected(v.id)}><span>{String(i+1).padStart(2,"0")}</span><span>{v.text||"Новый вопрос"}</span></button>)}</div>{!block.questions.length&&<button className="btn secondary block-add" disabled={busy||count>=MAX_QUESTIONS} onClick={addQuestion}><Plus size={16}/> Добавить вопрос</button>}</>}
   <div className="editor-tools"><label className="btn secondary filebtn"><Upload size={16}/> Импорт JSON<input type="file" accept=".json,application/json" onChange={e=>{if(e.target.files?.[0])importFile(e.target.files[0]);e.target.value=""}}/></label><button className="btn secondary" onClick={exportBlocks}><Download size={16}/> Экспорт JSON</button><small className="muted">{count} / {MAX_QUESTIONS} вопросов</small></div>
  </div>
  <div className="editor-main">
   {block?<><div className="block-settings"><div className="sectionhead"><div><span className="eyebrow block-eyebrow">БЛОК {bi+1} ИЗ {blocks.length}</span><h3>Настройки блока</h3></div><div className="editor-icon-actions"><button className={iconClass} disabled={busy||bi===0} title="Переместить блок вверх" aria-label="Переместить блок вверх" onClick={()=>setBlocks(prev=>shiftItem(prev,bi,bi-1))}><ArrowUp size={17}/></button><button className={iconClass} disabled={busy||bi===blocks.length-1} title="Переместить блок вниз" aria-label="Переместить блок вниз" onClick={()=>setBlocks(prev=>shiftItem(prev,bi,bi+1))}><ArrowDown size={17}/></button><button className="btn danger iconbtn" disabled={busy} title="Удалить блок" aria-label="Удалить блок" onClick={deleteBlock}><Trash2 size={17}/></button></div></div><label className="field">Название блока<input value={block.title} maxLength={80} placeholder="Например, Кино и сериалы" onChange={e=>updateBlock(block.id,{title:e.target.value})}/></label><small className="muted">Блоки и вопросы идут по порядку. Пустые блоки пропускаются.</small></div>
   {q?<><div className="sectionhead question-editor-head"><div><span className="muted">{block.title||"Без названия"}</span><h3>Вопрос {qi+1} / {block.questions.length}</h3></div><div className="editor-icon-actions"><button className={iconClass} disabled={busy||qi===0} title="Вопрос вверх" aria-label="Вопрос вверх" onClick={()=>updateBlock(block.id,{questions:shiftItem(block.questions,qi,qi-1)})}><ArrowUp size={17}/></button><button className={iconClass} disabled={busy||qi===block.questions.length-1} title="Вопрос вниз" aria-label="Вопрос вниз" onClick={()=>updateBlock(block.id,{questions:shiftItem(block.questions,qi,qi+1)})}><ArrowDown size={17}/></button><button className={iconClass} disabled={busy||count>=MAX_QUESTIONS} title="Дублировать вопрос" aria-label="Дублировать вопрос" onClick={duplicate}><Copy size={16}/></button><button className="btn danger iconbtn" disabled={busy} title="Удалить вопрос" aria-label="Удалить вопрос" onClick={deleteQuestion}><Trash2 size={17}/></button></div></div>
    {blocks.length>1&&<label className="field">Переместить в блок<select value={block.id} onChange={e=>moveQuestion(e.target.value)}>{blocks.map(b=><option key={b.id} value={b.id}>{b.title||"Без названия"}</option>)}</select></label>}
    <label className="field">Текст вопроса<textarea value={q.text} maxLength={350} rows={3} placeholder="Напиши вопрос" onChange={e=>updateQuestion(q.id,{text:e.target.value})}/></label>
    <div className="field">Картинка к вопросу <span className="muted">(необязательно)</span>{q.image&&<div className="image-edit"><img className="qimage" src={q.image} alt="Иллюстрация к вопросу"/><button className={iconClass} title="Удалить изображение" aria-label="Удалить изображение" onClick={()=>updateQuestion(q.id,{image:""})}><X size={16}/></button></div>}<div className="image-actions"><label className="btn secondary filebtn"><ImagePlus size={16}/> Загрузить<input type="file" accept="image/*" onChange={e=>{if(e.target.files?.[0])upload(e.target.files[0],q.id,"image");e.target.value=""}}/></label><input aria-label="Ссылка на изображение" placeholder="HTTPS-ссылка на картинку" value={q.image.startsWith("data:")?"":q.image} onChange={e=>updateQuestion(q.id,{image:e.target.value})}/></div></div>
    <div className="field">Варианты ответов <span className="muted">Отметь правильный</span><div className="answer-edit">{q.options.map((o,i)=><div className="answer-edit-row" key={i}><span className={"mini-shape "+colors[i]}>{shapes[i]}</span><input value={o} maxLength={180} onChange={e=>updateQuestion(q.id,{options:q.options.map((v,j)=>i===j?e.target.value:v)})} placeholder={"Вариант "+letters[i]}/><button type="button" aria-label={"Правильный ответ "+letters[i]} className={"correct-button "+(q.correct===i?"checked":"")} onClick={()=>updateQuestion(q.id,{correct:i})}><Check size={21}/></button></div>)}</div></div>
    <div className="answer-details"><div className="sectionhead"><h3>Правильный ответ</h3><span className="pill">После раскрытия</span></div><label className="field">Пояснение к ответу<textarea rows={3} value={q.explanation} placeholder="Появится после раскрытия ответа" maxLength={500} onChange={e=>updateQuestion(q.id,{explanation:e.target.value})}/></label><div className="field">Картинка правильного ответа <span className="muted">(необязательно)</span>{q.answerImage&&<div className="image-edit"><img className="qimage" src={q.answerImage} alt="Иллюстрация правильного ответа"/><button className={iconClass} title="Удалить картинку ответа" aria-label="Удалить картинку ответа" onClick={()=>updateQuestion(q.id,{answerImage:""})}><X size={16}/></button></div>}<div className="image-actions"><label className="btn secondary filebtn"><ImagePlus size={16}/> Загрузить<input type="file" accept="image/*" onChange={e=>{if(e.target.files?.[0])upload(e.target.files[0],q.id,"answerImage");e.target.value=""}}/></label><input aria-label="Ссылка на изображение ответа" placeholder="HTTPS-ссылка на картинку ответа" value={q.answerImage.startsWith("data:")?"":q.answerImage} onChange={e=>updateQuestion(q.id,{answerImage:e.target.value})}/></div></div></div>
   </>:<div className="block-empty"><ListChecks size={36}/><h3>В блоке пока нет вопросов</h3><p>Добавь первый вопрос или перенеси его из другого блока.</p><button className="btn primary" disabled={busy||count>=MAX_QUESTIONS} onClick={addQuestion}><Plus size={18}/> Добавить вопрос</button></div>}
   </>:<div className="block-empty"><FolderOpen size={40}/><h3>Создай первый блок</h3><p>Раздели вопросы по темам или раундам.</p><button className="btn primary" onClick={addBlock} disabled={busy}><Plus size={18}/> Создать блок</button></div>}
   {err&&<div className="error">{err}</div>}
   {onSave&&<button className="btn primary save-blocks" disabled={busy||count===0} onClick={onSave}><Check size={18}/> Сохранить блоки и вопросы</button>}
  </div>
 </div>
}
