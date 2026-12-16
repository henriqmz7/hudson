const {createHash}=require('node:crypto');
const {SUPABASE_URL,SUPABASE_KEY}={"SUPABASE_URL":"https://rxsqzksoplafrubdczmo.supabase.co","SUPABASE_KEY":"sb_publishable_FtInIcsDay6uoaFOEXe2KA_6QC215i-"};
module.exports=async(req,res)=>{
  res.setHeader('Cache-Control','private, no-store');
  if(req.method!=='POST')return res.status(405).end();
  const codigo=req.body?.codigo;
  if(typeof codigo!=='string'||!/^\d{10,11}$/.test(codigo))return res.status(401).end();
  try {
    const chave=createHash('sha256').update(codigo).digest('hex');
    const conta=JSON.parse(process.env.HUDSON_EQUIPE)[chave];
    if(!conta)return res.status(401).end();
    const r=await fetch(SUPABASE_URL+'/auth/v1/token?grant_type=password',{
      method:'POST',headers:{apikey:SUPABASE_KEY,'Content-Type':'application/json'},
      body:JSON.stringify(conta),redirect:'error',signal:AbortSignal.timeout(12000)
    });
    if(!r.ok)return res.status(r.status===429?429:r.status>=500?503:401).end();
    const {access_token,refresh_token}=await r.json();
    return res.status(200).json({access_token,refresh_token});
  } catch {return res.status(503).end();}
};
