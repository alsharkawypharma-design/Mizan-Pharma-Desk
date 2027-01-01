import path from 'node:path';
import zlib from 'node:zlib';
import { IMPORT_TEMPLATE_HEADERS } from '../../shared/import';

/** قارئ XLSX/CSV بدون مكتبات خارجية: يشتغل تماماً بدون إنترنت */
const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;

function decodeXml(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number(dec)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function attr(tag: string, name: string): string {
  const match = new RegExp(`\\b${name}="([^"]*)"`).exec(tag);
  return match ? decodeXml(match[1]) : '';
}

function columnFromReference(ref: string): number {
  const letters = /^[A-Z]+/i.exec(ref)?.[0] ?? '';
  let index = 0;
  for (const char of letters.toUpperCase()) {
    index = index * 26 + (char.charCodeAt(0) - 64);
  }
  return Math.max(0, index - 1);
}

interface ZipEntry {
  name: string;
  method: number;
  compressedSize: number;
  localOffset: number;
  dataOffset: number;
}

function readZipEntries(buffer: Uint8Array): Map<string, Uint8Array> {
  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  let eocd = -1;
  const minStart = Math.max(0, buffer.byteLength - 65557);
  for (let pos = buffer.byteLength - 22; pos >= minStart; pos -= 1) {
    if (view.getUint32(pos, true) !== EOCD_SIGNATURE) continue;
    const commentLength = view.getUint16(pos + 20, true);
    if (pos + 22 + commentLength === buffer.byteLength) {
      eocd = pos;
      break;
    }
  }
  if (eocd < 0) throw new Error('ملف Excel غير صالح (لم يتم العثور على بنية XLSX)');

  const totalEntries = view.getUint16(eocd + 10, true);
  let pos = view.getUint32(eocd + 16, true);
  const entries: ZipEntry[] = [];

  for (let i = 0; i < totalEntries; i += 1) {
    if (view.getUint32(pos, true) !== CENTRAL_SIGNATURE) {
      throw new Error('ملف Excel غير صالح (جدول محتويات XLSX تالف)');
    }
    const method = view.getUint16(pos + 10, true);
    const compressedSize = view.getUint32(pos + 20, true);
    const nameLength = view.getUint16(pos + 28, true);
    const extraLength = view.getUint16(pos + 30, true);
    const commentLength = view.getUint16(pos + 32, true);
    const localOffset = view.getUint32(pos + 42, true);
    const name = new TextDecoder('utf-8').decode(buffer.subarray(pos + 46, pos + 46 + nameLength));

    if (view.getUint32(localOffset, true) !== LOCAL_SIGNATURE) {
      throw new Error('ملف Excel غير صالح (محتوى XLSX تالف)');
    }
    const localNameLength = view.getUint16(localOffset + 26, true);
    const localExtraLength = view.getUint16(localOffset + 28, true);
    const dataOffset = localOffset + 30 + localNameLength + localExtraLength;

    entries.push({ name, method, compressedSize, localOffset, dataOffset });
    pos += 46 + nameLength + extraLength + commentLength;
  }

  const files = new Map<string, Uint8Array>();
  for (const entry of entries) {
    const compressed = buffer.subarray(entry.dataOffset, entry.dataOffset + entry.compressedSize);
    let data: Uint8Array;
    if (entry.method === 0) data = compressed;
    else if (entry.method === 8) data = new Uint8Array(zlib.inflateRawSync(compressed));
    else throw new Error(`ضغط غير مدعوم في ملف Excel (method=${entry.method})`);
    files.set(entry.name, data);
  }
  return files;
}

function textOf(xml: string): string {
  const innerTags = xml.replace(/<rPh\b[^>]*>[\s\S]*?<\/rPh>/g, '');
  const texts = [...innerTags.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((match) => decodeXml(match[1]));
  return texts.join('');
}

function parseSharedStrings(xml: string): string[] {
  return [...xml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map((match) => textOf(match[1]));
}

function firstSheetPath(files: Map<string, Uint8Array>): string {
  const workbook = new TextDecoder('utf-8').decode(files.get('xl/workbook.xml') ?? new Uint8Array());
  const sheet = /<sheet\b([^>]*)\/>/.exec(workbook) ?? /<sheet\b([^>]*)>/.exec(workbook);
  const relId = sheet ? attr(sheet[1], 'r:id') || attr(sheet[1], 'id') : '';
  const relsXml = new TextDecoder('utf-8').decode(files.get('xl/_rels/workbook.xml.rels') ?? new Uint8Array());
  if (relId) {
    const relationship = [...relsXml.matchAll(/<Relationship\b([^>]*)\/>/g)].find(
      (match) => attr(match[1], 'Id') === relId,
    );
    const target = relationship ? attr(relationship[1], 'Target') : '';
    if (target) {
      return path.posix.normalize(target.startsWith('/') ? target.slice(1) : `xl/${target}`);
    }
  }
  return 'xl/worksheets/sheet1.xml';
}

function parseSheetXml(xml: string, sharedStrings: string[]): string[][] {
  const rows: string[][] = [];
  for (const rowMatch of xml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const body = rowMatch[2] ?? '';
    const values: string[] = [];
    let maxCol = -1;
    for (const cellMatch of body.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cellMatch[1];
      const cellBody = cellMatch[2] ?? '';
      const col = columnFromReference(attr(attrs, 'r'));
      const type = attr(attrs, 't');
      let value = '';
      if (type === 'inlineStr') {
        value = textOf(cellBody);
      } else {
        const vMatch = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(cellBody);
        const raw = vMatch ? decodeXml(vMatch[1]) : '';
        if (type === 's') value = sharedStrings[Number(raw)] ?? '';
        else if (type === 'b') value = raw === '1' ? 'TRUE' : 'FALSE';
        else if (type === 'e') value = '';
        else value = raw;
      }
      if (value !== '') {
        values[col] = value;
        if (col > maxCol) maxCol = col;
      }
    }
    const rowValues = Array.from({ length: maxCol + 1 }, (_, col) => values[col] ?? '');
    if (rowValues.some((cell) => cell !== '')) rows.push(rowValues);
  }
  return rows;
}

function detectDelimiter(line: string): string {
  const counts = [',', ';', '\t'].map((delimiter) => ({ delimiter, count: line.split(delimiter).length - 1 }));
  return counts.sort((a, b) => b.count - a.count)[0].count > 0 ? counts.sort((a, b) => b.count - a.count)[0].delimiter : ',';
}

function parseCsv(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '');
  const firstLine = clean.split(/\r?\n/, 1)[0] ?? '';
  const delimiter = detectDelimiter(firstLine);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;

  for (let i = 0; i < clean.length; i += 1) {
    const char = clean[i];
    if (quoted) {
      if (char === '"') {
        if (clean[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else quoted = false;
      } else cell += char;
    } else if (char === '"') {
      quoted = true;
    } else if (char === delimiter) {
      row.push(cell);
      cell = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && clean[i + 1] === '\n') i += 1;
      row.push(cell);
      if (row.some((value) => value.trim() !== '')) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += char;
    }
  }
  row.push(cell);
  if (row.some((value) => value.trim() !== '')) rows.push(row);
  return rows;
}

export function readSpreadsheet(buffer: Uint8Array, fileName: string): string[][] {
  const extension = path.extname(fileName).toLowerCase();
  if (extension === '.csv' || extension === '.txt') {
    return parseCsv(new TextDecoder('utf-8').decode(buffer));
  }
  if (extension !== '.xlsx') {
    throw new Error('يدعم الاستيراد ملفات .xlsx و .csv فقط');
  }
  const files = readZipEntries(buffer);
  const sharedStringsXml = new TextDecoder('utf-8').decode(files.get('xl/sharedStrings.xml') ?? new Uint8Array());
  const sharedStrings = sharedStringsXml ? parseSharedStrings(sharedStringsXml) : [];
  const sheetPath = firstSheetPath(files);
  const sheetXml = new TextDecoder('utf-8').decode(files.get(sheetPath) ?? new Uint8Array());
  if (!sheetXml) throw new Error('لم يتم العثور على ورقة عمل في ملف Excel');
  return parseSheetXml(sheetXml, sharedStrings);
}

// ============================================================
// إنشاء نموذج Excel جاهز بالعناوين المتفق عليها
// ============================================================

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of data) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function zipStore(entries: Array<{ name: string; content: string }>): Buffer {
  const encoder = new TextEncoder();
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const name = encoder.encode(entry.name);
    const data = encoder.encode(entry.content);
    const crc = crc32(data);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(LOCAL_SIGNATURE, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.byteLength, 18);
    local.writeUInt32LE(data.byteLength, 22);
    local.writeUInt16LE(name.byteLength, 26);
    localParts.push(local, Buffer.from(name), Buffer.from(data));

    const central = Buffer.alloc(46);
    central.writeUInt32LE(CENTRAL_SIGNATURE, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.byteLength, 20);
    central.writeUInt32LE(data.byteLength, 24);
    central.writeUInt16LE(name.byteLength, 28);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, Buffer.from(name));

    offset += local.byteLength + name.byteLength + data.byteLength;
  }

  const centralSize = centralParts.reduce((sum, part) => sum + part.byteLength, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(EOCD_SIGNATURE, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...localParts, ...centralParts, eocd]);
}

export function buildTemplateXlsx(): Buffer {
  const ref = (index: number): string => {
    let n = index + 1;
    let letters = '';
    while (n > 0) {
      const rem = (n - 1) % 26;
      letters = String.fromCharCode(65 + rem) + letters;
      n = Math.floor((n - 1) / 26);
    }
    return `${letters}1`;
  };
  const cells = IMPORT_TEMPLATE_HEADERS.map(
    (header, index) => `<c r="${ref(index)}" t="inlineStr"><is><t>${escapeXml(header)}</t></is></c>`,
  ).join('');

  return zipStore([
    {
      name: '[Content_Types].xml',
      content:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
        '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
        '</Types>',
    },
    {
      name: '_rels/.rels',
      content:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
        '</Relationships>',
    },
    {
      name: 'xl/workbook.xml',
      content:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
        '<sheets><sheet name="الأصناف" sheetId="1" r:id="rId1"/></sheets></workbook>',
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      content:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
        '</Relationships>',
    },
    {
      name: 'xl/worksheets/sheet1.xml',
      content:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
        `<sheetData><row r="1">${cells}</row></sheetData></worksheet>`,
    },
  ]);
}
