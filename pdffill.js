// 출력용 PDF 양식(templates/*.pdf) 위에 입력값을 그려 완성 PDF를 만든다. 워드 없이 브라우저에서 바로 처리.
// lib: { PDFDocument, rgb, fontkit } / layout: make_pdf_templates.py 가 만든 위치표(JSON)

import { pushGraphicsState, popGraphicsState, concatTransformationMatrix } from './vendor/pdf-lib.js';

const MIN_SIZE = 8.5;
const PLAN_ROWS = 7, EXTRA_ROWS = 43;
const names = {
  agency: '상호', rep: '대표자', addr: '사업장 주소', addr_full: '사업장 주소', addr1: '사업장 주소', addr2: '사업장 주소',
  plan_text: '사업 계획', cv_addr: '대표자 주소', cv_name: '대표자 성명', g_addr: '연대보증인 주소', g_name: '연대보증인 성명',
  biz_item: '종목', biz_type: '업태', email: '이메일', homepage: '홈페이지', holder: '예금주', account: '계좌번호',
  bank: '은행명', branch: '지점명', col_note: '기타 담보', name: '서약자 성명', mgr_dept: '담당 부서', mgr_name: '담당자',
  emp_cnt: '종업원 수', org_sales: '영업 인원', org_support: '지원 인원', org_dev: '개발 인원', org_ext: '외부영업 인원',
  col_amt: '담보 금액', col_date: '설정 예정일', open_date: '개업연월일',
  tel: '대표전화', mobile: '휴대폰', fax: '팩스', mgr_tel: '담당자 전화', bizno: '사업자등록번호', zip: '우편번호',
};
function fieldError(f, why) {
  const group = { s: '솔루션', v: 'VAN 실적', p: 'KICC 계획', c: '주요 경력' };
  const row = f.k.match(/^([svpc])(\d+)_/);
  const label = names[f.k] || (row ? group[row[1]] + ' ' + row[2] + '행' : f.k);
  const err = new Error(`‘${label}’ ${why}`);
  err.pdfField = f.k;
  throw err;
}

// 줄의 실제 폭으로 나눈다. 공백이 없을 때만 단어 중간에서 나눈다.
function wrap(font, text, size, width) {
  const lines = [];
  const widths = new Map();
  const measure = ch => {
    if (!widths.has(ch)) widths.set(ch, font.widthOfTextAtSize(ch, size));
    return widths.get(ch);
  };
  for (const paragraph of text.split('\n')) {
    let line = '', used = 0;
    for (const ch of paragraph) {
      if (line && used + measure(ch) > width) {
        const at = line.lastIndexOf(' ');
        const split = at > 0 && ch !== ' ';
        lines.push((split ? line.slice(0, at) : line).trimEnd());
        line = split ? line.slice(at + 1) : '';
        used = font.widthOfTextAtSize(line, size);
      }
      if (line || ch !== ' ') { line += ch; used += measure(ch); }
    }
    lines.push(line.trimEnd());
  }
  return lines;
}

function place(font, f, text) {
  const width = f.w || 100;
  const base = f.s;
  const natural = font.widthOfTextAtSize(text, base);
  // 날짜는 원본 년·월·일과 같은 크기, 같은 기준선에 맞춘다.
  const date = ['dy', 'dm', 'dd'].includes(f.k) && f.a === 'g';
  const available = date ? width - 2 : width;
  const size = Math.max(MIN_SIZE, Math.min(base, Math.floor(base * available / natural * 4) / 4));
  const tw = font.widthOfTextAtSize(text, size);
  const scale = Math.min(1, available / tw);
  if (scale < 0.67) fieldError(f, '내용이 인쇄 칸보다 깁니다. 등록 정보가 정확한지 확인하고, 정식 명칭이 맞으면 본사에 문의해 주세요.');
  let x = f.x;
  if (date) x += available - tw * scale;
  else if (f.a === 'g') x += (width - tw * scale) / 2;
  else if (f.a === 'c') x -= tw * scale / 2;
  else if (f.a === 'r') x -= tw * scale;
  return { text, size, x, y: f.solo ? f.y - size * 0.36 : f.y, scale };
}

function draw(pg, font, { text, size, x, y, scale = 1 }) {
  if (!text) return;
  if (scale < 1) pg.pushOperators(pushGraphicsState(), concatTransformationMatrix(scale, 0, 0, 1, x, y));
  pg.drawText(text, { font, size, x: scale < 1 ? 0 : x, y: scale < 1 ? 0 : y });
  if (scale < 1) pg.pushOperators(popGraphicsState());
}

function prepare(font, layout, data, opt) {
  const supported = new Set(font.getCharacterSet());
  const extra = [];
  const pages = pagePlan(layout, data, opt).map(page => {
    const items = [];
    for (const f of layout.fields) {
      if (f.p !== page.src) continue;
      let v = page.vals[f.k] ?? data[f.k];
      if (f.k === 'addr1' && data.addr) v = String(data.addr).replace(/[\r\n]+/g, ' ');
      if (f.k === 'addr2' && data.addr) continue;
      if (v == null || (f.box && v !== '■')) continue;
      const text = String(v).normalize('NFC').replace(/\r\n?/g, '\n').replace(/\t/g, ' ').trim();
      if (!text) continue;
      for (const ch of text) {
        if (ch !== '\n' && !supported.has(ch.codePointAt(0))) fieldError(f, '항목에 인쇄할 수 없는 문자가 있습니다. 특수문자나 이모지를 확인해 주세요.');
      }
      if (f.box) items.push({ ...f, text, size: f.s });
      else if (f.k === 'plan_text') {
        const lines = wrap(font, text, f.s, f.w);
        if (lines.length > PLAN_ROWS) {
          const full = wrap(font, text, 10.5, 495);
          for (let i = 0; i < full.length; i += EXTRA_ROWS) extra.push(full.slice(i, i + EXTRA_ROWS));
          items.push({ text: `사업 계획 전문은 별지 ${extra.length}쪽을 참조해 주세요.`, x: f.x, y: f.y - 10, size: f.s });
        } else lines.forEach((t, i) => items.push({ text: t, x: f.x, y: f.y - 10 - i * 12.5, size: f.s }));
      } else if (f.k === 'addr1' && data.addr) {
        const second = layout.fields.find(a => a.p === f.p && a.k === 'addr2');
        const lines = wrap(font, text, f.s, f.w);
        items.push(place(font, f, lines[0]));
        if (lines.length > 1) items.push(place(font, second, text.slice(lines[0].length).trim()));
      } else {
        const flat = text.replace(/\n/g, ' ');
        // 신청서 사업자 표 26pt 높이와 사용인감계 주소 두 줄만 여유가 확인된 칸이다.
        const room = (f.k === 'agency' || f.k === 'addr_full') && f.h >= 14 && f.solo && f.p === 0 && f.s === 9.5;
        const seal = page.doc === 'f_seal' && f.k === 'addr';
        if ((room || seal) && font.widthOfTextAtSize(flat, MIN_SIZE) > f.w) {
          const lines = wrap(font, flat, room ? 9 : 8.5, f.w);
          if (lines.length === 2 || seal) {
            if (seal) lines.splice(1, lines.length, flat.slice(lines[0].length).trim());
            lines.forEach((line, i) => items.push(place(font, { ...f, s: room ? 9 : 8.5, y: f.y + (room ? 5.4 - i * 10.8 : -i * 15) }, line)));
            continue;
          }
        }
        // 서약서·승락서와 본문 작성 연도 좌표는 칸 중심이 아니라 원문 기준선이다.
        const baseline = ['f_secp', 'f_guar'].includes(page.doc) || f.k === 'dy';
        items.push(place(font, baseline ? { ...f, solo: false } : f, flat));
      }
    }
    return { ...page, items };
  });
  return { pages, extra };
}

export async function checkPrint({ PDFDocument, fontkit }, fontBytes, layouts, data) {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const font = await doc.embedFont(fontBytes);
  return layouts.map(layout => {
    const { pages, extra } = prepare(font, layout, data, {});
    return pages.length + extra.length;
  });
}

// 인쇄용 묶음: 계약서는 부수만큼 이어서 넣고(보관용 표시), 나머지는 1부. 인쇄는 항상 1부·단면.
export const COPY_LABELS = ['본사 보관용', '대리점 보관용', '연대보증인 보관용'];
export function copiesOf(k, data) {
  return ({ c_main: data.is_corp ? 3 : 2, c_fee: 2, c_ddc: 2, c_lease: 2 })[k] || 1;
}
// plan: 출력할 원본 쪽 순서 [{ src, vals, doc, copy, label }]
//  opt.bundle: 부수 반영 / opt.only: 특정 서류 키만
export function pagePlan(layout, data, opt = {}) {
  const docs = [...(layout.docs || [])].sort((a, b) => a.from - b.from);
  const staff = data.staff?.length ? data.staff : [{ name: '' }];
  const plan = [];
  for (const d of docs) {
    if (d.k === 'f_seal' && !data.use_seal) continue;
    if (d.k === 'f_guar' && !data.is_corp) continue;
    if (opt.only && !opt.only.includes(d.k)) continue;
    const range = Array.from({ length: d.to - d.from + 1 }, (_, i) => d.from + i);
    if (d.k === 'f_secp') { for (const st of staff) for (const p of range) plan.push({ src: p, vals: st, doc: d.k, copy: 0, label: '' }); continue; }
    const n = opt.bundle ? copiesOf(d.k, data) : 1;
    for (let c = 0; c < n; c++) for (const p of range) plan.push({ src: p, vals: {}, doc: d.k, copy: c, label: n > 1 ? COPY_LABELS[c] : '' });
  }
  if (!docs.length) for (let i = 0; i < layout.pages.length; i++) plan.push({ src: i, vals: {}, doc: '', copy: 0, label: '' });
  return plan;
}

export async function buildPdf(lib, tplBytes, layout, fontBytes, data, title = '', opt = {}) {
  const { PDFDocument, rgb, fontkit } = lib;
  const tpl = await PDFDocument.load(tplBytes);
  const out = await PDFDocument.create();
  out.registerFontkit(fontkit);
  const font = await out.embedFont(fontBytes, { subset: false })   // 부분 내장은 한글이 빠지는 문제가 있어 전체 내장;
  const { pages: plan, extra } = prepare(font, layout, data, opt);
  const pages = await out.copyPages(tpl, plan.map((x) => x.src));   // 한 번에 복사해야 글꼴·이미지가 중복되지 않음
  for (let i = 0; i < plan.length; i++) {
    const { items, label } = plan[i], pg = pages[i];
    out.addPage(pg);
    if (label) {   // 계약서 보관용 표시 (오른쪽 위 여백)
      const { width, height } = pg.getSize(), sz = 8.5, tw = font.widthOfTextAtSize(label, sz);
      pg.drawRectangle({ x: width - tw - 34, y: height - 30, width: tw + 12, height: 15, borderColor: rgb(0.35, 0.35, 0.35), borderWidth: 0.6 });
      pg.drawText(label, { x: width - tw - 28, y: height - 25.5, size: sz, font, color: rgb(0.2, 0.2, 0.2) });
    }
    for (const item of items) draw(pg, font, item);
  }
  extra.forEach((lines, i) => {
    const pg = out.addPage([595.28, 841.89]);
    draw(pg, font, { text: '대리점 개설 신청서  /  사업 계획', size: 16, x: 50, y: 776 });
    draw(pg, font, { text: `별지  ${i + 1} / ${extra.length}`, size: 10, x: 468, y: 778 });
    draw(pg, font, place(font, { x: 50, y: 747, w: 495, s: 10, k: 'agency' }, String(data.agency || '').normalize('NFC')));
    pg.drawLine({ start: { x: 50, y: 734 }, end: { x: 545, y: 734 }, thickness: 0.8 });
    lines.forEach((text, j) => draw(pg, font, { text, size: 10.5, x: 50, y: 710 - 15 * j }));
  });
  out.setTitle(title); out.setProducer('KICC 파트너센터'); out.setCreator('KICC 채널영업2팀');
  return out.save();
}

// 날인 가이드용: 출력 PDF에서 서류별 쪽 범위(1부터) { 키: { from, to, copies: [{ from, to, label }] } }
export function docPages(layout, data, offset = 0, opt = {}) {
  const plan = pagePlan(layout, data, opt);
  const out = {};
  plan.forEach(({ doc, copy, label }, i) => {
    if (!doc) return;
    const n = offset + i + 1;
    const d = out[doc] ||= { from: n, to: n, copies: [] };
    d.from = Math.min(d.from, n); d.to = Math.max(d.to, n);
    const c = d.copies[copy] ||= { from: n, to: n, label };
    c.from = Math.min(c.from, n); c.to = Math.max(c.to, n);
  });
  return { pages: out, count: plan.length };
}
