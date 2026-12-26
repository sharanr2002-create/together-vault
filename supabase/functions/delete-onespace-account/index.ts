import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const corsHeaders={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, x-supabase-api-version, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const reply=(status:number,body:Record<string,unknown>)=>new Response(JSON.stringify(body),{status,headers:{...corsHeaders,"Content-Type":"application/json"}});
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:corsHeaders});
 if(req.method!=="POST")return reply(405,{error:"Method not allowed"});
 try{
  const url=Deno.env.get("SUPABASE_URL"),anonKey=Deno.env.get("SUPABASE_ANON_KEY"),serviceKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if(!url||!anonKey||!serviceKey)return reply(500,{error:"Account deletion service is not configured."});
  const authorization=req.headers.get("Authorization");if(!authorization?.startsWith("Bearer "))return reply(401,{error:"Please sign in again."});
  const userClient=createClient(url,anonKey,{global:{headers:{Authorization:authorization}},auth:{persistSession:false,autoRefreshToken:false}});
  const {data:userData,error:userError}=await userClient.auth.getUser();if(userError||!userData.user)return reply(401,{error:"Your session is invalid. Sign in again."});
  const admin=createClient(url,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:owned,error:ownedError}=await admin.from("vaults").select("id,name").eq("owner_id",userData.user.id);if(ownedError)throw ownedError;
  if(owned?.length){const names=owned.map(x=>x.name).filter(Boolean).join(", ");return reply(409,{error:"Transfer ownership of every workspace you own before deleting your account"+(names?": "+names:".")+" Open Account details → View workspace members → Make owner."})}
  // Membership/profile/request rows cascade. Shared content and Storage remain; attribution FKs are SET NULL.
  const {error:deleteError}=await admin.auth.admin.deleteUser(userData.user.id);if(deleteError)throw deleteError;
  return reply(200,{success:true});
 }catch(error){return reply(500,{error:error instanceof Error?error.message:"Account deletion failed."})}
});
