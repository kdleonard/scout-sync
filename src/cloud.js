// Cloud sync through the team's Google Sheet (apps-script/Code.gs).
// Push: every record this device has that it hasn't sent yet (except ones it
// got from the cloud). Pull: everything the sheet got since the last pull.
// Requests are sent as plain text so the browser doesn't need a CORS preflight,
// which Apps Script web apps don't answer.

export async function cloudCall(url, body) {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body), redirect: 'follow', cache: 'no-store' });
  if (!r.ok) throw new Error(`the sheet answered ${r.status}`);
  let j;
  try { j = await r.json(); } catch { throw new Error("that URL didn't answer like a Scout Sync sheet. Use the web app URL ending in /exec"); }
  if (!j.ok) throw new Error(j.error || 'the sheet refused the request');
  return j;
}

// ctx: { url, key, records(), pushedSeq, pulledSeq, columns, picklists, store(records), deviceId }
// returns { pushed, pulled, pushedSeq, pulledSeq, picklists }
export async function cloudSync(ctx) {
  const { url, key } = ctx;
  // push in batches, oldest first
  const todo = ctx.records().filter(r => r.seq > ctx.pushedSeq && r.via !== 'cloud').sort((a, b) => a.seq - b.seq);
  let pushed = 0, pushedSeq = ctx.pushedSeq;
  for (let i = 0; i < todo.length || i === 0; i += 400) {
    const batch = todo.slice(i, i + 400);
    const res = await cloudCall(url, { action: 'push', key, device: ctx.deviceId, records: batch.map(({ id, t, dev, ev, rep, del, v }) => ({ id, t, dev, ev, rep, del, v })), columns: ctx.columns, picklists: ctx.picklists });
    pushed += res.added;
    if (batch.length) pushedSeq = batch[batch.length - 1].seq;
    if (!todo.length) break;
  }
  // pull until caught up
  let pulled = 0, since = ctx.pulledSeq, picklists = null;
  for (let guard = 0; guard < 50; guard++) {
    const res = await cloudCall(url, { action: 'pull', key, since });
    if (res.next < since) since = 0; // the sheet was reset: start over
    picklists = res.picklists;
    if (res.records.length) pulled += (await ctx.store(res.records)).length;
    since = res.next;
    if (!res.more) break;
  }
  return { pushed, pulled, pushedSeq, pulledSeq: since, picklists };
}
