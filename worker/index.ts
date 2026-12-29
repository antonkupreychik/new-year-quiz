import { GET, POST } from "./game";
interface Env { DB: D1Database; ASSETS: Fetcher }
export default {
 async fetch(request:Request, env:Env):Promise<Response> {
   const url=new URL(request.url);
   if(url.pathname==="/api/game"){
     if(request.method==="GET")return GET(request,env.DB);
     if(request.method==="POST")return POST(request,env.DB);
     return new Response("Method not allowed",{status:405});
   }
   if(url.pathname.startsWith("/api/"))return new Response("Not found",{status:404});
   return env.ASSETS.fetch(request);
 }
};
