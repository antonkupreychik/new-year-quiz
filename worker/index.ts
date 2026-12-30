import { GET, POST } from "./game";
import { handleMedia, STORAGE_CAP } from "./media";
interface Env { DB: D1Database; ASSETS: Fetcher }
export default {
 async fetch(request:Request, env:Env):Promise<Response> {
   const url=new URL(request.url);
   if(url.pathname==="/api/health" && request.method==="GET"){
     try {
       await env.DB.prepare("SELECT 1 FROM rooms LIMIT 1").first();
       await env.DB.prepare("SELECT 1 FROM quiz_media LIMIT 1").first();
       return Response.json({status:"ok",database:"ready",gameProtocol:2,mediaLimitBytes:STORAGE_CAP},{headers:{"Cache-Control":"no-store"}});
     } catch {
       return Response.json({status:"unavailable",database:"not_ready"},{status:503,headers:{"Cache-Control":"no-store"}});
     }
   }
   if(url.pathname==="/api/media"||url.pathname.startsWith("/api/media/"))return handleMedia(request,env.DB);
   if(url.pathname==="/api/game"){
     if(request.method==="GET")return GET(request,env.DB);
     if(request.method==="POST")return POST(request,env.DB);
     return new Response("Method not allowed",{status:405});
   }
   if(url.pathname.startsWith("/api/"))return new Response("Not found",{status:404});
   return env.ASSETS.fetch(request);
 }
};

