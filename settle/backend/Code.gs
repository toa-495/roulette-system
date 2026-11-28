/**
 * みんなの精算 - independent Google Apps Script web API (v1)
 * Database: dedicated spreadsheet, unrelated to the roulette application.
 *
 * Deploy: Extensions > Apps Script (from the dedicated spreadsheet);
 * paste this file, deploy Web app: execute as owner, access Anyone.
 * The event passphrase is salted/iterated, never stored in plaintext.
 * The invitation URL contains a high-entropy bearer secret: keep it private.
 */
const SETTLE_DB_ID='15tPJPyLH2qgk6-g5NHjir2K-Gt7aI-glnop6AA4N7qo';
const SETTLE_FRONT_URL='https://toa-495.github.io/roulette-system/settle/';
const SETTLE_VER=1;
const EXP_COLS=15;
const MAX_AMOUNT=100000000;
const MAX_MEMBERS=60;
const MAX_PHOTO_B64=2100000;

function doGet(){
  return json_({ok:true,data:{version:SETTLE_VER,service:'みんなの精算'},serverTime:Date.now()});
}
function doPost(e){
  let response;
  try {
    const data=JSON.parse((e&&e.postData&&e.postData.contents)||'{}');
    response=rpc(data);
  } catch(error){
    response={ok:false,code:error.code||'SERVER',message:String(error.message||error),serverTime:Date.now()};
  }
  return json_(response);
}
function json_(data){
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);
}
function rpc(body){
  try {
    body=body||{};
    const action=String(body.action||'');
    const payload=body.payload&&typeof body.payload==='object'?body.payload:{};
    const requestId=String(body.requestId||'').slice(0,100);
    const mutate=['event.create','member.add','expense.save','expense.delete'].includes(action);
    let data;
    if(mutate){
      if(!/^[a-zA-Z0-9_-]{8,100}$/.test(requestId))fail_('INVALID','リクエスト識別子が不正です。');
      data=withLock_(()=>{
        const previous=findRequest_(requestId);
        if(previous)return JSON.parse(previous[3]);
        let result;
        if(action==='event.create')result=createEvent_(payload);
        else if(action==='member.add')result=addMember_(payload);
        else if(action==='expense.save')result=saveExpense_(payload);
        else result=deleteExpense_(payload);
        append_('Requests',[requestId,String(payload.eventId||result.event?.id||''),action,JSON.stringify(result),Date.now()]);
        return result;
      });
    }else if(action==='event.join')data=joinEvent_(payload);
    else if(action==='event.state')data=eventState_(payload);
    else if(action==='receipt.get')data=getReceipt_(payload);
    else if(action==='ping')data={version:SETTLE_VER,service:'みんなの精算'};
    else fail_('NOT_FOUND','この操作には対応していません。');
    return {ok:true,data:data,serverTime:Date.now()};
  }catch(error){
    return {ok:false,code:error.code||'SERVER',message:String(error.message||error),serverTime:Date.now()};
  }
}
function fail_(code,message){const e=new Error(message);e.code=code;throw e;}
function withLock_(callback){
  const lock=LockService.getScriptLock();
  lock.waitLock(25000);
  try{return callback();}finally{lock.releaseLock();}
}
function spreadsheet_(){return SpreadsheetApp.openById(SETTLE_DB_ID);}
function table_(name){
  const sheet=spreadsheet_().getSheetByName(name);
  if(!sheet)fail_('SETUP','データベースの「'+name+'」シートがありません。');
  return sheet;
}
function rows_(name){
  const sheet=table_(name);
  return sheet.getDataRange().getValues().slice(1).map((row,i)=>({row:i+2,value:row}));
}
function find_(name,id,column){
  column=column||0;
  return rows_(name).find(item=>String(item.value[column])===String(id))||null;
}
function findRequest_(requestId){const item=find_('Requests',requestId,0);return item?item.value:null;}
function safeCell_(value){
  if(typeof value==='string'&&/^[=+\-@]/.test(value))return "'"+value;
  return value;
}
function append_(name,record){
  table_(name).appendRow(record.map(safeCell_));
}
function update_(name,rowNumber,record){
  table_(name).getRange(rowNumber,1,1,record.length).setValues([record.map(safeCell_)]);
}
function random_(){return Utilities.getUuid().replace(/-/g,'')+Utilities.getUuid().replace(/-/g,'');}
function hash_(input){
  const bytes=Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,String(input),Utilities.Charset.UTF_8);
  return bytes.map(b=>('0'+(b&255).toString(16)).slice(-2)).join('');
}
function keyHash_(salt,phrase){
  let material=salt+':'+phrase;
  for(let i=0;i<1600;i++)material=hash_(material);
  return material;
}
function same_(a,b){
  a=String(a);b=String(b);
  if(a.length!==b.length)return false;
  let check=0;for(let i=0;i<a.length;i++)check|=a.charCodeAt(i)^b.charCodeAt(i);
  return check===0;
}
function text_(value,label,limit){
  const result=String(value===undefined||value===null?'':value).trim();
  if(!result||result.length>limit)fail_('INVALID',label+'を1〜'+limit+'文字で入力してください。');
  return result;
}
function amount_(value,label,zeroAllowed){
  const number=Number(value);
  if(!Number.isSafeInteger(number)||number<0||number>MAX_AMOUNT||(!zeroAllowed&&number===0))
    fail_('INVALID',label+'は'+(zeroAllowed?'0':'1')+'〜'+MAX_AMOUNT+'円の整数で入力してください。');
  return number;
}
function eventRow_(id){
  if(!/^[A-Z0-9]{10,16}$/.test(String(id||'')))fail_('NOT_FOUND','イベントIDを確認してください。');
  const found=find_('Events',id,0);
  if(!found)fail_('NOT_FOUND','イベントが見つかりません。');
  return found;
}
function authorized_(payload){
  const entry=eventRow_(payload.eventId);
  const secret=String(payload.invite||'');
  if(secret.length<45||!same_(entry.value[4],secret))fail_('ACCESS','イベントの招待URLか合言葉を確認してください。');
  return entry;
}
function meetingLink_(event){
  return SETTLE_FRONT_URL+'?event='+encodeURIComponent(event[0])+'&invite='+encodeURIComponent(event[4]);
}
function membersFor_(id){
  return rows_('Members').map(x=>x.value).filter(x=>x[1]===id&&String(x[4])!=='false')
    .map(x=>({id:String(x[0]),name:String(x[2]),createdAt:Number(x[3])}));
}
function publicEvent_(v){
  return {id:String(v[0]),title:String(v[1]),createdAt:Number(v[5]),updatedAt:Number(v[6]),
    inviteUrl:meetingLink_(v)};
}
function createEvent_(payload){
  const title=text_(payload.title,'イベント名',90);
  const phrase=String(payload.passphrase||'');
  if(phrase.length<6||phrase.length>100)fail_('INVALID','合言葉は6〜100文字にしてください。');
  if(!Array.isArray(payload.members)||payload.members.length<1||payload.members.length>MAX_MEMBERS)
    fail_('INVALID','最初のメンバーを1〜60人登録してください。');
  const names=payload.members.map(x=>text_(x,'メンバー名',40));
  if(new Set(names.map(x=>x.toLocaleLowerCase('ja'))).size!==names.length)fail_('INVALID','同じメンバー名があります。');
  let id;
  do{id=random_().slice(0,12).toUpperCase();}while(find_('Events',id,0));
  const invite=random_();
  const now=Date.now(),salt=random_().slice(0,40),secretHash=keyHash_(salt,phrase);
  append_('Events',[id,title,salt,secretHash,invite,now,now,1,'']);
  for(const name of names)append_('Members',['m_'+random_().slice(0,22),id,name,now,true]);
  audit_(id,'event.create',names[0],id,'イベント作成');
  const event=eventRow_(id).value;
  return {event:publicEvent_(event),invite:invite,members:membersFor_(id)};
}
function joinEvent_(payload){
  const item=eventRow_(payload.eventId);
  const v=item.value,code=String(payload.passphrase||'');
  const attempts=CacheService.getScriptCache(),key='settle_join_fail_'+v[0];
  const fails=Number(attempts.get(key)||0);
  if(fails>=15)fail_('RATE_LIMIT','合言葉の誤入力が続きました。10分後にお試しください。');
  if(code.length<6||!same_(keyHash_(String(v[2]),code),v[3])){
    attempts.put(key,String(fails+1),600);
    fail_('ACCESS','合言葉が違います。');
  }
  attempts.remove(key);
  return {event:publicEvent_(v),invite:String(v[4]),members:membersFor_(v[0])};
}
function eventState_(payload){
  const ev=authorized_(payload).value;
  const eventId=String(ev[0]);
  const members=membersFor_(eventId);
  const expenses=rows_('Expenses').map(x=>x.value)
    .filter(r=>r[1]===eventId&&!r[13]).map(publicExpense_)
    .sort((a,b)=>b.paidAt-a.paidAt||b.createdAt-a.createdAt);
  const audits=rows_('Audit').map(x=>x.value).filter(r=>r[1]===eventId)
    .slice(-35).reverse().map(a=>({action:a[2],actor:a[3],entityId:a[4],at:Number(a[5]),details:String(a[6])}));
  return {version:SETTLE_VER,event:publicEvent_(ev),members,expenses,
    summary:calculate_(members,expenses),audits,updatedAt:Number(ev[6])};
}
function publicExpense_(r){
  let shares;
  try{shares=JSON.parse(r[7]);}catch(error){shares={};}
  return {id:String(r[0]),eventId:String(r[1]),title:String(r[2]),paidAt:Number(r[3]),
    payerId:String(r[4]),mode:String(r[5]),total:Number(r[6]),shares,notes:String(r[8]||''),
    receipt:!!r[9],revision:Number(r[10]),createdAt:Number(r[11]),updatedAt:Number(r[12]),
    actorName:String(r[14]||'')};
}
function calculate_(members,expenses){
  const map={};
  members.forEach(m=>{map[m.id]={id:m.id,name:m.name,paid:0,owed:0,balance:0};});
  let total=0;
  for(const x of expenses){
    total+=x.total;
    if(!map[x.payerId])map[x.payerId]={id:x.payerId,name:'退会メンバー',paid:0,owed:0,balance:0};
    map[x.payerId].paid+=x.total;
    Object.keys(x.shares).forEach(id=>{
      if(!map[id])map[id]={id,name:'退会メンバー',paid:0,owed:0,balance:0};
      map[id].owed+=Number(x.shares[id])||0;
    });
  }
  const balances=Object.keys(map).map(k=>{const x=map[k];x.balance=x.paid-x.owed;return x;});
  const creditors=balances.filter(x=>x.balance>0).map(x=>({name:x.name,left:x.balance})).sort((a,b)=>b.left-a.left);
  const debtors=balances.filter(x=>x.balance<0).map(x=>({name:x.name,left:-x.balance})).sort((a,b)=>b.left-a.left);
  let i=0,j=0;const transfers=[];
  while(i<debtors.length&&j<creditors.length){
    const amount=Math.min(debtors[i].left,creditors[j].left);
    if(amount>0)transfers.push({from:debtors[i].name,to:creditors[j].name,amount});
    debtors[i].left-=amount;creditors[j].left-=amount;
    if(!debtors[i].left)i++;
    if(!creditors[j].left)j++;
  }
  return {total,balances,transfers,count:expenses.length};
}
function actor_(payload,members){
  const raw=String(payload.actorId||'');
  return members.find(m=>m.id===raw)?.name||'参加者';
}
function audit_(eventId,action,actor,entityId,details){
  append_('Audit',['a_'+random_().slice(0,22),eventId,action,actor,entityId,Date.now(),details]);
}
function bump_(event){
  event.value[6]=Date.now();
  event.value[7]=Number(event.value[7]||0)+1;
  update_('Events',event.row,event.value.slice(0,9));
}
function addMember_(payload){
  const event=authorized_(payload),id=event.value[0];
  const current=membersFor_(id);
  if(current.length>=MAX_MEMBERS)fail_('INVALID','メンバーは最大60人です。');
  const name=text_(payload.name,'メンバー名',40);
  if(current.some(m=>m.name.toLocaleLowerCase('ja')===name.toLocaleLowerCase('ja')))fail_('INVALID','同じ名前が登録済みです。');
  const member={id:'m_'+random_().slice(0,22),name,createdAt:Date.now()};
  append_('Members',[member.id,id,member.name,member.createdAt,true]);
  audit_(id,'member.add',actor_(payload,current),member.id,name+'を追加');
  bump_(event);
  return {member};
}
function exactShare_(all,expense){
  const map={};
  if(expense.mode==='equal'){
    if(!Array.isArray(expense.shareIds)||!expense.shareIds.length)fail_('INVALID','負担する人を選んでください。');
    const ids=Array.from(new Set(expense.shareIds.map(String)));
    if(ids.length>MAX_MEMBERS||ids.some(id=>!all.has(id)))fail_('INVALID','負担メンバーを確認してください。');
    const base=Math.floor(expense.total/ids.length),rest=expense.total%ids.length;
    ids.forEach((id,i)=>{map[id]=base+(i<rest?1:0);});
  }else if(expense.mode==='custom'){
    if(!expense.shares||typeof expense.shares!=='object'||Array.isArray(expense.shares))
      fail_('INVALID','各自の負担額を指定してください。');
    for(const id of Object.keys(expense.shares)){
      if(!all.has(id))fail_('INVALID','メンバーが見つかりません。');
      map[id]=amount_(expense.shares[id],'負担額',true);
    }
    if(Object.values(map).reduce((a,b)=>a+b,0)!==expense.total)
      fail_('INVALID','各自の負担の合計と支払総額が一致していません。');
  }else fail_('INVALID','負担方式を確認してください。');
  if(!Object.values(map).some(amount=>amount>0))
    fail_('INVALID','負担金額を入力してください。');
  return map;
}
function photo_(payload,eventRow,oldId,expenseId){
  if(!Object.prototype.hasOwnProperty.call(payload,'photo'))return oldId;
  const data=payload.photo;
  if(data===null || data===''){
    return '';
  }
  if(typeof data!=='string'||data.length>MAX_PHOTO_B64||!/^[A-Za-z0-9+/]+={0,2}$/.test(data))
    fail_('INVALID','レシート画像が大きすぎるか形式が不正です（最大約1.5MB）。');
  const bytes=Utilities.base64Decode(data);
  if(bytes.length>1500000)fail_('INVALID','画像を小さくして再度お試しください。');
  const kind=String(payload.photoMime||'image/jpeg');
  if(!['image/jpeg','image/png'].includes(kind))fail_('INVALID','JPEG・PNG画像のみ登録できます。');
  let folderId=String(eventRow.value[8]||''),folder;
  if(folderId){try{folder=DriveApp.getFolderById(folderId);}catch(error){}}
  if(!folder){
    folder=DriveApp.createFolder('みんなの精算_レシート_'+SETTLE_DB_ID);
    folderId=folder.getId();eventRow.value[8]=folderId;
  }
  const blob=Utilities.newBlob(bytes,kind,expenseId+'_'+Date.now()+(kind==='image/png'?'.png':'.jpg'));
  const file=folder.createFile(blob);
  return file.getId();
}
function saveExpense_(payload){
  const event=authorized_(payload),eventId=String(event.value[0]);
  const members=membersFor_(eventId),ids=new Set(members.map(m=>m.id));
  const title=text_(payload.title,'支出名',100);
  const payer=String(payload.payerId||'');
  if(!ids.has(payer))fail_('INVALID','立替者を選んでください。');
  const paidAt=Number(payload.paidAt);
  if(!Number.isFinite(paidAt)||paidAt<Date.UTC(2000,0,1)||paidAt>Date.now()+366*86400000)
    fail_('INVALID','支払日時が不正です。');
  const mode=String(payload.mode||'equal');
  const total=amount_(payload.total,'支払総額',false);
  const shares=exactShare_(ids,{mode,total,shareIds:payload.shareIds,shares:payload.shares});
  const notes=String(payload.notes||'').trim();
  if(notes.length>2500)fail_('INVALID','備考は2500文字以内にしてください。');
  const selectedId=String(payload.id||'');
  const existing=selectedId?find_('Expenses',selectedId,0):null;
  if(selectedId && (!existing||existing.value[1]!==eventId||existing.value[13]))fail_('NOT_FOUND','編集対象の支出がありません。');
  if(existing && Number(payload.revision)!==Number(existing.value[10]))fail_('CONFLICT','ほかの人が先に変更しました。更新してから編集してください。');
  const expenseId=existing?selectedId:'x_'+random_().slice(0,22);
  const now=Date.now();
  const oldReceipt=existing?String(existing.value[9]||''):'';
  // The record is only committed after a successful image upload.
  const newReceipt=photo_(payload,event,oldReceipt,expenseId);
  const actor=actor_(payload,members);
  const data=[expenseId,eventId,title,paidAt,payer,mode,total,JSON.stringify(shares),notes,
    newReceipt,existing?Number(existing.value[10])+1:1,existing?Number(existing.value[11]):now,now,'',actor];
  if(existing)update_('Expenses',existing.row,data);else append_('Expenses',data);
  if(oldReceipt && newReceipt!==oldReceipt)try{DriveApp.getFileById(oldReceipt).setTrashed(true);}catch(error){}
  audit_(eventId,existing?'expense.edit':'expense.create',actor,expenseId,title+' / '+total+'円');
  bump_(event);
  return {expense:publicExpense_(data)};
}
function deleteExpense_(payload){
  const event=authorized_(payload),id=String(payload.id||'');
  const found=find_('Expenses',id,0);
  if(!found||found.value[1]!==event.value[0]||found.value[13])fail_('NOT_FOUND','支出が見つかりません。');
  if(Number(payload.revision)!==Number(found.value[10]))fail_('CONFLICT','先に変更された支出です。更新してください。');
  found.value[13]=Date.now();found.value[12]=Date.now();
  found.value[10]=Number(found.value[10])+1;
  update_('Expenses',found.row,found.value.slice(0,EXP_COLS));
  const actor=actor_(payload,membersFor_(event.value[0]));
  audit_(event.value[0],'expense.delete',actor,id,String(found.value[2])+'を削除');
  bump_(event);
  return {deletedId:id};
}
function getReceipt_(payload){
  const event=authorized_(payload);
  const expense=find_('Expenses',String(payload.id||''),0);
  if(!expense||expense.value[1]!==event.value[0]||expense.value[13]||!expense.value[9])
    fail_('NOT_FOUND','レシートが見つかりません。');
  const file=DriveApp.getFileById(String(expense.value[9]));
  const blob=file.getBlob(),bytes=blob.getBytes();
  if(bytes.length>1500000)fail_('TOO_LARGE','画像が大きすぎて表示できません。');
  return {mime:blob.getContentType(),base64:Utilities.base64Encode(bytes)};
}
