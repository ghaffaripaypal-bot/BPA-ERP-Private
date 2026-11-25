(() => {
  if (window.top !== window || !window.BpaSaveFile) return;
  const channel = window.BpaSaveFile;
  const objects = new Map();
  const createObjectUrl = URL.createObjectURL;
  const revokeObjectUrl = URL.revokeObjectURL;
  const open = window.open;
  const click = HTMLAnchorElement.prototype.click;
  let pending;

  window.open = function (url, ...args) {
    if (url === '' || url === 'about:blank') return null;
    return open.call(this, url, ...args);
  };

  URL.createObjectURL = function (object) {
    const url = createObjectUrl.call(this, object);
    if (object instanceof Blob) objects.set(url, object);
    return url;
  };

  URL.revokeObjectURL = function (url) {
    objects.delete(String(url));
    return revokeObjectUrl.call(this, url);
  };

  function post(record) {
    channel.postMessage(JSON.stringify(record));
  }

  function download(anchor) {
    if (!anchor.hasAttribute('download')) return false;
    const blob = objects.get(anchor.href);
    if (!blob) return false;
    if (!pending) {
      pending = { blob, offset: 0 };
      post({ op: 'start', name: anchor.download, mime: blob.type, size: blob.size });
    }
    return true;
  }

  HTMLAnchorElement.prototype.click = function (...args) {
    if (!download(this)) return click.apply(this, args);
  };

  document.addEventListener('click', event => {
    const anchor = event.target instanceof Element && event.target.closest('a[download]');
    if (anchor && !event.defaultPrevented && download(anchor)) event.preventDefault();
  });

  channel.onmessage = async event => {
    if (event.data === 'cancel' || event.data === 'done') {
      pending = null;
      return;
    }
    const transfer = pending;
    if (!transfer || (event.data !== 'ready' && event.data !== 'next')) return;
    if (transfer.offset === transfer.blob.size) {
      post({ op: 'finish' });
      return;
    }
    try {
      const next = transfer.blob.slice(transfer.offset, transfer.offset + 48 * 1024);
      const bytes = new Uint8Array(await next.arrayBuffer());
      if (pending !== transfer) return;
      transfer.offset += bytes.length;
      post({ op: 'chunk', bytes: btoa(String.fromCharCode(...bytes)) });
    } catch {
      if (pending === transfer) post({ op: 'cancel' });
    }
  };
})();
