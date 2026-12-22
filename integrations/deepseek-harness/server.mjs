// Select exactly one backend before importing any integration or reading token files.
const args=process.argv.slice(2);
const direct=args.includes('--workspace-v1')||['NIUMA_AGENT_PORT','NIUMA_AGENT_TOKEN'].some(k=>Object.hasOwn(process.env,k));
const legacy=['PORT','TOKEN_FILE','READ_TOKEN_FILE','WRITE_TOKEN_FILE','ALLOW_WRITE']
  .some(suffix=>Object.hasOwn(process.env,'NIUMA_MCP_'+suffix));
if(args.some(arg=>arg!=='--workspace-v1')||direct&&legacy){
  console.error('Harness 接入配置冲突。请只保留一套入口和对应环境变量。');
  process.exitCode=1;
}else if(direct){
  const {createAgentClient,agentVersion}=await import('../../database/agent-client.mjs');
  const client=createAgentClient(process.env);
  if(!client){
    console.error('工作台直连需要 NIUMA_AGENT_PORT 和 NIUMA_AGENT_TOKEN，未启动旧版连接。');
    process.exitCode=1;
  }else{
    const {serve}=await import('../../database/mcp-stdio.mjs');
    const {harnessBridge}=await import('./workspace-bridge.mjs');
    await serve(harnessBridge(client),{name:'niuma',version:agentVersion(process.env.NIUMA_AGENT_PORT)});
  }
}else{
  const {existsSync}=await import('node:fs');
  if(existsSync(new URL('./legacy-server.mjs',import.meta.url)))await import('./legacy-server.mjs');
  else{
    console.error('桌面包只支持工作台直连，请指定 --workspace-v1 并配置临时授权。');
    process.exitCode=1;
  }
}
