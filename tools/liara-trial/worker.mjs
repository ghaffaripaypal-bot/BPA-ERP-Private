/* global HTMLRewriter -- Cloudflare Workers runtime global */
import app from '../../dist/server/index.js';

// This wrapper is bundled only into the isolated Liara trial artifact.
// It has no production configuration, remote bindings, cron or SMS secrets.
export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === '/api/liara-trial-info') {
      return Response.json({environment:'liara-trial',productionData:false,storage:'isolated-local-emulation',version:env.TRIAL_VERSION}, {
        headers:{'Cache-Control':'no-store','X-BPA-Environment':'liara-trial'},
      });
    }
    if (env.BPA_ENVIRONMENT !== 'liara-trial') return new Response('Trial configuration required',{status:503});
    if (url.pathname === '/api/auth/pin-recovery') return Response.json({error:'ارسال پیامک در محیط آزمایشی غیرفعال است.'},{status:403});
    // The Liara ingress terminates TLS; the application must issue secure cookies.
    url.protocol = 'https:';
    const upstream = new Request(url,request);
    let response = url.pathname.startsWith('/api/')
      ? await app.fetch(upstream,env,ctx)
      : await env.ASSETS.fetch(upstream);
    const headers = new Headers(response.headers);
    headers.set('X-BPA-Environment','liara-trial');
    headers.set('X-Robots-Tag','noindex, nofollow, noarchive');
    if (headers.get('Content-Type')?.includes('text/html')) {
      headers.set('Cache-Control','no-store');headers.delete('Content-Length');
      response = new HTMLRewriter().on('body',{
        element(element) {
          element.prepend('<aside dir="rtl" style="position:sticky;top:0;z-index:2147483646;background:#fff2ce;color:#624513;text-align:center;padding:8px;font:13px/1.8 Vazir,Tahoma;border-bottom:1px solid #ddc587">آزمایش مستقل لیارا · اطلاعات ساختگی · پیامک غیرفعال · سایت اصلی نیست</aside>',{html:true});
        },
      }).transform(new Response(response.body,{status:response.status,headers}));
      return response;
    }
    return new Response(response.body,{status:response.status,headers});
  },
};
