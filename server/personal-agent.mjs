import { randomUUID } from 'node:crypto';
import { runAgentTask } from './agent-adapters.mjs';

export function sanitizePersonalAgent(cfg) {
  if (!cfg) return undefined;
  const { apiKey, ...rest } = cfg;
  const hasKey = Boolean(apiKey && String(apiKey).trim());
  const trimmed = hasKey ? String(apiKey).trim() : '';
  return {
    ...rest,
    hasApiKey: hasKey,
    apiKeyHint: hasKey
      ? `${trimmed.slice(0, 3)}••••${trimmed.slice(-3)}`
      : undefined,
  };
}

export function sanitizeStateForClient(state) {
  return {
    ...state,
    personalAgent: sanitizePersonalAgent(state.personalAgent),
  };
}

function buildContextSummary(state, agents) {
  const activeMl =
    state.mainlines.find((m) => m.id === state.activeMainlineId) || state.mainlines[0];
  const mlSummary = activeMl
    ? `主线「${activeMl.title}」（${activeMl.track || 'study'}）：已完成 ${
        activeMl.steps.filter((s) => s.done).length
      }/${activeMl.steps.length} 步；下一步：${
        activeMl.steps.find((s) => !s.done)?.title || '全部完成'
      }`
    : '暂无活跃主线';

  const memLines = state.personalAgent.includeMemoryContext
    ? (state.memories || [])
        .slice(0, 6)
        .map((m) => `- [${m.track}] ${m.title}`)
        .join('\n')
    : '（已关闭记忆注入）';

  const skillLines = state.personalAgent.includeMemoryContext
    ? (state.skills || [])
        .slice(0, 6)
        .map((s) => `- ${s.name} (${s.slug}): ${s.description}`)
        .join('\n')
    : '（已关闭技能注入）';

  const allowedSet = new Set(state.personalAgent.allowedWorkers || ['pi', 'omp', 'codex']);
  const workers = (agents || [])
    .filter((a) => a.available && allowedSet.has(a.id))
    .map((a) => `- ${a.id}（${a.emoji} ${a.name}）：${a.role}`)
    .join('\n');

  const recentQuests = (state.quests || [])
    .slice(0, 5)
    .map((q) => `- [${q.agent}/${q.status}] ${q.question}`)
    .join('\n');

  return {
    mlSummary,
    memLines: memLines || '（暂无）',
    skillLines: skillLines || '（暂无）',
    workers: workers || '（当前没有允许或在线的子 CLI）',
    workerIds: (agents || [])
      .filter((a) => a.available && allowedSet.has(a.id))
      .map((a) => a.id),
    recentQuests: recentQuests || '（暂无）',
  };
}

function buildMasterPrompt({ state, agents, message, allowDispatch }) {
  const bot = state.personalAgent;
  const ctx = buildContextSummary(state, agents);
  const recentHistory = (state.botMessages || [])
    .slice(-6)
    .map((m) => `${m.role === 'user' ? '用户' : bot.name}: ${m.text.slice(0, 260)}`)
    .join('\n');

  const dispatchInstruction =
    allowDispatch && ctx.workerIds.length > 0
      ? `你可以把具体的、可并行的子任务（最多 3 个）派发给以下可用 CLI 伙伴（只允许从 ${JSON.stringify(
          ctx.workerIds,
        )} 中选）：
- "pi"（海龟）：快速概念拆解、Checklist、验收题、轻量速查
- "omp"（海豚）：结构化对比、方案权衡、审稿人视角总结
- "codex"（章鱼）：代码只读排查（mode="readonly"）、实现推演、统计验证脚本

如果用户的请求包含需要后台调查/检查代码/整理对比/出题的子任务，请放进 delegations 数组，系统会立刻并行拉起对应真实 CLI 在后台执行。如果只是闲聊或无需派子任务，delegations 留空数组 []。`
      : '本轮为纯对话模式，delegations 必须输出空数组 []。';

  return `你是「${bot.name}」，定位是：${bot.role}。
你的个人人设与原则：
${bot.systemPrompt}

当前工作台实时上下文：
- ${ctx.mlSummary}
- 长期记忆（最近）：
${ctx.memLines}
- 已有 Skills：
${ctx.skillLines}
- 最近海洋任务：
${ctx.recentQuests}
- 可调度子 CLI：
${ctx.workers}

最近对话：
${recentHistory || '（新对话）'}

用户当前消息：
${message}

${dispatchInstruction}

请**只输出**一段合法 JSON（可包裹在 \`\`\`json 代码块中，不要多余文字）：
{
  "reply": "用温暖、清晰、像专属研究伙伴与学习导师的中文回答（120~280字）。若派发了子任务，简要说明为什么分别交给对应 CLI，以及用户现在可以先专注哪件事。",
  "delegations": [
    {
      "agent": "pi",
      "mode": "knowledge",
      "question": "发给子 CLI 的完整具体子任务指令（若需检查当前仓库文件，请明确写出文件路径并使用 mode='readonly'）",
      "rationale": "一句话说明为什么派给这个伙伴"
    }
  ]
}`;
}

async function callOpenAiCompat({ baseUrl, apiKey, model, prompt }) {
  const cleanBase = String(baseUrl || '').replace(/\/+$/, '');
  if (!cleanBase) throw new Error('尚未配置自定义 API Base URL');
  const url = cleanBase.endsWith('/chat/completions')
    ? cleanBase
    : `${cleanBase}/chat/completions`;
  const headers = { 'Content-Type': 'application/json' };
  if (apiKey && String(apiKey).trim()) {
    headers.Authorization = `Bearer ${String(apiKey).trim()}`;
  }
  const startedAt = Date.now();
  const res = await fetch(url, {
    method: 'POST',
    headers,
    signal: AbortSignal.timeout(65000),
    body: JSON.stringify({
      model: model || 'gpt-4o-mini',
      temperature: 0.4,
      messages: [
        { role: 'user', content: prompt },
      ],
    }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`自定义 Bot API 返回 ${res.status}：${body.slice(0, 180)}`);
  }
  const data = await res.json();
  const text = data?.choices?.[0]?.message?.content || '';
  return {
    text: String(text),
    model: data?.model || model || 'openai-compat',
    durationMs: Date.now() - startedAt,
  };
}

function parseMasterResponse(rawText) {
  const safe = (rawText || '').trim();
  const fenced = safe.match(/```(?:json)?\s*([\s\S]*?)```/i);
  let candidate = fenced ? fenced[1].trim() : safe;
  if (!candidate.startsWith('{')) {
    const s = candidate.indexOf('{');
    const e = candidate.lastIndexOf('}');
    if (s !== -1 && e > s) candidate = candidate.slice(s, e + 1);
  }
  try {
    const parsed = JSON.parse(candidate);
    if (parsed && typeof parsed.reply === 'string') {
      return {
        reply: parsed.reply.trim(),
        delegations: Array.isArray(parsed.delegations) ? parsed.delegations : [],
      };
    }
  } catch {
    // Graceful fallback if model answered plain prose
  }
  return { reply: safe || '我已收到你的请求。', delegations: [] };
}

export async function runPersonalAgentChat({
  state,
  agents,
  message,
  allowDispatch,
  source = 'ui',
  cwd,
  createAndLaunchQuest,
  saveState,
  broadcast,
}) {
  const cleanMsg = String(message || '').trim();
  if (!cleanMsg) throw new Error('消息内容不能为空');

  const bot = state.personalAgent;
  const userMsg = {
    id: `bm-${randomUUID().slice(0, 8)}`,
    role: 'user',
    text: cleanMsg,
    ts: Date.now(),
    source,
  };
  state.botMessages = [...(state.botMessages || []).slice(-39), userMsg];
  saveState(state);
  broadcast('bot_updated', {
    personalAgent: sanitizePersonalAgent(bot),
    botMessages: state.botMessages,
  });

  const shouldDispatch =
    typeof allowDispatch === 'boolean' ? allowDispatch : Boolean(bot.autoDispatch);
  const prompt = buildMasterPrompt({
    state,
    agents,
    message: cleanMsg,
    allowDispatch: shouldDispatch,
  });

  let rawResult;
  let backendUsed = bot.backend;
  if (bot.backend === 'openai_compat') {
    rawResult = await callOpenAiCompat({
      baseUrl: bot.apiBaseUrl,
      apiKey: bot.apiKey,
      model: bot.apiModel,
      prompt,
    });
  } else {
    const order = [bot.backend, 'pi', 'omp', 'codex'].filter((v, i, arr) => arr.indexOf(v) === i);
    const chosen = order.find((id) => agents.find((a) => a.id === id && a.available));
    if (!chosen) throw new Error('没有可用的本地 Agent CLI（pi / omp / codex）');
    backendUsed = chosen;
    rawResult = await runAgentTask({
      agent: chosen,
      prompt,
      mode: 'knowledge',
      cwd,
      timeoutMs: chosen === 'codex' ? 120000 : 75000,
    });
  }

  const parsed = parseMasterResponse(rawResult.text);
  const ctx = buildContextSummary(state, agents);
  const allowedSet = new Set(ctx.workerIds);

  const delegationRecords = [];
  if (shouldDispatch && Array.isArray(parsed.delegations)) {
    for (const d of parsed.delegations.slice(0, 3)) {
      const targetAgent = allowedSet.has(d?.agent) ? d.agent : ctx.workerIds[0];
      const question = String(d?.question || '').trim();
      if (!targetAgent || !question) continue;
      const mode = d?.mode === 'readonly' ? 'readonly' : 'knowledge';
      const rationale = String(d?.rationale || `${bot.name} 自动分流给 ${targetAgent.toUpperCase()}`).slice(0, 140);
      const quest = createAndLaunchQuest({
        question,
        agent: targetAgent,
        mode,
        delegatedBy: `${bot.avatar} ${bot.name}`,
        delegationRationale: rationale,
      });
      delegationRecords.push({
        questId: quest.id,
        agent: targetAgent,
        mode,
        question,
        rationale,
      });
    }
  }

  const assistantMsg = {
    id: `bm-${randomUUID().slice(0, 8)}`,
    role: 'assistant',
    text: parsed.reply,
    ts: Date.now(),
    backendUsed,
    model: rawResult.model,
    durationMs: rawResult.durationMs,
    source,
    delegations: delegationRecords,
  };
  state.botMessages = [...(state.botMessages || []).slice(-39), assistantMsg];
  saveState(state);
  broadcast('bot_updated', {
    personalAgent: sanitizePersonalAgent(bot),
    botMessages: state.botMessages,
  });

  return { userMsg, assistantMsg, delegatedQuests: delegationRecords };
}

export function buildExternalContext(state, agents) {
  const activeMl =
    state.mainlines.find((m) => m.id === state.activeMainlineId) || state.mainlines[0] || null;
  return {
    bot: sanitizePersonalAgent(state.personalAgent),
    activeMainline: activeMl
      ? {
          id: activeMl.id,
          title: activeMl.title,
          track: activeMl.track,
          steps: activeMl.steps.map((s) => ({ id: s.id, title: s.title, done: s.done })),
        }
      : null,
    availableWorkers: (agents || []).map((a) => ({
      id: a.id,
      name: a.name,
      available: a.available,
      version: a.version,
      role: a.role,
      activeCount: a.activeCount,
    })),
    ocean: state.ocean,
    recentMemories: (state.memories || []).slice(0, 10).map((m) => ({
      track: m.track,
      title: m.title,
      content: m.content,
      tags: m.tags,
    })),
    skills: (state.skills || []).map((s) => ({
      slug: s.slug,
      name: s.name,
      description: s.description,
      track: s.track,
      filePath: s.filePath,
    })),
    activeTasksCount: (state.quests || []).filter((q) =>
      ['queued', 'working', 'tool_use'].includes(q.status),
    ).length,
    waitingChestsCount: (state.quests || []).filter((q) => q.status === 'waiting_challenge').length,
  };
}
