// みんなの精算: independent frontend (does not import the roulette system).
const $=id=>document.getElementById(id);
const urlPattern=/^https:\/\/script\.google\.com\/(?:macros\/s\/|a\/macros\/[^/]+\/s\/)[A-Za-z0-9_-]+\/exec$/;
const GAS_URL=String(window.SETTLE_CONFIG?.GAS_URL||'').trim();
const configured=urlPattern.test(GAS_URL);
const STORE='minna-settle-events-v1';
const ACTOR='minna-settle-actor:';
let view='home',data=null,invite='',eventId='',busy=false,networkError='',lastUpdate=0,editing=null;
let newEventMemberCount=2;
let newEventMemberDrafts=['',''];
const maxImageBytes=1500000;
function escapeHTML(value){
  return String(value??'').replace(/[&<>"']/g,char=>({
    '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
  }[char]));
}
const e=escapeHTML;
const yen=n=>'¥'+Number(n||0).toLocaleString('ja-JP');
const dateTime=n=>{
  if(!n)return '';
  const d=new Date(Number(n));
  return d.toLocaleString('ja-JP',{year:'numeric',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
};
const localTime=n=>{
  const d=new Date(n||Date.now());
  const off=d.getTimezoneOffset()*60000;
  return new Date(d.getTime()-off).toISOString().slice(0,16);
};
const escapeAttr=e;
function err(message){throw new Error(message);}
function rnd(){return crypto.randomUUID().replace(/-/g,'');}
function storeGet(){
  try{return JSON.parse(localStorage.getItem(STORE)||'[]').filter(x=>x&&x.id&&x.invite);}
  catch{return [];}
}
function storeSet(items){try{localStorage.setItem(STORE,JSON.stringify(items.slice(0,25)));}catch{}}
function remember(event,token){
  const items=storeGet().filter(x=>x.id!==event.id);
  storeSet([{id:event.id,title:event.title,invite:token},...items]);
}
function actorStorageKey(){return ACTOR+eventId;}
function getActorId(){
  const members=data?.members||[];
  let previous='';try{previous=localStorage.getItem(actorStorageKey())||'';}catch{}
  return members.some(m=>m.id===previous)?previous:(members[0]?.id||'');
}
function actorName(id){
  return data?.members?.find(m=>m.id===id)?.name||'参加者';
}
function notify(message,isError=false){
  const toast=$('toast');toast.textContent=message;toast.className='visible'+(isError?' error':'');
  clearTimeout(notify.timer);notify.timer=setTimeout(()=>toast.className='',4800);
}
function modal(title,content){
  const dlg=$('modal');
  $('modal-body').innerHTML='<div class="modal-header"><h2 id="modal-title">'+e(title)+'</h2>'+
    '<button type="button" class="btn btn-quiet btn-small" data-action="close-modal" aria-label="閉じる">✕ 閉じる</button></div>'+
    '<div class="modal-body-inner">'+content+'</div>';
  if(!dlg.open)dlg.showModal();
  dlg.scrollTop=0;
}
function closeModal(){if($('modal').open)$('modal').close();editing=null;}
function showError(problem){
  notify(problem?.message||'通信エラーが発生しました。',true);
}
function busySubmit(button,on){
  if(button){button.disabled=on;button.dataset.initial=button.dataset.initial||button.textContent;if(on)button.textContent='処理しています…';else button.textContent=button.dataset.initial;}
}
async function send(action,payload={},requestId=rnd()){
  if(!configured)err('GASがまだ公開されていません。管理者による初期設定が必要です。');
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),30000);
  try{
    const response=await fetch(GAS_URL,{method:'POST',
      headers:{'Content-Type':'text/plain;charset=UTF-8'},
      body:JSON.stringify({action,payload,requestId}),credentials:'omit',redirect:'follow',
      referrerPolicy:'no-referrer',cache:'no-store',signal:controller.signal});
    if(!response.ok)err('サーバーに接続できませんでした。');
    const result=await response.json();
    if(!result.ok){
      const ex=new Error(result.message||'処理に失敗しました。');
      ex.code=result.code||'SERVER';throw ex;
    }
    return result.data;
  }catch(error){
    if(error?.name==='AbortError')err('通信がタイムアウトしました。通信環境を確認してください。');
    throw error;
  }finally{clearTimeout(timeout);}
}
function go(path,token,title=''){
  eventId=path;invite=token;view='event';data=null;networkError='';
  const target=new URL(location.href);
  target.searchParams.set('event',eventId);
  target.searchParams.set('invite',invite);
  history.replaceState(null,'',target.pathname+target.search);
  if(title)remember({id:eventId,title},invite);
  render();
}
function goHome(){
  eventId='';invite='';data=null;view='home';networkError='';
  history.replaceState(null,'',location.pathname);
  closeModal();render();
}
function messagePanel(){
  if(configured)return '';
  return '<div class="alert alert-error"><strong>公開準備中</strong>'+
    '<p style="margin:5px 0 0">画面とデータベースは作成済みですが、GASの公開URLが未設定のため保存・参加機能はまだ利用できません。</p></div>';
}
function render(){
  const main=$('app');
  if(view==='event' && !data){
    main.innerHTML=messagePanel()+'<div class="loading">イベントを読み込んでいます…</div>'+
      (networkError?'<div class="alert alert-error">'+e(networkError)+'</div><div class="actions"><button class="btn btn-secondary" data-action="refresh">再読み込み</button><button class="btn btn-secondary" data-action="home">ホーム</button></div>':'');
    if(!configured)main.innerHTML=messagePanel()+'<div class="actions"><button class="btn btn-secondary" data-action="home">ホームに戻る</button></div>';
  }else if(view==='event')main.innerHTML=renderDashboard();
  else if(view==='create')main.innerHTML=renderCreate();
  else if(view==='join')main.innerHTML=renderJoin();
  else main.innerHTML=renderHome();
}
function renderHome(){
  const events=storeGet();
  return messagePanel()+
    '<section class="home-hero"><p class="eyebrow">MAKE THE BILL SIMPLE</p><h1>立替も、割り勘も。<br>みんなで、すっきり。</h1>'+
    '<p>ログインなし。イベントをつくって、みんなで支出を登録するだけ。</p></section>'+
    '<div class="two-col">'+
    '<button type="button" class="mode-card" data-action="new-event"><span class="mode-icon">＋</span>'+
    '<strong>新しいイベントをつくる</strong><span>メンバーと合言葉を決めて、招待URLを発行</span></button>'+
    '<button type="button" class="mode-card" data-action="join-event"><span class="mode-icon">↗</span>'+
    '<strong>既存のイベントに入る</strong><span>イベントIDと合言葉で参加。招待URLからも入れます</span></button></div>'+
    (events.length?'<section class="section"><div class="section-head"><h2>この端末で開いたイベント</h2></div>'+
      '<div class="panel"><div class="stack">'+events.map(x=>'<div class="row wrap"><div><strong>'+
      e(x.title)+'</strong><p class="hint">イベントID：'+e(x.id)+'</p></div>'+
      '<button class="btn btn-secondary" data-action="resume-event" data-key="'+e(x.id)+'">開く</button></div>').join('')+
      '</div></div></section>':'')+
    '<section class="section"><div class="panel soft"><h3>このアプリでできること</h3>'+
    '<p class="muted" style="margin:0">支出名・立替者・割り勘・個別負担・レシートの写真を記録。最後に、誰が誰にいくら払えばいいかを自動で計算します。</p></div></section>';
}
function memberNameFields(count,names=newEventMemberDrafts){
  return Array.from({length:count},(_,i)=>
    '<div class="field create-member-field"><label for="create-member-'+i+'">メンバー '+(i+1)+'</label>'+
    '<input id="create-member-'+i+'" name="memberName" type="text" data-member-index="'+i+
    '" required maxlength="40" autocomplete="off" placeholder="名前を入力" value="'+e(names[i]||'')+'"></div>'
  ).join('');
}
function renderCreate(){
  return messagePanel()+'<div class="section-head"><h1>イベントを作成</h1>'+
    '<button type="button" class="btn btn-secondary" data-action="home">戻る</button></div>'+
    '<div class="two-col"><section class="panel"><form id="create-event" class="form">'+
    '<div class="field"><label for="event-title">イベント名</label><input id="event-title" name="title" required maxlength="90" placeholder="例：週末の旅行"></div>'+
    '<div class="field"><label for="member-count">参加人数</label>'+
    '<div class="create-member-count"><input id="member-count" name="memberCount" type="number" required min="1" max="60" step="1" inputmode="numeric" value="'+newEventMemberCount+'" aria-describedby="member-count-hint">'+
    '<span>人</span></div><p class="hint" id="member-count-hint">1〜60人。人数を変えると、名前の入力欄が増減します。</p></div>'+
    '<div class="field"><span class="form-section-title">メンバー名</span>'+
    '<div id="create-member-fields" class="create-member-fields">'+memberNameFields(newEventMemberCount)+'</div>'+
    '<p class="hint">1枠につき1人。イベント作成後もメンバーを追加できます。</p></div>'+
    '<div class="field"><label for="create-pass">合言葉</label>'+
    '<input id="create-pass" name="passphrase" type="password" required minlength="6" maxlength="100" autocomplete="new-password" placeholder="6文字以上">'+
    '<p class="hint">イベントIDから参加するときに使います。URLには合言葉を載せません。</p></div>'+
    '<button class="btn btn-primary btn-wide" type="submit" '+(!configured?'disabled':'')+'>イベントを作成する</button>'+
    '</form></section><aside class="panel soft"><h3>作成後の流れ</h3>'+
    '<p>1. イベントIDと専用URLを発行</p><p>2. URLを友達に送る</p>'+
    '<p>3. みんなで支出・レシートを追加</p><p>4. 最後に精算金額を確認</p>'+
    '<p class="meta-note">全員が支出を編集・削除できます。大切なイベントのURLは参加者以外に共有しないでください。</p></aside></div>';
}
function renderJoin(){
  const initial=new URL(location.href).searchParams.get('event')||'';
  return messagePanel()+'<div class="section-head"><h1>イベントに参加</h1>'+
    '<button type="button" class="btn btn-secondary" data-action="home">戻る</button></div>'+
    '<div class="two-col"><section class="panel"><form class="form" id="join-event">'+
    '<div class="field"><label for="join-id">イベントID</label>'+
    '<input id="join-id" name="eventId" required maxlength="16" autocomplete="off" spellcheck="false" style="text-transform:uppercase" value="'+e(initial)+'" placeholder="例：A1B2C3D4E5F6"></div>'+
    '<div class="field"><label for="join-pass">合言葉</label>'+
    '<input id="join-pass" type="password" name="passphrase" required autocomplete="off" placeholder="イベントの合言葉"></div>'+
    '<button class="btn btn-primary btn-wide" type="submit" '+(!configured?'disabled':'')+'>イベントに入る</button>'+
    '</form></section><aside class="panel soft"><h3>招待URLを受け取った場合</h3>'+
    '<p>招待URLを開くだけで参加できます。イベントIDと合言葉を入力する必要はありません。</p>'+
    '<p class="hint">合言葉・招待URLは参加者だけで共有してください。</p></aside></div>';
}
function recentPeople(){
  return (data?.members||[]).map(m=>'<span class="member-pill">'+e(m.name)+'</span>').join('');
}
function renderDashboard(){
  const event=data.event,members=data.members||[],summary=data.summary||{total:0,balances:[],transfers:[],count:0},items=data.expenses||[];
  const actor=getActorId();
  return messagePanel()+
    '<div class="dashboard-head"><div><p class="eyebrow">SHARED EXPENSES</p><h1>'+e(event.title)+'</h1>'+
    '<span class="event-id">イベントID：'+e(event.id)+'</span></div><div class="actions">'+
    '<button class="btn btn-secondary" type="button" data-action="copy-id">IDをコピー</button>'+
    '<button class="btn btn-secondary" type="button" data-action="share-link">招待URLを共有</button>'+
    '<button class="btn btn-secondary" type="button" data-action="member-add">＋ メンバー追加</button>'+
    '<button class="btn btn-secondary" type="button" data-action="refresh">更新</button></div></div>'+
    '<div class="panel soft" style="margin-bottom:18px"><div class="row wrap"><div><strong>操作するメンバー</strong>'+
    '<p class="hint">登録者の表示名に使います。本人認証はありません。</p></div>'+
    '<select id="actor-select" style="width:min(280px,100%)">'+members.map(m=>
      '<option value="'+e(m.id)+'" '+(m.id===actor?'selected':'')+'>'+e(m.name)+'</option>').join('')+'</select></div></div>'+
    '<div class="three-col"><article class="panel kpi accent"><span>みんなの支出合計</span><strong>'+yen(summary.total)+'</strong></article>'+
    '<article class="panel kpi"><span>登録した支出</span><strong>'+(summary.count||0)+' 件</strong></article>'+
    '<article class="panel kpi"><span>参加メンバー</span><strong>'+members.length+' 人</strong></article></div>'+
    '<section class="section"><div class="section-head"><h2>支出一覧</h2>'+
    '<button type="button" class="btn btn-primary" data-action="expense-new">＋ 支出を追加</button></div>'+
    '<div class="panel">'+(items.length?'<div class="expense-list">'+items.map(x=>
      '<article class="expense-row"><div><div class="expense-title">'+e(x.title)+'</div>'+
      '<div class="muted">'+e(dateTime(x.paidAt))+' · '+e(actorName(x.payerId))+' が立替'+(x.receipt?' · レシートあり':'')+'</div></div>'+
      '<div class="actions"><span class="amount">'+yen(x.total)+'</span>'+
      '<button class="btn btn-secondary btn-small" data-action="expense-detail" data-key="'+e(x.id)+'">詳細</button></div></article>').join('')+
      '</div>':'<div class="empty">まだ支出がありません。最初の立替を登録しましょう。</div>')+'</div></section>'+
    '<section class="section"><div class="section-head"><h2>最終精算</h2></div><div class="two-col">'+
    '<article class="panel"><h3>誰から誰へ、いくら？</h3>'+
    (summary.transfers?.length?'<ul class="transfer-list">'+summary.transfers.map(t=>
      '<li><span><strong>'+e(t.from)+'</strong> → <strong>'+e(t.to)+'</strong></span><strong>'+yen(t.amount)+'</strong></li>').join('')+'</ul>':
      '<div class="empty">'+(items.length?'精算の必要はありません。':'支出を登録すると計算されます。')+'</div>')+'</article>'+
    '<article class="panel"><h3>メンバー別の内訳</h3><ul class="balances">'+summary.balances.map(x=>
      '<li><span><strong>'+e(x.name)+'</strong><small>立替 '+yen(x.paid)+' ／ 負担 '+yen(x.owed)+'</small></span>'+
      '<strong style="color:'+(x.balance>=0?'#377b64':'#a14f43')+'">'+(x.balance>0?'+':'')+yen(x.balance)+'</strong></li>').join('')+
    '</ul></article></div></section>'+
    '<section class="section"><div class="panel"><div class="panel-heading"><h2>メンバー</h2>'+
    '<button type="button" class="btn btn-secondary btn-small" data-action="member-add">＋ 追加する</button></div>'+
    '<div class="members">'+recentPeople()+'</div><p class="hint">後から追加したメンバーも、新しい支出から割り勘対象にできます。</p></div></section>'+
    '<section class="section"><details class="panel"><summary>最近の操作履歴</summary><div class="audit" style="margin-top:15px">'+
    (data.audits?.length?data.audits.map(x=>'<div class="audit-item">'+e(dateTime(x.at))+' · '+
      e(x.actor)+' · '+e(x.details)+'</div>').join(''):'まだ操作はありません。')+'</div></details></section>'+
    '<div class="meta-note">参加者全員が、すべての支出を編集・削除できます。編集が重なった場合は保存時にお知らせします。</div>';
}
function expenseById(id){return data?.expenses?.find(x=>x.id===id);}
function openExpense(id){
  const item=expenseById(id);
  if(!item)err('支出が見つかりません。');
  const list=Object.entries(item.shares).filter(([id,amount])=>Number(amount)!==0)
    .map(([id,amount])=>'<li class="row"><span>'+e(actorName(id))+'</span><strong>'+yen(amount)+'</strong></li>').join('');
  modal(item.title,'<div class="stack"><div class="row"><strong style="font-size:25px">'+yen(item.total)+'</strong>'+
    '<span class="event-id">'+e(item.mode==='equal'?'割り勘':'各自負担')+'</span></div>'+
    '<p class="muted">'+e(dateTime(item.paidAt))+' · '+e(actorName(item.payerId))+' が立替</p>'+
    '<h3>負担の内訳</h3><ul class="balances">'+list+'</ul>'+
    (item.notes?'<div class="panel soft" style="white-space:pre-wrap">'+e(item.notes)+'</div>':'')+
    (item.receipt?'<button type="button" class="btn btn-secondary" data-action="receipt-view" data-key="'+e(item.id)+'">レシートを表示</button>':'')+
    '<div class="actions"><button class="btn btn-secondary" data-action="expense-edit" data-key="'+e(item.id)+'">編集</button>'+
    '<button class="btn btn-danger" data-action="expense-delete" data-key="'+e(item.id)+'">削除</button></div>'+
    '<p class="hint">このイベントに参加できる人は全員、編集・削除できます。</p></div>');
}
function options(){
  return (data.members||[]).map(m=>'<option value="'+e(m.id)+'">'+e(m.name)+'</option>').join('');
}
function openExpenseForm(id){
  const x=id?expenseById(id):null;
  if(id&&!x)err('支出が見つかりません。');
  editing=x;
  const selected=x?Object.keys(x.shares):data.members.map(m=>m.id);
  const payer=x?.payerId||getActorId();
  const equalDefault=x?.mode!=='custom';
  const memberOptions=data.members.map(m=>'<option value="'+e(m.id)+'" '+(m.id===payer?'selected':'')+'>'+e(m.name)+'</option>').join('');
  modal(x?'支出を編集':'支出を追加','<form id="expense-form" class="form">'+
    '<div class="field"><label for="expense-title">支出名</label>'+
    '<input id="expense-title" name="title" maxlength="100" required value="'+e(x?.title||'')+'" placeholder="例：夜ごはん"></div>'+
    '<div class="mini-grid"><div class="field"><label for="paid-time">支払日時</label>'+
    '<input id="paid-time" name="paidAt" type="datetime-local" required value="'+e(localTime(x?.paidAt))+'"></div>'+
    '<div class="field"><label for="payer">立替した人</label><select name="payerId" id="payer">'+memberOptions+'</select></div></div>'+
    '<fieldset class="fieldset"><legend>負担の分け方</legend><div class="segment">'+
    '<label><input type="radio" name="mode" value="equal" '+(equalDefault?'checked':'')+'> 割り勘登録</label>'+
    '<label><input type="radio" name="mode" value="custom" '+(!equalDefault?'checked':'')+'> 各自登録</label></div></fieldset>'+
    '<div id="equal-mode" class="stack"><div class="field"><label for="expense-total">支払総額（円）</label>'+
    '<input id="expense-total" name="total" type="number" min="1" max="100000000" step="1" inputmode="numeric" value="'+e(x?.total||'')+'" placeholder="例：12000"></div>'+
    '<fieldset class="fieldset"><legend>負担するメンバー</legend><div class="member-checks">'+data.members.map(m=>
      '<label><input type="checkbox" name="share" value="'+e(m.id)+'" '+(selected.includes(m.id)?'checked':'')+'> '+e(m.name)+'</label>').join('')+'</div>'+
    '<p class="hint">端数は1円単位で自動調整します。</p></fieldset></div>'+
    '<div id="custom-mode" class="stack" hidden><p class="hint">各自の負担額を入力すると、支払総額を自動計算します。</p>'+
    '<div class="custom-grid">'+data.members.map(m=>
      '<label for="share-'+e(m.id)+'">'+e(m.name)+'</label>'+
      '<input id="share-'+e(m.id)+'" data-custom-share="'+e(m.id)+'" type="number" min="0" max="100000000" step="1" inputmode="numeric" value="'+
      e(x?.mode==='custom'?(x.shares[m.id]??0):0)+'">').join('')+'</div>'+
    '<div class="subtotal"><span>各自負担の合計</span><strong id="custom-sum">¥0</strong></div></div>'+
    '<div class="field"><label for="expense-notes">備考</label>'+
    '<textarea name="notes" id="expense-notes" maxlength="2500" placeholder="任意">'+e(x?.notes||'')+'</textarea></div>'+
    '<div class="field"><label for="receipt-input">レシート写真（任意）</label>'+
    '<input type="file" id="receipt-input" name="receipt" accept="image/jpeg,image/png,image/webp,image/heic,image/heif">'+
    '<p id="file-name" class="preview-name">'+(x?.receipt?'現在のレシートを保持しています。':'写真を選ぶと圧縮して保存します。')+'</p>'+
    (x?.receipt?'<label class="row" style="justify-content:flex-start"><input type="checkbox" name="removeReceipt"> いまのレシートを削除する</label>':'')+
    '<p class="hint">個人情報やカード番号が写っている場合は隠してから登録してください。</p></div>'+
    '<button type="submit" class="btn btn-primary btn-wide">保存する</button></form>');
  const mode=$('expense-form').querySelector('input[name=mode]:checked').value;
  updateExpenseMode(mode);
}
function updateExpenseMode(mode){
  const equal=mode==='equal';
  $('equal-mode').hidden=!equal;
  $('custom-mode').hidden=equal;
  for(const input of $('equal-mode').querySelectorAll('input'))input.disabled=!equal;
  for(const input of $('custom-mode').querySelectorAll('input'))input.disabled=equal;
  if(equal)$('expense-total').required=true;else $('expense-total').required=false;
  updateCustomSum();
}
function updateCustomSum(){
  const total=[...$('custom-mode').querySelectorAll('[data-custom-share]')].reduce((sum,x)=>sum+(Number(x.value)||0),0);
  if($('custom-sum'))$('custom-sum').textContent=yen(total);
}
function openAddMember(){
  modal('メンバーを追加','<form class="form" id="add-member">'+
    '<div class="field"><label for="member-new-name">追加するメンバーの名前</label>'+
    '<input id="member-new-name" name="name" maxlength="40" required placeholder="名前"></div>'+
    '<p class="hint">登録済みのメンバーは消えません。これから追加する支出にも選べるようになります。</p>'+
    '<button class="btn btn-primary btn-wide" type="submit">追加する</button></form>');
}
async function loadState({quiet=false}={}){
  if(!eventId||!invite)return;
  const myEvent=eventId,myInvite=invite;
  try{
    const result=await send('event.state',{eventId:myEvent,invite:myInvite});
    if(eventId!==myEvent||invite!==myInvite)return;
    data=result;networkError='';lastUpdate=Date.now();
    remember(result.event,myInvite);
    if(!quiet||!$('modal').open)render();
  }catch(error){
    if(!quiet){networkError=error.message;if(!data)render();showError(error);}
  }
}
function parseError(error){return error?.message||'操作に失敗しました。';}
async function withSubmit(form,callback){
  if(busy)return;
  busy=true;
  const submit=form.querySelector('[type=submit]');
  busySubmit(submit,true);
  try{await callback();}
  catch(error){showError(error);if(error.code==='CONFLICT'){closeModal();await loadState();}}
  finally{busy=false;if(submit?.isConnected)busySubmit(submit,false);}
}
async function imageData(file){
  if(file.size>15*1024*1024)err('画像は15MB以内を選択してください。');
  const objectUrl=URL.createObjectURL(file);
  let image;
  try{
    image=new Image();
    image.src=objectUrl;
    if(typeof image.decode==='function')await image.decode();
    else await new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=reject;});
  }finally{URL.revokeObjectURL(objectUrl);}
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
  let maxSide=1600,quality=.82;
  for(let attempt=0;attempt<7;attempt++){
    const factor=Math.min(1,maxSide/Math.max(image.naturalWidth,image.naturalHeight));
    canvas.width=Math.max(1,Math.round(image.naturalWidth*factor));
    canvas.height=Math.max(1,Math.round(image.naturalHeight*factor));
    ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(image,0,0,canvas.width,canvas.height);
    const base64=canvas.toDataURL('image/jpeg',quality).split(',')[1];
    if(base64.length<2000000 && Math.floor(base64.length*3/4)<maxImageBytes)
      return {base64,mime:'image/jpeg'};
    maxSide=Math.round(maxSide*.81);quality=Math.max(.48,quality-.07);
  }
  err('写真を圧縮できませんでした。もう少し小さい写真をご利用ください。');
}
async function saveExpense(form){
  const f=new FormData(form),mode=String(f.get('mode'));
  const paidAt=new Date(String(f.get('paidAt'))).getTime();
  let total=0,shareIds=[],shares;
  if(mode==='equal'){
    total=Number(f.get('total'));
    shareIds=f.getAll('share').map(String);
    if(!shareIds.length)err('割り勘の対象メンバーを選択してください。');
  }else{
    shares=Object.fromEntries(data.members.map(m=>{
      const input=form.querySelector('[data-custom-share="'+m.id+'"]');
      const value=Number(input?.value||0);
      if(!Number.isInteger(value)||value<0)err('負担額は0以上の整数で入力してください。');
      return [m.id,value];
    }));
    total=Object.values(shares).reduce((sum,n)=>sum+n,0);
  }
  if(!Number.isSafeInteger(total)||total<=0||total>100000000)err('合計金額は1〜1億円の範囲で入力してください。');
  const payload={
    eventId,invite,actorId:getActorId(),
    id:editing?.id||'',revision:editing?.revision||0,
    title:String(f.get('title')||'').trim(),paidAt,payerId:String(f.get('payerId')),mode,total,shareIds,shares,
    notes:String(f.get('notes')||'')
  };
  const image=form.querySelector('#receipt-input')?.files?.[0];
  if(image){
    const photo=await imageData(image);payload.photo=photo.base64;payload.photoMime=photo.mime;
  }else if(f.get('removeReceipt'))payload.photo=null;
  await send('expense.save',payload);
  const wasEditing=!!editing;
  closeModal();notify(wasEditing?'支出を更新しました。':'支出を登録しました。');
  await loadState();
}
async function copyText(value){
  try{await navigator.clipboard.writeText(value);notify('コピーしました。');}
  catch{
    modal('コピーする','<p>以下を長押ししてコピーしてください。</p><textarea readonly style="min-height:120px">'+e(value)+'</textarea>');
  }
}
async function shareLink(){
  const link=data?.event.inviteUrl;
  if(!link)return;
  if(navigator.share){
    try{await navigator.share({title:data.event.title,url:link});return;}
    catch(error){if(error.name==='AbortError')return;}
  }
  await copyText(link);
}
async function handleAction(button){
  const action=button.dataset.action,key=button.dataset.key;
  switch(action){
    case 'home':goHome();return;
    case 'new-event':newEventMemberCount=2;newEventMemberDrafts=['',''];view='create';render();return;
    case 'join-event':view='join';render();return;
    case 'resume-event':{
      const entry=storeGet().find(x=>x.id===key);
      if(!entry)err('保存済みのイベントがありません。');
      go(entry.id,entry.invite,entry.title);await loadState();return;
    }
    case 'copy-id':await copyText(data.event.id);return;
    case 'share-link':await shareLink();return;
    case 'refresh':await loadState();notify('最新の内容に更新しました。');return;
    case 'member-add':openAddMember();return;
    case 'expense-new':openExpenseForm();return;
    case 'expense-detail':openExpense(key);return;
    case 'expense-edit':closeModal();openExpenseForm(key);return;
    case 'expense-delete':{
      const expense=expenseById(key);
      if(!expense)err('支出が見つかりません。');
      if(!confirm('「'+expense.title+'」を削除します。全員の精算から消えます。よろしいですか？'))return;
      await send('expense.delete',{eventId,invite,id:expense.id,revision:expense.revision,actorId:getActorId()});
      closeModal();notify('支出を削除しました。');await loadState();return;
    }
    case 'receipt-view':{
      modal('レシート','<div class="loading" id="receipt-display">画像を読み込んでいます…</div>');
      const initial=eventId;
      const receipt=await send('receipt.get',{eventId,invite,id:key});
      if(initial!==eventId||!$('modal').open)return;
      if(!['image/jpeg','image/png'].includes(receipt.mime))err('画像形式が不正です。');
      const node=$('receipt-display');if(node)node.innerHTML='<img class="receipt-image" alt="レシート写真" src="data:'+receipt.mime+';base64,'+receipt.base64+'">';
      return;
    }
    case 'close-modal':closeModal();return;
  }
}
document.addEventListener('click',async ev=>{
  const button=ev.target.closest('button[data-action]');
  if(!button||button.disabled||busy)return;
  try{await handleAction(button);}catch(error){showError(error);}
});
document.addEventListener('change',ev=>{
  if(ev.target.id==='actor-select'){
    try{localStorage.setItem(actorStorageKey(),ev.target.value);}catch{}
    return;
  }
  if(ev.target.matches('input[name=mode]')){updateExpenseMode(ev.target.value);return;}
  if(ev.target.id==='receipt-input'){
    const file=ev.target.files?.[0];
    if($('file-name'))$('file-name').textContent=file?'選択中：'+file.name:'画像は選択されていません。';
  }
});
document.addEventListener('input',ev=>{
  if(ev.target.id==='member-count'){
    const raw=String(ev.target.value).trim();
    if(!/^(?:[1-9]|[1-5]\d|60)$/.test(raw))return;
    const target=Number(raw);
    if(target===newEventMemberCount)return;
    newEventMemberCount=target;
    const fields=$('create-member-fields');
    if(fields)fields.innerHTML=memberNameFields(target);
    return;
  }
  if(ev.target.matches('[data-member-index]')){
    newEventMemberDrafts[Number(ev.target.dataset.memberIndex)]=ev.target.value;
    return;
  }
  if(ev.target.matches('[data-custom-share]'))updateCustomSum();
});
document.addEventListener('submit',async ev=>{
  const form=ev.target;
  if(!['create-event','join-event','expense-form','add-member'].includes(form.id))return;
  ev.preventDefault();
  await withSubmit(form,async()=>{
    const f=new FormData(form);
    if(form.id==='create-event'){
      const count=Number(f.get('memberCount'));
      if(!Number.isInteger(count)||count<1||count>60)err('参加人数は1〜60人の整数で入力してください。');
      const names=f.getAll('memberName').map(x=>String(x).trim());
      if(names.length!==count||names.some(name=>!name))err('人数分のメンバー名をすべて入力してください。');
      if(new Set(names.map(name=>name.toLocaleLowerCase('ja'))).size!==names.length)
        err('同じ名前のメンバーがいます。');
      const result=await send('event.create',{title:f.get('title'),passphrase:f.get('passphrase'),members:names});
      go(result.event.id,result.invite,result.event.title);
      await loadState();notify('イベントを作成しました！');
    }else if(form.id==='join-event'){
      const result=await send('event.join',{eventId:String(f.get('eventId')).trim().toUpperCase(),passphrase:f.get('passphrase')});
      go(result.event.id,result.invite,result.event.title);
      await loadState();notify('イベントに参加しました！');
    }else if(form.id==='expense-form')await saveExpense(form);
    else if(form.id==='add-member'){
      await send('member.add',{eventId,invite,name:f.get('name'),actorId:getActorId()});
      closeModal();notify('メンバーを追加しました。');await loadState();
    }
  });
});
$('modal').addEventListener('click',event=>{if(event.target===$('modal'))closeModal();});
$('modal').addEventListener('close',()=>{editing=null;});
setInterval(async()=>{
  if(!document.hidden&&!busy&&view==='event'&&eventId&&invite&&configured&&!$('modal').open){
    try{await loadState({quiet:true});}catch{}
  }
},15000);
const initial=new URLSearchParams(location.search);
if(initial.has('event')){
  const id=initial.get('event')?.trim().toUpperCase()||'';
  const token=initial.get('invite')||storeGet().find(x=>x.id===id)?.invite||'';
  if(token){go(id,token);void loadState();}
  else{view='join';render();}
}else render();
