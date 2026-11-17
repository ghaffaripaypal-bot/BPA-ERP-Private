// Frozen row identities, checked against the 0.41.22 source snapshot. A clone
// or edited source is never promoted merely because its notes look plausible.
const rows=[
 ['BOM-PDF-20261031-BPS-10-1-ROW-032','BOM-PDF-20261031-BPS-10-1','BPS-10','تروکار 10 سینگل','BOM-Trocar-S10.pdf','8da23e8f3aa3c5ae19ddf9bc66189919111c95bcf9e736ea4d0d26039e246a73',1,'BOM1',32,'pieceCount'],
 ['BOM-PDF-20261031-BPS-12-1-ROW-032','BOM-PDF-20261031-BPS-12-1','BPS-12','تروکار 12 سینگل','BOM-Trocar-S12.pdf','3537df93abf358bd47b4235c43ec6f7af174c8e41ba5be7e86bebfc40a2110b3',1,'BOM1',32,'pieceCount'],
 ['BOM-PDF-20261031-BPO-12-1-ROW-022','BOM-PDF-20261031-BPO-12-1','BPO-12','تروکار 12 اپتیک','BOM-OPT12.pdf','3626165633f7578aea6eab1d7ec497c9d759631e6f49fa16069fa66e26f9aade',1,'BOM1',22,'pieceCount'],
 ['BOM-PDF-20261031-HPB-L-1-ROW-004','BOM-PDF-20261031-HPB-L-1','HPB-L','هندل کارتریج استپلر سایز لارج','BOM-HandleL.pdf','e762e1705cc8ad6be421ec7b859b9d3ae8c3ce5f1a14a8251b90a348666bda4a',1,'BOM1',4,'pieceCount'],
 ['BOM-PDF-20261031-PA-BF-23-1-ROW-003','BOM-PDF-20261031-PA-BF-23-1','PA-BF-23','فورسپس سایز 23','BOM-Forceps23.pdf','e3ee8b9739a8a09f17e60f80764990331b062f7e4afc0614baf60349a80f89fb',1,'BOM1',3,'pieceCount'],
 ['BOM-PDF-20261031-PA-BF-23-2-ROW-003','BOM-PDF-20261031-PA-BF-23-2','PA-BF-23','فورسپس سایز 23','BOM-Forceps23.pdf','e3ee8b9739a8a09f17e60f80764990331b062f7e4afc0614baf60349a80f89fb',2,'BOM2',3,'pieceCount'],
 ['LINE-9914dfa6','BOM-be2bd611','PA-BF-23','فورسپس سایز 23','BOM-Forceps23.pdf','e3ee8b9739a8a09f17e60f80764990331b062f7e4afc0614baf60349a80f89fb',1,'BOM1',3,'pieceCount'],
 ['BOM-PDF-20261031-STP-60P-1-ROW-026','BOM-PDF-20261031-STP-60P-1','STP-60P','استپلر 60P','BOM-Stapler60P.pdf','7a0288c60d3551c49f75b905dae6d6cf6220b58122cec5757abb3eb93796455f',1,'BOM1',26,'consumption'],
];
const norm=x=>String(x||'').replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/ي/g,'ی').replace(/ك/g,'ک').replace(/\s+/g,' ').trim();
export function isKnownEl009Source(id){return rows.some(r=>r[0]===id);}
export function verifiedEl009Source(line,source){
 const r=rows.find(r=>r[0]===line.id);if(!r||!source)return null;
 const revision=line.bomRevisionId??line.bom_revision_id;
 if(revision!==r[1]||(!line.productCode&&!line.productName)||(line.productCode&&line.productCode!==r[2])||(line.productName&&norm(line.productName)!==norm(r[3])))return null;
 if(source.sourceFile!==r[4]||source.sourceSha256!==r[5]||Number(source.page)!==r[6]||source.sourceBom!==r[7]||Number(source.sourceRow)!==r[8]||source.quantityBasis!==r[9])return null;
 if(r[9]==='pieceCount'&&(source.sourceQuantity!=='1'||source.sourceUnit!=='عدد'))return null;
 if(r[9]==='consumption'&&(source.sourceQuantity!=='1/1000'||source.sourceUnit!=='رول'))return null;
 return r[9];
}
