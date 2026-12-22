# 牛马罗盘 · DeepSeek Harness

第一次使用请先看[图形界面授权、客户端配置和对话示例](../../docs/QUICKSTART.md#agent)。

在自己的 Mac 上用 Harness 查询和管理罗盘。**MCP 提供能力，Skill 提供使用流程**。这是本机 stdio MCP，不是罗盘 AI 模型配置。无需向 Harness 开放罗盘公网端口。

## v1.6 工作台直连

适用于 1.6.0 正式版、1.6.0-rc.1 验收版和源码试用版。日常任务使用正式版端口 65432，验收版端口 64156，源码试用使用随机端口。桌面 1.4.0 和 1.5.0-rc.1 仍沿用原有能力。新入口通过工作台服务读写，浏览器关闭后仍可调用。工作台服务必须保持运行。

### 从旧版迁移

1. 先停止向旧连接提交新命令。核对旧 command_status，将 pending、冲突和结果不明的命令逐条对账。旧队列和新工作台的幂等回执互不相通，不批量重放旧请求。
2. 在原工作台关闭旧同步，停用原 MCP 条目，再配置直连。不要同时启用两个写入端。连接器能拒绝同一进程混用新旧参数，无法替用户停止另一进程。
3. 在目标工作区的「个人设置 → Agent 接入」创建独立 Agent 标识，例如 `harness-work`。先用基础读取授权测试，按需另行开启任务写入和报告读取。按[工作台授权说明](../../docs/V1.6-AGENT-TOOLS.md)管理凭证。
4. 在 Harness 配置名为 `niuma` 的 stdio MCP，命令为 Node.js 24 或更新版本的绝对路径。桌面正式版优先使用[启动器内置的 Node 和脚本路径](../../docs/QUICKSTART.md#agent)。参数依次为 `server.mjs` 的绝对路径和 `--workspace-v1`。在客户端的环境配置中填写 `NIUMA_AGENT_PORT`，通过客户端密钥配置提供 `NIUMA_AGENT_TOKEN`。移除该条目全部旧 `NIUMA_MCP_*` 参数。直连无需执行 setup-tokens，也无需安装旧 SDK。
5. 先用 list_catalog 和 list_tasks 验证工作区。检查 tools/list 是否与当前授权一致。授权最长一小时，服务重启或导入备份后需重新授权。更换凭证时重启 MCP 子进程。撤销后不自动回退到旧服务。

### 支持范围

| 工作流 | 直连行为 |
| --- | --- |
| 查询任务 | list_tasks 支持 from、until 截止日期闭区间。未设截止日期的任务不参与日期筛选。旧 pending 查询映射到 todo，返回统一状态。按 nextOffset 翻页 |
| 查询项目、清单 | list_catalog 返回 items，用 kind 区分。项目和清单的创建、改名与已有任务改归属暂不支持 |
| 新建和进展 | 优先使用 create_task、record_progress。旧 submit_task_command 的 create 和只带 progress 的 update 可映射。dueTime 必须和 dueDate 一起提供 |
| 完成和关闭 | complete_task 与 close_task 对应旧 complete 和 close，须提供 result。关闭不计为完成 |
| 报告 | get_report 读取保存稿，get_report_materials 读取素材。需单独授权。保存草稿和发布未开放 |
| 听记、提醒 | 直连暂不提供。不要为补齐工具而同时启动旧写入端 |

旧命令兼容入口只在具备相应写权限时展示。除创建外必须提供 number 和查询时的 expectedRevision。兼容命令成功返回 state=applied 和提交时的 revision，无需查 command_status。兼容命令与原生操作在同一 Agent 标识下复用幂等键。先前确认的写入可用原键、原参数重试，不要修改请求或换键盲重试。

| 反馈 | 处理 |
| --- | --- |
| REVISION_REQUIRED 或 REVISION_CONFLICT | 重新查询任务，核实用户意图与最新修订 |
| UNSUPPORTED_ACTION 或 INVALID_INPUT | 当前动作或字段不兼容，未部分写入。按工具定义修改或留给用户处理 |
| UNCONFIRMED 或 UNAVAILABLE | 写入结果无法确认，先核对再使用原键重试 |
| AUTH_EXPIRED 或 NOT_ALLOWED | 检查授权范围和有效期。没有权限时不改走旧接口 |

仓库中的五个 `.dsh/skills` 工作流已分别标明直连与旧模式。开发验证使用合成工作区与 MCP SDK 客户端，未接入实际 Harness 账号。运行 SDK 回归时在本目录执行 `npm ci --ignore-scripts --no-audit --no-fund` 和 `npm test`。

---

## 旧版快照模式

以下配置仅用于原版服务。工作台直连跳过以下全部步骤。

## 1. 启用罗盘本机授权

本功能需要本仓库新版罗盘服务。安装或启动前先核对正在使用的数据目录，不要新开一个空工作区误当原数据。源码版数据目录是设置的 `NIUMA_DATA_DIR`（未设置时为仓库的 `data`）；桌面版用菜单栏「罗盘」打开数据目录。

从本目录运行 `npm ci --ignore-scripts --no-audit --no-fund`，再执行：

```sh
# 替换成你原工作区的实际数据目录；先不用 --write 即只允许读取
node setup-tokens.mjs "/绝对路径/罗盘数据目录" --write
```

脚本只创建文件、不打印密钥、不覆盖旧文件。重启**同一**罗盘服务以加载令牌，再在原浏览器打开「个人设置 → 消息与通知 → DeepSeek Harness」，勾选允许同步。只允许读取时，不创建写令牌、不配置写入环境变量。需撤销时先在罗盘关掉同步（清空同步副本并作废待处理命令），再移除对应令牌文件、重启罗盘并禁用 MCP 条目。已有听记写入使用独立的听记集成令牌，不与这两枚通用密钥混用。

## 2. 在 Harness 添加 MCP

参考 [Harness 官方 MCP 配置](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/mcp.zh.md)，在 MCP 设置新增名称 `niuma`、传输 `stdio`：
- 命令：本机 Node.js（20 或更新版本）的绝对路径，可用 `command -v node` 查看。
- 参数：本目录 `server.mjs` 的绝对路径。
- 环境变量：`NIUMA_MCP_PORT` 填原罗盘当前端口（此连接器默认 64034；默认桌面版与源码版通常为 4177）；`NIUMA_MCP_READ_TOKEN_FILE` 填新生成的读取令牌文件绝对路径。
- 需要改动任务、项目、清单或报告草稿时，另填 `NIUMA_MCP_WRITE_TOKEN_FILE` 及 `NIUMA_MCP_ALLOW_WRITE=1`，保留工具执行询问。写入听记还需现有的 `NIUMA_MCP_TOKEN_FILE`（原听记集成令牌路径）及启用的听记接口。

先用不敏感的合成样例测试。MCP 能列出工具不代表罗盘授权成功：用 `list_catalog` 确认读通，再用用户已确认的测试指令核对实际回执。不要把密钥正文填到设置、命令或对话。

## 3. 在同一个 Harness 工作区使用 Skills

打开牛马罗盘仓库，新建会话。项目级 Skill 位于 `.dsh/skills/`，无需装到全局。

| Skill | 可以做什么 |
| --- | --- |
| `niuma-tasks` | 查任务、按日期查截止安排；创建、追加进展、改描述或截止、完成、关闭、重开。 |
| `niuma-projects` | 查现有项目与清单，确认后创建、改名或分配任务。 |
| `niuma-workbench` | 搜索和读取听记；整理纪要与待办，确认后写入并关联。 |
| `niuma-reports` | 读近期已同步的日报、周报稿件或素材。可在 Harness 生成文字，确认后保存为罗盘草稿，默认不覆盖已有正文。 |
| `niuma-reminders` | 查脱敏后的微信通知、简报、日报、周报配置；不发送、不改全局发送设置。 |

可直接说：「用 niuma-tasks 查本周到期的任务」，或「用 niuma-reports 草拟本周周报，先给我看，不要保存」。工具结果会标出快照时间。打开原浏览器工作台才会同步新数据和处理待办；命令返回 `pending` 代表已排队，只有 `applied` 才是已落库。重试只用原命令键和原内容；`stale` 或 `conflict` 先重新核对。没有稿件并不代表没做工作，也不要假称查到了未同步的任何记录。

**安全边界**：不返回凭据、不访问浏览器缓存或其他账号、不自动发送消息或报告、不永久删除、不暴露备份、跨设备权限和模型密钥。浏览器只同步列出的业务投影；任务原备注不随清单输出。虽然连接器只连接本机，但会话和工具参数／输出仍可能进入你选择的模型；客户和内部内容需要对应授权。
