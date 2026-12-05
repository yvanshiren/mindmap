# 结构编辑采用整图 diff + revision 乐观锁

Mind Elixir 的真相是整棵节点树，且其撤销/重做只在内部数据栈中完成，事件总线只广播 insertSibling、addChild、removeNode、finishEdit、moveNode 等操作，不广播 undo/redo。若把每个 operation 逐一映射成行级写库，用户按 Ctrl+Z 后数据库会与画布失配。因此结构编辑统一采用：画布变化后防抖 600ms，按 `mex_id` 对整棵树做 diff（新增/删除/移动/改名/排序），携带 `task_maps.revision` 作为 `base_revision` 调用单个 RPC 原子落库；版本不匹配返回 409，前端提示「云端已被其他设备修改」并刷新，不自动合并。状态、开始/暂停、备注属于高频独立操作，仍走各自的 RPC，不受整图版本约束。代价是同一任务空间的并发结构编辑以整图粒度冲突（后保存者需重做），但符合 PRD「最后成功写入为准、不做复杂合并」的约束，且个人工具并发频率极低。

- Status: accepted
- Date: 2026-12-05