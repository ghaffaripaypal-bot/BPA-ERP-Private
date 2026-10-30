from pathlib import Path
import base64, html, json, re, subprocess

root = Path(__file__).resolve().parents[2]
out = root / 'output/reports-apk4'
config = json.loads((out / 'final-report-data.json').read_text(encoding='utf-8-sig'))
assert config.get('verificationRecorded') is True, 'Final verification must be recorded before delivery'
assert 'PENDING' not in json.dumps(config, ensure_ascii=False), 'Report data is incomplete'
assert re.fullmatch(r'[0-9a-f]{40}', config['source']), 'Exact source commit required'
assert re.fullmatch(r'[0-9a-f]{40}', config['codeCommit']), 'Exact application code commit required'
font = base64.b64encode((root / 'public/fonts/Vazir.ttf').read_bytes()).decode()
esc = html.escape

def inline(text):
    text = esc(text)
    text = re.sub(r'`([^`]+)`', r'<code>\1</code>', text)
    text = re.sub(r'\*\*([^*]+)\*\*', r'<strong>\1</strong>', text)
    def link(match):
        label, target = match.group(1), match.group(2)
        if not re.match(r'^(?:https?:|mailto:|#|/|[A-Za-z]:)', target):
            target = '../../output/reports-apk4/' + target
        return '<a href="' + target + '">' + label + '</a>'
    text = re.sub(r'\[([^]]+)\]\(([^)]+)\)', link, text)
    return text

def markdown(text):
    lines = text.splitlines(); result = []; i = 0
    while i < len(lines):
        line = lines[i].strip()
        if not line or re.match(r'</?div\b', line): i += 1; continue
        if line.startswith('```'):
            code = []; i += 1
            while i < len(lines) and not lines[i].startswith('```'): code.append(lines[i]); i += 1
            result.append('<pre dir="ltr">' + esc('\n'.join(code)) + '</pre>'); i += 1; continue
        if line.startswith('|'):
            rows = []
            while i < len(lines) and lines[i].strip().startswith('|'):
                cells = lines[i].strip().strip('|').split('|')
                if not all(re.match(r'^\s*:?-+:?\s*$', c) for c in cells): rows.append(cells)
                i += 1
            if rows:
                result.append('<div class="table-wrap"><table><thead><tr>' + ''.join('<th>' + inline(c.strip()) + '</th>' for c in rows[0]) + '</tr></thead><tbody>' + ''.join('<tr>' + ''.join('<td>' + inline(c.strip()) + '</td>' for c in row) + '</tr>' for row in rows[1:]) + '</tbody></table></div>')
            continue
        heading = re.match(r'^(#{1,6})\s+(.+)', line)
        if heading:
            level = min(5, len(heading[1]) + 1); result.append(f'<h{level}>' + inline(heading[2]) + f'</h{level}>'); i += 1; continue
        if re.match(r'^[-*]\s+', line):
            items = []
            while i < len(lines) and re.match(r'^\s*[-*]\s+', lines[i]):
                items.append(re.sub(r'^\s*[-*]\s+', '', lines[i])); i += 1
            result.append('<ul>' + ''.join('<li>' + inline(v) + '</li>' for v in items) + '</ul>'); continue
        paragraph = [line]; i += 1
        while i < len(lines) and lines[i].strip() and not re.match(r'^(#|\||```|[-*]\s|</?div\b)', lines[i].strip()): paragraph.append(lines[i].strip()); i += 1
        result.append('<p>' + inline(' '.join(paragraph)) + '</p>')
    return '\n'.join(result)

sections = []
for card in config['cards']:
    rows = ''.join('<tr><td><code>' + esc(ac[0]) + '</code></td><td>' + esc(ac[1]) + '</td><td>' + esc(ac[2]) + '</td></tr>' for ac in card['acs'])
    children = ''.join('<h3>' + esc(ch['title']) + '</h3><div class="table-wrap"><table><tbody>' + ''.join('<tr><th>' + esc(r[0]) + '</th><td>' + esc(r[1]) + '</td></tr>' for r in ch['rows']) + '</tbody></table></div>' for ch in card.get('children', []))
    evidence = []
    for name in card['reports']:
        path = out / name
        if path.exists(): evidence.append('<details><summary>شرح و شواهد: ' + esc(name) + '</summary><p><a href="../../output/reports-apk4/' + esc(name) + '">فایل منبع این بخش</a></p>' + markdown(path.read_text(encoding='utf-8-sig')) + '</details>')
        else: raise FileNotFoundError(path)
    sections.append('<section id="' + esc(card['id']) + '"><h2>' + esc(card['title']) + '</h2><p>' + esc(card['summary']) + '</p><p class="source">کامیت‌های منبع: <code>' + esc(card['commits']) + '</code></p><div class="table-wrap"><table><thead><tr><th>معیار</th><th>نتیجهٔ محلی</th><th>حد یا شاهد</th></tr></thead><tbody>' + rows + '</tbody></table></div>' + children + ''.join(evidence) + '</section>')

changes = ''.join('<tr><th>' + esc(v['area']) + '</th><td>' + esc(v['preserved']) + '</td><td>' + esc(v['new']) + '</td><td>' + esc(v['limit']) + '</td></tr>' for v in config['changes'])

review = '<section id="final-review"><h2>بازبینی سراسری و اصلاح یافته‌ها</h2><p>' + esc(config['reviewSummary']) + '</p>' + ''.join('<details><summary>' + esc(name) + '</summary>' + markdown((out/name).read_text(encoding='utf-8-sig')) + '</details>' for name in config['reviewReports']) + '</section>'
rulings = '<h3>تفسیرهای فنی ثبت‌شده و هزینه تغییر</h3><ul>' + ''.join('<li>' + esc(v) + '</li>' for v in config['rulings']) + '</ul>'

gates = ''.join('<tr><th>' + esc(g['name']) + '</th><td>' + esc(g['result']) + '</td><td><a href="../../output/reports-apk4/' + esc(g['path']) + '">' + esc(g['path']) + '</a></td></tr>' for g in config['gates'])
unavailable = '<h3>کیس‌های نامشخص به‌دلیل نبود ورودی</h3><p>' + esc(config['browserPartial']) + '</p><details><summary>سه FAIL خام وابسته به کپی خصوصی مفقود</summary><ul>' + ''.join('<li><code>' + esc(v['file']) + '</code> — ' + esc(v['title']) + '<br>' + esc(v['status']) + '<br><small>' + esc(v['reason']) + '</small></li>' for v in config['unavailable']) + '</ul></details>'

skips = ''.join('<li><code>' + esc(v['file']) + '</code>: ' + esc(v['reason']) + '</li>' for v in config['skips'])
decisions = ''.join('<li>' + esc(v) + '</li>' for v in config['decisions'])
nav = ''.join('<a href="#' + esc(c['id']) + '">' + esc(c['title']) + '</a>' for c in config['cards'])
page = '''<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>گزارش تحویل محلی گزارش‌های BPA — {{BPA_REPORT_COMPLETEDDATE}}</title><style>
@font-face{font-family:Vazir;src:url('data:font/ttf;base64,{{BPA_REPORT_FONT}}') format('truetype');font-weight:100 900;font-display:block}*{box-sizing:border-box}html{scroll-behavior:smooth}body{font-family:Vazir,sans-serif;direction:rtl;text-align:right;margin:0;background:#edf2f5;color:#172d3d;line-height:1.95;font-size:14px}main{max-width:1180px;margin:auto;padding:28px}header,section{background:#fff;border:1px solid #cbdbe4;border-radius:14px;padding:25px;margin:18px 0;overflow-wrap:anywhere}header{border-top:7px solid #176d80}h1{font-size:28px;line-height:1.7;margin:0 0 12px}h2{font-size:21px;color:#115567;margin:0 0 12px}h3,h4,h5{color:#244d61;line-height:1.8}p{margin:9px 0}a{color:#095a78;text-decoration:underline;text-underline-offset:3px}code,bdi{direction:ltr;unicode-bidi:isolate;overflow-wrap:anywhere}code{font-family:Vazir,sans-serif;background:#f1f5f8;padding:1px 4px;border-radius:4px}.source{font-size:12px;color:#4e6575}.pill{display:inline-block;background:#fff1d7;color:#754b02;padding:6px 13px;border-radius:30px;margin:4px 0}.notice{border-inline-start:4px solid #c17c12;background:#fff8eb;padding:12px}.table-wrap{max-width:100%;overflow:auto}table{width:100%;border-collapse:collapse;margin:12px 0;font-size:13px}th,td{padding:10px;vertical-align:top;text-align:right;border:1px solid #d5e1e8}th{background:#edf5f7}tr:nth-child(even) td{background:#fbfcfd}nav{display:flex;gap:8px 16px;flex-wrap:wrap;margin-top:15px}details{border:1px solid #d7e2e8;padding:12px;margin:15px 0;border-radius:8px}summary{cursor:pointer;color:#155c70;font-weight:bold;min-height:35px}pre{font-family:Vazir,sans-serif;white-space:pre-wrap;overflow-wrap:anywhere;background:#f2f5f7;padding:12px;text-align:right;font-size:11px}li{margin:6px 0}ul{padding-inline-start:24px}.no-print{display:block}button{font:inherit;padding:8px 15px;border:1px solid #93b1c1;background:white;color:#17485a;border-radius:7px;cursor:pointer}footer{font-size:12px;color:#526c7e;padding:12px}
@media(max-width:650px){main{padding:10px}header,section{padding:16px;margin:12px 0}h1{font-size:23px}h2{font-size:19px}th,td{padding:8px;min-width:110px}body{font-size:13px}nav a{min-height:32px}details{padding:9px}}
@media print{@page{size:A4;margin:14mm}body{background:white;font-size:10px;line-height:1.7}main{padding:0;max-width:none}header,section{border:0;border-radius:0;padding:0;margin:0 0 18px}h1{font-size:23px}h2{font-size:18px;break-after:avoid}h3,h4{break-after:avoid}table{font-size:9px;table-layout:fixed}th,td{min-width:0;padding:5px;overflow-wrap:anywhere}thead{display:table-header-group}tr{break-inside:avoid}.table-wrap{overflow:visible}details{border:0;padding:0}summary{font-size:12px;margin-top:12px}details>*{display:block}nav,.no-print{display:none!important}a{color:inherit}pre{font-size:8px}footer{font-size:9px}}
</style></head><body><main><header><h1>تحویل محلی گزارش‌های مدیریتی BPA</h1><p>{{BPA_REPORT_COMPLETEDDATE}} · نسخهٔ برنامه همچنان <bdi>۰٫۲۳٫۱</bdi> · شاخهٔ <code>codex/reports-apk4</code></p><span class="pill">کد و آزمون محلی؛ پذیرش زنده انجام نشده است</span><p>{{BPA_REPORT_SYNOPSIS}}</p><p class="source">پایهٔ شاخه: <code>5fd821c2</code>، پس از کد منتشرشدهٔ <code>ac056950</code>. کد برنامهٔ بررسی‌شده: <code>{{BPA_REPORT_CODECOMMIT}}</code>؛ snapshot شاخه و شواهد آزموده‌شده: <code>{{BPA_REPORT_SOURCE}}</code>؛ کامیت مستندسازی نهایی از این شناسه‌ها جدا است.</p><p class="notice">همهٔ عددهای تست، از جمله نمونه‌های ماه آبان و هدف/تولید، فیکسچر مصنوعی‌اند. هیچ دادهٔ واقعی، BOM، موجودی، نرخ، کد پایه یا تاریخچهٔ کارخانه با این کار ساخته یا بازنویسی نشده است. هیچ push، انتشار، پیامک، هزینه یا API زنده اجرا نشد.</p><nav>{{BPA_REPORT_NAV}}</nav><p class="no-print"><button type="button" onclick="window.print()">چاپ / ذخیره PDF گزارش</button></p></header><section id="change-map"><h2>رفتار موجود و تغییر این شاخه</h2><div class="table-wrap"><table><thead><tr><th>بخش</th><th>رفتار موجود که حفظ شد</th><th>تغییر محلی این شاخه</th><th>مرز تحویل</th></tr></thead><tbody>{{BPA_REPORT_CHANGES}}</tbody></table></div></section><section id="verification"><h2>گیت‌های نهایی و کیفیت شواهد</h2><div class="table-wrap"><table><thead><tr><th>گیت</th><th>نتیجهٔ دقیق</th><th>شاهد قابل بررسی</th></tr></thead><tbody>{{BPA_REPORT_GATES}}</tbody></table></div><p>اجرای نیمه‌تمام baseline و هر اجرای شکست‌خورده در شواهد خام حفظ شده‌اند و به‌عنوان موفق شمرده نشده‌اند. هر گیت به source ثبت‌شده در summary خودش مربوط است؛ اجرای کامل واحدِ دارای یک assert قدیمی و بازاجرای فایل اصلاح‌شده جدا و دقیق ثبت شده‌اند، نه به‌عنوان یک اجرای کاملِ سبز. سنجش‌های سرعت صرفاً localhost و دادهٔ مصنوعی‌اند و سرعت شبکه یا کارخانه را اثبات نمی‌کنند.</p><h3>کنارگذاری‌ها و ورودی‌های فراهم‌نشده</h3><details><summary>نام و دلیل هر کنارگذاری</summary><ul>{{BPA_REPORT_SKIPS}}</ul></details>{{BPA_REPORT_UNAVAILABLE}}</section>{{BPA_REPORT_SECTIONS}}{{BPA_REPORT_REVIEW}}<section id="decisions"><h2>تصمیم‌ها، مرزهای داده و موارد باز</h2><ul>{{BPA_REPORT_DECISIONS}}</ul>{{BPA_REPORT_RULINGS}}<p class="notice">والد گزارش‌ها و کارت‌های دارای گیت انتشار باز می‌مانند. بکاپ تازه و بازیابی مستقل پیش از انتشار، مجوز انتشار، نصب لیارا و پذیرش دقیق هر معیار روی داده و نقش واقعی در این نوبت انجام نشده‌اند. وضعیت فعلی هر کارت در Beads با کامیت و شواهد آزمون ثبت شده است.</p></section><footer>این سند از سورس، قرارداد معیارها، Beads و لاگ‌های همین شاخه تولید شده است. فونت وزیر از دارایی اصلی پروژه در خود این HTML گنجانده شده است؛ نمایش درست آن به شبکه یا همراه‌بودن پوشه فونت وابسته نیست. <a href="../../output/reports-apk4/final-report-data.json">دادهٔ ساخت سند</a> · <a href="../../output/reports-apk4/remaining-ledger.md">دفتر ادامهٔ کار</a></footer></main><script>const remembered=new Map();addEventListener('beforeprint',()=>document.querySelectorAll('details').forEach(x=>{remembered.set(x,x.open);x.open=true}));addEventListener('afterprint',()=>{remembered.forEach((v,x)=>x.open=v);remembered.clear()});</script></body></html>'''
for key, value in {'FONT':font,'COMPLETEDDATE':esc(config['completedDate']),'SYNOPSIS':esc(config['synopsis']),'SOURCE':esc(config['source']),'CODECOMMIT':esc(config['codeCommit']),'NAV':nav,'CHANGES':changes,'GATES':gates,'UNAVAILABLE':unavailable,'SKIPS':skips or '<li>کنارگذاری گزارش نشده است.</li>','SECTIONS':''.join(sections),'REVIEW':review,'DECISIONS':decisions,'RULINGS':rulings}.items(): page = page.replace('{{BPA_REPORT_' + key + '}}', value)
for symbol, label in [('⚠️','[نیازمند بررسی]'),('⚠','[نیازمند بررسی]'),('✅','[تأیید]'),('❌','[رد]'),('→',' به '),('×',' در ')]: page = page.replace(symbol, label)
(root / 'docs/operations/reports-apk4-20261029.html').write_text(page, encoding='utf-8')
print('Wrote docs/operations/reports-apk4-20261029.html')
