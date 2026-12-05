import {append,countRows,erase,lastPart,list,put} from './database.js';
import {videoBlob} from './webm.js';
import {clock,csv,localTime} from './common.js';

let session, recorder, stream, monitor, timer, pendingWrites = new Set();
let phase='idle', notice='', latest=[], counters, lastChat=null, lastSaved;
let meterTimer, lastSound=0;
async function worker(type,data={}) {
  const reply=await chrome.runtime.sendMessage({target:'worker',type,...data});
  if (!reply?.ok) throw new Error(reply?.error || '浏览器服务无响应');
  return reply.value;
}
const ready=(async()=>{
  [session] = await list('sessions');
  lastSaved = await worker('last');
  if (session) {
    session.end ||= (await lastPart(session.id))?.at || session.start;
    session.chats=await countRows('chat',session.id);
    phase='recover'; notice='发现尚未导出完成的场次，可继续保存。';
  }
  await worker('badge',{text:''});
})();
function state() {
  return {phase,busy:phase!=='idle',notice,latest,lastChat,lastSaved,
    silent:phase==='recording' && Date.now()-lastSound>6500,
    session:session && {platform:session.platform,title:session.title,start:session.start,end:session.end,
      chats:counters?.chat ?? session.chats ?? 0,tabId:session.tabId},};
}
function write(promise) {
  const work=promise.catch(e=>{
    notice='暂存写入失败，已停止录制：'+e.message;
    stop(notice);
  }).finally(()=>pendingWrites.delete(work));
  pendingWrites.add(work);
  return work;
}
function reader(message) {
  return worker('reader',{tabId:session.tabId,message:{...message,session:session.id}});
}
async function sample() {
  if (phase!=='recording') return;
  const current=session;
  let data;
  try {data=await reader({type:'sample'})} catch {}
  if (current!==session || phase!=='recording') return;
  latest=data?.metrics || [null,null,null];
  write(append('metrics',[{id:session.id,seq:counters.metrics++,at:Date.now(),values:latest}]));
  if(data?.ended) stop('直播已结束');
}
function releaseMedia() {
  clearInterval(timer); clearInterval(meterTimer);
  stream?.getTracks().forEach(t=>t.stop());
  stream=null;
  monitor?.close().catch(()=>{});
  monitor=null;
  recorder=null;
}
async function start(m) {
  if (phase!=='idle') throw new Error('已有录制任务');
  phase='starting'; notice=''; latest=[]; lastChat=null;
  try {
    const constraints={mandatory:{chromeMediaSource:'tab',chromeMediaSourceId:m.streamId}};
    stream=await navigator.mediaDevices.getUserMedia({audio:constraints,video:constraints});
    monitor=new AudioContext();
    const source=monitor.createMediaStreamSource(stream);
    const meter=monitor.createAnalyser();
    source.connect(meter); meter.connect(monitor.destination);
    const samples=new Float32Array(meter.fftSize);
    lastSound=Date.now();
    meterTimer=setInterval(()=>{
      meter.getFloatTimeDomainData(samples);
      if(samples.some(value=>Math.abs(value)>0.0001)) lastSound=Date.now();
    },500);
    await monitor.resume();
    const mimeType=['video/webm;codecs=vp9,opus','video/webm;codecs=vp8,opus','video/webm'].find(MediaRecorder.isTypeSupported);
    if(!mimeType) throw new Error('当前 Chrome 无法编码 WebM 录像');
    recorder=new MediaRecorder(stream,{mimeType,videoBitsPerSecond:5000000});
    session={id:crypto.randomUUID(),platform:m.platform,title:m.title || m.path,tabId:m.tabId,
      path:m.path,mimeType,start:Date.now(),downloads:{}};
    counters={parts:0,chat:0,metrics:0};
    await put('sessions',session);
    const baseline=await reader({type:'arm',path:m.path,platform:m.platform});
    if (!baseline?.ok) throw new Error('直播页面已切换，请重新开始');
    recorder.ondataavailable=e=>{
      if(e.data.size) write(append('parts',[{id:session.id,seq:counters.parts++,at:Date.now(),blob:e.data}]));
    };
    recorder.onstop=()=>finish().catch(failed);
    recorder.onerror=e=>stop('录制中断：'+(e.error?.message || '编码错误'));
    for (const track of stream.getTracks()) track.onended=()=>stop('标签页采集已结束');
    session.start=Date.now();
    recorder.start(2000); phase='recording';
    await put('sessions',session);
    await worker('badge',{text:'REC'});
    await sample(); if(phase==='recording') timer=setInterval(sample,10000);
  } catch(e) {
    if(recorder?.state==='recording') {stop('启动时发生异常'); throw e}
    if(session) {
      await reader({type:'disarm'}).catch(()=>{});
      await erase(session.id);
    }
    releaseMedia(); session=null; phase='idle'; throw e;
  }
}
function stop(reason) {
  if (phase!=='recording') return;
  phase='stopping'; session.end=Date.now(); session.reason=reason;
  clearInterval(timer);
  if (recorder.state!=='inactive') recorder.stop();
}
async function finish() {
  phase='stopping';
  session.end ||= Date.now();
  await reader({type:'disarm'}).catch(()=>{});
  releaseMedia(); await Promise.all([...pendingWrites]);
  session.chats=counters.chat;
  await put('sessions',session);
  await worker('badge',{text:''});
  await exportFiles();
}
function failed(e) {phase='recover'; notice='尚未保存完成：'+e.message+'。可点击继续保存。'}
async function downloadFile(key,blob,folder) {
  let id=session.downloads[key];
  let status=id && await worker('downloadStatus',{id});
  if(status?.state==='complete' && status.exists) return id;
  let url;
  try {
    if(status?.state!=='in_progress') {
      url=URL.createObjectURL(blob);
      id=await worker('download',{url,filename:folder+'/'+key});
      session.downloads[key]=id; await put('sessions',session);
    }
    for (;;) {
      status=await worker('downloadStatus',{id});
      if(status?.state==='complete') return id;
      if(status?.state!=='in_progress') throw new Error(status?.error || '下载任务中断');
      await new Promise(resolve=>setTimeout(resolve,450));
    }
  } finally {if(url) URL.revokeObjectURL(url)}
}
async function exportFiles() {
  phase='saving';
  const [parts,chats,metrics]=await Promise.all(['parts','chat','metrics'].map(name=>list(name,session.id)));
  const name=session.path.split('/').filter(Boolean).pop().replace(/[^\p{L}\p{N}_-]/gu,'_').slice(0,60);
  const stamp=localTime(session.start).replaceAll(':','-').replace(' ','_');
  const folder='直播录制/'+session.platform+'_'+name+'_'+stamp;
  const timeFields=at=>[localTime(at),clock(at-session.start),Math.max(0,at-session.start)];
  const header=['本地时间','录像时间','相对毫秒'];
  const messages=csv([[...header,'昵称','弹幕'],...chats.map(r=>[...timeFields(r.at),r.author,r.text])]);
  const samples=csv([[...header,'在线人数','点赞','累计观看'],...metrics.map(r=>[...timeFields(r.at),...r.values.map(v=>v ?? '未显示')])]);
  const videoId=parts.length ? await downloadFile('录像.webm',await videoBlob(parts,(session.end || parts.at(-1).at)-session.start),folder) : null;
  const chatId=await downloadFile('弹幕.csv',messages,folder);
  await downloadFile('指标.csv',samples,folder);
  const saved={id:videoId ?? chatId,folder,chats:chats.length,platform:session.platform,
    note:[session.reason,videoId?'':'本场未产生有效录像片段'].filter(Boolean).join('。')};
  await worker('saved',{last:saved}); await erase(session.id);
  lastSaved=saved; session=null; phase='idle'; latest=[]; lastChat=null; notice=saved.note || '本场录制已保存。';
}
async function dispatch(m) {
  await ready;
  switch(m.type) {
    case 'state': return state();
    case 'start': return start(m);
    case 'stop': return stop('');
    case 'retry': if(phase==='recover') exportFiles().catch(failed); return;
    case 'tabGone': if(m.tabId===session?.tabId) stop(m.reason); return;
    case 'rows':
      if(!['recording','stopping'].includes(phase) || m.session!==session?.id || m.tabId!==session.tabId) return;
      const rows=m.rows.filter(r=>r.at>=session.start && r.at<=(session.end || Infinity));
      if (rows.length) {
        lastChat=rows.at(-1);
        await write(append('chat',rows.map(r=>({...r,id:session.id,seq:counters.chat++}))));
      }
      return;
    case 'roomEnded': if(m.session===session?.id && m.tabId===session.tabId) stop(m.reason); return;
  }
}
chrome.runtime.onMessage.addListener((m,sender,reply)=>{
  if(m.target!=='recorder' || sender.url!==chrome.runtime.getURL('worker.js')) return;
  dispatch(m).then(value=>reply({ok:true,value}),e=>reply({ok:false,error:e.message}));
  return true;
});
