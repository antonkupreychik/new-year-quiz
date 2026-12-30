import { MEDIA_CHUNK, MAX_IMAGE_BYTES, MAX_VIDEO_BYTES, VIDEO_TYPES, IMAGE_TYPES } from "../src/media.ts";
// Leave headroom below the D1 Free per-database limit for rooms, indexes and SQLite overhead.
export const STORAGE_CAP = 400 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
type Media = {id:string;upload_token:string;mime:string;size:number;completed:number;created:number};
const error = (message:string,status=400)=>Response.json({error:message},{status,headers:{"Cache-Control":"no-store"}});
const success = (data:unknown={ok:true})=>Response.json(data,{headers:{"Cache-Control":"no-store"}});
const readMedia=(db:D1Database,id:string)=>db.prepare("SELECT * FROM quiz_media WHERE id=?").bind(id).first<Media>();
function signature(bytes:Uint8Array,mime:string){
  const str=(from:number,to:number)=>String.fromCharCode(...bytes.subarray(from,to));
  if(mime==="video/mp4"||mime==="video/quicktime")return bytes.length>=12&&str(4,8)==="ftyp";
  if(mime==="video/webm")return bytes[0]===0x1a&&bytes[1]===0x45&&bytes[2]===0xdf&&bytes[3]===0xa3;
  if(mime==="image/jpeg")return bytes[0]===0xff&&bytes[1]===0xd8&&bytes[2]===0xff;
  if(mime==="image/png")return bytes[0]===0x89&&str(1,4)==="PNG";
  if(mime==="image/webp")return str(0,4)==="RIFF"&&str(8,12)==="WEBP";
  return false;
}
function getRange(header:string|null,size:number):{start:number;end:number;partial:boolean}|null{
  if(!header)return {start:0,end:size-1,partial:false};
  const m=/^bytes=(\d*)-(\d*)$/.exec(header.trim());if(!m||(!m[1]&&!m[2]))return null;
  let start:number,end:number;
  if(!m[1]){const suffix=Number(m[2]);if(!Number.isSafeInteger(suffix)||suffix<1)return null;start=Math.max(0,size-suffix);end=size-1;}
  else{start=Number(m[1]);end=m[2]?Math.min(size-1,Number(m[2])):size-1;}
  if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||start>=size||end<start)return null;
  return {start,end,partial:true};
}
// D1 represents BLOB results as large JS number arrays. Request only the
// necessary byte slice as hex; the SQL engine handles the expensive conversion.
const READ_SLICE=512*1024;
const VIDEO_RANGE_LIMIT=1024*1024;
function bytesFromHex(hex:string):Uint8Array{
  const native=(Uint8Array as typeof Uint8Array&{fromHex?:(value:string)=>Uint8Array}).fromHex;
  if(native)return native.call(Uint8Array,hex);
  const bytes=new Uint8Array(hex.length/2);
  for(let i=0;i<bytes.length;i++){
    const hi=hex.charCodeAt(2*i),lo=hex.charCodeAt(2*i+1);
    bytes[i]=((hi>57?hi-55:hi-48)<<4)|(lo>57?lo-55:lo-48);
  }
  return bytes;
}
async function streamMedia(req:Request,db:D1Database,m:Media){
  if(!m.completed)return error("Файл ещё не загружен.",404);
  const r=getRange(req.headers.get("range"),m.size);
  if(!r)return new Response(null,{status:416,headers:{"Content-Range":"bytes */"+m.size,"Accept-Ranges":"bytes"}});
  // Browsers ask for bytes=N- when streaming. Serve bounded chunks instead
  // of putting a whole large video into one Free-plan Worker invocation.
  if(r.partial&&VIDEO_TYPES.includes(m.mime)&&/^bytes=\d+-$/.test(req.headers.get("range")?.trim()||""))
    r.end=Math.min(r.end,r.start+VIDEO_RANGE_LIMIT-1);
  const headers=new Headers({"Content-Type":m.mime,"Content-Length":String(r.end-r.start+1),"Accept-Ranges":"bytes","Cache-Control":"private, max-age=86400, immutable","X-Content-Type-Options":"nosniff","Content-Disposition":"inline","Referrer-Policy":"no-referrer"});
  if(r.partial)headers.set("Content-Range",`bytes ${r.start}-${r.end}/${m.size}`);
  if(req.method==="HEAD")return new Response(null,{status:r.partial?206:200,headers});
  let offset=r.start;
  const stream=new ReadableStream<Uint8Array>({
    async pull(controller){
      if(offset>r.end){controller.close();return;}
      try{
        const part=Math.floor(offset/MEDIA_CHUNK),from=offset-part*MEDIA_CHUNK;
        const count=Math.min(READ_SLICE,MEDIA_CHUNK-from,r.end-offset+1);
        const row=await db.prepare("SELECT hex(substr(data,?,?)) AS hex_data FROM quiz_media_chunks WHERE media_id=? AND part=?").bind(from+1,count,m.id,part).first<{hex_data:string}>();
        if(!row||row.hex_data.length!==count*2)throw Error("Missing media part");
        const bytes=bytesFromHex(row.hex_data);
        controller.enqueue(bytes);offset+=bytes.length;
        if(offset>r.end)controller.close();
      }catch(e){console.error("quiz.media_stream_error",{mediaId:m.id,offset,message:e instanceof Error?e.message:"Stream error"});controller.error(e);}
    }
  });
  return new Response(stream,{status:r.partial?206:200,headers});
}
export async function handleMedia(req:Request,db:D1Database):Promise<Response>{
 try{
  const parts=new URL(req.url).pathname.split("/").filter(Boolean),method=req.method;
  if(parts.length===2&&method==="POST"){
    const raw=await req.text();if(raw.length>512)return error("Неверные параметры файла.",413);
    const b=JSON.parse(raw),mime=String(b.mime||""),size=Number(b.size),max=VIDEO_TYPES.includes(mime)?MAX_VIDEO_BYTES:IMAGE_TYPES.includes(mime)?MAX_IMAGE_BYTES:0;
    if(!max||!Number.isSafeInteger(size)||size<1||size>max)return error("Неподдерживаемый формат или размер файла.",413);
    // Incomplete uploads expire, and a hard storage budget prevents unlimited reservations.
    await db.prepare("DELETE FROM quiz_media WHERE completed=0 AND created<?").bind(Date.now()-86400000).run();
    const id=crypto.randomUUID(),token=crypto.randomUUID()+crypto.randomUUID();
    const inserted=await db.prepare("INSERT INTO quiz_media(id,upload_token,mime,size,created) SELECT ?,?,?,?,? WHERE COALESCE((SELECT SUM(size) FROM quiz_media),0)+?<=?").bind(id,token,mime,size,Date.now(),size,STORAGE_CAP).run();
    if(!inserted.meta.changes)return error("Хранилище квиза заполнено. Используй короткие ролики или HTTPS-ссылку.",507);
    return success({id,token,url:"/api/media/"+id});
  }
  const id=parts[2];if(!id||!UUID.test(id)||parts.length>4)return error("Файл не найден.",404);
  const m=await readMedia(db,id);if(!m)return error("Файл не найден.",404);
  if(parts.length===3&&(method==="GET"||method==="HEAD"))return streamMedia(req,db,m);
  if(req.headers.get("x-upload-token")!==m.upload_token)return error("Нет доступа к загрузке.",403);
  if(parts.length===3&&method==="DELETE"){
    if(m.completed)return error("Завершённый файл сохраняется для квизов.",409);
    await db.prepare("DELETE FROM quiz_media WHERE id=? AND completed=0").bind(id).run();return success();
  }
  if(parts[3]==="finish"&&method==="POST"){
    if(m.completed)return success({url:"/api/media/"+id});
    const agg=await db.prepare("SELECT COUNT(*) AS n,COALESCE(SUM(length(data)),0) AS bytes FROM quiz_media_chunks WHERE media_id=?").bind(id).first<{n:number;bytes:number}>();
    if(!agg||agg.n!==Math.ceil(m.size/MEDIA_CHUNK)||agg.bytes!==m.size)return error("Видео загружено не полностью.",409);
    await db.prepare("UPDATE quiz_media SET completed=1 WHERE id=?").bind(id).run();return success({url:"/api/media/"+id});
  }
  if(method==="PUT"&&parts.length===4&&/^\d+$/.test(parts[3])){
    if(m.completed)return error("Файл уже загружен.",409);
    const part=Number(parts[3]),expected=Math.min(MEDIA_CHUNK,m.size-part*MEDIA_CHUNK);
    if(!Number.isSafeInteger(part)||part<0||expected<=0)return error("Неверный номер части.");
    const declared=req.headers.get("content-length");if(declared&&Number(declared)!==expected)return error("Неверный размер части.",413);
    const data=await req.arrayBuffer();if(data.byteLength!==expected)return error("Неверный размер части.",413);
    if(part===0&&!signature(new Uint8Array(data),m.mime))return error("Формат файла не соответствует расширению.");
    await db.prepare("INSERT OR REPLACE INTO quiz_media_chunks(media_id,part,data) SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM quiz_media WHERE id=? AND completed=0)").bind(id,part,data,id).run();
    return success();
  }
  return error("Неподдерживаемый запрос.",405);
 }catch(e){console.error("quiz.media_error",{method:req.method,message:e instanceof Error?e.message.slice(0,300):"Unknown error"});return error("Не удалось обработать медиафайл. Попробуй ещё раз.",503);}
}

