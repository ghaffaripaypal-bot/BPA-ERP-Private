// Runs only before the bootstrap of the isolated diagnostic document.
export function installPreview({prefix, assetBase}) {
  const notice = 'آزمون فقط‌خواندنی است؛ ثبت، تغییر و حذف در این مسیر بسته است.';
  const nativeFetch = window.fetch.bind(window);
  const nativePush = history.pushState.bind(history), nativeReplace = history.replaceState.bind(history);
  const apiPrefix = prefix + '-api';
  const mapNavigation = value => {
    const url = new URL(value || location.href, location.href);
    if (url.origin === location.origin && url.pathname === '/') url.pathname = prefix;
    return url.href;
  };
  history.pushState = (state, title, url) => nativePush(state, title, mapNavigation(url));
  history.replaceState = (state, title, url) => nativeReplace(state, title, mapNavigation(url));
  const blocked = () => new Response(JSON.stringify({error: notice}), {status:423, headers:{'Content-Type':'application/json'}});
  window.fetch = async (input, init) => {
    const request = input instanceof Request ? input : new Request(new URL(input, location.href));
    const method = (init?.method || request.method).toUpperCase();
    const url = new URL(request.url);
    if (method==='POST' && url.origin===location.origin && url.pathname==='/api/auth/login' && !url.search) {
      const body=init?.body ?? await request.text();
      return nativeFetch(location.origin+apiPrefix+'/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body,cache:'no-store',credentials:'same-origin',signal:init?.signal || request.signal});
    }
    if (!['GET','HEAD'].includes(method)) return blocked();
    if (url.origin === location.origin && url.pathname.startsWith('/api/')) {
      url.pathname = apiPrefix + url.pathname.slice(4);
      return nativeFetch(url.href, {method, cache:'no-store', credentials:'same-origin', signal:init?.signal || request.signal});
    }
    if (url.href.startsWith(assetBase + '/')) return nativeFetch(url.href,{method,cache:'no-store',credentials:'omit',signal:init?.signal || request.signal});
    return blocked();
  };
  // The ERP uses fetch. Fail closed for alternative request transports in this preview.
  XMLHttpRequest.prototype.open = function () { throw Error(notice); };
  navigator.sendBeacon = () => false;
  window.WebSocket = function () { throw Error(notice); };
  window.EventSource = function () { throw Error(notice); };
  document.addEventListener('submit', e => {
    const form=e.target;
    if(form.matches?.('.login-card > form') && form.querySelector('input[autocomplete="username"]') && form.querySelector('input[autocomplete="current-password"]')) return;
    e.preventDefault();e.stopImmediatePropagation();
  }, true);
  document.addEventListener('click', e => {
    const a=e.target.closest?.('a[href]'); if (!a) return;
    const url=new URL(a.href, location.href);
    if (url.origin===location.origin && url.pathname==='/') a.href=mapNavigation(a.href);
    else if (url.origin!==location.origin || !url.pathname.startsWith(prefix)) {e.preventDefault();e.stopImmediatePropagation();}
  },true);
  document.addEventListener('DOMContentLoaded', () => {
    const banner=document.createElement('aside'); banner.id='bpa-netafraz-preview';
    banner.textContent='آزمون نت‌افراز · نسخهٔ ۰٫۲۲٫۱۳ · ورود فعال است؛ ثبت و تغییر اطلاعات کاری غیرفعال است.';
    banner.setAttribute('role','note');document.body.prepend(banner);
  });
}
