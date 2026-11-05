const dialogCommits=new WeakMap();
export function registerDraftCommit(values,commit){dialogCommits.set(values,commit);}
/** Only call after the server confirms that THIS form/dialog was committed. */
export function markFormCommitted(form) {if(form&&dialogCommits.has(form)){dialogCommits.get(form)();dialogCommits.delete(form);}else form?.dispatchEvent?.(new Event('bpa:form-committed',{bubbles:true}));}
