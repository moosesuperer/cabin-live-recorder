import {clock,roomFor} from './common.js';
const $=id=>document.getElementById(id);
const action=$('action');
let tab, current, pending=false, error='', polling=false;
const labels={idle:'待机',starting:'连接中',recording:'录制中',stopping:'收尾中',saving:'保存中',recover:'待恢复'};
async function call(type,data={}) {
  const result=await chrome.runtime.sendMessage({target:'worker',type,...data});
  if(!result?.ok) throw new Error(result?.error || '无法连接录制服务');
  return result.value;
}
function render() {
  if(!current) return;
  const {phase,session,lastSaved}=current;
  const platform=roomFor(tab?.url);
  const active=phase==='recording';
  const mode=active ? '停止并保存' : phase==='recover' ? '继续保存' : phase==='idle' ? '开始录制' : labels[phase];
  document.body.classList.toggle('live',active);
  $('state').textContent=labels[phase];
  $('date').textContent=new Intl.DateTimeFormat('zh-CN',{month:'long',day:'numeric',weekday:'short'}).format(new Date());
  $('source').textContent=session ? session.platform+' · '+session.title : platform ? platform+' · '+tab.title : '等待直播间';
  $('time').textContent=clock(session ? (session.end || Date.now())-session.start : 0);
  $('count').textContent=session?.chats ?? 0;
  for (const [i,id] of ['online','likes','views'].entries()) {
    const value=current.latest?.[i];
    $(id).textContent=value ?? (active?'未显示':'—');
    $(id).classList.toggle('missing',active && !value);
  }
  const msg=current.lastChat;
  $('chat').textContent=msg && session ? clock(msg.at-session.start)+'　'+msg.author+'：'+msg.text :
    active ? '等待新弹幕，请保持直播间聊天区展开。' : '开始录制后，新弹幕将带上录像时间。';
  const hint=active && current.silent?'暂未检测到直播声音，请检查播放器的静音按钮和音量。':
    active?'正在录制当前直播标签页。关闭此面板后录制会继续。':
    phase==='saving'?'正在将文件写入 Chrome 下载目录…':
    phase==='recover'?'继续保存会将已暂存的文件导出到下载目录。':
    !platform ? '先打开直播间并播放，再点 Chrome 工具栏的小屋图标。' : '确认直播已播放并开启声音，准备好即可开始。';
  $('notice').textContent=error || [current.notice,hint].filter(Boolean).join(' ');
  $('notice').classList.toggle('error',Boolean(error) || phase==='recover');
  action.lastElementChild.textContent=pending ? '处理中…' : mode;
  action.disabled=pending || !(active || phase==='recover' || (phase==='idle' && platform));
  $('links').hidden=Boolean(platform || current.busy);
  $('reveal').hidden=!lastSaved;
}
async function refresh() {
  if(polling) return;
  polling=true;
  try {current=await call('state'); render()}
  catch(e){$('notice').textContent='连接失败：'+e.message}
  finally{polling=false}
}
action.onclick=async()=>{
  if(pending || !current) return;
  pending=true; error=''; render();
  try {
    const type=current.phase==='recover'?'retry':current.phase==='recording'?'stop':'start';
    await call(type,{tabId:tab?.id});
  } catch(e){error=e.message}
  finally{pending=false; await refresh();render()}
};
$('reveal').onclick=async()=>{try{await call('reveal',{id:current.lastSaved.id})}catch(e){error=e.message;render()}};
if(chrome.extension.getViews({type:'popup'}).includes(window)) document.documentElement.classList.add('popup');
[tab]=await chrome.tabs.query({active:true,currentWindow:true});
await refresh(); setInterval(refresh,850);
