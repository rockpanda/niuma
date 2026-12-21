# 前端工程化（v1.4.0 本地正式版）

本目录为 v1.3.0 重构分支中提前开展的前端工程化验证，使用 Vue 3、TypeScript、Vite、Pinia 与 Vue Router。页面通过现有 SQLite 预览 HTTP API 读取和修改数据。


## 正式入口的原位迁移

2026-12-21 启动 1.4。先读 [正式前端迁移清册](../docs/V1.4.0-FRONTEND-MIGRATION.md)，新旧入口共享 `src/workspace-navigation.ts`、`src/api/transport.ts` 和 `src/design-tokens.css`。构建同步 `dist/style.css` 标记生成区；不手工编辑该区。正式侧栏由 `workbench/core/WorkbenchNavigation.vue` keyed 更新，原位保持现有事件语义；完整路由根切换仍待验收。

v1.2.3 的布局、样式、入口、数据与操作是验收基线。原位迁移在现有 `server.mjs → dist/index.html` 上接入 Vue 组件，不新增用户入口，也不把手写 HTML 注入 Vue。下面的 SQLite 演示是之前的集成试验，不是正式页面验收依据。

- src/workbench/ 以领域分包：任务和工作台、项目和清单、日历和计划、收件和听记、报告和复盘、灵感与模板、个人设置、协作。入口按当前原页面挂载组件；切换时清理挂载。样式继续使用 dist/style.css。
- npm run build:workbench 生成原入口资源 dist/workbench-board.js。更改组件时更新生成物，再运行 npm run test:workbench 和仓库根目录的 node --test。合成数据与隔离 Chrome 不需要授权真实工作区；可用 CHROME_BIN 指定 Chrome。
- 任务、项目等内容由 Vue 读取有类型的数据来渲染，不向组件注入业务 HTML 字符串。原事件、权限、数据存储、接口与通知通过兼容层保持同一实现。旧渲染用于构建产物不可用时回退和对照；个别低频弹窗仍保持原做法。
- 前端迁移不是 SQLite 或真实通道切换。验收包沿用原 Node.js 入口，运行方式见 [原界面验收](../preview/WORKBENCH-REVIEW.md)。

## SQLite 演示构建与运行

Node.js 24 或更新版本，在本目录执行：

```sh
npm ci
npm run build
```

回到仓库根目录执行：

```sh
bash preview/启动预览.command --ui vue
```

默认端口 64130，按提示设置预览口令。构建产物位于 `frontend/build/`，由预览服务同源提供，仅允许构建目录内的 HTML、JavaScript、CSS 资源。正式版入口、预览服务授权和真实收发通道仍按现有路径运行。未传 `--ui vue` 时启动经典预览。构建不需要改变历史数据迁移方式。

## 模块约定

| 目录或文件 | 职责 |
| --- | --- |
| `src/api/types.ts` | SQLite 预览接口的数据类型 |
| `src/api/client.ts` | 同源 HTTP 请求、错误和状态码 |
| `src/stores/workspace.ts` | 会话、工作区快照、刷新、写入保护、报告周期 |
| `src/router.ts` | Hash 路由、页面切换保护 |
| `src/components/` | 公共按钮、表单标签、状态、空状态、弹层、下拉、日期时间、分页、任务编辑、纪要图片预览 |
| `src/composables/` | 北京日期工具、来源列表加载及分页、纪要图片绘制 |
| `src/stores/preferences.ts` | 独立预览的显示及侧栏折叠偏好 |
| `src/pages/` | AI 听记、消息收件箱、任务、项目、清单、日历、报告、复盘、提醒运行记录及个人设置 |
| `src/style.css` | 全局主题、布局、控件状态与响应式规则 |

新增页面在路由注册，通过 API 客户端和 store 访问服务。任务编号、状态、归类、报告数据以服务端为准；UI 传递任务及报告的修订号，冲突保留当前表单输入。页面编辑期间暂停后台覆盖和页面切换。任务过滤、报告周期通过路由查询参数保存，工作区通过同一服务重新读取。SSE 只下发变更通知，工作区及列表重新读取授权 API。断开后回退到 10 秒后台刷新，窗口聚焦时检查会话；编辑中的数据继续受到保护。

## 验收及接续开发

已完成的隔离功能：

- 任务创建、编辑、进展、完成、关闭、重开，项目和清单创建及任务联动。
- AI 听记全文检索、月份分页、校对、同源删除、创建关联任务和纪要 PNG 预览及下载。移植已验收的经典 Canvas 版式，Vue 直接使用 SQLite 的会议与任务数据，经典兼容路径待正式切换后收敛。
- 消息检索、来源分页、手工确认、自动归档投影、可恢复归档与历史待对账保护。
- 日历排期、选中日期对应任务和新建入口；日报周报素材与草稿保存及复制；每日和项目复盘新建、日期及项目查询。
- 提醒截止时间、通知回执与自动化作业读取；个人显示偏好和侧栏状态保存在独立预览 UI 配置中。
- 统一下拉、日期及小时分钟弹层，同库 SSE 实时更新与断线轮询。
- Vue 类型检查、Vite 生产构建和 184 项 Node.js 回归测试通过，Mac Chrome 实测听记、图片预览、月份键盘筛选、消息转任务、日期时间、日历及完成后自动归档。复盘查询与写入、SSE 跨 SQLite 连接刷新通过 HTTP 测试。

- 高频工作视图：今日和近七天自动对齐北京时间；收集箱仅按清单归属筛选，不与消息收件箱混用；四象限沿用优先级和截止日期。项目看板保存到统一任务接口，周计划默认定位本周，可从选中日期直接新建任务。
- 任务模板与灵感在独立 SQLite 预览工作区内使用，可生成新的任务并跳到固定编号。模板步骤独立勾选，旧版已完成的子步骤随任务迁移，勾选不会改变主任务状态；旧模板、灵感及分类支持从旧备份导入；真实数据和正式配置仍需隔离对账。
- 第三轮回归为 189 项；使用隔离 Mac Chrome 检查八个新入口、今日新建和收集箱联动、优先级与四象限、看板按列新建及长列展开收起、周计划定位、模板/灵感转任务，以及 390 像素下的布局。

接续开发：对齐剩余历史交互，续接 AI 模型、周报自动润色、真实接入和调度配置。正式切换需完成 [数据对账](../docs/V1.3.0-MIGRATION.md) 和 [工程路线](../docs/ENGINEERING-ROADMAP.md) 中的真实通道、备份、升级和回滚验收。

### 布局回归

`npm run test:layout` 使用 Vue SSR 检验原界面 SQLite 报告空／非空状态、双栏结构、旧版报告控件和运行记录任务行的真实渲染；它不替代浏览器截图与交互验收。浏览器测试仍使用 `npm run test:sqlite-workbench`，需要可启动的 Chrome。

### 原工作台公共标题栏

各模块复用 `src/workbench/core/PageHeading.vue`：传入标题、可选说明、模块图标和色调，模块专属操作使用默认插槽。原界面的 CSS 尺寸统一在 `dist/style.css` 中维护，避免在业务组件重新定义标题字号、边距或图标块。顶栏固定「提醒中心」「新建任务」，创建任务继承当前清单、项目和日期；页面内不要重复添加同名入口。旧版兼容渲染继续使用相同 DOM 类名。新增页面需通过 `npm run test:layout` 并补充浏览器对齐断言。


### v1.4.0 正式入口迁移约定（第二批）

在原工作台中使用 `api/workspace-live.ts` 共享 SSE 和刷新队列；不要在新页面另造全局 EventSource。任务快照从 `workbench/workspace-projection.ts` 投影，列表分组/筛选/分页使用 `workbench/core/task-list-model.ts`。普通任务区域 keyed 更新保留节点身份；第四批：任务范围、日程边界与完成档案共享模型；任务状态/排序/完成时间范围选择改用 Vue 通用 compact picker，正式兼容 change 桥不再由旧控件增强器管理，支持 keyed patch 与导航卸载。其他旧增强表单暂保留 remount 行为。数据写入仍走授权 API，修订号必须保持。迁移边界见 [v1.4.0 清册](../docs/V1.4.0-FRONTEND-MIGRATION.md)。


第三批：任务 API 请求构造统一在 `api/task-commands.ts`；旧正式任务适配 `classicTaskInput/classicTaskSave`，Vue 客户端直接调用 `taskCommands`。自动匹配归属字段必须省略，手动空归属传 null。已关闭/已完成 SQLite 任务只能通过状态操作重新开启编辑。弹层放置统一使用 `components/picker-placement.ts`；Vue 弹层挂载到当前 dialog 或 body，新增选择组件不得重复实现边界计算。

### v1.4 第五批
普通表单的可见选择器由 `workbench/controls/native-picker.ts` 过渡桥接 Vue 共用控件；新路由直接使用组件。`schedule-picker.css` 随设计变量同步正式 CSS。项目、日历、归档、报告素材及计划状态的共享模型详见迁移清册。原位业务事件、正式 Router 与浏览器集成验收仍待完成。

第六批：独立 Router 的筛选器管理、日历复用、任务扩展字段与报告正文生成/撤销可使用 `npm run test:router-workbench` 做隔离 Chrome 检查（先运行 `npm run build`）。仅合成 SQLite；脚本不访问真实模型、微信或正式数据。支持 CHROME_BIN 指定浏览器。

第七批：`npm run test:router-workbench` 新增文件暂存/事务保存/下载/移除、任务动态、通知计划以及模型设置离线保存断言。使用独立临时工作区，严禁使用真实模型密钥和渠道；连接请求由 Node 合成 mock 测试验证。当前执行环境 Chrome SIGABRT，脚本需本机重新运行。

第八批：Router 消息接入及发送授权按 `/api/settings/connections` 与通知计划能力呈现。在独立预览中仅显示隔离状态，浏览器脚本验证三渠道信息与真实绑定/发送控件均不可用；合成 Node 测试验证扫码取消、钉钉启停和听记凭证，而非真实渠道。


## 历史 Router 候选验收（v1.4 第九至十二批）

默认稳定入口仍使用经典兼容层。Router 候选使用真实本地服务契约及合成工作区，不需要触及已安装的 65432 实例。构建完成后从仓库根目录运行：

```sh
npm --prefix frontend run build
node --test test/routed-desktop-entry.test.mjs
NIUMA_DESKTOP_ROUTED=1 NIUMA_DESKTOP_LOCAL_RELEASE=1 node database/rc-desktop-entry.mjs --self-test
npm --prefix frontend run test:router-workbench
NIUMA_ROUTER_FORMAL=1 npm --prefix frontend run test:router-workbench
```

最后两条分别使用预览与正式入口合成测试，临时随机端口，无真实外部接入或真实数据；两个 Chrome 测试尚因沙箱启动失败未取得通过证据。实际发布要满足 R14-10，不以临时自检替代浏览器交互验收、低频功能对账或安装包验证。详见 [迁移清册](../docs/V1.4.0-FRONTEND-MIGRATION.md)。

### Vue 界面视觉基准（1.3.19 本地版）

- 以实际运行的本地版为准。品牌行右侧放个人设置齿轮，顶栏铃铛进入提醒与运行，侧栏底部保留连接状态和版本。入口用 RouterLink，状态由 Vue 和 Pinia 维护。
- 页面复用 PageHeading，颜色、字号、模块间距、统计图标和导航控件尺寸取自 src/design-tokens.css。页面采用统一的 section gap，避免统计卡再加上下外边距。任务统计使用 WorkspaceIcon。
- 视觉回归使用独立合成库。桌面按 1360 × 850 对照旧版，窄屏和长列表运行 test:router-workbench。保留新版筛选、键盘焦点、更多操作和禁用状态。
