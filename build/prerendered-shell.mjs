import {requestedWorkspaceCode} from '../app/lib/workspace-code-intent.mjs';
export {requestedWorkspaceCode};

// The inline pending-session shell has its own critical styles. Keep large
// workspace styles downloading without blocking parsing that truthful shell.
// Remove temporary attributes once loaded, before React hydrates the document.
export function deferShellStyles(html){
 return html.replace(/<link\b[^>]*\brel="stylesheet"[^>]*\/?\s*>/g,link=>{
  if(/\bmedia=/.test(link))return link;
  const href=link.match(/\bhref="([^"]+)"/)?.[1];
  if(!href)throw Error('SHELL_STYLESHEET_WITHOUT_HREF');
  const deferred=link.replace(/\/?\s*>$/,' media="print" onload="this.onload=null;this.removeAttribute(\'onload\');this.removeAttribute(\'media\')"/>');
  return `<link rel="preload" as="style" href="${href}"/>${deferred}<noscript>${link}</noscript>`;
 });
}

export function prioritizeShellBootstrap(html){
 return html.replace(/<link\b[^>]*\brel="modulepreload"[^>]*>/gi,link=>
  /\bhref="\/_next\/static\/chunks\/index-[^"]+\.js"/.test(link)
   ?link.replace(/\bfetchPriority="low"/i,'fetchPriority="high"'):link);
}

const workspaceEntries={performance:'app/components/workspaces/PerformanceReviewView.tsx',reports:'app/components/workspaces/ManagementReportsView.tsx',audit:'app/components/AuditReport.tsx'};
const validCodeFile=file=>typeof file==='string'&&/^_next\/static\/chunks\/[A-Za-z0-9_.-]+\.js$/.test(file);
export function workspaceCodePreloads(manifest){
 return Object.fromEntries(Object.entries(workspaceEntries).map(([name,entry])=>{
  const files=[],seen=new Set();
  const visit=key=>{
   if(seen.has(key))return;seen.add(key);
   const chunk=manifest[key];
   if(!chunk||!validCodeFile(chunk.file))throw Error('WORKSPACE_PRELOAD_DEPENDENCY_INVALID:'+name);
   files.push(chunk.file);
   for(const dependency of chunk.imports||[])visit(dependency);
  };
  visit(entry);return [name,files];
 }));
}

// These importers load PUBLIC executable assets only. React keeps its original
// stable lazy component types and imports the same ESM URLs after authentication.
// No API, session value, user data or persistent cache is read by this script.
export function preloadRequestedWorkspaceCode(html,manifest){
 const preloads=workspaceCodePreloads(manifest);
 const importers=Object.entries(workspaceEntries).map(([key,entry])=>{
  const file=manifest[entry]?.file;
  if(!validCodeFile(file))throw Error('WORKSPACE_PRELOAD_ENTRY_INVALID:'+key);
  return `${JSON.stringify(key)}:()=>import(${JSON.stringify('/'+file)})`;
 }).join(',');
 const script=`<script type="module">const select=${requestedWorkspaceCode.toString()};const selected=select(location.search);const preloads=${JSON.stringify(preloads)};const importers={${importers}};for(const key of selected)for(const file of preloads[key]){const href='/'+file;let link=Array.from(document.querySelectorAll('link[rel="modulepreload"]')).find(item=>item.getAttribute('href')===href);if(!link){link=document.createElement('link');link.rel='modulepreload';link.crossOrigin='anonymous';link.href=href;link.fetchPriority='high';document.head.appendChild(link);}else link.fetchPriority='high';}for(const key of selected)void importers[key]().catch(()=>{});</script>`;
 if(!html.includes('</head>'))throw Error('SHELL_HEAD_MISSING');
 return html.replace('</head>',script+'</head>');
}
