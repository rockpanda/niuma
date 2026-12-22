import {serve} from './mcp-stdio.mjs';
import {createAgentClient,agentVersion} from './agent-client.mjs';

const bridge=createAgentClient(process.env);
if(!bridge){
  console.error('请在工作台个人设置中授权并配置 NIUMA_AGENT_PORT 和 NIUMA_AGENT_TOKEN。');
  process.exitCode=1;
}else{
  await serve(bridge,{name:'niuma-workbench',version:agentVersion(process.env.NIUMA_AGENT_PORT)});
}
