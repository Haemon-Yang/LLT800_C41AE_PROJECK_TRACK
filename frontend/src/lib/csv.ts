// 最小的 CSV 讀寫（RFC 4180 的子集）：引號、欄內逗號與換行、CRLF、開頭的 BOM。

/** 解析 CSV 文字成列。引號沒有結束時丟出錯誤。空白行會變成 [""]，由呼叫端決定是否略過。 */
export function parseCsv(text: string): string[][] {
  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let index = 0;

  while (index < source.length) {
    const ch = source.charAt(index);
    if (inQuotes) {
      if (ch === '"') {
        if (source.charAt(index + 1) === '"') {
          field += '"';
          index += 2;
        } else {
          inQuotes = false;
          index += 1;
        }
      } else {
        field += ch;
        index += 1;
      }
    } else if (ch === '"' && field === '') {
      inQuotes = true;
      index += 1;
    } else if (ch === ',') {
      row.push(field);
      field = '';
      index += 1;
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && source.charAt(index + 1) === '\n') index += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      index += 1;
    } else {
      field += ch;
      index += 1;
    }
  }
  if (inQuotes) throw new Error('CSV 的引號沒有結束');
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function quoteField(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

export function toCsv(rows: readonly (readonly string[])[]): string {
  return rows.map((row) => row.map(quoteField).join(',')).join('\r\n');
}
