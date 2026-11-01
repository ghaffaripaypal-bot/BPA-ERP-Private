import {requestedWorkspaceCode} from '../app/lib/workspace-code-intent.mjs';
export {requestedWorkspaceCode};

// Preserve the original shell's cascade after JS chunk grouping. These are
// source owners, not emitted filename/hash guesses. Unknown sheets retain
// their original slots, tags and order; no CSS content is rewritten.
export const shellCssOrder=Object.freeze(['app/workbench.css','app/push-preferences.css','app/components/collection-filter-status.css','app/daily-work-reports.css']);
export function preserveShellStyleOrder(html,manifest,{owners}){
 const ranks=new Map(shellCssOrder.map((source,index)=>[source,index])),assets=new Map(),found=new Set();
 for(const owner of owners){
  const matched=owner.sources.filter(source=>ranks.has(source));if(!matched.length)continue;
  const ownerRanks=new Set(matched.map(source=>ranks.get(source)));
  if(ownerRanks.size!==1)throw Error('SHELL_CSS_OWNERS_MERGED_ACROSS_PRECEDENCE');
  const css=Object.values(manifest).find(chunk=>chunk.file===owner.file)?.css||[];
  if(!css.length)throw Error('SHELL_CSS_OWNER_ASSET_MISSING');
  for(const source of matched)found.add(source);
  for(const file of css){const href='/'+file,rank=[...ownerRanks][0];if(assets.has(href)&&assets.get(href)!==rank)throw Error('SHELL_CSS_AMBIGUOUS_OWNER');assets.set(href,rank);}
 }
 if(shellCssOrder.some(source=>!found.has(source)))throw Error('SHELL_CSS_SOURCE_OWNER_MISSING');
 const pattern=/<link\b[^>]*\brel="stylesheet"[^>]*>/g,known=[];
 for(const match of html.matchAll(pattern)){const href=match[0].match(/\bhref="([^"]+)"/)?.[1];if(assets.has(href))known.push({tag:match[0],rank:assets.get(href)});}
 if(new Set(known.map(item=>item.rank)).size!==shellCssOrder.length)throw Error('SHELL_CSS_SOURCE_LINK_MISSING');
 known.sort((a,b)=>a.rank-b.rank);let index=0;
 return html.replace(pattern,tag=>assets.has(tag.match(/\bhref="([^"]+)"/)?.[1])?known[index++].tag:tag);
}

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
