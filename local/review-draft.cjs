/* oxlint-disable typescript/no-require-imports */
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const EMPTY = { enabled: false, revision: 'initial', fileName: '', selected: 0, count: 0, hasPdf: false, updatedAt: null };
const MAX_REVIEW_BYTES = 160_000_000;
const MAX_PDF_BYTES = 64 * 1024 * 1024;
class DraftConflict extends Error {
  constructor() { super('다른 창에서 자동 저장 상태가 바뀌었습니다. 저장된 작업을 확인하세요.'); }
}

function createReviewDraft(directory) {
  const filename = path.join(directory, 'review-draft.sqlite3');
  let db;
  function open(create = false) {
    if (db) return db;
    if (!create && !fs.existsSync(filename)) return null;
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    const fd = fs.openSync(filename, 'a', 0o600);
    fs.closeSync(fd);
    // SQLite commits the metadata, review and optional PDF together, including
    // when two local server instances are open under different localhost ports.
    const { DatabaseSync } = require('node:sqlite');
    db = new DatabaseSync(filename);
    db.exec(`PRAGMA busy_timeout=5000; PRAGMA auto_vacuum=FULL; PRAGMA synchronous=FULL; PRAGMA secure_delete=ON;
      CREATE TABLE IF NOT EXISTS draft (id INTEGER PRIMARY KEY, revision TEXT NOT NULL, enabled INTEGER NOT NULL,
        name TEXT NOT NULL DEFAULT '', selected INTEGER NOT NULL DEFAULT 0, count INTEGER NOT NULL DEFAULT 0,
        updatedAt TEXT);
      CREATE TABLE IF NOT EXISTS draft_payload(id INTEGER PRIMARY KEY, bytes BLOB NOT NULL);
      CREATE TABLE IF NOT EXISTS draft_pdf(id INTEGER PRIMARY KEY, bytes BLOB NOT NULL);
      INSERT OR IGNORE INTO draft(id,revision,enabled) VALUES(1,'initial',0)`);
    return db;
  }
  function status() {
    if (!open()) return { ...EMPTY };
    const row = db.prepare('SELECT revision, enabled, name AS fileName, selected, count, updatedAt, EXISTS(SELECT 1 FROM draft_pdf WHERE id=1) AS hasPdf FROM draft WHERE id=1').get();
    return { ...row, enabled: Boolean(row.enabled), hasPdf: Boolean(row.hasPdf) };
  }
  function update(sql, args, revision, where = '', changeContent) {
    open(true);
    // Record and read back the exact committed revision. A different process
    // must not advance this writer's revision between these two statements.
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = db.prepare('UPDATE draft SET revision=?, ' + sql + ' WHERE id=1 AND revision=? ' + where).run(randomUUID(), ...args, revision);
      if (result.changes !== 1) throw new DraftConflict();
      if (changeContent) changeContent();
      const meta = status();
      db.exec('COMMIT');
      return meta;
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }
  function read(revision, field) {
    if (!open()) throw new DraftConflict();
    const table = field === 'pdf' ? 'draft_pdf' : 'draft_payload';
    const row = db.prepare('SELECT bytes FROM ' + table + ' JOIN draft USING(id) WHERE id=1 AND enabled=1 AND revision=?').get(revision);
    if (!row?.bytes) throw new DraftConflict();
    return row.bytes;
  }
  function save(revision, selected, review, pdfMode, pdf) {
    const doc = JSON.parse(review.toString('utf8'));
    if (doc?.format !== 'munhang-map-review' || doc.version !== 1 || typeof doc.fileName !== 'string' ||
        !doc.fileName || doc.fileName.length > 1000 || !Array.isArray(doc.sourcePages) || !Array.isArray(doc.questions) ||
        !doc.questions.length || doc.questions.length > 1000 || !Number.isSafeInteger(selected) || selected < 0 || selected >= doc.questions.length) {
      throw new Error('작업 초안의 문항 또는 선택 위치가 올바르지 않습니다.');
    }
    if (!['keep','replace','clear'].includes(pdfMode) || (pdfMode === 'replace' ? !pdf.length || pdf.length > MAX_PDF_BYTES : pdf.length !== 0)) throw new Error('초안의 원본 PDF 범위가 올바르지 않습니다.');
    const args = [doc.fileName, doc.questions.length, selected, new Date().toISOString()];
    return update('name=?, count=?, selected=?, updatedAt=?', args, revision, 'AND enabled=1', () => {
      db.prepare('INSERT OR REPLACE INTO draft_payload(id,bytes) VALUES(1,?)').run(review);
      if (pdfMode === 'replace') db.prepare('INSERT OR REPLACE INTO draft_pdf(id,bytes) VALUES(1,?)').run(pdf);
      if (pdfMode === 'clear') db.exec('DELETE FROM draft_pdf');
    });
  }
  return {
    status, read, save,
    enable: rev => update('enabled=1', [], rev, 'AND enabled=0'),
    disable: rev => update("enabled=0, name='', selected=0, count=0, updatedAt=NULL", [], rev, '', () => {
      db.exec('DELETE FROM draft_payload; DELETE FROM draft_pdf');
    }),
    select: (rev, selected) => {
      if (!Number.isSafeInteger(selected) || selected < 0) throw new Error('문항 위치가 올바르지 않습니다.');
      return update('selected=?, updatedAt=?', [selected,new Date().toISOString()], rev, 'AND enabled=1 AND count>' + selected);
    },
  };
}

async function handleDraft({ store, url, request, response, localOrigin, sendJson, securityHeaders }) {
  const route = url.pathname.slice('/api/review-draft'.length);
  if (!localOrigin || request.headers.host !== new URL(localOrigin).host || request.headers['sec-fetch-site'] === 'cross-site') throw new Error('현재 문항맵 화면에서만 작업 초안에 접근할 수 있습니다.');
  const revision = request.headers['if-match'];
  if (request.method === 'GET' && route === '') return sendJson(response, 200, store.status());
  try {
    if (request.method === 'GET' && ['/review','/pdf'].includes(route)) {
      const bytes = store.read(revision || '', route === '/pdf' ? 'pdf' : 'review');
      response.writeHead(200, securityHeaders({ 'Content-Type': route === '/pdf' ? 'application/pdf' : 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }));
      return response.end(bytes);
    }
    if (request.method !== 'POST' || !['/enable','/disable','/save','/cursor'].includes(route)) return sendJson(response,405,{error:'지원하지 않는 작업 초안 요청입니다.'});
    if (request.headers.origin !== localOrigin) throw new Error('문항맵 로컬 화면에서 보낸 요청만 허용됩니다.');
    if (typeof revision !== 'string' || store.status().revision !== revision) throw new DraftConflict();
    const selected = Number(request.headers['x-draft-selected']);
    if (route === '/enable') return sendJson(response,200,store.enable(revision));
    if (route === '/disable') return sendJson(response,200,store.disable(revision));
    if (route === '/cursor') return sendJson(response,200,store.select(revision,selected));
    const length = Number(request.headers['x-review-bytes']);
    if (!Number.isSafeInteger(length) || length < 1 || length > MAX_REVIEW_BYTES || !store.status().enabled) throw new Error('자동 저장을 켠 뒤 160MB 이하의 작업 초안을 저장할 수 있습니다.');
    const mode = request.headers['x-draft-pdf'];
    const limit = length + (mode === 'replace' ? MAX_PDF_BYTES : 0);
    const declaredSize = Number(request.headers['content-length']);
    if (!Number.isSafeInteger(declaredSize) || declaredSize < length || declaredSize > limit) throw new Error('작업 초안의 크기가 올바르지 않습니다.');
    const chunks = [];
    let size = 0;
    for await (const chunk of request) {
      size += chunk.length;
      if (size > declaredSize) throw new Error('작업 초안 전송 크기가 올바르지 않습니다.');
      chunks.push(chunk);
    }
    if (size !== declaredSize) throw new Error('작업 초안이 모두 전달되지 않았습니다.');
    const bytes = Buffer.concat(chunks);
    return sendJson(response,200,store.save(revision,selected,bytes.subarray(0,length),mode,bytes.subarray(length)));
  } catch (e) {
    if (e instanceof DraftConflict) return sendJson(response,409,{error:e.message});
    throw e;
  }
}

module.exports = { createReviewDraft, handleDraft };
