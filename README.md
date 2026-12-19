<div align="center">

# 🌊 静界 QuietSea

**让好奇心自由探索，让注意力留在主线。**

面向学生和科研工作者的本地工作区，集学习计划、专注计时与 AI 支线探索于一处。

[快速开始](#快速开始) · [使用示例](#使用示例) · [接入-agent](#接入-agent) · [开发与测试](#开发与测试)

[![QuietSea 工作区，左侧为主线列表，中间是专注计时器，右侧是 Transformer 学习路径](docs/quietsea.jpg)](quietsea-transformer-demo.mp4)

[▶ 产品演示](quietsea-demo.mp4)　·　[▶ 学习案例 · 90 分钟吃透 Transformer 自注意力](quietsea-transformer-demo.mp4)

</div>

## 快速开始

准备好 Node.js 和 pnpm。只想制定计划、计时和记录进展，可以跳过 Agent 配置。

```bash
git clone https://github.com/yifeistarwang-coder/quietsea.git
cd quietsea
pnpm install
pnpm run build
pnpm start
```

打开 [本地工作区](http://127.0.0.1:4310)，点击 **新建主线**。可以选用模板、让 AI 拆解目标，或手动输入 1 至 20 个步骤，每行一步。手动创建时，系统会把总时长平均分给各步。

## 使用示例

假设你有 90 分钟学习 Transformer 自注意力。刚弄清 Q、K、V 各自的作用，又想到一个问题 **「为什么要除以 √dₖ？」** 你可以先记下它，继续手头的推导。

| 阶段 | 在 QuietSea 里怎么做 |
| --- | --- |
| 开始专注 | 在「当前专注」里点击倒计时调整时长，开始第一步「建立 Q / K / V 的直觉模型」。 |
| 暂存疑问 | 按 <kbd>⌘</kbd> + <kbd>K</kbd> 或 <kbd>Ctrl</kbd> + <kbd>K</kbd>，输入问题后回车。问题会留在当前主线的收集箱里，暂存时不会调用模型。 |
| 记录进展 | 点击「记录进展」，写下自己的解释和下次推导的起点。完成这一步后，工作区会定位到下一步。 |
| 探索支线 | 在收集箱点击「填入」，编辑问题后交给主脑，或派给后台 Agent。点击「返回主线」继续学习。 |
| 检验理解 | 点击「出题自测」完成三道题并查看解析，或用「加入复习」留待闭卷复述。探索任务通过验收后，可把结论合并回原步骤。 |

> [!TIP]
> 切换主线或步骤会重置本轮计时。想回看笔记或重新打开已完成的步骤，可以点击主线路径中的对应节点。

<details>
<summary><strong>查看全图 · 从三个角度回顾学习进度</strong></summary>

- **思维导图** 默认展示核心结论，点击「展开要点」可查看每个任务的前三条要点。
- **泳道图** 按步骤和任务状态排列，方便找到等待验收的支线。
- **进度路线** 展示主线上的步骤与完成情况。

前两种视图默认用问题和首条结论中的关键词匹配步骤。取消「按内容归类」即可查看原始关联。切换归类只影响显示。

</details>

<details>
<summary><strong>海洋窗口 · 专注奖励与环境音</strong></summary>

打开左下角的海洋窗口，查看专注奖励、解锁海洋生物或调整环境音。Agent 执行任务时，对应的海洋生物会实时更新状态。

</details>

## 接入 Agent

按需安装并配置下列命令行工具，确认能在终端中运行，然后启动或重启 QuietSea。服务会自动探测本机可用的工具。

| Agent | 适用场景 | 调用方式 |
| --- | --- | --- |
| 🐢 Pi | 拆解概念、快速答疑、生成验收题 | `pi -p --mode json --no-session` |
| 🐬 OMP | 对比方案、整理原理、分析项目 | `omp -p --mode json --no-session` |
| 🐙 Codex | 推演代码、只读排查 | `codex exec --skip-git-repo-check --ephemeral -s read-only --json` |

**主脑** 直接回答普通问题和划词追问。选择「继续追问」可引用整条回答，选择「深入探索」可补充案例或证据。每三轮回复会出现返回主线的提醒。

开启自动派发后，主脑可以把独立调研或核查交给后台 Agent。偏题判断由模型完成，主脑标记为偏题时，服务端会阻止该轮自动派发。

## 数据与隐私

- **本地保存** · 计划、笔记、暂存想法和对话写入 `data/state.json`。每条主线保留最近 40 条消息，旧版无归属对话可展开阅读。
- **对话上下文** · 主脑使用当前步骤最近 6 条历史消息，并根据设置使用共享记忆与技能。

> [!IMPORTANT]
> 本地运行的命令行工具也可能调用外部模型。提交问题或派发任务前，请确认相关研究内容和步骤笔记可以发送给所选模型。

## 开发与测试

```bash
pnpm run dev        # 同时启动 API 和 Vite，访问 http://localhost:5173
pnpm run typecheck  # TypeScript 类型检查
node --test         # 使用模拟响应，无需模型密钥
pnpm run build      # 构建前端到 dist/
```

需要分别查看日志时，可在两个终端运行 `pnpm run dev:server` 和 `pnpm run dev:client`。Vite 默认将 `/api` 请求转发到 `http://127.0.0.1:4310`。
