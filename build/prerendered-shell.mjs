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
