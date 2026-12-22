// SSE only announces a committed workspace change; clients fetch the authorized read APIs.
export function createPreviewEvents(db,{clock=Date.now,sessionActive,intervalMs=750}={}) {
  const clients=new Set();
  const dataVersion=db.prepare('PRAGMA data_version');
  const totalChanges=db.prepare('SELECT total_changes() AS count');
  const version=()=>dataVersion.get().data_version+':'+totalChanges.get().count;
  let previous=version(), timer=null, beats=0;
  function remove(client) {
    clients.delete(client);
    if(!clients.size&&timer) {clearInterval(timer);timer=null;}
  }
  function send(client,payload) {
    if(client.res.destroyed||client.res.writableEnded||!sessionActive(client.token,clock())) {
      client.res.end();remove(client);return;
    }
    // A slow client reconnects instead of accumulating an unbounded buffer.
    if(!client.res.write(payload)) {client.res.end();remove(client);}
  }
  function tick() {
    let current;
    try {current=version();} catch {close();return;}
    const changed=current!==previous;
    previous=current;
    beats++;
    for(const client of clients) {
      if(!sessionActive(client.token,clock())) {client.res.end();remove(client);}
      else if(changed) send(client,'event: changed\ndata: {}\n\n');
      else if(beats%20===0) send(client,': heartbeat\n\n');
    }
  }
  function subscribe(req,res,token,headers) {
    if(clients.size>=30||[...clients].filter(client=>client.token===token).length>=6) {
      throw Object.assign(Error('实时连接数量已达上限'),{status:429});
    }
    const client={res,token};
    res.writeHead(200,{...headers,'Content-Type':'text/event-stream; charset=utf-8','Connection':'keep-alive'});
    res.flushHeaders();
    clients.add(client);
    res.once('close',()=>remove(client));
    res.write('retry: 3000\nevent: ready\ndata: {}\n\n');
    if(!timer) {
      previous=version();
      timer=setInterval(tick,intervalMs);
      timer.unref?.();
    }
  }
  function close() {
    for(const client of [...clients]) {client.res.end();remove(client);}
  }
  return {subscribe,close};
}
