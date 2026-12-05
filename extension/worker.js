import {roomFor} from './common.js';

let opening;
async function ensureRecorder() {
  if (opening) return opening;
  opening = (async () => {
    if (await chrome.offscreen.hasDocument()) return;
    await chrome.offscreen.createDocument({
      url:'offscreen.html', reasons:['USER_MEDIA','BLOBS'],
      justification:'后台录制选定直播标签页的声音和画面，暂存并导出录像和时间轴。'
    });
  })();
  try {await opening} finally {opening = null}
}
async function call(target, type, data={}) {
  const result = await chrome.runtime.sendMessage({target,type,...data});
  if (!result?.ok) throw new Error(result?.error || '录制服务暂未就绪，请重试');
  return result.value;
}
let starting = false;
async function start(tabId) {
  if (starting) throw new Error('正在开始录制');
  starting = true;
  try {
    const tab = await chrome.tabs.get(tabId);
    const platform = roomFor(tab.url);
    if (!platform) throw new Error('请在抖音或快手的直播间中点击扩展图标');
    await ensureRecorder();
    if ((await call('recorder','state')).busy) throw new Error('请先结束或保存上一场录制');
    await chrome.scripting.executeScript({target:{tabId}, injectImmediately:true, files:['reader.js']});
    const page = await chrome.tabs.sendMessage(tabId, {type:'inspect'});
    if (!page.playing) throw new Error('请先播放直播画面，然后重新开始录制');
    const streamId = await chrome.tabCapture.getMediaStreamId({targetTabId:tabId});
    await call('recorder','start',{streamId,tabId,platform,title:tab.title,path:new URL(tab.url).pathname});
  } finally {starting = false}
}
async function dispatch(m,sender) {
  if (sender.tab && sender.url && !sender.url.startsWith(chrome.runtime.getURL(''))) {
    if (!['rows','roomEnded'].includes(m.type) || !roomFor(sender.url)) return;
    return call('recorder',m.type,{tabId:sender.tab.id, session:m.session, rows:m.rows, reason:m.reason});
  }
  switch(m.type) {
    case 'state': await ensureRecorder(); return call('recorder','state');
    case 'start': return start(m.tabId);
    case 'stop': case 'retry': await ensureRecorder(); return call('recorder',m.type);
    case 'reader': return chrome.tabs.sendMessage(m.tabId,m.message);
    case 'badge':
      await chrome.action.setBadgeBackgroundColor({color:'#b83330'});
      return chrome.action.setBadgeText({text:m.text});
    case 'download': return chrome.downloads.download({url:m.url,filename:m.filename,conflictAction:'uniquify',saveAs:false});
    case 'downloadStatus': {
      const [item] = await chrome.downloads.search({id:m.id});
      return item ? {state:item.state,error:item.error,exists:item.exists} : null;
    }
    case 'last': return (await chrome.storage.local.get('last')).last;
    case 'saved': return chrome.storage.local.set({last:m.last});
    case 'reveal': return chrome.downloads.show(m.id);
  }
}
chrome.runtime.onMessage.addListener((message,sender,reply) => {
  if (message.target !== 'worker') return;
  dispatch(message,sender).then(value=>reply({ok:true,value}),e=>reply({ok:false,error:e.message}));
  return true;
});
async function tabGone(tabId,reason) {
  if (await chrome.offscreen.hasDocument()) await call('recorder','tabGone',{tabId,reason});
}
chrome.tabs.onRemoved.addListener(id=>tabGone(id,'直播标签页已关闭').catch(()=>{}));
chrome.tabs.onUpdated.addListener((id,change)=>{
  if (change.status === 'loading') tabGone(id,'直播页面已重新载入或切换').catch(()=>{});
});
