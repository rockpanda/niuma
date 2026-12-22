import {randomUUID} from 'node:crypto';
import {inTransaction} from './sqlite.mjs';

const features=new Set(['im','project','hearing','daily','weekly','test']);
const outcomes=new Set(['ok','cancelled','failed','limited','timeout']);
const tokens=n=>Number.isSafeInteger(n)&&n>=0?n:null;

// Model names may contain private deployment identifiers. Retain only the
// feature and a short pseudonymous model reference, never input or output.
export function recordModelRun(db,event){
  if(!features.has(event.feature)||!outcomes.has(event.state))return;
  const {feature,state,startedAt,elapsedMs,inputTokens,outputTokens}=event;
  const model=/^m-[a-f0-9]{8}$/.test(event.model)?event.model:'m-unknown';
  inTransaction(db,()=>{
    db.prepare(`INSERT INTO ai_runs(id,provider_ref,model,state,started_at,elapsed_ms,input_tokens,output_tokens)
      VALUES(?,?,?,?,?,?,?,?)`).run(randomUUID(),'workbench:'+feature,model,state,startedAt,elapsedMs,tokens(inputTokens),tokens(outputTokens));
    pruneModelRuns(db,startedAt);
  });
}

export function pruneModelRuns(db,now){
  inTransaction(db,()=>{
    const expired=`provider_ref LIKE 'workbench:%' AND
      (started_at<? OR rowid IN (SELECT rowid FROM ai_runs WHERE provider_ref LIKE 'workbench:%'
      ORDER BY started_at DESC,rowid DESC LIMIT -1 OFFSET 500))`;
    const cutoff=now-30*86400000;
    // Keep daily totals only. A rollup and removal are one SQLite transaction.
    const days=db.prepare(`SELECT date(started_at/1000,'unixepoch','+8 hours') day,
      max(started_at) latest,count(*) total,sum(state='ok') successes
      FROM ai_runs WHERE ${expired} GROUP BY day`).all(cutoff);
    for(const {day,latest,total,successes} of days){
      db.prepare(`INSERT INTO audit_logs VALUES(?,'ai_daily','ai',?,?,json_object('total',?,'successes',?))
        ON CONFLICT(id) DO UPDATE SET occurred_at=max(occurred_at,excluded.occurred_at),
        detail_json=json_object('total',json_extract(detail_json,'$.total')+?,
          'successes',json_extract(detail_json,'$.successes')+?) WHERE operation='ai_daily'`)
        .run('ai-daily:'+day,day,latest,total,successes,total,successes);
    }
    if(days.length)db.prepare(`DELETE FROM ai_runs WHERE ${expired}`).run(cutoff);
    db.prepare("DELETE FROM audit_logs WHERE operation='ai_daily' AND occurred_at<?").run(now-90*86400000);
  });
}

export function recentModelRuns(db,now){
  return db.prepare(`SELECT substr(provider_ref,11) feature,model,state,started_at startedAt,
    elapsed_ms elapsedMs,input_tokens inputTokens,output_tokens outputTokens
    FROM ai_runs WHERE provider_ref LIKE 'workbench:%' AND started_at>=?
    ORDER BY started_at DESC,rowid DESC LIMIT 20`).all(now-30*86400000)
    .filter(r=>features.has(r.feature)&&outcomes.has(r.state)&&/^m-([a-f0-9]{8}|unknown)$/.test(r.model));
}
