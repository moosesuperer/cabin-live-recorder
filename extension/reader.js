(() => {
  if (globalThis.__liveTakeReader) return;
  globalThis.__liveTakeReader=true;
  const douyin=location.hostname.endsWith('douyin.com');
  const rows=douyin ? '.webcast-chatroom___item,[data-e2e="chat-message"]' :
    '.chat-history .virt-list__client > div:not([data-id]) > div,.chat-item,.chat-message,.comment-item,.chat-info,.chat-content-item,.chat-list li,[class*="chat-item"],[class*="comment-item"],[class*="chatMessage"]';
  let session, roomPath, observer, seen, sending;
  const clean=s=>(s || '').replace(/\u200b/g,'').trim();
  const visible=el=>Boolean(el?.getClientRects().length && getComputedStyle(el).visibility!=='hidden');
  function textWithEmoji(el) {
    if(!el) return '';
    const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT|NodeFilter.SHOW_ELEMENT);
    const parts=[];
    while(walker.nextNode()) {
      const n=walker.currentNode;
      if(n.nodeType===Node.TEXT_NODE) parts.push(n.nodeValue);
      else if(n.tagName==='IMG') parts.push(n.alt || n.title || '[表情]');
    }
    return clean(parts.join(''));
  }
  function readMessage(el) {
    if(!visible(el) || el.querySelector('.webcast-chatroom__room-message') || el.matches('[class*="bottom_message"]')) return;
    let author, text;
    if (douyin) {
      const content=el.querySelectorAll('[class*="content-with-emoji-text"],[class*="content-with-emoji-emoji"]');
      if(content.length) {
        const nameNode=el.querySelector('[data-e2e="message-owner-name"],.webcast-chatroom___username');
        const prefix=document.createRange();
        prefix.selectNodeContents(el); prefix.setEndBefore(content[0]);
        // The level and fan badges are sibling text nodes before the nickname.
        const nameParts=document.createTreeWalker(prefix.cloneContents(),NodeFilter.SHOW_TEXT);
        let lastName='';
        while(nameParts.nextNode()) {
          const part=clean(nameParts.currentNode.nodeValue).replace(/[：:]\s*$/,'').trim();
          if(part) lastName=part;
        }
        author=clean(nameNode?.textContent || lastName).replace(/[：:]\s*$/,'');
        text=Array.from(content,n=>textWithEmoji(n) || '[表情]').join('');
      }
    } else {
      const who=el.querySelector('.username,.user-name,.nick-name,.nickname,.name,[class*="userName"],[class*="nickName"]');
      const body=el.querySelector('.comment,.message-content,.chat-text,.text-content,.content,[class*="commentText"]');
      if(who && body) {author=clean(who.textContent).replace(/[：:]$/,'');text=textWithEmoji(body)}
    }
    if(!author || !text) {
      const match=/^([^：:\n]{1,60})[：:]\s*([\s\S]+)$/.exec(textWithEmoji(el));
      if(!match || /^(系统|公告|温馨提示|直播公告)$/.test(clean(match[1]))) return;
      author=clean(match[1]);text=clean(match[2]);
    }
    if(author && text) return {at:Date.now(),author,text};
  }
  function historyEntries(root) {
    const entries=new Map(), skip=new Set();
    // Virtual-list builds can change item classes; use one rendered nickname/message
    // pair per row when the list supplies no stable item identifiers.
    const keyed=[...root.querySelectorAll('.virt-list__client [data-id]')]
      .filter(el=>!['header','footer','stickyHeader','stickyFooter'].includes(el.dataset.id));
    const nodes=keyed.length ? keyed : [...root.querySelectorAll('li,div,p,span')].reverse();
    for(const el of nodes) {
      if(skip.has(el)) continue;
      const message=readMessage(el);
      if(!message) continue;
      entries.set(el,message);
      for(let parent=el.parentElement;parent && parent!==root;parent=parent.parentElement) skip.add(parent);
    }
    return keyed.length ? entries : new Map([...entries].reverse());
  }
  function added(records) {
    const observedAt=Date.now();
    const candidates=new Set(), histories=new Set();
    for(const mutation of records) {
      const nodes=[mutation.target,...mutation.addedNodes];
      for(const node of nodes) {
        const el=node.nodeType===Node.ELEMENT_NODE ? node : node.parentElement;
        if(!el) continue;
        if(!douyin) {
          const history=el.closest('.chat-history');
          if(history) {histories.add(history);continue}
          if(node!==mutation.target) for(const root of el.querySelectorAll('.chat-history')) histories.add(root);
        }
        const closest=el.closest(rows);
        if(closest) candidates.add(closest);
        if(node!==mutation.target) for(const child of el.querySelectorAll(rows)) candidates.add(child);
      }
    }
    const parsed=new Map();
    for(const root of histories) for(const [el,message] of historyEntries(root)) parsed.set(el,message);
    for(const el of candidates) {
      if((!douyin && el.closest('.chat-history')) || el.querySelector(rows)) continue;
      parsed.set(el,readMessage(el));
    }
    const messages=[];
    for(const [el,message] of parsed) {
      if(!message) continue;
      const sig=message.author+'\n'+message.text;
      if(seen.get(el)===sig) continue;
      seen.set(el,sig);messages.push({...message,at:observedAt});
    }
    if(!messages.length) return;
    const id=session;
    sending=sending.then(()=>chrome.runtime.sendMessage({target:'worker',type:'rows',session:id,rows:messages})).catch(()=>{});
  }
  const number='(\\d[\\d,]*(?:\\.\\d+)?\\s*[万亿千wWkK]?\\+?)';
  const rules=['在线观众|在线人数|人在线|在线用户','本场点赞|点赞数|个赞|获赞|点赞','累计观看(?:人数|人次)?|累计观众|人次观看|观看人次'];
  function metrics() {
    const values=[null,null,null];
    const audience=document.querySelector('[data-e2e="live-room-audience"]');
    if(visible(audience) && new RegExp('^'+number+'$').test(clean(audience.textContent))) values[0]=clean(audience.textContent);
    if(!douyin) {
      const likes=document.querySelector('.like-group');
      const value=clean(likes?.innerText);
      if(visible(likes) && new RegExp('^'+number+'$').test(value)) values[1]=value;
    }
    const roots=document.querySelectorAll('[data-e2e="rooom-info-bar-anchor"],[class*="live-info"],[class*="room-info"],[class*="like-count"],[class*="viewer-count"],[class*="audience"],[class*="watch-count"]');
    const lines=[];
    for(const el of roots) if(visible(el)) lines.push(el.innerText);
    // Page text is split into short adjacent lines to accommodate labels and values in sibling nodes.
    const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
    while(walker.nextNode()) {
      const node=walker.currentNode, label=clean(node.nodeValue), el=node.parentElement;
      if(label.length>55 || !/在线|观看|点赞|获赞|个赞/.test(label) || !visible(el) ||
        el.closest(rows+',script,style,textarea,button,[role="button"]')) continue;
      lines.push(label);
      const nearby=el.parentElement?.innerText;
      if(nearby && nearby.length<65) lines.push(nearby);
    }
    for(const raw of lines) {
      if(!raw || raw.length>150) continue;
      const line=raw.replace(/[·：:\s]+/g,' ');
      rules.forEach((rule,i)=>{
        if(values[i]!=null) return;
        const match=line.match(new RegExp(number+' *(?:'+rule+')')) || line.match(new RegExp('(?:'+rule+') *'+number));
        if(match) values[i]=clean(match[1]);
      });
    }
    return values;
  }
  function sample() {
    const ended=location.pathname!==roomPath || [...document.querySelectorAll('[class*="end"],[class*="offline"],[data-e2e*="end"]')]
      .some(el=>visible(el) && /^(直播已结束|本场直播已结束|主播已下播|直播结束)$/.test(clean(el.innerText)));
    return {metrics:metrics(),ended};
  }
  document.addEventListener('ended', event=>{
    if(!session || !(event.target instanceof HTMLVideoElement) || !visible(event.target)) return;
    const previous=session;
    setTimeout(()=>{
      if(session!==previous || [...document.querySelectorAll('video')].some(v=>visible(v) && !v.ended && !v.paused)) return;
      chrome.runtime.sendMessage({target:'worker',type:'roomEnded',session,reason:'直播播放已结束'}).catch(()=>{});
    },3000);
  },true);
  chrome.runtime.onMessage.addListener((m,sender,reply)=>{
    if(sender.id!==chrome.runtime.id) return;
    if(m.type==='inspect') {
      reply({playing:[...document.querySelectorAll('video')].some(v=>visible(v) && !v.paused && !v.ended && v.readyState>=2)});
    } else if(m.type==='arm') {
      if(location.pathname!==m.path) {reply({ok:false});return}
      observer?.disconnect();
      session=m.session; roomPath=m.path; seen=new WeakMap();sending=Promise.resolve();
      for(const el of document.querySelectorAll(rows)) {
        const r=readMessage(el);
        if(r) seen.set(el,r.author+'\n'+r.text);
      }
      if(!douyin) for(const root of document.querySelectorAll('.chat-history')) {
        for(const [el,r] of historyEntries(root)) seen.set(el,r.author+'\n'+r.text);
      }
      observer=new MutationObserver(added);
      observer.observe(document.body,{childList:true,characterData:true,subtree:true});
      reply({ok:true});
    } else if(m.session===session && m.type==='sample') reply(sample());
    else if(m.session===session && m.type==='disarm') {
      if(observer) {added(observer.takeRecords());observer.disconnect();observer=null}
      sending.finally(()=>{session=null;reply({ok:true})});
      return true;
    }
  });
})();
