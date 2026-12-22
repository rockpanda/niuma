# 牛马罗盘开发协作指南

适用于本仓库中的人类开发者和所有开发 Agent。开始任务前先阅读本文件、[版本开发计划与任务清单](docs/RELEASE-PLAN.md)、[工程路线及历史交接](docs/ENGINEERING-ROADMAP.md)、[版本记录](CHANGELOG.md)，查看当前分支和变更，结合用户最新要求确认本次范围。

**后续版本以 `docs/RELEASE-PLAN.md` 为主清单**（2026-12-21 确认）：v1.3.x 正式测试及业务闭环 → v1.4.0 前端工程化 → v1.5.0 统一 AI/调度/服务架构 → v1.6.0 MCP/Agent 与渠道扩展。旧工程路线保留历史证据，不再以其中旧版本排序认领新任务。

**当前开发阶段：v1.6.0（R16-04 至 R16-07 已做隔离验证与兼容评估，待实机验收，1.5.0-rc.1 真实验收单独保留）**。已安装的个人本地正式版为 1.6.18，真实业务验收仍单独跟踪。桌面入口走 `database/desktop-server.mjs`，联调模拟仅在 `database/preview-server.mjs` 组装。两者共用 `workspace-http.mjs`、`workspace-services.mjs`、`workspace-sessions.mjs` 和 `workspace-snapshot.mjs`。桌面打包模块由 `desktop/macos/copy-runtime-modules.sh` 选择。新增业务按领域拆分，保持模拟依赖与桌面启动隔离。多栏界面优化已随 1.6.1 交付。

**v1.4.0 前端维护约定**。先读 [正式前端迁移清册](docs/V1.4.0-FRONTEND-MIGRATION.md)。本地正式命令和 App 已改用 Vue Router，经典入口仅供历史版、验收和隔离回归。新的设计变量改动从 `frontend/src/design-tokens.css` 开始，构建同步旧 CSS，勿手改生成区；新 SQLite JSON 请求复用 `frontend/src/api/transport.ts`，不再新增手写 fetch 包装。任务写入请求统一使用 `frontend/src/api/task-commands.ts`，正式旧壳与 Vue 路由共享命令构造、刷新和弹层定位；不可混淆自动归类（省略字段）与人工留空（null）。任务展示范围统一用 `frontend/src/composables/task-scope.ts`，完成档案用 `workbench/core/completed-model.ts`；共用 `UiSelect/UiPopover`，正式 `CoreSelect` 的 `data-vue-control` 仅兼容 change，不允许旧原生控件增强器二次包装。归档清单历史可查询，但新建任务/模板选择不引入归档清单。

## 产品与版本

- 牛马罗盘是本地优先的个人智能工作台，核心流程是 AI 听记、微信/钉钉消息 → 任务与项目 → 日报、周报、复盘 → 提醒。
- 稳定基线为 v1.2.3（标签 `1.2.3`）。v1.3.0 重构基础位于 `refactor/v1.3.0`，原界面 SQLite 联调接续分支为 `integration/workbench-sqlite`；在该分支继续原位迁移时，以 [原界面联调说明](preview/WORKBENCH-SQLITE.md) 和工程路线的最新交接记录为准。可从 [预览说明](preview/README.md) 启动，正式迁移和真实通道联调待完成。
- macOS 独立本地正式版的默认地址固定为 `http://127.0.0.1:65432/`，由 `database/desktop-local-release.mjs` 统一定义。测试版 64146、旧版 64034 和现有数据目录不随本地正式版变更。
- 用户首选桌面「启动牛马罗盘.command」。后续本机更新用 `desktop/macos/install-local-launcher.sh` 安装已校验的发布产物，只切换 launcher 程序指针；不要求重新解压或更换 App。不要擅自启动、重启进程或修改工作区。
- v1.3.0 当前使用 Node.js 24+ 自带 `node:sqlite`。新业务服务位于 `database/`，经典预览界面位于 `preview/`，Vue 工程位于 `frontend/`；旧版启动入口仍由 `server.mjs` 和 `dist/` 提供。切换前以 [迁移与对账](docs/V1.3.0-MIGRATION.md) 和工程路线为接续依据。
- 现有 Mac 本机入口 127.0.0.1:64034、桌面启动方式、原有数据与备份恢复能力都属于兼容性范围。私网同步、设备身份和协作权限边界见 [COLLABORATION-ROADMAP.md](COLLABORATION-ROADMAP.md)。
- 版本变更同步网页版本、服务版本、离线缓存、macOS Info.plist 和 CHANGELOG.md，检查安装包自检。

## 业务约定

- 除非用户明确要求改版，重构固定沿用稳定版的入口分区、操作位置、表单与详情布局。先对照 `dist/index.html` 及相关页面，然后改实现和修复已知问题，不主动调整界面。
- 前端工程化从原工作台入口渐进替换渲染和交互实现；禁止重建平行产品页面、以 SQLite 演示替代原入口，或用原生 HTML 字符串包装冒充组件化。每一段用同一组测试数据对照旧行为，记录已迁移和未迁移边界。

1. 任务是核心业务实体。任务编号稳定，任务 ID、来源 ID、活动历史、完成结果、关闭结果及删除回执必须保留。归类、重试和重新导入不得重复创建任务或复用编号。
2. 项目归属与清单分类独立。唯一明确匹配时自动归类，有歧义时留在未分配项目或收集箱。手工归类优先。
3. 微信、钉钉、听记及 Harness/MCP 要逐步接到统一任务服务。原文作为来源可追溯，AI 判断结果经过事实、日期、状态和权限校验。复合消息中的独立事项逐项处理，失败或未通过的工作保持待跟进状态。
4. 任务完成、关闭、删除、重新打开各自有明确的业务状态及历史。完成日期按北京时间和实际发生日期确定。历史补记属于实际发生的报告周期。
5. 日报、周报使用真实工作素材及已保存的进展，报告编辑只影响对应稿件。风险和下一步有业务依据。通知依据已绑定账号与用户设置发送，明确失败有界重试，送达未确认的回执需要保留并防止重复发送。
6. Web 页面只承担界面交互和业务服务的数据访问。v1.3.0 将逐步移出浏览器中的业务事实来源，做到 Mac 服务运行时自动化可独立执行。

## 多 Agent 协作

- 开工时查看 `git status -sb`、`git log -5 --oneline`，保留其他 Agent 或用户的未提交修改。不要覆盖未知的工作。
- 按 [版本任务清单](docs/RELEASE-PLAN.md) 的任务 ID（R13/R14/R15/R16）查依赖与验收标准，先认领当前版本未完成 P0 项，登记负责人、分支和状态。已有实现先核对，不重复开发；已完成但未真实验收的保留待验收状态。并行开发优先使用独立 Git worktree 和短期分支，合并前核对共享的数据表、接口、状态规则及版本迁移契约。
- **临时工作树治理（用户确认后续清理）：** 多 Agent 临时 worktree 优先集中在明确的临时工作区，不在正式源码目录平铺创建长期副本。发布前登记工作树、核对提交（含 cherry-pick/补丁等价）、保护未提交及未跟踪的有效修改并完成集成与测试。仅对已确认无待合并或未保存成果的工作树使用 `git worktree remove` 清理，不直接删除共享 .git 的主仓库或强制移除脏工作树；保留一个正式开发仓库为目标。当前遗留目录留待发布治理，未授权前不移动或删除。
- 对共享热点文件（目前的 server.mjs、dist/app.js、dist/collab.js、dist/reports.js、dist/style.css）提前协调修改范围。抽离模块后通过定义好的接口协作。
- 接口或数据契约变化同步更新使用方和测试。一个 Agent 完成对应模块的提交与验证后，其他 Agent 可以从该提交接续。集成时检查彼此的变更、冲突和回归测试。
- 每项交接使用版本任务 ID，更新主清单状态及交接表，并在工程路线或任务对应的开发记录中补充分支与提交、完成内容、迁移/接口影响、测试结果、下一项工作和仍需验证的事项。只有满足验收标准才能标记完成；发布后从 CHANGELOG 回链任务 ID，避免重复开发。
- 发布前由负责集成的 Agent 汇总验证。稳定发布基于经过测试的提交，保留版本标签。禁止无故强推、重写其他人的提交或清除用户数据。

## 开发与验证

- 目前为原生 JavaScript 与 Node.js，无需 npm 依赖即可运行核心服务和测试。稳定基线源码要求 Node.js 20+，完整重构分支测试和 SQLite 预览要求 Node.js 24+。新增依赖、TypeScript 与构建工具时同步考虑 macOS 打包、Docker、旧环境升级及可维护性。
- 回归命令为 `node --test`，提交前执行 `git diff --check`。新测试覆盖本次改动涉及的业务入口、历史数据、重复输入、失败及恢复路径。测试使用独立临时数据目录与模拟微信、钉钉、AI 接口。
- 开发和迁移测试使用独立端口及数据目录。不得把用户真实任务、会议信息、账号凭据、模型密钥、微信上下文令牌、安装配置或私有数据库写进 Git。
- 需要在真实工作区进行数据迁移、发送外部消息或调整安全敏感配置时，遵循用户授权及当前工具的权限边界。数据库迁移必须可验证、可恢复。
- Vue 前端工程化预览位于 `frontend/`，参见 [前端开发说明](frontend/README.md)。前端构建需要 Node.js 24+、`npm ci` 与 `npm run build`（在 frontend 目录执行）。使用 `bash preview/启动预览.command --ui vue` 与同源 SQLite API 联调。提交前执行类型检查、生产构建及后端回归。
- 今日、近七天、收集箱和四象限复用任务页的编辑与状态变更；清单分类不等于项目归属或消息状态。看板、周计划和模板生成任务应接同一个任务服务。
- Vue 页面复用 `src/components/` 与全局样式，数据访问经过 `src/api/` 和 `src/stores/`。统一按钮、表单、`UiSelect`、`UiDate`、`UiTime`、任务状态、分页和空状态组件。检查窄屏、长列表、加载错误、焦点及键盘操作。
- 来源读写规则集中在 `database/intake-service.mjs`，接入端在 `database/workspace-adapters.mjs`。同源会议删除须保留回执，并防止重放建任务。消息状态由实际关联任务和原有回执共同决定，未经对账的历史投影保留待对账。SSE 仅发送变化通知，业务内容通过授权 API 获取。
- AI 模型配置、功能路由、协议请求构建及报告模板契约集中在 `ai/model-settings.mjs`、`ai/model-protocol.mjs` 与 `ai/report-template.mjs`；沿用稳定版本模板与配置格式，不另造重复路由。SQLite 模型联调只允许显式合成工作区及无密钥本机模拟接口，未正式切换前不得读取真实配置或外发业务素材。新增运行时模块时同步更新 Docker 与 macOS 打包清单。
- 按领域逐步拆分过大的文件，保持每个模块职责清晰。优先复用已测试的逻辑，不为单一案例叠加所有入口都无法复用的特殊规则。
- macOS 构建使用 `desktop/macos/build.sh OUTPUT NODE_RUNTIME`，NODE_RUNTIME 应包含可独立运行的 Node.js 和许可证。仅有系统或 Homebrew 的共享库依赖并不能证明安装包可移植。报告实际测试过的 CPU 架构与运行环境。

### v1.4 第五批协作约定
普通原生表单通过 `workbench/controls/native-picker.ts` 过渡桥复用 `UiSelect/UiSchedulePicker/UiPopover`（保留 native 字段、验证和值事件）；新路由直接使用组件，不新增 DOM 字符串式日程选择器。`components/schedule-picker.css` 从源码同步正式 CSS。项目/看板/排期、归档、报告分页、计划状态使用 `catalog/project-model.ts`、`planning/schedule-model.ts`、`intake-archive.ts`、`reporting/material-model.ts`、`operationLabels.ts`。其余旧事件退出要求见 R14 主清单。工作树清查已登记，不强制清理未集成成果。

### v1.4 第六批协作约定
筛选器选项、稳定 ID、表单模型、写入载荷集中在 frontend/src/workbench/planning/filter-model.ts，判定复用 schedule-model.ts，服务继续使用 database/filter-service.mjs。TaskEditor 扩展字段共用 core/task-extras-model.ts 与 TaskExtrasFields.vue，来源确认须保留任务字段与旧协议兼容。报告受控操作共用 frontend/src/api/report-commands.ts；普通预览不得启用正式 AI 请求/发信，正式 AI 仍遵守 prepare → 显式 generate → 核对 → apply。独立 Router 测试命令 npm --prefix frontend run test:router-workbench（先构建）；不能以 SSR、旧入口测试替代新路由真实浏览器验收。

### v1.4 第七批协作约定
独立 Router 的文件选择由 `TaskAttachmentsField.vue` 管理，统一 `api/attachment-commands.ts` 的暂存/提交/清理契约；附件和任务必须同事务，禁止绕过已有服务直接写文件或表。活动使用 `TaskActivityList.vue` 及共享 activity model。通知与模型设置使用 `NotificationPlanSettings.vue`、`ModelSettings.vue` 及对应类型化 API 命令；独立工作区只保存通知计划，显示无真实发送状态，模型保存不联网、测试需显式触发且仅固定短句。后续仍需迁移正式渠道绑定/发送授权、备份和听记提炼问询后再切换根入口；勿开放真实渠道或共享正式凭据作为测试捷径。详见 R14 第七批清册和交接表。

### v1.4 第八批协作约定
渠道接入共用 `api/channel-commands.ts`、`ChannelConnectionsSettings.vue`，只从授权 GET `/api/settings/connections` 读取能力与状态；null 表示未启用而非未配置。禁止为验证 UI 连接真实渠道或使用正式绑定。扫码流程只取消自己的尝试 ID，销毁时释放、忽略晚到响应；发送严格限定本人，未知结果先核对，不自动重发。钉钉私有配置 `receiveEnabled` 区分手动暂停与退出，旧无标记文件保持暂停，不自动猜测授权。听记凭证仅生成时回显、不存浏览器本地数据；外部接收与主动拉取不同。报告计划与实际发送授权分离，正式模板校验与签名由现有服务负责。正式根入口尚未切换，后续继续 R14-07/08 及备份、根入口与旧事件退出。


### v1.4 第九至十二批协作约定
听记/项目模型输出仅作证据候选，按当前配置目标与修订复核，模型调用复用 `workbench-model-settings.mjs`，不得绕过既有任务归类规则。备份恢复只用正式授权 API 的空库预检和同会话确认，不写真实库做测试。新路由标题复用 `workbench/core/PageHeading.vue`，不得新增平行头部布局。Router 入口必须先清除一次性票据再初始化路由，正式本地入口使用 `startDesktopCandidate({routed:true})`，旧版回退使用独立程序目录。发布门禁见 R14-10，勿提前改版本/发布/清理 worktree。
