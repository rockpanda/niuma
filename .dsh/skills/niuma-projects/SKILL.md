---
name: niuma-projects
description: 核对牛马罗盘的项目和任务清单，区分项目归属与清单分类，并把明确目标的任务归入现有分类；按明确请求创建或重命名项目、清单。用于项目或清单梳理，不用于批量迁移。
---

# 项目和清单

## v1.6 工作台直连

先核对当前连接的工具清单。list_tasks 带有 revision 和 nextOffset 输出字段时使用本节。仅使用已授权工具。若无法确认连接模式或授权已失效，停止调用并说明情况，不自动切换写入端。

用 mcp__niuma__list_catalog 的 items 查询项目和清单，按 kind 区分 project 与 list。按 nextOffset 翻页至 null。同名或归属不清时先核对。新建任务时可在用户确认后通过 create_task 指定查到的 projectId 和 listId。创建需要 confirmed=true 和独立的 idempotencyKey。未授权时仅展示建议。暂不支持修改已有任务归属、创建或改名项目及清单，不能以重复建任务替代。

## 旧版快照连接专用

仅在明确使用旧连接且具有对应工具时执行以下流程。直连模式跳过本节。

- 先用 mcp__niuma__list_catalog 读取现有项目和清单，再用精确名称或可信别名匹配。任务所属项目是工作归属；所属清单是工作分类，不能把二者混为一谈。即便项目不明，明确的投标方案也可以进对应清单。
- 单一明确结果：报告当前归属和建议归属。多个同名、别名冲突或工具没有读到实际清单时，保留原值并说明候选；不猜，不为了归类自行创建新项目或清单。对未分配任务按需只看标题和必要上下文，不批量读取备注或会议全文。
- 用 mcp__niuma__list_tasks 按实际短编号核对任务；若用户确认任务与目标且写入已启用，用 mcp__niuma__submit_task_command 的 assign 动作、明确的 projectId 或 listId 提交，只修改请求涉及的项目或清单，不改另一栏、不重设状态期限、不覆盖手选归属。批量操作先给出逐项预览，没有逐项明确范围不执行。用 mcp__niuma__command_status 核对回执，只有 applied 才说已归类；同步快照缺失不等于没有项目。返回 conflict 时重新核对当前目录和任务，不能盲重试。没有写工具时只给建议。

## 创建或重命名

只有用户明确要求创建或重命名时才操作。先查目录，核对是否已有同名项；重命名时确认旧名称、存在的项目或清单 ID、新名称，并核对没有选错对象。通过 mcp__niuma__submit_task_command 选 create_list、rename_list、create_project 或 rename_project，提交 title；重命名还需传现有目标对应的 listId 或 projectId。确认后才传 confirmed: true、使用稳定幂等键并查回执。不要删除，不用新建替代重命名，不批量迁移任务。
