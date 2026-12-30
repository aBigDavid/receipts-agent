'use strict';
// Minimal Box archival via the Sprites Box connector gateway.
// Uploads the receipt ledger as one JSON file in the Box root; on name
// conflict it posts a new version of the existing file instead.
// Never throws into the decision path: caller records the returned status.
async function archiveToBox(base, payload, fetchFn = fetch, name = 'receipts-ledger.json') {
  if (!base) return { archived: false, error: 'no Box gateway configured' };
  base = String(base).replace(/\/$/, '');
  const body = JSON.stringify(payload, null, 2);
  const form = () => {
    const f = new FormData();
    f.append('attributes', JSON.stringify({ name, parent: { id: '0' } }));
    f.append('file', new Blob([body], { type: 'application/json' }), name);
    return f;
  };
  const post = (path, f) => fetchFn(base + path, { method: 'POST', body: f, signal: AbortSignal.timeout(10000) });
  let r = await post('/upload/files/content', form());
  if (r.status === 409) {
    const j = await r.json().catch(() => ({}));
    const conflict = j && j.context_info && j.context_info.conflicts;
    const id = conflict && (conflict.id || (Array.isArray(conflict) && conflict[0] && conflict[0].id));
    if (!id) return { archived: false, error: 'Box 409 without conflict id' };
    const f = new FormData();
    f.append('file', new Blob([body], { type: 'application/json' }), name);
    r = await post(`/upload/files/${id}/content`, f);
    if (!r.ok) return { archived: false, error: 'Box version upload ' + r.status };
    const v = await r.json().catch(() => ({}));
    const entry = (v.entries && v.entries[0]) || {};
    return { archived: true, fileId: entry.id || id, version: entry.file_version && entry.file_version.id, updated: true };
  }
  if (!r.ok) return { archived: false, error: 'Box upload ' + r.status };
  const j = await r.json().catch(() => ({}));
  const entry = (j.entries && j.entries[0]) || {};
  return { archived: true, fileId: entry.id || null, version: entry.file_version && entry.file_version.id, updated: false };
}
module.exports = { archiveToBox };
