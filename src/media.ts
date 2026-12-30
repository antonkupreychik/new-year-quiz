export const MEDIA_CHUNK = 1024 * 1024;
export const MAX_VIDEO_BYTES = 20 * 1024 * 1024;
export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
export const MEDIA_PATH = /^\/api\/media\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const VIDEO_TYPES = ["video/mp4","video/webm","video/quicktime"];
export const IMAGE_TYPES = ["image/jpeg","image/png","image/webp"];
export function mediaType(file:File):string {
  if(VIDEO_TYPES.includes(file.type))return file.type;
  const name=file.name.toLowerCase();
  return name.endsWith(".mp4")?"video/mp4":name.endsWith(".webm")?"video/webm":name.endsWith(".mov")?"video/quicktime":file.type;
}
async function responseJSON(res:Response) {
  const data=await res.json().catch(()=>({error:"Сервер не ответил на загрузку."})) as {error?:string;id?:string;token?:string;url?:string};
  if(!res.ok)throw Error(data.error||"Не удалось загрузить файл.");
  return data;
}
export async function uploadMedia(blob:Blob,mime:string,onProgress:(value:number)=>void):Promise<string> {
  const max=VIDEO_TYPES.includes(mime)?MAX_VIDEO_BYTES:MAX_IMAGE_BYTES;
  if(!VIDEO_TYPES.includes(mime)&&!IMAGE_TYPES.includes(mime))throw Error("Поддерживаются MP4, WebM, MOV, JPEG, PNG и WebP.");
  if(blob.size<1||blob.size>max)throw Error(VIDEO_TYPES.includes(mime)?"Видео должно быть не больше 20 МБ. Обрежь ролик перед загрузкой.":"Изображение должно быть не больше 2 МБ.");
  const init=await responseJSON(await fetch("/api/media",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({mime,size:blob.size})}));
  if(!init.id||!init.token||!init.url)throw Error("Не удалось начать загрузку.");
  const url=init.url,headers={"x-upload-token":init.token};
  try {
    for(let start=0,part=0;start<blob.size;start+=MEDIA_CHUNK,part++){
      const chunk=blob.slice(start,Math.min(start+MEDIA_CHUNK,blob.size));
      const send=()=>fetch(url+"/"+part,{method:"PUT",headers,body:chunk});
      // PUT of the same chunk is idempotent; retry one lost connection.
      let res:Response;try{res=await send()}catch{res=await send()}
      if(!res.ok)await responseJSON(res);
      onProgress(Math.min(99,Math.round((start+chunk.size)*100/blob.size)));
    }
    const finish=()=>fetch(url+"/finish",{method:"POST",headers});
    let completed:Response;try{completed=await finish()}catch{completed=await finish()}
    await responseJSON(completed);
    onProgress(100);return url;
  }catch(e){
    // Only delete unfinished uploads; completed files may already be referenced.
    try{await fetch(url,{method:"DELETE",headers})}catch{}
    throw e;
  }
}
