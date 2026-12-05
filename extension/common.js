export function roomFor(url) {
  try {
    const {hostname, pathname, protocol} = new URL(url);
    if (protocol !== 'https:') return null;
    if ((hostname === 'live.douyin.com' && /^\/\d+\/?$/.test(pathname)) ||
        (hostname === 'www.douyin.com' && /^\/follow\/live\/\d+\/?$/.test(pathname))) return '抖音';
    if (hostname === 'live.kuaishou.com' && /^\/(u|fw\/live)\/[^/]+\/?$/.test(pathname)) return '快手';
  } catch {}
  return null;
}

export function clock(ms) {
  const seconds = Math.floor(Math.max(0, ms) / 1000);
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map(n => String(n).padStart(2, '0')).join(':');
}

export function localTime(ms) {
  const d = new Date(ms);
  const pad = n => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + pad(d.getMonth()+1) + '-' + pad(d.getDate()) + ' ' +
    [d.getHours(), d.getMinutes(), d.getSeconds()].map(pad).join(':') + '.' + String(d.getMilliseconds()).padStart(3,'0');
}
export function csv(rows) {
  const field = value => {
    let s = String(value ?? '');
    if (/^[\s]*[=+@-]|^[\t\r]/.test(s)) s = "'" + s;
    return '"' + s.replaceAll('"','""') + '"';
  };
  return new Blob(['\uFEFF', ...rows.map(row => row.map(field).join(',')+'\r\n')], {type:'text/csv;charset=utf-8'});
}
