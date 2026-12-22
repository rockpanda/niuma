import {validMoment} from "./task-schedule.mjs";

// The original v1.2.3 fields stay intact for export/recovery. The canonical
// checklist stores only the editable view and never allocates task numbers.
export function checklistMetadata(raw) {
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
  } catch { /* old rows without metadata */ }
  return {};
}

export function taskChecklist(meta) {
  const steps = [meta.checklist, meta.steps, meta.organizer?.steps].find(Array.isArray) ?? [];
  const usableId = id => typeof id === 'string' && id.length <= 240 && Boolean(id.trim()) && !id.includes('\0');
  const reserved = new Set(steps.map(step => step?.id).filter(usableId));
  const used = new Set();
  return steps.flatMap((step, index) => {
    const title = typeof step === 'string' ? step : step?.title;
    if (typeof title !== 'string' || !title.trim()) return [];
    let id = step?.id;
    if (!usableId(id) || used.has(id)) {
      id = 'step:' + (index + 1);
      while (used.has(id) || reserved.has(id)) id += ':';
    }
    used.add(id);
    return [{id, title, done: step?.done === true || step?.done === 1, ...(validMoment(step?.alert)?{alert:step.alert}:{})}];
  });
}
