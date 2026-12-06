/* POCKETROLL — storage layer 5: the shooting journal.
   One notebook per film roll: where it was shot, the weather, what the roll is about,
   personal notes, and an optional roll title. Entries belong to a roll id, survive refresh
   and restart, travel in backup files, and stay editable after the roll is developed.
   Everything is written by hand — the app never asks for geolocation permission, and a
   device without a journal store keeps the text in localStorage (text can live there).
   Nothing here knows about the UI. */
'use strict';

const JOURNAL_LIMITS = { title: 60, location: 80, weather: 60, subject: 120, notes: 400 };
const JOURNAL_LS_KEY = 'pocketroll-journals-v1'; // degraded devices only

/* A journal record is text only, each field length-capped; an all-empty entry is not a
   record — an empty notebook is the absence of a journal, not a journal. */
function journalShape(j){
  if (!j || typeof j !== 'object' || typeof j.rollId !== 'string' || !j.rollId) return null;
  const out = { rollId: j.rollId.slice(0, 48) };
  for (const k of Object.keys(JOURNAL_LIMITS)){
    const t = typeof j[k] === 'string' ? j[k].trim().slice(0, JOURNAL_LIMITS[k]) : '';
    if (t) out[k] = t;
  }
  if (Object.keys(out).length === 1) return null;
  out.updatedAt = Number.isFinite(j.updatedAt) ? j.updatedAt : Date.now();
  return out;
}
function journalFor(rollId){ return rollId ? state.journals[rollId] || null : null; }
/* Save (or clear, when nothing remains) a journal. Editing a journal never touches the
   roll record — what was captured at each shutter stays exactly as it was written. */
async function saveJournal(rec){
  const rollId = rec && typeof rec.rollId === 'string' ? rec.rollId : '';
  if (!rollId) return false;
  const j = journalShape(rec);
  if (j) state.journals[rollId] = j; else delete state.journals[rollId];
  try {
    if (db){
      if (j) await idbPut(j, JOURNAL_STORE);
      else await idbDelete(rollId, JOURNAL_STORE);
    } else {
      localStorage.setItem(JOURNAL_LS_KEY, JSON.stringify(Object.values(state.journals)));
    }
    return true;
  } catch {
    toast('the journal could not be written · it stays in this session only');
    return false;
  }
}
async function loadJournals(){
  const raw = [];
  try {
    if (db) raw.push(...await idbGetAll(JOURNAL_STORE));
    else raw.push(...(JSON.parse(localStorage.getItem(JOURNAL_LS_KEY) || '[]') || []));
  } catch {}
  for (const j of Array.isArray(raw) ? raw : []){
    const s = journalShape(j);
    if (s) state.journals[s.rollId] = s;
  }
}
/* Merge journals from a backup file: newest copy wins, so restoring an older file never
   overwrites a note written since. PURE — the live map is never touched here; the caller
   commits the result only after the store has agreed, so a failed restore cannot take a
   notebook with it. Returns the merged map and how many entries the file actually changed. */
function mergeJournalsPure(current, list){
  const map = { ...current };
  let n = 0;
  for (const j of Array.isArray(list) ? list : []){
    const s = journalShape(j);
    if (!s) continue;
    const cur = map[s.rollId];
    if (!cur || (s.updatedAt || 0) > (cur.updatedAt || 0)){ map[s.rollId] = s; n++; }
  }
  return { map, count: n };
}
function journalList(){ return Object.values(state.journals); }
