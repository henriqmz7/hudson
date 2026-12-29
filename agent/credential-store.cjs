// iMile credentials stay local, encrypted with Windows safeStorage.
// The legacy file is used only for migration from prior Agent versions.
const fs=require('node:fs');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
function createStore({dir,bases,safeStorage,readLegacy,platform=process.platform,files=fs}){
 const file=path.join(dir,'credentials.safestorage');
 const legacy=path.join(dir,'credentials.dpapi');
 let entries=Object.create(null), blocked=false;
 function available(){try{return platform==='win32'&&safeStorage?.isEncryptionAvailable();}catch{return false;}}
 function normalize(data){
  if(!data||typeof data!=='object'||Array.isArray(data))throw Error('Formato inválido');
  const out=Object.create(null);
  for(const base of bases){
   if(!Object.hasOwn(data,base))continue;
   const value=data[base];
   if(!value||typeof value.account!=='string'||!value.account||value.account.length>256||typeof value.password!=='string'||!value.password||value.password.length>512)throw Error('Formato inválido');
   out[base]={account:value.account,password:value.password};
  }
  return out;
 }
 function write(next){
  if(blocked||!available())return false;
  const temp=path.join(dir,'credentials-'+randomUUID()+'.tmp');
  try{
   const encrypted=safeStorage.encryptString(JSON.stringify(next));
   files.mkdirSync(dir,{recursive:true});
   files.writeFileSync(temp,encrypted,{mode:0o600,flag:'wx'});
   files.renameSync(temp,file);
   entries=next;
   return true;
  }catch{return false;}
  finally{try{files.unlinkSync(temp);}catch{}}
 }
 function removeLegacy(){
  try{if(files.existsSync(legacy))files.unlinkSync(legacy);return true;}catch{return false;}
 }
 if(files.existsSync(file)){
  try{
   if(!available())throw Error('Proteção indisponível');
   entries=normalize(JSON.parse(safeStorage.decryptString(files.readFileSync(file))));
   // A previous migration may have left the encrypted original behind.
   removeLegacy();
  }catch{blocked=true;}
 }else if(files.existsSync(legacy)){
  try{
   entries=normalize(JSON.parse(readLegacy(files.readFileSync(legacy,'utf8'))));
   // Preserve legacy data until encrypted migration has succeeded.
   if(write(entries))removeLegacy();
  }catch{blocked=true;}
 }
 return {
  get(base){return bases.includes(base)&&Object.hasOwn(entries,base)?{...entries[base]}:null;},
  remember(base,credentials){
   if(!bases.includes(base))return false;
   let next={...entries};
   try{if(credentials)next=normalize({...next,[base]:credentials});else delete next[base];}catch{return false;}
   if(!write(next))return false;
   return removeLegacy();
  }
 };
}
module.exports={createStore};