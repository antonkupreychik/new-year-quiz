export type Question={id:string;text:string;image:string;answerImage:string;video?:string;answerVideo?:string;options:string[];correct:number;explanation:string};
export type QuizBlock={id:string;title:string;questions:Question[]};
export type BlockProgress={id:string;title:string;index:number;total:number;questionIndex:number;questionTotal:number};
export const MAX_BLOCKS=20, MAX_QUESTIONS=60;
export const newId=()=>globalThis.crypto?.randomUUID?.()??"id-"+Date.now().toString(36)+"-"+Math.random().toString(36).slice(2);
export const blankQuestion=():Question=>({id:newId(),text:"",options:["","","",""],correct:0,image:"",answerImage:"",video:"",answerVideo:"",explanation:""});
export const blankBlock=(title="Новый блок"):QuizBlock=>({id:newId(),title,questions:[]});
export function fromLegacyQuestions(questions:(Omit<Question,"id"|"answerImage">&{id?:string;answerImage?:string})[]):QuizBlock[]{
 return [{id:"legacy-block",title:"Основной блок",questions:questions.map((q,i)=>({id:q.id||"legacy-q-"+i,text:q.text,image:q.image||"",answerImage:q.answerImage||"",video:q.video||"",answerVideo:q.answerVideo||"",options:q.options,correct:q.correct,explanation:q.explanation||""}))}];
}
export const flattenBlocks=(blocks:QuizBlock[])=>blocks.flatMap(block=>block.questions);
export const playableBlocks=(blocks:QuizBlock[])=>blocks.filter(block=>block.questions.length>0);
export function questionAt(blocks:QuizBlock[], index:number):{question:Question;block:BlockProgress}|null{
 if(index<0)return null;
 const playable=playableBlocks(blocks);let remaining=index;
 for(let i=0;i<playable.length;i++){
   const b=playable[i];
   if(remaining<b.questions.length)return {question:b.questions[remaining],block:{id:b.id,title:b.title,index:i,total:playable.length,questionIndex:remaining,questionTotal:b.questions.length}};
   remaining-=b.questions.length;
 }
 return null;
}
export function shiftItem<T>(items:T[],from:number,to:number):T[]{
 if(from<0||to<0||from>=items.length||to>=items.length||from===to)return items;
 const copy=[...items];const [item]=copy.splice(from,1);copy.splice(to,0,item);return copy;
}
