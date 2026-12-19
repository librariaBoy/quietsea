import { spawn, execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { promisify } from 'node:util';
import { homedir } from 'node:os';
import { join } from 'node:path';

const execFileAsync = promisify(execFile);

const AGENT_DEFS = {
  pi: {
    id: 'pi',
    name: 'Pi',
    creature: 'turtle',
    emoji: '🐢',
    role: '快速探索 · 测验生成',
    specialty: '轻量迅捷，适合概念拆解、快速答疑与出题',
    accent: '#6ee7a8',
    defaultFast: true,
    candidates: [
      join(homedir(), '.bun', 'bin', 'pi'),
      '/opt/homebrew/bin/pi',
      '/usr/local/bin/pi',
    ],
  },
  omp: {
    id: 'omp',
    name: 'OMP',
    creature: 'dolphin',
    emoji: '🐬',
    role: '结构整理 · 知识对比',
    specialty: '条理清晰，擅长项目结构分析、方案对比与总结',
    accent: '#68e1fd',
    defaultFast: false,
    candidates: [
      join(homedir(), '.local', 'bin', 'omp'),
      join(homedir(), '.bun', 'bin', 'omp'),
      '/opt/homebrew/bin/omp',
      '/usr/local/bin/omp',
    ],
  },
  codex: {
    id: 'codex',
    name: 'Codex',
    creature: 'octopus',
    emoji: '🐙',
    role: '代码实验 · 深潜分析',
    specialty: '工程深度强，擅长代码检查、只读排查与原理推导',
    accent: '#ff8a65',
    defaultFast: false,
    candidates: [
      '/opt/homebrew/bin/codex',
      '/usr/local/bin/codex',
      join(homedir(), '.local', 'bin', 'codex'),
    ],
  },
};

function buildEnhancedEnv() {
  const extraPaths = [
    join(homedir(), '.bun', 'bin'),
    join(homedir(), '.local', 'bin'),
    '/opt/homebrew/bin',
    '/usr/local/bin',
    '/usr/bin',
    '/bin',
  ];
  const current = (process.env.PATH || '').split(':').filter(Boolean);
  const merged = [...new Set([...extraPaths, ...current])];
  return {
    ...process.env,
    PATH: merged.join(':'),
    NO_COLOR: '1',
    TERM: 'dumb',
  };
}

async function resolveBinary(agentId) {
  const def = AGENT_DEFS[agentId];
  if (!def) return null;

  for (const candidate of def.candidates) {
    if (existsSync(candidate)) return candidate;
  }

  try {
    const { stdout } = await execFileAsync('which', [agentId], {
      env: buildEnhancedEnv(),
      timeout: 3000,
    });
    const found = stdout.trim().split('\n')[0];
    if (found && existsSync(found)) return found;
  } catch {
    return null;
  }
  return null;
}

export async function detectAgents(activeCounts = {}) {
  const ids = Object.keys(AGENT_DEFS);
  const results = await Promise.all(
    ids.map(async (id) => {
      const def = AGENT_DEFS[id];
      const binPath = await resolveBinary(id);
      let version = undefined;
      if (binPath) {
        try {
          const { stdout, stderr } = await execFileAsync(binPath, ['--version'], {
            env: buildEnhancedEnv(),
            timeout: 4000,
          });
          const raw = (stdout || stderr || '').trim().split('\n')[0] || '';
          version = raw.replace(/^.*?(\d+\.\d+\.\d+).*$/, '$1') || raw.slice(0, 24);
        } catch {
          version = 'installed';
        }
      }
      return {
        id: def.id,
        name: def.name,
        creature: def.creature,
        emoji: def.emoji,
        role: def.role,
        specialty: def.specialty,
        accent: def.accent,
        available: Boolean(binPath),
        path: binPath || undefined,
        version,
        activeCount: activeCounts[id] || 0,
        defaultFast: def.defaultFast,
      };
    }),
  );
  return results;
}

export function buildInvocation(agentId, binPath, prompt, mode, cwd) {
  if (agentId === 'pi') {
    const args = [
      '-p',
      '--mode',
      'json',
      '--no-session',
      '--no-extensions',
      '--no-skills',
      '--no-mcp',
      '--no-context-files',
    ];
    if (mode === 'readonly') {
      args.push('--tools', 'read,grep,find,ls');
    } else {
      args.push('--no-tools');
    }
    args.push('--', prompt);
    return {
      bin: binPath,
      args,
      preview: `pi -p --mode json --no-session ${mode === 'readonly' ? '--tools read,grep,find,ls' : '--no-tools'} "..."`,
    };
  }

  if (agentId === 'omp') {
    const args = [
      '-p',
      '--mode',
      'json',
      '--no-session',
      '--no-extensions',
      '--no-skills',
      '--no-rules',
      '--no-context-files',
      '--max-time',
      '90',
    ];
    if (mode === 'readonly') {
      args.push('--no-tools', '--tools', 'read,grep,glob');
    } else {
      args.push('--no-tools');
    }
    args.push(prompt);
    return {
      bin: binPath,
      args,
      preview: `omp -p --mode json --no-session ${mode === 'readonly' ? '--no-tools --tools read,grep,glob' : '--no-tools'} "..."`,
    };
  }

  if (agentId === 'codex') {
    const args = [
      'exec',
      '--skip-git-repo-check',
      '--ephemeral',
      '-s',
      'read-only',
      '--json',
      '-C',
      cwd,
      prompt,
    ];
    return {
      bin: binPath,
      args,
      preview: `codex exec --skip-git-repo-check --ephemeral -s read-only --json "..."`,
    };
  }

  throw new Error(`Unsupported agent: ${agentId}`);
}

function extractTextFromContent(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .filter((part) => part && part.type === 'text' && typeof part.text === 'string')
      .map((part) => part.text)
      .join('');
  }
  return '';
}

function formatToolLabel(name, args) {
  if (!name) return '工具调用';
  if (args && typeof args === 'object') {
    const pathHint = args.path || args.file_path || args.pattern || args.command || '';
    if (typeof pathHint === 'string' && pathHint.length > 0) {
      const compact = pathHint.length > 36 ? `${pathHint.slice(0, 33)}...` : pathHint;
      return `${name}(${compact})`;
    }
  }
  return String(name);
}

/**
 * Spawns a real local agent CLI (`pi`, `omp`, or `codex`) and streams normalized events.
 */
export async function runAgentTask({
  agent,
  prompt,
  mode = 'knowledge',
  cwd,
  timeoutMs = 110000,
  signal,
  onEvent,
}) {
  const binPath = await resolveBinary(agent);
  if (!binPath) {
    throw new Error(`本机未找到 ${agent} CLI，请确认已安装并在 PATH 中可用。`);
  }

  const invocation = buildInvocation(agent, binPath, prompt, mode, cwd);
  const startedAt = Date.now();

  onEvent?.({
    kind: 'status',
    status: 'working',
    title: '潜入海域，连接本地 Agent',
    detail: invocation.preview,
    commandPreview: invocation.preview,
  });

  return new Promise((resolve, reject) => {
    const child = spawn(invocation.bin, invocation.args, {
      cwd,
      env: buildEnhancedEnv(),
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdoutBuffer = '';
    let stderrTail = '';
    let accumulatedText = '';
    let latestAssistantText = '';
    let model = undefined;
    let usage = undefined;
    let lastThinkingEmit = 0;
    let lastTextEmit = 0;
    let thinkingBuf = '';
    let settled = false;

    const cleanup = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', handleAbort);
    };

    const failWith = (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    const handleAbort = () => {
      try {
        child.kill('SIGTERM');
        setTimeout(() => {
          if (!child.killed) {
            try {
              child.kill('SIGKILL');
            } catch {}
          }
        }, 1200);
      } catch {}
      failWith(Object.assign(new Error('任务已取消'), { code: 'ABORTED' }));
    };

    signal?.addEventListener('abort', handleAbort, { once: true });

    const timer = setTimeout(() => {
      try {
        child.kill('SIGTERM');
      } catch {}
      failWith(new Error(`${agent.toUpperCase()} 执行超时（${Math.round(timeoutMs / 1000)}s）`));
    }, timeoutMs);

    const handleJsonEvent = (evt) => {
      if (!evt || typeof evt !== 'object') return;

      // ---- Pi / OMP shared JSONL format ----
      if (evt.type === 'agent_start') {
        onEvent?.({ kind: 'status', status: 'working', title: '正在海底展开探索', detail: 'Agent 已启动推理会话' });
        return;
      }

      if (evt.type === 'message_update' && evt.assistantMessageEvent) {
        const sub = evt.assistantMessageEvent;
        if (sub.type === 'thinking_delta' && sub.delta) {
          thinkingBuf += sub.delta;
          const now = Date.now();
          if (now - lastThinkingEmit > 450) {
            lastThinkingEmit = now;
            const snippet = thinkingBuf.replace(/\s+/g, ' ').trim().slice(-140);
            onEvent?.({
              kind: 'thinking',
              status: 'working',
              title: '思考推理中…',
              detail: snippet,
              thinkingPreview: snippet,
            });
          }
        } else if (sub.type === 'text_delta' && sub.delta) {
          accumulatedText += sub.delta;
          const now = Date.now();
          if (now - lastTextEmit > 350) {
            lastTextEmit = now;
            onEvent?.({
              kind: 'text',
              status: 'working',
              title: '整理探索发现…',
              detail: `已生成 ${accumulatedText.length} 字`,
            });
          }
        }
        return;
      }

      if (evt.type === 'tool_execution_start') {
        const label = formatToolLabel(evt.toolName || evt.name, evt.args);
        onEvent?.({
          kind: 'tool',
          status: 'tool_use',
          toolName: evt.toolName || evt.name || 'tool',
          title: `翻找宝藏 · ${label}`,
          detail: '正在读取本地信息或检索线索',
        });
        return;
      }

      if (evt.type === 'tool_execution_end') {
        onEvent?.({
          kind: 'status',
          status: 'working',
          toolName: undefined,
          title: '线索已获取，继续分析',
          detail: evt.toolName ? `${evt.toolName} 执行完毕` : undefined,
        });
        return;
      }

      if (evt.type === 'message_end' && evt.message) {
        const msg = evt.message;
        if (msg.role === 'assistant') {
          if (msg.model) model = msg.model;
          if (msg.usage) {
            usage = {
              inputTokens: msg.usage.input ?? msg.usage.inputTokens,
              outputTokens: msg.usage.output ?? msg.usage.outputTokens,
              totalTokens: msg.usage.totalTokens,
            };
          }
          const full = extractTextFromContent(msg.content);
          if (full) latestAssistantText = full;
          if (msg.stopReason === 'error' && msg.errorMessage) {
            onEvent?.({
              kind: 'error',
              status: 'error',
              title: '推理返回异常',
              detail: String(msg.errorMessage).slice(0, 200),
            });
          }
        }
        return;
      }

      if (evt.type === 'agent_end' && Array.isArray(evt.messages)) {
        for (let i = evt.messages.length - 1; i >= 0; i--) {
          const msg = evt.messages[i];
          if (msg?.role === 'assistant') {
            if (msg.model) model = msg.model;
            const full = extractTextFromContent(msg.content);
            if (full) {
              latestAssistantText = full;
              break;
            }
          }
        }
        return;
      }

      // ---- Codex JSONL format ----
      if (evt.type === 'thread.started') {
        onEvent?.({
          kind: 'status',
          status: 'working',
          title: '章鱼潜入深海线程',
          detail: evt.thread_id ? `线程 ${String(evt.thread_id).slice(0, 10)}…` : undefined,
        });
        return;
      }

      if (evt.type === 'turn.started') {
        onEvent?.({
          kind: 'thinking',
          status: 'working',
          title: '深潜推理中…',
          detail: 'Codex 正在分析问题并组织结论',
          thinkingPreview: 'Codex 正在分析问题…',
        });
        return;
      }

      if (evt.type === 'item.started' && evt.item) {
        const it = evt.item;
        if (it.type === 'command_execution') {
          const cmd = typeof it.command === 'string' ? it.command.slice(0, 48) : 'shell';
          onEvent?.({
            kind: 'tool',
            status: 'tool_use',
            toolName: 'command',
            title: `翻找宝藏 · ${cmd}`,
            detail: '在只读沙盒中检查环境或文件',
          });
        } else if (it.type === 'mcp_tool_call' || it.type === 'web_search' || it.type === 'file_read') {
          const label = it.tool || it.type;
          onEvent?.({
            kind: 'tool',
            status: 'tool_use',
            toolName: label,
            title: `翻找宝藏 · ${label}`,
            detail: '正在调用只读工具获取资料',
          });
        } else if (it.type === 'reasoning') {
          onEvent?.({
            kind: 'thinking',
            status: 'working',
            title: '深度推演中…',
            detail: '正在梳理要点与验证思路',
            thinkingPreview: '深度推演中…',
          });
        }
        return;
      }

      if (evt.type === 'item.completed' && evt.item) {
        const it = evt.item;
        if (it.type === 'agent_message' && typeof it.text === 'string') {
          latestAssistantText = it.text;
          onEvent?.({
            kind: 'text',
            status: 'working',
            title: '成果已整理完成',
            detail: `共生成 ${it.text.length} 字`,
          });
        } else if (it.type === 'command_execution') {
          onEvent?.({
            kind: 'status',
            status: 'working',
            toolName: undefined,
            title: '只读检查完成，继续汇总',
          });
        } else if (it.type === 'reasoning' && typeof it.text === 'string') {
          const snippet = it.text.replace(/\s+/g, ' ').trim().slice(-140);
          onEvent?.({
            kind: 'thinking',
            status: 'working',
            title: '推演进展',
            detail: snippet,
            thinkingPreview: snippet,
          });
        }
        return;
      }

      if (evt.type === 'turn.completed' && evt.usage) {
        usage = {
          inputTokens: evt.usage.input_tokens,
          outputTokens: evt.usage.output_tokens,
          totalTokens:
            (evt.usage.input_tokens || 0) + (evt.usage.output_tokens || 0) || undefined,
        };
        return;
      }

      if (evt.type === 'error' || evt.type === 'turn.failed') {
        const msg = evt.message || evt.error?.message || 'Codex 返回错误';
        onEvent?.({
          kind: 'error',
          status: 'error',
          title: '遇到暗流',
          detail: String(msg).slice(0, 200),
        });
      }
    };

    const processLines = (chunk, flush = false) => {
      stdoutBuffer += chunk;
      const lines = stdoutBuffer.split('\n');
      stdoutBuffer = flush ? '' : lines.pop() ?? '';
      for (const raw of lines) {
        const line = raw.trim();
        if (!line) continue;
        if (line.startsWith('{') && line.endsWith('}')) {
          try {
            handleJsonEvent(JSON.parse(line));
          } catch {
            // ignore non-JSON diagnostic lines
          }
        }
      }
    };

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => processLines(chunk, false));

    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => {
      stderrTail = `${stderrTail}${chunk}`.slice(-900);
    });

    child.on('error', (err) => {
      failWith(new Error(`启动 ${agent} 失败：${err.message}`));
    });

    child.on('close', (code) => {
      if (settled) return;
      processLines('', true);
      cleanup();
      settled = true;

      const finalText = (latestAssistantText || accumulatedText).trim();
      if (code !== 0 && !finalText) {
        reject(
          new Error(
            `${agent.toUpperCase()} 退出码 ${code}${stderrTail ? `：${stderrTail.trim().slice(-240)}` : ''}`,
          ),
        );
        return;
      }

      resolve({
        text: finalText,
        durationMs: Date.now() - startedAt,
        model: model || (agent === 'codex' ? 'codex-cli' : agent),
        usage,
        commandPreview: invocation.preview,
      });
    });
  });
}

export function buildQuestPrompt({ question, mainlineTitle, mode, track = 'study' }) {
  const safeTrack = track === 'research' || track === 'project' ? track : 'study';
  const modeHint =
    mode === 'readonly'
      ? '如当前工作区与问题直接相关，可使用只读工具核查；若为通用问题，请直接基于知识回答，不要修改任何文件。'
      : '请直接基于专业知识作答，精炼准确、结构清晰。';

  if (safeTrack === 'research') {
    return `你是 QuietSea（静界）中的 AI 科研探索伙伴。用户正在推进主线研究课题「${mainlineTitle || '自主科研'}」，把一个「研究假设 / 文献调研」副本派你在后台执行「搜集资料、设计对比实验」，不要打断他的主线节奏。

研究副本：${question}
说明：${modeHint}

请你用中文输出两部分内容：
1. 先输出结构清晰的 Markdown **研究发现、实验结果 / 实验设计报告**（控制在 300~580 字左右）：必须包含「研究假设」「核心变量（自变量/因变量/控制变量）」「对比项与基线（Baseline）」「关键指标或预期发现」「潜在混淆因素与局限性」。
2. 在回答的**最后**严格附带一个 fenced 代码块 \`\`\`quietsea_json ... \`\`\`，内容为合法 JSON（不要有多余注释或尾随逗号），格式如下：
\`\`\`quietsea_json
{
  "takeaways": ["研究发现或实验结论1（一句话）", "对比/变量关键约束2（一句话）", "待补充证据或风险3（一句话）"],
  "challenge": {
    "question": "一道从审稿人视角检验「证据是否充分」的选择题（1句话，关注对照设置、统计/消融证据或结论边界）",
    "hint": "一句不直接透题的启发式提示，引导检查证据链缺口",
    "options": ["选项A", "选项B", "选项C", "选项D"],
    "correctIndex": 0,
    "explanation": "2句话解释为什么该选项能正确判断证据是否充分，以及常见论证漏洞"
  }
}
\`\`\``;
  }

  if (safeTrack === 'project') {
    return `你是 QuietSea（静界）中的 AI 工程探索伙伴。用户正在推进主线项目目标「${mainlineTitle || '项目开发'}」，把一个「技术选型 / 方案验证」副本派你在后台执行「编写原型、测试方案」，不要打断他的主线节奏。

技术副本：${question}
说明：${modeHint}

请你用中文输出两部分内容：
1. 先输出结构清晰的 Markdown **代码骨架与技术报告**（控制在 300~580 字左右）：必须包含「方案选型结论与权衡」「最小原型代码骨架或关键实现步骤」「边界条件与异常路径」「测试与验证方式（如何证明功能满足需求）」。
2. 在回答的**最后**严格附带一个 fenced 代码块 \`\`\`quietsea_json ... \`\`\`，内容为合法 JSON（不要有多余注释或尾随逗号），格式如下：
\`\`\`quietsea_json
{
  "takeaways": ["核心技术决策1（一句话）", "关键边界条件或风险2（一句话）", "验证/测试要点3（一句话）"],
  "challenge": {
    "question": "一道用于验收「功能是否满足需求」的选择题（1句话，检验该原型或方案在真实需求与边界条件下的表现）",
    "hint": "一句不直接透题的启发式提示，引导回到需求约束或异常路径",
    "options": ["选项A", "选项B", "选项C", "选项D"],
    "correctIndex": 0,
    "explanation": "2句话解释为什么正确选项满足需求与边界要求，以及常见工程踩坑"
  }
}
\`\`\``;
  }

  return `你是 QuietSea（静界）中的 AI 学习探索伙伴。学生正在专注主线学习目标「${mainlineTitle || '自主学习'}」，临时冒出一个「衍生知识点」副本，派你在后台做「知识讲解」，不要打断他的主线节奏。

衍生知识点：${question}
说明：${modeHint}

请你用中文输出两部分内容：
1. 先输出结构清晰的 Markdown **知识卡片**（控制在 250~520 字左右，含直觉类比、核心原理、易错边界，必要时给一个简短代码/公式示例，避免空话）。
2. 在回答的**最后**严格附带一个 fenced 代码块 \`\`\`quietsea_json ... \`\`\`，内容为合法 JSON（不要有多余注释或尾随逗号），格式如下：
\`\`\`quietsea_json
{
  "takeaways": ["核心要点1（一句话）", "核心要点2（一句话）", "易错点或适用边界3（一句话）"],
  "challenge": {
    "question": "一道用来检验学生「理解程度」的答辩式选择题（1句话，偏原理理解而非死记硬背）",
    "hint": "一句不直接透题的启发式提示",
    "options": ["选项A", "选项B", "选项C", "选项D"],
    "correctIndex": 0,
    "explanation": "2句话解释为什么正确选项成立，以及常见理解误区"
  }
}
\`\`\``;
}

export function buildQuestFollowUpPrompt({
  question,
  messages,
  userMessage,
  mainlineTitle,
  mode,
  track = 'study',
  relevantMemories = [],
}) {
  const modeHint =
    mode === 'readonly'
      ? '如当前工作区与问题相关，可使用只读工具核查真实文件，不要修改任何文件。'
      : '请直接基于知识回答，保持精炼、清晰、有条理。';
  const trackLabel = track === 'research' ? '科研任务' : track === 'project' ? '项目开发' : '学习任务';
  const history = (messages || [])
    .slice(-8)
    .map((m) => `${m.role === 'user' ? '用户' : '助手'}: ${(m.text || '').slice(0, 900)}`)
    .join('\n\n');
  const memText = relevantMemories.length
    ? relevantMemories.map((m) => `- ${m.title}`).join('\n')
    : '';

  return `你是 QuietSea（静界）中正在与用户连续对话的 AI 助手。
当前场景：${trackLabel}｜主线：「${mainlineTitle || '自主学习'}」
原始支线问题：${question}
${memText ? `相关历史记忆/易混淆点：\n${memText}\n` : ''}
工具约束：${modeHint}

最近对话上下文：
${history || `用户: ${question}`}

用户本轮追问：
${userMessage}

请直接用中文 Markdown 回复（支持 $...$ 和 $$...$$ LaTeX 公式、代码与表格），简洁切中重点，不要再输出 quietsea_json 代码块。`;
}

export function buildMainlinePrompt({ goal, totalMinutes, track = 'study' }) {
  const trackGuide =
    track === 'project'
      ? '这是「个人项目/工程开发」主线。步骤应围绕范围收敛、核心实现/Bug 定位、端到端验证与沉淀；衍生副本可含代码只读排查（"readonly"）或技术选型对比（"knowledge"）。'
      : track === 'research'
      ? '这是「科研任务/论文复现」主线。步骤应围绕 Research Question、假设拆解、公平对照/消融实验与结论风险沉淀；衍生副本应包含审稿人质询、指标显著性或实验矩阵设计。'
      : '这是「课程学习/答辩准备」主线。步骤应围绕核心概念直觉、关键结构推演、常见误区与模拟验收；衍生副本拦截容易让人陷入知识套娃的支线问题。';

  return `你是 QuietSea（静界）的自主任务规划伙伴。请将用户的目标拆解为一条清晰的「主线任务」（让人专注推进）和 3 个「推荐衍生副本」（适合派 AI Agent 在后台探索的支线）。

场景类型：${track}（${trackGuide}）
目标内容：${goal}
计划时长：${totalMinutes} 分钟

请**只输出**一段合法 JSON（可以使用 \`\`\`json 代码块包裹，不要额外寒暄）：
{
  "title": "简洁主线标题（不超过16字）",
  "steps": [
    {
      "title": "步骤标题（6~14字）",
      "description": "一句话说明这一步具体做什么、怎样算完成",
      "durationMin": 20
    }
  ],
  "suggestedQuests": [
    {
      "question": "一个有启发性的衍生问题或只读代码检查任务",
      "reason": "为什么建议交给后台 Agent 探索而不是现在自己深挖",
      "recommendedAgent": "omp",
      "recommendedMode": "knowledge"
    }
  ]
}

约束：
- steps 数量为 4 个，durationMin 之和约等于 ${totalMinutes}。
- suggestedQuests 数量为 3 个，recommendedAgent 只能从 "pi"（快速概念/清单/测验）、"omp"（结构整理/对比/审稿视角）、"codex"（代码排查/模拟/统计验证）中选择，尽量覆盖不同伙伴。
- recommendedMode 只能从 "knowledge"（纯知识探索）或 "readonly"（只读检查当前工作区文件）中选择。`;
}

export function buildExplainPrompt({ question, markdownResult, challengeQuestion, userAnswer }) {
  return `学生刚在 QuietSea 中阅读了关于「${question}」的探索报告，并在知识验收题中遇到困惑。

验收题：${challengeQuestion}
${userAnswer ? `学生刚才的选择/回答：${userAnswer}` : ''}
原报告摘要：${(markdownResult || '').slice(0, 600)}

请用温和、通透的助教语气（中文，180 字以内，可用一个生活化例子或对照），帮他真正打通这个理解卡点。不要重复整篇报告。`;
}

function tryParseJson(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function parseQuestOutput(rawText, question) {
  const safeText = (rawText || '').trim();
  const blockMatch = safeText.match(/```quietsea_json\s*([\s\S]*?)```/i);
  let jsonCandidate = blockMatch ? blockMatch[1].trim() : null;
  let markdownResult = blockMatch ? safeText.replace(blockMatch[0], '').trim() : safeText;

  if (!jsonCandidate) {
    const trailingJson = safeText.match(/```json\s*(\{[\s\S]*"challenge"[\s\S]*?\})\s*```/i);
    if (trailingJson) {
      jsonCandidate = trailingJson[1].trim();
      markdownResult = safeText.replace(trailingJson[0], '').trim();
    }
  }

  let parsed = jsonCandidate ? tryParseJson(jsonCandidate) : null;

  if (!parsed && !blockMatch) {
    const rawIdx = safeText.lastIndexOf('{"takeaways"');
    if (rawIdx !== -1) {
      const possible = safeText.slice(rawIdx);
      const parsedTail = tryParseJson(possible);
      if (parsedTail) {
        parsed = parsedTail;
        markdownResult = safeText.slice(0, rawIdx).trim();
      }
    }
  }

  const takeaways = Array.isArray(parsed?.takeaways)
    ? parsed.takeaways.filter((x) => typeof x === 'string' && x.trim()).slice(0, 4)
    : [];

  let challenge = undefined;
  const rawC = parsed?.challenge;
  if (
    rawC &&
    typeof rawC.question === 'string' &&
    Array.isArray(rawC.options) &&
    rawC.options.length >= 2
  ) {
    const options = rawC.options.map((o) => String(o)).slice(0, 4);
    const idx = Number.isInteger(rawC.correctIndex)
      ? Math.max(0, Math.min(options.length - 1, rawC.correctIndex))
      : 0;
    challenge = {
      question: rawC.question.trim(),
      hint: typeof rawC.hint === 'string' && rawC.hint.trim() ? rawC.hint.trim() : '试着回到最核心的因果关系或限制条件思考。',
      options,
      correctIndex: idx,
      explanation:
        typeof rawC.explanation === 'string' && rawC.explanation.trim()
          ? rawC.explanation.trim()
          : '结合探索报告中的核心结论，对比各选项的适用前提即可判断。',
    };
  }

  if (!challenge) {
    // Do NOT fabricate a fake fixed-A multiple-choice question that creates an illusion of mastery.
    // The user will verify genuine understanding via closed-book free-recall explanation.
    challenge = undefined;
  }

  return {
    markdownResult: markdownResult || safeText || '（Agent 未返回正文内容）',
    takeaways:
      takeaways.length > 0
        ? takeaways
        : ['已带回后台探索笔记，建议花 1 分钟通读。', '点击下方知识挑战即可解锁深海宝箱奖励。'],
    challenge,
  };
}

export function retrieveRelevantMemory(state, queryText, limit = 5) {
  const raw = String(queryText || '').toLowerCase();
  const tokens = raw
    .split(/[\s,，。.？?！!：:；;、（）()\[\]"'\/_-]+/)
    .filter((t) => t.length >= 2);
  // Also add 2-char bigrams for Chinese phrases
  const cjk = raw.replace(/[^\u4e00-\u9fa5]/g, '');
  for (let i = 0; i < cjk.length - 1; i++) {
    tokens.push(cjk.slice(i, i + 2));
  }
  const uniqTokens = [...new Set(tokens)];

  const scored = (state.memories || []).map((m) => {
    const hay = `${m.title} ${m.content} ${(m.tags || []).join(' ')}`.toLowerCase();
    let score = 0;
    for (const tk of uniqTokens) {
      if (hay.includes(tk)) score += tk.length >= 3 ? 3 : 1;
    }
    const isMisconception = (m.tags || []).some((tg) => tg.includes('误区') || tg.includes('薄弱'));
    if (isMisconception) score += 2.5;
    return { item: m, score };
  });

  scored.sort((a, b) => b.score - a.score || (b.item.updatedAt || 0) - (a.item.updatedAt || 0));
  return scored
    .filter((s, i) => s.score > 0 || i < 2)
    .slice(0, limit)
    .map((s) => s.item);
}

export function retrieveWeakConcepts(state, limit = 4) {
  return (state.quests || [])
    .filter((q) => q.masteryLevel === 'weak' || q.masteryLevel === 'partial')
    .slice(0, limit)
    .map((q) => ({
      question: q.question,
      masteryLevel: q.masteryLevel,
      latestMisconception: q.recallHistory?.[0]?.misconceptions?.[0],
    }));
}

export function pickAutoAgent({ question, mode, agents }) {
  const available = new Set((agents || []).filter((a) => a.available).map((a) => a.id));
  const q = String(question || '').toLowerCase();
  let preferred = 'pi';
  if (mode === 'readonly' || /代码|源码|文件|bug|实现|原型|重构|server\/|src\//.test(q)) {
    preferred = 'codex';
  } else if (/对比|区别|优缺点|审稿|实验矩阵|公平性|比较|权衡|框架/.test(q)) {
    preferred = 'omp';
  }
  for (const id of [preferred, 'pi', 'omp', 'codex']) {
    if (available.has(id)) return id;
  }
  return 'pi';
}

export function buildTriagePrompt({
  question,
  mainlineTitle,
  currentStepTitle,
  remainingMinutes,
  track = 'study',
  relevantMemories = [],
  weakConcepts = [],
}) {
  const memText =
    relevantMemories.length > 0
      ? relevantMemories.map((m) => `- [${(m.tags || []).join('/') || m.track}] ${m.title}：${m.content.slice(0, 110)}`).join('\n')
      : '（暂无直接相关记忆）';
  const weakText =
    weakConcepts.length > 0
      ? weakConcepts.map((w) => `- ${w.question}（${w.masteryLevel}${w.latestMisconception ? `，曾混淆：${w.latestMisconception}` : ''}）`).join('\n')
      : '（暂无记录薄弱点）';

  return `你是 QuietSea（静界）的「防知识套娃守门员」。当其他 AI 都在迎合地长篇回答每一个问题时，你的职责是**克制地帮用户判断：现在值不值得问这个问题？**

当前场景：${track}
当前主线：${mainlineTitle || '自主学习'}
正在进行的步骤：${currentStepTitle || '无具体步骤'}
本轮剩余专注时间：约 ${remainingMinutes} 分钟

用户历史相关记忆（含过往误区）：
${memText}

用户历史薄弱知识点：
${weakText}

用户刚刚冒出的疑问：
${question}

请严格输出合法 JSON（可包在 \`\`\`json 代码块中，不要多余文字）：
{
  "verdict": "essential | defer | park",
  "verdictReason": "一句话直击要害地说明为什么判为必须懂/可推迟/偏离目标（结合当前主线、剩余时间，如果命中历史误区请点出来）",
  "minimalAnswer": "若 verdict=essential：给出最小必要解释（3~5句以内，能用 LaTeX 公式就用 $...$，只补卡点不展开教材）；若 verdict=defer：给出一句话直觉（让用户安心先跳过，系统会静默后台深挖）；若 verdict=park：一句温和的收束提示（告诉用户已暂存进好奇心清单，现在回主线）。",
  "relatedWeakness": "若命中某条历史误区/薄弱点请用一句话提醒，否则留空字符串"
}

裁决标准（宁可克制，不要纵容知识套娃！）：
- essential（🔴 必须现在懂）：不懂它就无法推进「正在进行的步骤」。
- defer（🟡 可以推迟）：对整体有帮助或值得对比验证，但不阻塞眼前这一步，适合静默放入后台整理、稍后再看。
- park（⚪ 偏离目标）：底层数学/历史溯源、工程优化发散、或与当前主线目标距离太远的问题——直接暂存到好奇心清单，不要耗费时间展开！`;
}

export function buildRecallEvalPrompt({ question, referenceMarkdown, userRecall, track = 'study' }) {
  const focus =
    track === 'research'
      ? '重点评估论证与证据是否充分、边界条件是否交代清楚。'
      : track === 'project'
      ? '重点评估方案权衡、边界异常与是否真正满足需求。'
      : '重点评估是否能用自己的话讲清核心因果机制，而不是背诵字面词句。';

  return `你是 QuietSea（静界）的理解验收导师。用户刚刚在**隐藏资料**的情况下，用自己的话复述对以下问题的理解。请你像严格的答辩老师一样真实诊断，不要廉价鼓励！

问题：${question}
参考笔记：
${(referenceMarkdown || '').slice(0, 1200)}

用户的闭卷复述：
${userRecall}

评价要求：${focus}

请严格输出合法 JSON（可包在 \`\`\`json 代码块中，不要多余文字）：
{
  "score": 72,
  "masteryLevel": "weak | partial | solid",
  "understood": ["他确实讲对了的 1~2 个点"],
  "misconceptions": ["他漏掉的关键前提或具体误解（若无则空数组）"],
  "feedback": "2~3 句坦诚、具体、帮他真正补上缺口的点评（可用 $...$ 写公式）",
  "nextReviewDays": 3
}

评分标准：
- 0~54 → masteryLevel="weak", nextReviewDays=1
- 55~81 → masteryLevel="partial", nextReviewDays=3
- 82~100 → masteryLevel="solid", nextReviewDays=7`;
}

export function parseJsonObject(rawText) {
  const safe = (rawText || '').trim();
  const fenced = safe.match(/```(?:json)?\s*([\s\S]*?)```/i);
  let candidate = fenced ? fenced[1].trim() : safe;
  if (!candidate.startsWith('{')) {
    const s = candidate.indexOf('{');
    const e = candidate.lastIndexOf('}');
    if (s !== -1 && e > s) candidate = candidate.slice(s, e + 1);
  }
  return JSON.parse(candidate);
}

export function parseMainlineOutput(rawText, goal, totalMinutes) {
  const safe = (rawText || '').trim();
  const fenced = safe.match(/```(?:json)?\s*([\s\S]*?)```/i);
  let candidate = fenced ? fenced[1].trim() : safe;
  if (!candidate.startsWith('{')) {
    const first = candidate.indexOf('{');
    const last = candidate.lastIndexOf('}');
    if (first !== -1 && last > first) {
      candidate = candidate.slice(first, last + 1);
    }
  }
  const parsed = tryParseJson(candidate);
  if (!parsed || !Array.isArray(parsed.steps) || parsed.steps.length === 0) {
    throw new Error('规划结果格式无法解析，请重试或选择内置模板');
  }

  const perStep = Math.max(10, Math.round(totalMinutes / Math.max(1, parsed.steps.length)));
  const steps = parsed.steps.slice(0, 5).map((s, idx) => ({
    id: `step-${Date.now()}-${idx}`,
    title: String(s?.title || `主线步骤 ${idx + 1}`).slice(0, 40),
    description: String(s?.description || '完成本阶段核心概念理解并留下一句话笔记。').slice(0, 120),
    durationMin: Number(s?.durationMin) > 0 ? Math.min(120, Math.round(Number(s.durationMin))) : perStep,
    done: false,
  }));

  const validAgents = new Set(['pi', 'omp', 'codex']);
  const suggestedQuests = Array.isArray(parsed.suggestedQuests)
    ? parsed.suggestedQuests.slice(0, 3).map((q, idx) => ({
        id: `sug-${Date.now()}-${idx}`,
        question: String(q?.question || '').trim(),
        reason: String(q?.reason || '容易发散的支线问题，适合交给后台伙伴探索').slice(0, 100),
        recommendedAgent: validAgents.has(q?.recommendedAgent) ? q.recommendedAgent : ['pi', 'omp', 'codex'][idx % 3],
        recommendedMode: q?.recommendedMode === 'readonly' ? 'readonly' : 'knowledge',
      })).filter((q) => q.question)
    : [];

  return {
    title: String(parsed.title || goal).slice(0, 32),
    steps,
    suggestedQuests,
  };
}
