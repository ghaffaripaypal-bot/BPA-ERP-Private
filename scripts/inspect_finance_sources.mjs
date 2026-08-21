import { FileBlob, SpreadsheetFile } from "@oai/artifact-tool";

const files = process.argv.slice(2);
for (const file of files) {
  const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(file));
  console.log(`\nFILE: ${file}`);
  console.log((await workbook.inspect({ kind: "sheet", include: "id,name", maxChars: 4000 })).ndjson);
  console.log((await workbook.inspect({ kind: "workbook,sheet,table", maxChars: 12000, tableMaxRows: 18, tableMaxCols: 18, tableMaxCellChars: 120 })).ndjson);
  if (file.toLowerCase().includes("hozurghiab")) {
    const sheet = workbook.worksheets.getItem("Page 1");
    for (const start of [1, 42, 83, 124]) console.log(`BLOCK ${start}:`, JSON.stringify(sheet.getRange(`A${start}:AV${start + 2}`).values));
    console.log((await workbook.inspect({ kind: "region", sheetId: "Page 1", range: "A1:AV45", maxChars: 18000, tableMaxRows: 45, tableMaxCols: 48, tableMaxCellChars: 100 })).ndjson);
    console.log((await workbook.inspect({ kind: "match", searchTerm: "نام و نام خانوادگی|شناسه|جمع", options: { useRegex: true, maxResults: 120 }, maxChars: 12000 })).ndjson);
  }
}
