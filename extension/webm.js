// Chromium writes an unknown-length Segment followed by a short Info header.
// Fill Duration before exporting, so a saved recording has a usable seek bar.
export async function videoBlob(parts, durationMs) {
  const file=new Blob(parts.map(p=>p.blob),{type:'video/webm'});
  if(!(durationMs>0)) return file;
  const data=new Uint8Array(await file.slice(0,4096).arrayBuffer());
  const marker=[0x15,0x49,0xa9,0x66];
  const i=data.findIndex((_,n)=>marker.every((v,j)=>data[n+j]===v));
  if(i<0 || !(data[i+4]&0x80)) return file;
  const size=data[i+4]&0x7f, end=i+5+size;
  if(size+11>=127 || end>data.length) return file;
  // Only modify Chrome's streaming header with a 1 ms timecode scale and
  // no existing duration, seek table or finite Segment size to invalidate.
  const info=data.slice(i+5,end);
  const scale=[0x2a,0xd7,0xb1,0x83,0x0f,0x42,0x40];
  if(!scale.every((v,j)=>info[j]===v) || info.some((v,j)=>v===0x44 && info[j+1]===0x89)) return file;
  const streaming=[0x18,0x53,0x80,0x67,1,255,255,255,255,255,255,255];
  if(!streaming.every((v,j)=>data[i-streaming.length+j]===v)) return file;
  const duration=new Uint8Array(11);
  duration.set([0x44,0x89,0x88]);
  new DataView(duration.buffer).setFloat64(3,durationMs);
  return new Blob([file.slice(0,i+4),Uint8Array.of(0x80|(size+11)),info,duration,file.slice(end)],{type:file.type});
}
