import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createWorkspaceRefreshQueue,subscribeWorkspaceEvents} from '../frontend/src/api/workspace-live.ts'

test('refresh queue coalesces bursts, waits for edits, and replays invalidation received during a read',async()=>{
  const timers=new Map();let id=0,allowed=false,reads=0,finish
  const queue=createWorkspaceRefreshQueue({
    canRefresh:()=>allowed,
    refresh:()=>{reads++;return new Promise(resolve=>{finish=resolve})},
    setTimer:(fn,delay)=>{timers.set(++id,{fn,delay});return id},
    clearTimer:id=>timers.delete(id)
  })
  const next=()=>{const [id,timer]=timers.entries().next().value;timers.delete(id);return timer.fn()}
  queue.notify();queue.notify()
  assert.equal(timers.size,1);assert.equal(queue.pending,true)
  await next();assert.equal(reads,0);assert.equal([...timers.values()][0].delay,700)
  allowed=true
  const first=next();assert.equal(reads,1)
  queue.notify();queue.notify();assert.equal(timers.size,0)
  finish(true);await first
  assert.equal(timers.size,1)
  const second=next();assert.equal(reads,2)
  finish(false);await second
  assert.equal([...timers.values()][0].delay,3000)
  queue.stop();assert.equal(timers.size,0);assert.equal(queue.pending,false)
  queue.notify();assert.equal(timers.size,0)
})

test('stopping a queue during an outstanding read does not reschedule it',async()=>{
  let fn,resolve,scheduled=0
  const queue=createWorkspaceRefreshQueue({
    canRefresh:()=>true,refresh:()=>new Promise(done=>resolve=done),
    setTimer:callback=>{fn=callback;return ++scheduled},clearTimer:()=>{}
  })
  queue.notify();const run=fn();queue.notify();queue.stop();resolve(null);await run
  assert.equal(queue.pending,false);assert.equal(scheduled,1)
})

test('subscription reports reconnects and ignores stale callbacks after disposal',()=>{
  const calls=[]
  class Source{
    constructor(url){assert.equal(url,'/api/events');this.listeners={}}
    addEventListener(name,fn){this.listeners[name]=fn}
    close(){calls.push('close')}
  }
  const sub=subscribeWorkspaceEvents({EventSourceImpl:Source,onReady:again=>calls.push(again?'reconnect':'ready'),onChanged:()=>calls.push('changed'),onOffline:()=>calls.push('offline')})
  sub.source.listeners.ready()
  sub.source.listeners.changed()
  sub.source.onerror()
  sub.source.listeners.ready()
  sub.close();sub.close()
  sub.source.listeners.changed();sub.source.listeners.ready();sub.source.onerror()
  assert.deepEqual(calls,['ready','changed','offline','reconnect','close'])
})
