"""Render a sanitized release JSON, never infer release success.

Usage: python output/release-0240/write-release-report.py [input.json] [output.html]
Default input: sibling release-report.json. Default output: docs/operations/
release-0.24.0-20261030.html. See release-report.example.json for the schema.
Only provide public technical summaries; never provide credentials, private paths,
database URLs, raw business rows, or backup download links. Evidence links must be
relative docs/ paths (relative to repository root) or public HTTPS pages.
"""
import argparse
import base64
import html
import json
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[2]
LABELS = {'PASS': 'موفق', 'FAIL': 'ناموفق', 'OPEN': 'باز', 'PENDING': 'انجام نشده',
          'UNAVAILABLE': 'در دسترس نیست', 'SKIP': 'کنارگذاری', 'NOT_RUN': 'انجام نشده'}

def esc(value):
    return html.escape('نامشخص' if value is None or value == '' else str(value), quote=True)

def code(value):
    return '<bdi dir="ltr" class="code">' + esc(value) + '</bdi>'

def badge(value):
    key = str(value or 'PENDING').upper()
    if key not in LABELS:
        raise ValueError('Unsupported status: ' + key)
    return '<span class="badge ' + key + '">' + LABELS[key] + '</span>'

def table(headers, rows):
    return '<div class="table-wrap"><table><thead><tr>' + ''.join('<th>' + esc(x) + '</th>' for x in headers) + '</tr></thead><tbody>' + ''.join('<tr>' + ''.join('<td>' + x + '</td>' for x in row) + '</tr>' for row in rows) + '</tbody></table></div>'

def pairs(items):
    return table(['موضوع', 'نتیجه / شاهد'], [(esc(k), v) for k, v in items])

def render(data):
    font = base64.b64encode((ROOT / 'public/fonts/Vazir.ttf').read_bytes()).decode('ascii')
    gates = data.get('checks') or {}
    local = []
    for key, title in [('unit', 'آزمون واحد'), ('browser', 'آزمون مرورگر'), ('build', 'ساخت'), ('typecheck', 'بررسی نوع‌ها'), ('ci', 'CI ریموت')]:
        item = gates.get(key) or {}
        local.append((esc(title), badge(item.get('status')), esc(item.get('summary')), esc(item.get('reason'))))
    backup = data.get('backup') or {}
    deployment = data.get('deployment') or {}
    rollback = data.get('rollback') or {}
    ac = data.get('acceptance') or []
    seen = set()
    for item in ac:
        ident = item.get('id')
        if not ident or ident in seen:
            raise ValueError('Acceptance IDs must be present and unique')
        seen.add(ident)
    if len(ac) > 60:
        raise ValueError('Expected at most 60 acceptance rows')
    ac_rows = [(code(x.get('id')), esc(x.get('title')), badge(x.get('status')), esc(x.get('reason'))) for x in ac]
    # Missing AC rows remain explicitly pending; no invented titles or passing rows.
    for index in range(len(ac), 60):
        ac_rows.append((esc('شناسه نامشخص'), esc('عنوان معیار ارائه نشده'), badge('PENDING'), esc('ردیف ' + str(index + 1) + '؛ دادهٔ پذیرش ارائه نشده است.')))
    evidence = []
    for item in data.get('evidence') or []:
        url = item.get('href', '')
        parsed = urlsplit(url)
        if parsed.scheme == 'https' and parsed.netloc and not parsed.username and not parsed.password and not parsed.query and not parsed.fragment:
            target = url
        elif url.startswith('docs/') and not parsed.scheme and not parsed.netloc and not parsed.query and not parsed.fragment and '\\' not in url and '..' not in Path(url).parts:
            target = '../' + url[len('docs/'):]
        else:
            raise ValueError('Unsafe evidence link; use sanitized docs/ or public HTTPS without query')
        evidence.append('<li><a rel="noreferrer" href="' + esc(target) + '">' + esc(item.get('title')) + '</a></li>')
    final = data.get('finalized') is True
    if final and (not data.get('outcome') or len(ac) != 60 or not data.get('status')):
        raise ValueError('Finalized report requires explicit status, outcome, and 60 acceptance rows')
    version = data.get('versions') or {}
    sections = [
        '<header><p class="eyebrow">BPA ERP · گزارش انتشار · ۳۰ اکتبر ۲۰۲۶</p><h1>گزارش انتشار ۰٫۲۴٫۰</h1><p class="banner">' + ('گزارش نهایی بر مبنای شواهد ارائه‌شده' if final else 'پیش‌نویس — دادهٔ واقعی انتشار و پذیرش هنوز کامل ارائه نشده است') + '</p><p>' + badge(data.get('status')) + '</p><p>' + esc(data.get('outcome')) + '</p></header>',
        '<section><h2>نسخه و دامنهٔ نتیجه</h2>' + pairs([('نسخه / کامیت قبلی', code(version.get('old_version')) + ' / ' + code(version.get('old_commit'))), ('نسخه / کامیت جدید', code(version.get('new_version')) + ' / ' + code(version.get('new_commit'))), ('کامیت ادغام در master', code(version.get('master_commit')))]) + '<p class="note">موفقیت آزمون محلی، تأیید بکاپ و انتشار، و پذیرش زنده سه نتیجهٔ مستقل‌اند. نبود شاهد به معنی موفقیت نیست.</p></section>',
        '<section><h2>۱ · کد و آزمون‌ها</h2>' + table(['گیت', 'وضعیت', 'نتیجهٔ دقیق', 'علت / محدودیت'], local) + '<p class="note">اجراهای هم‌پوشان نباید جمع زده شوند؛ شکست خام، اصلاح تست، بازاجرا و کنارگذاری باید در شرح هر گیت جدا ثبت شوند.</p></section>',
        '<section><h2>۲ · بکاپ، بازیابی و انتشار</h2>' + pairs([('بکاپ', badge(backup.get('status'))), ('SHA-256 آرشیو', code(backup.get('sha256'))), ('تعداد جدول / ردیف / شیء', code(backup.get('tables')) + ' / ' + code(backup.get('rows')) + ' / ' + code(backup.get('objects'))), ('بازیابی مستقل', badge((backup.get('independent_restore') or {}).get('status')) + ' — ' + esc((backup.get('independent_restore') or {}).get('summary'))), ('حفظ داده و اشیاء', esc(backup.get('preservation'))), ('انتشار', badge(deployment.get('status')) + ' — ' + esc(deployment.get('summary'))), ('شناسه‌های انتشار ارائه‌دهنده', code('، '.join(map(str, deployment.get('provider_release_ids') or [])) or None)), ('رسید و تطبیق کد', esc(deployment.get('receipt_and_hashes'))), ('مدت ناشر / قطعی HTTP', esc(deployment.get('publisher_duration')) + ' / ' + esc(deployment.get('measured_http_downtime')))]) + '</section>',
        '<section><h2>۳ · پذیرش زنده فقط‌خواندنی</h2><p>ماتریس ۶۰ معیار؛ بررسی زنده بدون ثبت تجاری. موارد نیازمند نوشتن، نقش مستقل، دادهٔ موجود یا شاهد سرعت واقعی فقط با دلیل دقیق تعیین وضعیت می‌شوند. cold و warm جدا گزارش شوند؛ موفقیت warm شکست cold را حذف نمی‌کند.</p>' + table(['شناسه', 'معیار', 'وضعیت', 'علت / شاهد / محدودیت'], ac_rows) + '</section>',
        '<section><h2>تصمیم‌های ثبت‌شدهٔ مالک و مرز فیکسچر</h2><ol><li>RPT06: بازهٔ تاریخی با نقطهٔ میانی هر گزارش و میانگین هم‌وزن نمایش داده شود؛ اصل بازه در tooltip بماند.</li><li>RPT06: قرمز کمتر از ۶۰، کهربایی از ۶۰ تا کمتر از ۸۰ و سبز از ۸۰؛ آستانه‌ها صرفاً نمایشی و قابل تنظیم‌اند.</li><li>RPT06: آرشیو مستقل محصول است؛ فیلتر محصول در عملکرد تولید قرار دارد.</li><li>مجوز مالک 4.9.1: «پیش‌نیاز ساختگی فقط در کپی تست؛ ادامه پس از تست و بازبینی». سه پیش‌نیاز کاتالوگ مصنوعی با نام‌های شناخته‌شده و واحد عدد، فقط در clone؛ ردیف‌های قبلی محفوظ و نگاشت واقعی کارخانه تأیید نشده است.</li><li>مجوز مالک 4.9.2: «بله؛ فقط کپی تست و مطابق0105». فقط keeper_user_id و keeper_name انبار WH-PACK در clone دورریختنی؛ مبدأ و پایگاه واقعی بدون تغییر.</li></ol><p class="note">زنجیرهٔ تاریخی شناخته‌شدهٔ کارتن در فیکسچر: UNAVAILABLE — شاهد دادهٔ معتبر برای این مسیر موجود نیست؛ موفق محسوب نمی‌شود. این رکورد تاریخی جای پذیرش واقعی را نمی‌گیرد.</p></section>',
        '<section><h2>بازگشت و موارد باقی‌مانده</h2>' + pairs([('وضعیت بازگشت', badge(rollback.get('status'))), ('نتیجه و دامنه', esc(rollback.get('result')))]) + '<ul>' + ''.join('<li>' + esc(x) + '</li>' for x in (data.get('remaining_limits') or ['محدودیت‌های باقی‌مانده ارائه نشده‌اند؛ نامشخص.'])) + '</ul><p class="note">بازگشت کد به معنی بازیابی داده نیست؛ نتیجهٔ هر دو باید صریح و جدا ثبت شود.</p></section>',
        '<section><h2>شواهد امن و قابل بررسی</h2><ul>' + (''.join(evidence) or '<li>لینک شاهد امن ارائه نشده است.</li>') + '</ul></section>',
        '<footer>فونت وزیر اصلی پروژه در همین فایل گنجانده شده است. این سند فقط داده‌های ورودی تأییدشدهٔ تهیه‌کننده را نمایش می‌دهد و وضعیت انتشار را از روی آزمون‌ها حدس نمی‌زند.</footer>'
    ]
    css = '''@font-face{font-family:Vazir;src:url(data:font/ttf;base64,FONT) format("truetype");font-weight:100 900;font-display:swap}*{box-sizing:border-box}html{direction:rtl}body{margin:0;background:#eff3f7;color:#1b2c3d;font:15px/1.95 Vazir,sans-serif;text-align:right}main{max-width:1160px;margin:36px auto;padding:0 24px}header,section{background:#fff;border:1px solid #dae3eb;border-radius:16px;padding:26px 30px;margin:18px 0}header{border-top:6px solid #14756f;background:linear-gradient(130deg,#fff,#e8f6f2)}h1{font-size:30px;margin:8px 0}h2{font-size:21px;color:#125b57;margin:0 0 18px}.eyebrow,footer{color:#526576;font-size:13px}.banner{font-weight:bold;border-right:4px solid #ac7921;padding:10px 14px;background:#fff5dc}.badge{display:inline-block;border-radius:6px;padding:2px 10px;font-size:13px;background:#eaf0f5;color:#405366}.PASS{background:#dff2e7;color:#155f39}.FAIL{background:#fbe3e3;color:#962e2e}.OPEN,.UNAVAILABLE{background:#fff0ce;color:#775311}.table-wrap{overflow-x:auto}table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:14px}th,td{text-align:right;direction:rtl;vertical-align:top;padding:11px;border:1px solid #dde5ec;overflow-wrap:anywhere}th{background:#edf5f5;color:#264c4a}tbody tr:nth-child(even){background:#f8fafc}.code{font:13px/1.8 Vazir,monospace;unicode-bidi:isolate;overflow-wrap:anywhere}.note{color:#566571;border-right:3px solid #c6d6df;padding:8px 14px;font-size:13px}a{color:#076963}footer{padding:16px}li{margin:8px 0}@media(max-width:600px){main{padding:0 10px;margin:12px auto}header,section{padding:18px 14px;border-radius:10px}h1{font-size:24px}h2{font-size:19px}table{font-size:12px}td,th{padding:7px 5px}.code{font-size:11px}}@page{size:A4;margin:14mm}@media print{body{background:#fff;font-size:10pt}main{max-width:none;margin:0;padding:0}header,section{border-radius:0;padding:10px 0;margin:10px 0;border:0}h1{font-size:22pt}h2{font-size:15pt;break-after:avoid}table{font-size:9pt}thead{display:table-header-group}tr{break-inside:avoid}td,th{padding:5px}.table-wrap{overflow:visible}a{color:inherit;text-decoration:underline}.banner,.badge,th{-webkit-print-color-adjust:exact;print-color-adjust:exact}footer{font-size:8pt}}'''.replace('FONT', font)
    return '<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>گزارش انتشار ۰٫۲۴٫۰</title><style>' + css + '</style></head><body><main>' + ''.join(sections) + '</main></body></html>'

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('input', nargs='?', type=Path, default=Path(__file__).with_name('release-report.json'))
    parser.add_argument('output', nargs='?', type=Path, default=ROOT / 'docs/operations/release-0.24.0-20261030.html')
    args = parser.parse_args()
    data = json.loads(args.input.read_text(encoding='utf-8-sig'))
    result = render(data)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(result, encoding='utf-8')
    print(str(args.output.resolve()))

if __name__ == '__main__':
    main()
