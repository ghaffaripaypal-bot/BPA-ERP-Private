const paths = {
  sparkles: 'M11 3l1.8 5.2L18 10l-5.2 1.8L11 17l-1.8-5.2L4 10l5.2-1.8L11 3Zm7 11v6m-3-3h6M5 15v4m-2-2h4',
  close: 'm4 4 16 16M20 4 4 20',
  attach: 'm8 13 6-6a2.2 2.2 0 0 1 3.1 3.1l-7.5 7.5a3.6 3.6 0 0 1-5.1-5.1l8.8-8.8a4.6 4.6 0 0 1 6.5 6.5l-8.6 8.6',
  send: 'M12 19V5m-6 6 6-6 6 6',
  stop: 'M7 7h10v10H7z',
  tag: 'M13 4h6a1 1 0 0 1 1 1v6l-8.5 8.5a1 1 0 0 1-1.4 0l-5.6-5.6a1 1 0 0 1 0-1.4L13 4Zm3.5 3.5h.01',
};

export default function ErpAssistantIcon({ name }: { name: keyof typeof paths }) {
  return <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="22" height="22"
    fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
    <path d={paths[name]} />
  </svg>;
}
