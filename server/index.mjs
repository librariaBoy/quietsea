import http from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import {
  detectAgents,
  runAgentTask,
  buildQuestPrompt,
  buildQuestFollowUpPrompt,
  buildMainlinePrompt,
  buildExplainPrompt,
  buildTriagePrompt,
  buildRecallEvalPrompt,
  parseQuestOutput,
  parseMainlineOutput,
  parseJsonObject,
  retrieveRelevantMemory,
  retrieveWeakConcepts,
  pickAutoAgent,
} from './agent-adapters.mjs';
import { loadState, saveState, evaluateUnlocks } from './state-store.mjs';
import { createSeedState, PRESET_MAINLINES } from './seed-data.mjs';
import {
  computeNextRunAt,
  runMemoryDistillation,
  startDailyScheduler,
  syncMemoryAndSkillsToDisk,
} from './memory-scheduler.mjs';
import {
  buildExternalContext,
  runPersonalAgentChat,
  sanitizePersonalAgent,
  sanitizeStateForClient,
} from './personal-agent.mjs';

const PORT = Number(process.env.PORT || 4310);
const HOST = process.env.HOST || '127.0.0.1';
const DIST_DIR = join(process.cwd(), 'dist');
const DEFAULT_CWD = process.cwd();

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
};

let state = loadState(DEFAULT_CWD);
let cachedAgents = [];
const activeControllers = new Map(); // questId -> AbortController
const sseClients = new Set();

function getActiveCounts() {
  const counts = { pi: 0, omp: 0, codex: 0 };
  for (const q of state.quests) {
    if (q.status === 'queued' || q.status === 'working' || q.status === 'tool_use') {
      counts[q.agent] = (counts[q.agent] || 0) + 1;
    }
  }
  return counts;
}

async function refreshAgents() {
  const counts = getActiveCounts();
  if (cachedAgents.length === 0) {
    cachedAgents = await detectAgents(counts);
  } else {
    cachedAgents = cachedAgents.map((a) => ({ ...a, activeCount: counts[a.id] || 0 }));
  }
  return cachedAgents;
}

function broadcast(type, payload) {
  const frame = `data: ${JSON.stringify({ type, payload })}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(frame);
    } catch {
      sseClients.delete(res);
    }
  }
}

function sendJson(res, statusCode, body) {
  const payload = JSON.stringify(body);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(payload);
}

async function readJsonBody(req) {
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString('utf8').trim();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('请求 JSON 格式无效');
  }
}

function pushQuestEvent(quest, evt) {
  const entry = {
    id: `ev-${randomUUID().slice(0, 8)}`,
    ts: Date.now(),
    kind: evt.kind || 'status',
    title: evt.title || '状态更新',
    detail: evt.detail,
  };
  quest.events = [...(quest.events || []).slice(-39), entry];
  broadcast('quest_event', { questId: quest.id, event: entry });
}

function launchQuestExecution(quest) {
  const controller = new AbortController();
  activeControllers.set(quest.id, controller);

  const mainline = state.mainlines.find((m) => m.id === quest.mainlineId);
  const step = mainline?.steps.find(s => s.id === quest.parentStepId);
  const prompt = buildQuestPrompt({
    question: quest.question,
    mainlineTitle: step ? `${mainline.title} / ${step.title}（${step.description}）` : mainline?.title,
    mode: quest.mode,
    track: mainline?.track || quest.track || 'study',
  });

  quest.status = 'working';
  quest.startedAt = Date.now();
  quest.errorMessage = undefined;
  quest.toolName = undefined;
  saveState(state);
  refreshAgents().then((agents) => broadcast('agents_updated', agents));
  broadcast('quest_updated', quest);

  runAgentTask({
    agent: quest.agent,
    prompt,
    mode: quest.mode,
    cwd: state.cwd || DEFAULT_CWD,
    timeoutMs: quest.agent === 'codex' ? 135000 : 95000,
    signal: controller.signal,
    onEvent: (evt) => {
      if (evt.commandPreview) quest.commandPreview = evt.commandPreview;
      if (evt.status) quest.status = evt.status;
      if ('toolName' in evt) quest.toolName = evt.toolName;
      if (evt.thinkingPreview) quest.thinkingPreview = evt.thinkingPreview;

      if (evt.kind === 'tool' || evt.kind === 'error' || evt.kind === 'status' || evt.kind === 'text') {
        pushQuestEvent(quest, evt);
      } else if (evt.kind === 'thinking') {
        // Keep event log crisp: update preview without spamming 20 identical thinking events
        const last = quest.events[quest.events.length - 1];
        if (!last || last.kind !== 'thinking') {
          pushQuestEvent(quest, evt);
        } else {
          last.detail = evt.detail;
          last.ts = Date.now();
        }
      }
      broadcast('quest_updated', quest);
    },
  })
    .then((result) => {
      if (activeControllers.get(quest.id) !== controller) return;
      activeControllers.delete(quest.id);

      const parsed = parseQuestOutput(result.text, quest.question);
      quest.status = 'waiting_challenge';
      quest.finishedAt = Date.now();
      quest.durationMs = result.durationMs;
      quest.model = result.model;
      quest.usage = result.usage;
      quest.commandPreview = result.commandPreview;
      quest.toolName = undefined;
      quest.markdownResult = parsed.markdownResult;
      quest.takeaways = parsed.takeaways;
      quest.challenge = parsed.challenge;
      // Uniform learning reward independent of which backend CLI ran
      quest.rewardXp = 40;
      quest.messages = [
        {
          id: `qm-${randomUUID().slice(0, 8)}`,
          role: 'user',
          text: quest.question,
          ts: quest.startedAt || quest.createdAt,
        },
        {
          id: `qm-${randomUUID().slice(0, 8)}`,
          role: 'assistant',
          text: parsed.markdownResult,
          ts: quest.finishedAt,
          agent: quest.agent,
          model: result.model,
          durationMs: result.durationMs,
          commandPreview: result.commandPreview,
          events: [...(quest.events || [])],
        },
      ];

      pushQuestEvent(quest, {
        kind: 'status',
        title: '携带深海宝箱返回！',
        detail: `耗时 ${(result.durationMs / 1000).toFixed(1)}s · 模型 ${result.model} · 等待知识验收`,
      });
      saveState(state);
      refreshAgents().then((agents) => broadcast('agents_updated', agents));
      broadcast('quest_updated', quest);
    })
    .catch((err) => {
      if (activeControllers.get(quest.id) !== controller) return;
      activeControllers.delete(quest.id);

      if (err?.code === 'ABORTED') {
        quest.status = 'cancelled';
        quest.finishedAt = Date.now();
        quest.toolName = undefined;
        pushQuestEvent(quest, { kind: 'system', title: '探索已取消', detail: '伙伴已游回待命' });
      } else {
        quest.status = 'error';
        quest.finishedAt = Date.now();
        quest.toolName = undefined;
        quest.errorMessage = err?.message || '探索执行失败';
        pushQuestEvent(quest, {
          kind: 'error',
          title: '发出求助信号',
          detail: quest.errorMessage,
        });
      }
      saveState(state);
      refreshAgents().then((agents) => broadcast('agents_updated', agents));
      broadcast('quest_updated', quest);
    });
}

function createAndLaunchQuest({
  question,
  agent = 'pi',
  mode = 'knowledge',
  mainlineId,
  parentStepId,
  suggestedId,
  delegatedBy,
  delegationRationale,
}) {
  const safeAgent = ['pi', 'omp', 'codex'].includes(agent) ? agent : 'pi';
  const safeMode = mode === 'readonly' ? 'readonly' : 'knowledge';
  const mlId = mainlineId || state.activeMainlineId || undefined;
  const activeMl = state.mainlines.find((m) => m.id === mlId);
  const currentStep = activeMl?.steps.find((s) => !s.done);

  const quest = {
    id: `q-${randomUUID().slice(0, 8)}`,
    mainlineId: mlId,
    parentStepId: parentStepId || currentStep?.id,
    question,
    agent: safeAgent,
    mode: safeMode,
    track: activeMl?.track || 'study',
    status: 'queued',
    createdAt: Date.now(),
    challengeAttempts: 0,
    challengeHintsUsed: 0,
    chestClaimed: false,
    delegatedBy,
    delegationRationale,
    masteryLevel: 'unverified',
    rewardXp: 40,
    events: [
      {
        id: `ev-${randomUUID().slice(0, 8)}`,
        ts: Date.now(),
        kind: 'status',
        title: delegatedBy ? `由 ${delegatedBy} 派发` : '衍生副本已立项',
        detail: delegationRationale
          ? `${delegationRationale}（${safeAgent.toUpperCase()} · ${safeMode === 'readonly' ? '只读工具' : '知识探索'}）`
          : `指派给 ${safeAgent.toUpperCase()}（${safeMode === 'readonly' ? '只读工具探索' : '快速知识探索'}）`,
      },
    ],
  };

  state.quests.unshift(quest);
  if (suggestedId && activeMl) {
    const sug = activeMl.suggestedQuests.find((s) => s.id === suggestedId);
    if (sug) {
      sug.dispatchedQuestId = quest.id;
      broadcast('mainline_updated', { mainline: activeMl, activeMainlineId: state.activeMainlineId });
    }
  }

  saveState(state);
  broadcast('quest_updated', quest);
  launchQuestExecution(quest);
  return quest;
}

function checkBotAuth(req, res) {
  const expected = process.env.QUIETSEA_BOT_TOKEN;
  if (!expected) return true;
  const auth = req.headers.authorization || '';
  const headerToken = req.headers['x-bot-token'] || '';
  const bearer = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (bearer === expected || headerToken === expected) return true;
  sendJson(res, 401, { error: 'Bot API Token 校验失败（请提供 Authorization: Bearer <token>）' });
  return false;
}

async function handleApi(req, res, url) {
  const path = url.pathname;
  const method = req.method || 'GET';

  if (method === 'GET' && path === '/api/health') {
    return sendJson(res, 200, { ok: true, time: Date.now() });
  }

  if (method === 'GET' && path === '/api/stream') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write(': connected\n\n');
    sseClients.add(res);
    const agents = await refreshAgents();
    res.write(
      `data: ${JSON.stringify({
        type: 'snapshot',
        payload: { state: sanitizeStateForClient(state), agents, presets: PRESET_MAINLINES },
      })}\n\n`,
    );

    const keepAlive = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(keepAlive);
        sseClients.delete(res);
      }
    }, 15000);

    req.on('close', () => {
      clearInterval(keepAlive);
      sseClients.delete(res);
    });
    return;
  }

  if (method === 'GET' && path === '/api/state') {
    const agents = await refreshAgents();
    return sendJson(res, 200, {
      state: sanitizeStateForClient(state),
      agents,
      presets: PRESET_MAINLINES,
    });
  }

  if (method === 'GET' && path === '/api/agents/status') {
    cachedAgents = await detectAgents(getActiveCounts());
    broadcast('agents_updated', cachedAgents);
    return sendJson(res, 200, { agents: cachedAgents });
  }

  if (method === 'POST' && path === '/api/mainlines/plan') {
    const body = await readJsonBody(req);

    // Quick preset branch
    if (body.presetId) {
      const preset = PRESET_MAINLINES.find((p) => p.id === body.presetId);
      if (!preset) return sendJson(res, 404, { error: '未找到预设主题' });
      const id = `ml-${randomUUID().slice(0, 8)}`;
      const mainline = {
        id,
        title: preset.title,
        rawGoal: preset.rawGoal,
        track: preset.track || 'study',
        totalMinutes: preset.totalMinutes,
        plannerAgent: 'preset',
        createdAt: Date.now(),
        steps: preset.steps.map((s, idx) => ({ id: `${id}-s${idx}`, ...s, done: false, note: '' })),
        suggestedQuests: preset.suggestedQuests.map((q, idx) => ({ id: `${id}-q${idx}`, ...q })),
      };
      state.mainlines.unshift(mainline);
      state.activeMainlineId = id;
      saveState(state);
      broadcast('mainline_updated', { mainline, activeMainlineId: state.activeMainlineId });
      return sendJson(res, 200, { mainline });
    }

    const goal = String(body.goal || '').trim();
    const track = ['study', 'project', 'research'].includes(body.track) ? body.track : 'study';
    const totalMinutes = Math.max(15, Math.min(360, Number(body.totalMinutes) || 90));
    if (!goal) return sendJson(res, 400, { error: '请输入目标内容' });

    if (Array.isArray(body.steps)) {
      const titles = body.steps.map(t => typeof t === 'string' ? t.trim() : '').filter(Boolean);
      if (!titles.length || titles.length > 20) return sendJson(res, 400, { error: '请填写 1 到 20 个步骤' });
      const id = `ml-${randomUUID()}`;
      const mainline = {
        id, title: goal, rawGoal: goal, track, totalMinutes, createdAt: Date.now(),
        plannerAgent: 'manual', suggestedQuests: [],
        steps: titles.map((title, i) => ({
          id: `${id}-s${i}`, title, description: '', done: false, note: '',
          durationMin: Math.round(totalMinutes / titles.length),
        })),
      };
      state.mainlines.unshift(mainline);
      state.activeMainlineId = id;
      saveState(state);
      broadcast('mainline_updated', { mainline, activeMainlineId: id });
      return sendJson(res, 200, { mainline });
    }

    const preferred = ['pi', 'omp', 'codex'].includes(body.agent) ? body.agent : 'pi';
    const agents = cachedAgents.length ? cachedAgents : await detectAgents(getActiveCounts());
    const availableOrder = [preferred, 'pi', 'omp', 'codex'].filter(
      (id, i, arr) => arr.indexOf(id) === i && agents.find((a) => a.id === id && a.available),
    );
    if (availableOrder.length === 0) {
      return sendJson(res, 503, { error: '未检测到可用的本地 Agent CLI（pi/omp/codex）' });
    }

    const plannerAgent = availableOrder[0];
    try {
      const result = await runAgentTask({
        agent: plannerAgent,
        prompt: buildMainlinePrompt({ goal, totalMinutes, track }),
        mode: 'knowledge',
        cwd: state.cwd || DEFAULT_CWD,
        timeoutMs: 65000,
      });
      const plan = parseMainlineOutput(result.text, goal, totalMinutes);
      const id = `ml-${randomUUID().slice(0, 8)}`;
      const mainline = {
        id,
        title: plan.title,
        rawGoal: goal,
        track,
        totalMinutes,
        plannerAgent,
        createdAt: Date.now(),
        steps: plan.steps,
        suggestedQuests: plan.suggestedQuests,
      };
      state.mainlines.unshift(mainline);
      state.activeMainlineId = id;
      saveState(state);
      broadcast('mainline_updated', { mainline, activeMainlineId: state.activeMainlineId });
      return sendJson(res, 200, { mainline, model: result.model, durationMs: result.durationMs });
    } catch (err) {
      return sendJson(res, 502, { error: err?.message || '生成学习主线失败' });
    }
  }

  const ideasMatch = path.match(/^\/api\/mainlines\/([^/]+)\/ideas$/);
  if (method === 'POST' && ideasMatch) {
    const body = await readJsonBody(req);
    const mainline = state.mainlines.find(m => m.id === ideasMatch[1]);
    if (!mainline) return sendJson(res, 404, { error: '主线不存在' });
    mainline.ideas ??= [];
    if (body.removeId) {
      mainline.ideas = mainline.ideas.filter(i => i.id !== body.removeId);
    } else {
      const text = String(body.text || '').trim();
      if (!text || text.length > 2000) return sendJson(res, 400, { error: '请填写 1 到 2000 字的想法' });
      const step = mainline.steps.find(s => s.id === body.stepId);
      mainline.ideas.unshift({ id: randomUUID(), text, stepId: step?.id });
    }
    saveState(state);
    broadcast('mainline_updated', { mainline, activeMainlineId: state.activeMainlineId });
    return sendJson(res, 200, { mainline });
  }

  const selectMlMatch = path.match(/^\/api\/mainlines\/([^/]+)\/select$/);
  if (method === 'POST' && selectMlMatch) {
    const id = selectMlMatch[1];
    const found = state.mainlines.find((m) => m.id === id);
    if (!found) return sendJson(res, 404, { error: '主线不存在' });
    state.activeMainlineId = id;
    saveState(state);
    broadcast('mainline_updated', { mainline: found, activeMainlineId: id });
    return sendJson(res, 200, { ok: true, activeMainlineId: id });
  }

  const toggleStepMatch = path.match(/^\/api\/mainlines\/([^/]+)\/steps\/([^/]+)\/toggle$/);
  if (method === 'POST' && toggleStepMatch) {
    const [, mlId, stepId] = toggleStepMatch;
    const body = await readJsonBody(req);
    const ml = state.mainlines.find((m) => m.id === mlId);
    if (!ml) return sendJson(res, 404, { error: '主线不存在' });
    const step = ml.steps.find((s) => s.id === stepId);
    if (!step) return sendJson(res, 404, { error: '步骤不存在' });

    const wasDone = step.done;
    if (wasDone) step.rewarded = true;
    if (ml.completedAt) ml.rewarded = true;
    if (typeof body.note === 'string') step.note = body.note;
    if (typeof body.done === 'boolean') step.done = body.done;
    else if (typeof body.note !== 'string') step.done = !step.done;

    let reward = null;
    if (!wasDone && step.done && !step.rewarded) {
      step.rewarded = true;
      state.ocean.xp += 20;
      state.ocean.pearls += 6;
      const unlocks = evaluateUnlocks(state);
      reward = { xp: 20, pearls: 6, ...unlocks };
    }
    if (!step.done) delete ml.completedAt;
    if (ml.steps.every(s => s.done)) ml.completedAt ??= Date.now();
    if (ml.completedAt && !ml.rewarded) {
      ml.rewarded = true;
      state.ocean.xp += 80;
      state.ocean.pearls += 25;
      const unlocks = evaluateUnlocks(state);
      reward = {
        xp: (reward?.xp || 0) + 80,
        pearls: (reward?.pearls || 0) + 25,
        mainlineCompleted: true,
        newlyUnlockedCreatures: [
          ...(reward?.newlyUnlockedCreatures || []),
          ...unlocks.newlyUnlockedCreatures,
        ],
        newlyUnlockedBiomes: [
          ...(reward?.newlyUnlockedBiomes || []),
          ...unlocks.newlyUnlockedBiomes,
        ],
      };
    }

    saveState(state);
    broadcast('mainline_updated', { mainline: ml, activeMainlineId: state.activeMainlineId });
    broadcast('ocean_updated', state.ocean);
    return sendJson(res, 200, { mainline: ml, ocean: state.ocean, reward });
  }

  // ---- QuietSea v3: Knowledge Gatekeeper Triage ----
  if (method === 'POST' && path === '/api/triage') {
    const body = await readJsonBody(req);
    const question = String(body.question || '').trim();
    if (!question) return sendJson(res, 400, { error: '请输入你想判断的问题' });

    const remainingMinutes = Math.max(1, Math.min(360, Math.round(Number(body.remainingMinutes) || 25)));
    const activeMl = state.mainlines.find((m) => m.id === (body.mainlineId || state.activeMainlineId)) || state.mainlines[0];
    const currentStep = activeMl?.steps.find((s) => !s.done);
    const track = activeMl?.track || 'study';
    const mode = body.mode === 'readonly' ? 'readonly' : 'knowledge';
    const agents = await refreshAgents();
    const triageAgent = pickAutoAgent({ question: '', mode: 'knowledge', agents });
    const relevantMemories = retrieveRelevantMemory(state, question, 5);
    const weakConcepts = retrieveWeakConcepts(state, 4);

    try {
      const result = await runAgentTask({
        agent: triageAgent,
        prompt: buildTriagePrompt({
          question,
          mainlineTitle: activeMl?.title,
          currentStepTitle: currentStep?.title,
          remainingMinutes,
          track,
          relevantMemories,
          weakConcepts,
        }),
        mode: 'knowledge',
        cwd: state.cwd || DEFAULT_CWD,
        timeoutMs: 50000,
      });

      let parsed;
      try {
        parsed = parseJsonObject(result.text);
      } catch {
        parsed = {
          verdict: 'defer',
          verdictReason: '暂未完全判定优先级，已为你保留并转入后台整理。',
          minimalAnswer: result.text.slice(0, 260),
          relatedWeakness: '',
        };
      }

      const verdict = ['essential', 'defer', 'park'].includes(parsed.verdict) ? parsed.verdict : 'defer';
      const verdictReason = String(parsed.verdictReason || '').trim() || '结合当前主线与剩余时间做出的建议。';
      const minimalAnswer = String(parsed.minimalAnswer || '').trim();
      const relatedWeakness = String(parsed.relatedWeakness || '').trim();
      const chosenWorker = pickAutoAgent({ question, mode, agents });

      const quest = {
        id: `q-${randomUUID().slice(0, 8)}`,
        mainlineId: activeMl?.id,
        parentStepId: currentStep?.id,
        track,
        question,
        agent: chosenWorker,
        mode,
        status: verdict === 'park' ? 'parked' : verdict === 'essential' ? 'waiting_challenge' : 'queued',
        verdict,
        verdictReason: relatedWeakness ? `${verdictReason}（历史提醒：${relatedWeakness}）` : verdictReason,
        minimalAnswer,
        masteryLevel: 'unverified',
        createdAt: Date.now(),
        challengeAttempts: 0,
        challengeHintsUsed: 0,
        chestClaimed: false,
        rewardXp: 40,
        markdownResult: verdict === 'essential' ? minimalAnswer : undefined,
        takeaways: verdict === 'essential' ? [verdictReason] : undefined,
        events: [
          {
            id: `ev-${randomUUID().slice(0, 8)}`,
            ts: Date.now(),
            kind: 'status',
            title:
              verdict === 'essential'
                ? '守门员裁决：🔴 必须现在懂（最小解释已返回）'
                : verdict === 'defer'
                ? '守门员裁决：🟡 可以推迟（已静默转入后台整理）'
                : '守门员裁决：⚪ 偏离目标（已暂存至好奇心清单）',
            detail: verdictReason,
          },
        ],
      };

      state.quests.unshift(quest);
      saveState(state);
      broadcast('quest_updated', quest);

      if (verdict === 'defer') {
        launchQuestExecution(quest);
      }

      return sendJson(res, 200, {
        ok: true,
        verdict,
        verdictReason: quest.verdictReason,
        minimalAnswer,
        relatedWeakness,
        quest,
        model: result.model,
        durationMs: result.durationMs,
      });
    } catch (err) {
      return sendJson(res, 502, { error: err?.message || '守门员判断失败' });
    }
  }

  // Trigger exploration later for a parked curiosity item
  // ---- Multi-turn Follow-up Conversation inside any Quest ----
  const questChatMatch = path.match(/^\/api\/quests\/([^/]+)\/chat$/);
  if (method === 'POST' && questChatMatch) {
    const quest = state.quests.find((q) => q.id === questChatMatch[1]);
    if (!quest) return sendJson(res, 404, { error: '未找到该对话任务' });
    if (quest.chatBusy) return sendJson(res, 409, { error: '上一条追问仍在生成中，请稍候' });

    const body = await readJsonBody(req);
    const text = String(body.message || '').trim();
    if (!text) return sendJson(res, 400, { error: '请输入追问内容' });

    const agents = await refreshAgents();
    const requestedAgent = ['pi', 'omp', 'codex'].includes(body.agent) ? body.agent : quest.agent;
    const chosenAgent = agents.find((a) => a.id === requestedAgent && a.available)
      ? requestedAgent
      : pickAutoAgent({ question: text, mode: body.mode || quest.mode, agents });
    const mode = body.mode === 'readonly' || body.mode === 'knowledge' ? body.mode : quest.mode || 'knowledge';

    // Seed initial turn if this is an older quest without messages[]
    if (!Array.isArray(quest.messages) || quest.messages.length === 0) {
      quest.messages = [
        {
          id: `qm-${randomUUID().slice(0, 8)}`,
          role: 'user',
          text: quest.question,
          ts: quest.createdAt,
        },
      ];
      if (quest.markdownResult) {
        quest.messages.push({
          id: `qm-${randomUUID().slice(0, 8)}`,
          role: 'assistant',
          text: quest.markdownResult,
          ts: quest.finishedAt || quest.createdAt,
          agent: quest.agent,
          model: quest.model,
          durationMs: quest.durationMs,
          commandPreview: quest.commandPreview,
          events: [...(quest.events || [])],
        });
      }
    }

    const userMsg = {
      id: `qm-${randomUUID().slice(0, 8)}`,
      role: 'user',
      text,
      ts: Date.now(),
    };
    const turnEvents = [];
    quest.messages.push(userMsg);
    quest.chatBusy = true;
    quest.agent = chosenAgent;
    quest.mode = mode;
    saveState(state);
    broadcast('quest_updated', quest);

    const activeMl = state.mainlines.find((m) => m.id === quest.mainlineId);
    const relevantMemories = retrieveRelevantMemory(state, `${quest.question} ${text}`, 4);

    try {
      const result = await runAgentTask({
        agent: chosenAgent,
        prompt: buildQuestFollowUpPrompt({
          question: quest.question,
          messages: quest.messages.slice(0, -1),
          userMessage: text,
          mainlineTitle: activeMl?.title,
          mode,
          track: quest.track || activeMl?.track || 'study',
          relevantMemories,
        }),
        mode,
        cwd: state.cwd || DEFAULT_CWD,
        timeoutMs: chosenAgent === 'codex' ? 135000 : 95000,
        onEvent: (evt) => {
          if (evt.kind === 'tool' || evt.kind === 'status' || evt.kind === 'error') {
            turnEvents.push({
              id: `ev-${randomUUID().slice(0, 8)}`,
              ts: Date.now(),
              kind: evt.kind,
              title: evt.title || '状态更新',
              detail: evt.detail,
            });
            if (evt.toolName) quest.toolName = evt.toolName;
            pushQuestEvent(quest, evt);
            broadcast('quest_updated', quest);
          }
        },
      });

      const assistantMsg = {
        id: `qm-${randomUUID().slice(0, 8)}`,
        role: 'assistant',
        text: result.text.trim(),
        ts: Date.now(),
        agent: chosenAgent,
        model: result.model,
        durationMs: result.durationMs,
        commandPreview: result.commandPreview,
        events: turnEvents,
      };
      quest.messages.push(assistantMsg);
      quest.markdownResult = quest.markdownResult || assistantMsg.text;
      quest.chatBusy = false;
      quest.toolName = undefined;
      saveState(state);
      broadcast('quest_updated', quest);
      return sendJson(res, 200, { ok: true, userMsg, assistantMsg, quest });
    } catch (err) {
      const errMsg = {
        id: `qm-${randomUUID().slice(0, 8)}`,
        role: 'assistant',
        text: err?.message || '追问生成失败，请重试或切换伙伴。',
        ts: Date.now(),
        agent: chosenAgent,
        isError: true,
        events: turnEvents,
      };
      quest.messages.push(errMsg);
      quest.chatBusy = false;
      quest.toolName = undefined;
      saveState(state);
      broadcast('quest_updated', quest);
      return sendJson(res, 502, { error: errMsg.text, quest });
    }
  }

  // ---- Multi-turn Follow-up Conversation ends ----
  const exploreNowMatch = path.match(/^\/api\/quests\/([^/]+)\/explore-now$/);
  if (method === 'POST' && exploreNowMatch) {
    const quest = state.quests.find((q) => q.id === exploreNowMatch[1]);
    if (!quest) return sendJson(res, 404, { error: '条目不存在' });
    const agents = await refreshAgents();
    quest.agent = pickAutoAgent({ question: quest.question, mode: quest.mode, agents });
    launchQuestExecution(quest);
    return sendJson(res, 200, { ok: true, quest });
  }

  // ---- QuietSea v3: Closed-Book Free-Recall & Misconception Diagnosis ----
  const recallMatch = path.match(/^\/api\/quests\/([^/]+)\/recall$/);
  if (method === 'POST' && recallMatch) {
    const quest = state.quests.find((q) => q.id === recallMatch[1]);
    if (!quest) return sendJson(res, 404, { error: '条目不存在' });
    const body = await readJsonBody(req);
    const userRecall = String(body.recall || '').trim();
    if (userRecall.length < 6) {
      return sendJson(res, 400, { error: '请至少写一句话，用自己的话复述你的理解。' });
    }

    const agents = await refreshAgents();
    const graderAgent = pickAutoAgent({ question: '', mode: 'knowledge', agents });
    try {
      const result = await runAgentTask({
        agent: graderAgent,
        prompt: buildRecallEvalPrompt({
          question: quest.question,
          referenceMarkdown: quest.markdownResult || quest.minimalAnswer || '',
          userRecall,
          track: quest.track || 'study',
        }),
        mode: 'knowledge',
        cwd: state.cwd || DEFAULT_CWD,
        timeoutMs: 50000,
      });

      const parsed = parseJsonObject(result.text);
      const score = Math.max(0, Math.min(100, Math.round(Number(parsed.score) || 0)));
      const masteryLevel =
        score >= 82 ? 'solid' : score >= 55 ? 'partial' : 'weak';
      const nextReviewDays =
        Number(parsed.nextReviewDays) > 0
          ? Math.min(30, Math.round(Number(parsed.nextReviewDays)))
          : masteryLevel === 'solid'
          ? 7
          : masteryLevel === 'partial'
          ? 3
          : 1;
      const understood = Array.isArray(parsed.understood) ? parsed.understood.map(String).slice(0, 3) : [];
      const misconceptions = Array.isArray(parsed.misconceptions)
        ? parsed.misconceptions.map(String).filter(Boolean).slice(0, 3)
        : [];
      const feedback = String(parsed.feedback || '').trim() || '继续补充核心机制与前提条件。';

      const evaluation = {
        score,
        masteryLevel,
        understood,
        misconceptions,
        feedback,
        nextReviewDays,
        evaluatedAt: Date.now(),
        userRecall,
      };

      quest.recallHistory = [evaluation, ...(quest.recallHistory || []).slice(0, 9)];
      quest.masteryLevel = masteryLevel;
      quest.nextReviewAt = Date.now() + nextReviewDays * 24 * 60 * 60 * 1000;
      quest.status = masteryLevel === 'solid' ? 'mastered' : 'waiting_challenge';

      // Feed real misconceptions back into long-term memory so future triage warns the user!
      let recordedMisconception = false;
      if (misconceptions.length > 0) {
        const memTitle = `易混淆：${quest.question.slice(0, 26)}`;
        const existing = state.memories.find((m) => m.title === memTitle);
        if (existing) {
          existing.content = misconceptions.join('；');
          existing.updatedAt = Date.now();
        } else {
          state.memories.unshift({
            id: `mem-${randomUUID().slice(0, 8)}`,
            track: quest.track || 'study',
            title: memTitle,
            content: misconceptions.join('；'),
            tags: ['误区', '薄弱'],
            source: `闭卷复述诊断 · ${score}分`,
            createdAt: Date.now(),
            updatedAt: Date.now(),
          });
        }
        syncMemoryAndSkillsToDisk(state);
        recordedMisconception = true;
      }

      if (!quest.chestClaimed && masteryLevel === 'solid') {
        quest.chestClaimed = true;
        state.ocean.xp += 40;
        state.ocean.pearls += 10;
        state.ocean.reviewsCompleted += 1;
        evaluateUnlocks(state, { firstTryCorrect: quest.recallHistory.length === 1 });
      } else {
        state.ocean.reviewsCompleted += 1;
      }

      pushQuestEvent(quest, {
        kind: 'status',
        title: `闭卷复述评估：${score} 分（${masteryLevel === 'solid' ? '牢固掌握' : masteryLevel === 'partial' ? '初步掌握' : '仍薄弱'}）`,
        detail: `建议 ${nextReviewDays} 天后复习`,
      });

      saveState(state);
      broadcast('quest_updated', quest);
      broadcast('ocean_updated', state.ocean);
      if (recordedMisconception) {
        broadcast('automation_updated', {
          automation: state.automation,
          memories: state.memories,
          skills: state.skills,
        });
      }

      return sendJson(res, 200, {
        ok: true,
        evaluation,
        quest,
        ocean: state.ocean,
        recordedMisconception,
      });
    } catch (err) {
      return sendJson(res, 502, { error: err?.message || '闭卷复述评估失败' });
    }
  }

  if (method === 'POST' && path === '/api/quests') {
    const body = await readJsonBody(req);
    const question = String(body.question || '').trim();
    if (!question) return sendJson(res, 400, { error: '请输入你想派遣探索的衍生问题' });

    const quest = createAndLaunchQuest({
      question,
      agent: body.agent,
      mode: body.mode,
      mainlineId: body.mainlineId,
      parentStepId: body.parentStepId,
      suggestedId: body.suggestedId,
    });
    return sendJson(res, 201, { quest });
  }

  const cancelMatch = path.match(/^\/api\/quests\/([^/]+)\/cancel$/);
  if (method === 'POST' && cancelMatch) {
    const id = cancelMatch[1];
    const controller = activeControllers.get(id);
    if (controller) {
      controller.abort();
      return sendJson(res, 200, { ok: true });
    }
    return sendJson(res, 404, { error: '该任务当前未在运行中' });
  }

  const retryMatch = path.match(/^\/api\/quests\/([^/]+)\/retry$/);
  if (method === 'POST' && retryMatch) {
    const id = retryMatch[1];
    const body = await readJsonBody(req);
    const quest = state.quests.find((q) => q.id === id);
    if (!quest) return sendJson(res, 404, { error: '副本不存在' });
    const oldCtrl = activeControllers.get(id);
    if (oldCtrl) oldCtrl.abort();

    if (['pi', 'omp', 'codex'].includes(body.agent)) {
      quest.agent = body.agent;
    }
    if (body.mode === 'readonly' || body.mode === 'knowledge') {
      quest.mode = body.mode;
    }
    quest.events = [
      ...(quest.events || []).slice(-10),
      {
        id: `ev-${randomUUID().slice(0, 8)}`,
        ts: Date.now(),
        kind: 'system',
        title: `重新派遣给 ${quest.agent.toUpperCase()}`,
      },
    ];
    launchQuestExecution(quest);
    return sendJson(res, 200, { quest });
  }

  const hintMatch = path.match(/^\/api\/quests\/([^/]+)\/challenge\/hint$/);
  if (method === 'POST' && hintMatch) {
    const id = hintMatch[1];
    const quest = state.quests.find((q) => q.id === id);
    if (!quest || !quest.challenge) return sendJson(res, 404, { error: '未找到挑战题' });
    quest.challengeHintsUsed = (quest.challengeHintsUsed || 0) + 1;
    saveState(state);
    broadcast('quest_updated', quest);
    return sendJson(res, 200, { hint: quest.challenge.hint, hintsUsed: quest.challengeHintsUsed });
  }

  const answerMatch = path.match(/^\/api\/quests\/([^/]+)\/challenge\/answer$/);
  if (method === 'POST' && answerMatch) {
    const id = answerMatch[1];
    const body = await readJsonBody(req);
    const quest = state.quests.find((q) => q.id === id);
    if (!quest || !quest.challenge) return sendJson(res, 404, { error: '未找到知识验收挑战' });

    const optionIndex = Number(body.optionIndex);
    if (!Number.isInteger(optionIndex) || optionIndex < 0 || optionIndex >= quest.challenge.options.length) {
      return sendJson(res, 400, { error: '请选择一个有效选项' });
    }

    quest.challengeAttempts = (quest.challengeAttempts || 0) + 1;
    quest.selectedOptionIndex = optionIndex;
    const correct = optionIndex === quest.challenge.correctIndex;
    quest.challengeAnsweredCorrectly = correct;

    let reward = null;
    if (correct && !quest.chestClaimed) {
      const firstTry = quest.challengeAttempts === 1 && (quest.challengeHintsUsed || 0) === 0;
      const multiplier = firstTry ? 1.25 : quest.challengeAttempts === 1 ? 1.0 : 0.8;
      const xpGain = Math.round((quest.rewardXp || 45) * multiplier);
      const pearlGain = Math.round((firstTry ? 18 : 12));

      quest.chestClaimed = true;
      quest.status = 'mastered';
      state.ocean.xp += xpGain;
      state.ocean.pearls += pearlGain;
      state.ocean.reviewsCompleted += 1;

      const unlocks = evaluateUnlocks(state, { firstTryCorrect: firstTry });
      if (unlocks.newlyUnlockedCreatures.length > 0) {
        quest.rewardCreatureId = unlocks.newlyUnlockedCreatures[0];
      }
      reward = { xp: xpGain, pearls: pearlGain, firstTry, ...unlocks };
      pushQuestEvent(quest, {
        kind: 'status',
        title: '宝箱开启！已通过知识验收',
        detail: `+${xpGain} XP · +${pearlGain} 珍珠${firstTry ? ' · 一次答对加成' : ''}`,
      });
    } else if (correct) {
      quest.status = 'mastered';
    }

    saveState(state);
    broadcast('quest_updated', quest);
    broadcast('ocean_updated', state.ocean);
    return sendJson(res, 200, {
      correct,
      explanation: quest.challenge.explanation,
      correctIndex: quest.challenge.correctIndex,
      quest,
      ocean: state.ocean,
      reward,
    });
  }

  const explainMatch = path.match(/^\/api\/quests\/([^/]+)\/explain$/);
  if (method === 'POST' && explainMatch) {
    const id = explainMatch[1];
    const body = await readJsonBody(req);
    const quest = state.quests.find((q) => q.id === id);
    if (!quest) return sendJson(res, 404, { error: '副本不存在' });

    const agents = cachedAgents.length ? cachedAgents : await detectAgents(getActiveCounts());
    const fastAgent = ['pi', 'omp', quest.agent].find((aid) =>
      agents.find((a) => a.id === aid && a.available),
    );
    if (!fastAgent) return sendJson(res, 503, { error: '没有可用的本地 Agent' });

    try {
      const userAnswer =
        Number.isInteger(body.optionIndex) && quest.challenge?.options?.[body.optionIndex]
          ? quest.challenge.options[body.optionIndex]
          : undefined;
      const result = await runAgentTask({
        agent: fastAgent,
        prompt: buildExplainPrompt({
          question: quest.question,
          markdownResult: quest.markdownResult,
          challengeQuestion: quest.challenge?.question || quest.question,
          userAnswer,
        }),
        mode: 'knowledge',
        cwd: state.cwd || DEFAULT_CWD,
        timeoutMs: 45000,
      });
      quest.explainReply = result.text;
      saveState(state);
      broadcast('quest_updated', quest);
      return sendJson(res, 200, { reply: result.text, agent: fastAgent, model: result.model });
    } catch (err) {
      return sendJson(res, 502, { error: err?.message || 'AI 讲解生成失败' });
    }
  }

  const mergeMatch = path.match(/^\/api\/quests\/([^/]+)\/merge$/);
  if (method === 'POST' && mergeMatch) {
    const id = mergeMatch[1];
    const body = await readJsonBody(req);
    const quest = state.quests.find((q) => q.id === id);
    if (!quest) return sendJson(res, 404, { error: '副本不存在' });

    const mainline = state.mainlines.find((m) => m.id === quest.mainlineId);
    const validTracks = new Set(['study', 'project', 'research']);
    const track = validTracks.has(quest.track)
      ? quest.track
      : validTracks.has(mainline?.track)
      ? mainline.track
      : 'study';
    const mergeLabelMap = {
      study: '纳入知识体系',
      research: '纳入研究结论',
      project: '采纳技术方案',
    };
    const mergeLabel = mergeLabelMap[track];
    const rawNote = typeof body.note === 'string' ? body.note.trim() : '';
    const note = (
      rawNote ||
      quest.mergeNote ||
      (Array.isArray(quest.takeaways) && quest.takeaways[0]) ||
      quest.question
    ).slice(0, 240);

    const isFirstMerge = !quest.merged;
    quest.track = track;
    quest.merged = true;
    quest.mergedAt = Date.now();
    quest.mergeNote = note;

    if (mainline && quest.parentStepId) {
      const step = mainline.steps.find((s) => s.id === quest.parentStepId);
      if (step) {
        const mergeTag = `[${mergeLabel}] ${quest.question.slice(0, 36)}`;
        const mergeLine = `${mergeTag}：${note}`;
        const prev = (step.note || '').trim();
        if (!prev) {
          step.note = mergeLine;
        } else if (!prev.includes(mergeLine) && (rawNote || !prev.includes(mergeTag))) {
          step.note = `${prev}；${mergeLine}`;
        }
      }
    }

    let memoryAdded = false;
    if (body.addToMemory !== false) {
      const memTitle = quest.question.trim().slice(0, 60);
      const exists = state.memories.some(
        (m) =>
          m.title.trim().toLowerCase() === memTitle.toLowerCase() ||
          (typeof m.source === 'string' && m.source.includes(quest.id)),
      );
      if (!exists) {
        const takeawayLine =
          Array.isArray(quest.takeaways) && quest.takeaways.length > 0
            ? quest.takeaways.slice(0, 2).join('；')
            : '';
        const memContent = (
          note && takeawayLine && !takeawayLine.includes(note)
            ? `${note}。要点：${takeawayLine}`
            : note || takeawayLine || quest.question
        ).slice(0, 320);
        const now = Date.now();
        state.memories.unshift({
          id: `mem-${randomUUID().slice(0, 8)}`,
          track,
          title: memTitle,
          content: memContent,
          tags: [mergeLabel, quest.agent.toUpperCase(), quest.mode === 'readonly' ? '只读验证' : '副本沉淀'],
          source: `${mergeLabel} · ${quest.id}`,
          createdAt: now,
          updatedAt: now,
        });
        memoryAdded = true;
      }
      syncMemoryAndSkillsToDisk(state);
    }

    let reward = null;
    if (isFirstMerge) {
      state.ocean.xp += 25;
      state.ocean.pearls += 8;
      const unlocks = evaluateUnlocks(state);
      reward = { xp: 25, pearls: 8, merged: true, ...unlocks };
      pushQuestEvent(quest, {
        kind: 'status',
        title: `副本已合并 · ${mergeLabel}`,
        detail: `${note}（+25 XP · +8 珍珠${memoryAdded ? ' · 已写入长期记忆' : ''}）`,
      });
    } else {
      pushQuestEvent(quest, {
        kind: 'system',
        title: `已更新合并结论 · ${mergeLabel}`,
        detail: note,
      });
    }

    saveState(state);
    broadcast('quest_updated', quest);
    if (mainline) {
      broadcast('mainline_updated', { mainline, activeMainlineId: state.activeMainlineId });
    }
    broadcast('automation_updated', {
      automation: state.automation,
      memories: state.memories,
      skills: state.skills,
    });
    broadcast('ocean_updated', state.ocean);
    return sendJson(res, 200, {
      ok: true,
      quest,
      mainline: mainline || null,
      ocean: state.ocean,
      reward,
      memoryAdded,
    });
  }

  if (method === 'POST' && path === '/api/focus/tick') {
    const body = await readJsonBody(req);
    const deltaSeconds = Math.max(1, Math.min(3600, Math.round(Number(body.seconds) || 0)));
    const completedSession = Boolean(body.completedSession);

    state.ocean.focusSecondsTotal += deltaSeconds;
    if (completedSession) {
      state.ocean.focusSessionsCompleted += 1;
      state.ocean.xp += 35;
      state.ocean.pearls += 12;
    } else if (deltaSeconds >= 60) {
      state.ocean.xp += Math.floor(deltaSeconds / 60) * 2;
    }
    const unlocks = evaluateUnlocks(state);
    saveState(state);
    broadcast('ocean_updated', state.ocean);
    return sendJson(res, 200, { ocean: state.ocean, unlocks });
  }

  if (method === 'POST' && path === '/api/ocean/biome') {
    const body = await readJsonBody(req);
    const biome = body.biome;
    if (!state.ocean.unlockedBiomes.includes(biome)) {
      return sendJson(res, 403, { error: '该海域尚未解锁' });
    }
    state.ocean.biome = biome;
    saveState(state);
    broadcast('ocean_updated', state.ocean);
    return sendJson(res, 200, { ocean: state.ocean });
  }

  if (method === 'POST' && path === '/api/ocean/demo-boost') {
    state.ocean.focusSecondsTotal += 600;
    state.ocean.xp += 95;
    state.ocean.pearls += 25;
    const unlocks = evaluateUnlocks(state);
    saveState(state);
    broadcast('ocean_updated', state.ocean);
    return sendJson(res, 200, { ocean: state.ocean, unlocks });
  }

  // ---- Daily Memory & Skills Automation ----
  if (method === 'GET' && path === '/api/automation') {
    return sendJson(res, 200, {
      automation: state.automation,
      memories: state.memories,
      skills: state.skills,
    });
  }

  if (method === 'POST' && path === '/api/automation/config') {
    const body = await readJsonBody(req);
    if (typeof body.enabled === 'boolean') state.automation.enabled = body.enabled;
    if (typeof body.dailyTime === 'string' && /^\d{1,2}:\d{2}$/.test(body.dailyTime)) {
      const [h, m] = body.dailyTime.split(':').map(Number);
      state.automation.dailyTime = `${String(Math.min(23, Math.max(0, h))).padStart(2, '0')}:${String(Math.min(59, Math.max(0, m))).padStart(2, '0')}`;
    }
    if (['pi', 'omp', 'codex'].includes(body.agent)) {
      state.automation.agent = body.agent;
    }
    if (Array.isArray(body.tracks)) {
      const filtered = body.tracks.filter((t) => ['study', 'project', 'research'].includes(t));
      if (filtered.length > 0) state.automation.tracks = filtered;
    }
    state.automation.nextRunAt = computeNextRunAt(
      state.automation.dailyTime,
      Date.now(),
      state.automation.lastRunDate,
    );
    saveState(state);
    broadcast('automation_updated', {
      automation: state.automation,
      memories: state.memories,
      skills: state.skills,
    });
    return sendJson(res, 200, { automation: state.automation });
  }

  if (method === 'POST' && path === '/api/automation/run') {
    const body = await readJsonBody(req);
    try {
      const result = await runMemoryDistillation({
        state,
        trigger: 'manual',
        overrideAgent: ['pi', 'omp', 'codex'].includes(body.agent) ? body.agent : undefined,
        cwd: state.cwd || DEFAULT_CWD,
        detectAgents: () => detectAgents(getActiveCounts()),
        saveState,
        broadcast,
      });
      return sendJson(res, 200, {
        ok: true,
        ...result,
        automation: state.automation,
        memories: state.memories,
        skills: state.skills,
        ocean: state.ocean,
      });
    } catch (err) {
      return sendJson(res, 502, { error: err?.message || 'Memory & Skills 更新失败' });
    }
  }

  if (method === 'POST' && path === '/api/memories') {
    const body = await readJsonBody(req);
    const title = String(body.title || '').trim();
    const content = String(body.content || '').trim();
    if (!title || !content) return sendJson(res, 400, { error: '标题和内容不能为空' });
    const track = ['study', 'project', 'research'].includes(body.track) ? body.track : 'study';
    const tags = Array.isArray(body.tags)
      ? body.tags.map(String).filter(Boolean).slice(0, 5)
      : String(body.tags || '')
          .split(/[,，\s]+/)
          .filter(Boolean)
          .slice(0, 5);
    const now = Date.now();
    const item = {
      id: `mem-${randomUUID().slice(0, 8)}`,
      track,
      title,
      content,
      tags,
      source: '手动记录',
      createdAt: now,
      updatedAt: now,
    };
    state.memories.unshift(item);
    syncMemoryAndSkillsToDisk(state);
    saveState(state);
    broadcast('automation_updated', { automation: state.automation, memories: state.memories, skills: state.skills });
    return sendJson(res, 201, { memory: item });
  }

  const delMemMatch = path.match(/^\/api\/memories\/([^/]+)$/);
  if (method === 'DELETE' && delMemMatch) {
    const id = delMemMatch[1];
    state.memories = state.memories.filter((m) => m.id !== id);
    syncMemoryAndSkillsToDisk(state);
    saveState(state);
    broadcast('automation_updated', { automation: state.automation, memories: state.memories, skills: state.skills });
    return sendJson(res, 200, { ok: true });
  }

  const delSkillMatch = path.match(/^\/api\/skills\/([^/]+)$/);
  if (method === 'DELETE' && delSkillMatch) {
    const id = delSkillMatch[1];
    state.skills = state.skills.filter((s) => s.id !== id);
    syncMemoryAndSkillsToDisk(state);
    saveState(state);
    broadcast('automation_updated', { automation: state.automation, memories: state.memories, skills: state.skills });
    return sendJson(res, 200, { ok: true });
  }

  // ---- Personal Agent (Master Bot) & External Bot API ----
  if (path.startsWith('/api/bot/')) {
    if (!checkBotAuth(req, res)) return;
  }

  if (method === 'GET' && path === '/api/bot/context') {
    const agents = await refreshAgents();
    return sendJson(res, 200, buildExternalContext(state, agents));
  }

  if (method === 'GET' && path === '/api/bot/tasks') {
    const limit = Math.min(50, Math.max(1, Number(url.searchParams.get('limit')) || 15));
    return sendJson(res, 200, { tasks: state.quests.slice(0, limit) });
  }

  const botTaskMatch = path.match(/^\/api\/bot\/tasks\/([^/]+)$/);
  if (method === 'GET' && botTaskMatch) {
    const quest = state.quests.find((q) => q.id === botTaskMatch[1]);
    if (!quest) return sendJson(res, 404, { error: '未找到该任务' });
    return sendJson(res, 200, { task: quest });
  }

  if (method === 'POST' && path === '/api/bot/dispatch') {
    const body = await readJsonBody(req);
    const question = String(body.question || body.task || '').trim();
    if (!question) return sendJson(res, 400, { error: '请提供 question 或 task 字段' });
    const quest = createAndLaunchQuest({
      question,
      agent: body.agent || 'pi',
      mode: body.mode === 'readonly' ? 'readonly' : 'knowledge',
      mainlineId: body.mainlineId,
      delegatedBy: String(body.sender || `${state.personalAgent.avatar} ${state.personalAgent.name}`).slice(0, 40),
      delegationRationale: body.rationale ? String(body.rationale).slice(0, 140) : '通过 Bot API 直接派发',
    });
    return sendJson(res, 201, { ok: true, taskId: quest.id, task: quest });
  }

  if (method === 'POST' && path === '/api/bot/config') {
    const body = await readJsonBody(req);
    const bot = state.personalAgent;
    if (typeof body.name === 'string' && body.name.trim()) bot.name = body.name.trim().slice(0, 32);
    if (typeof body.avatar === 'string' && body.avatar.trim()) bot.avatar = body.avatar.trim().slice(0, 6);
    if (typeof body.role === 'string') bot.role = body.role.trim().slice(0, 48);
    if (typeof body.systemPrompt === 'string') bot.systemPrompt = body.systemPrompt.trim().slice(0, 1800);
    if (['pi', 'omp', 'codex', 'openai_compat'].includes(body.backend)) bot.backend = body.backend;
    if (Array.isArray(body.allowedWorkers)) {
      const filtered = body.allowedWorkers.filter((w) => ['pi', 'omp', 'codex'].includes(w));
      bot.allowedWorkers = filtered;
    }
    if (typeof body.autoDispatch === 'boolean') bot.autoDispatch = body.autoDispatch;
    if (typeof body.includeMemoryContext === 'boolean') bot.includeMemoryContext = body.includeMemoryContext;
    if (typeof body.apiBaseUrl === 'string') bot.apiBaseUrl = body.apiBaseUrl.trim();
    if (typeof body.apiModel === 'string') bot.apiModel = body.apiModel.trim();
    if (typeof body.apiKey === 'string') {
      if (body.clearApiKey) bot.apiKey = '';
      else if (body.apiKey.trim()) bot.apiKey = body.apiKey.trim();
    } else if (body.clearApiKey) {
      bot.apiKey = '';
    }
    saveState(state);
    const safeBot = sanitizePersonalAgent(bot);
    broadcast('bot_updated', { personalAgent: safeBot, botMessages: state.botMessages });
    return sendJson(res, 200, { personalAgent: safeBot });
  }

  if (method === 'POST' && path === '/api/bot/chat') {
    const body = await readJsonBody(req);
    const message = String(body.message || '').trim();
    if (!message) return sendJson(res, 400, { error: '请输入你想对主脑 Bot 说的话' });
    const agents = await refreshAgents();
    if ('mainlineId' in body && (body.mainlineId !== state.activeMainlineId ||
      body.stepId !== state.mainlines.find(m => m.id === state.activeMainlineId)?.steps.find(s => !s.done)?.id)) {
      return sendJson(res, 409, { error: '当前步骤已变化，请确认后重新发送' });
    }
    try {
      const out = await runPersonalAgentChat({
        state,
        agents,
        message,
        allowDispatch: typeof body.allowDispatch === 'boolean' ? body.allowDispatch : undefined,
        source: body.source === 'api' ? 'api' : 'ui',
        cwd: state.cwd || DEFAULT_CWD,
        createAndLaunchQuest,
        saveState,
        broadcast,
      });
      return sendJson(res, 200, {
        ok: true,
        ...out,
        personalAgent: sanitizePersonalAgent(state.personalAgent),
        botMessages: state.botMessages,
      });
    } catch (err) {
      return sendJson(res, 502, { error: err?.message || '主脑 Bot 响应失败' });
    }
  }

  if (method === 'POST' && path === '/api/bot/clear') {
    const body = await readJsonBody(req);
    state.botMessages = [
      ...(body.mainlineId ? state.botMessages.filter(m => m.mainlineId !== body.mainlineId) : []),
      {
        mainlineId: body.mainlineId,
        id: `bm-${randomUUID().slice(0, 8)}`,
        role: 'assistant',
        text: `已清空历史对话。我是「${state.personalAgent.name}」，随时告诉我你的新目标或需要派发给 CLI 的子任务。`,
        ts: Date.now(),
        backendUsed: 'system',
        source: 'ui',
        delegations: [],
      },
    ];
    saveState(state);
    broadcast('bot_updated', {
      personalAgent: sanitizePersonalAgent(state.personalAgent),
      botMessages: state.botMessages,
    });
    return sendJson(res, 200, { ok: true, botMessages: state.botMessages });
  }

  if (method === 'POST' && path === '/api/reset') {
    for (const ctrl of activeControllers.values()) {
      ctrl.abort();
    }
    activeControllers.clear();
    state = createSeedState(DEFAULT_CWD);
    syncMemoryAndSkillsToDisk(state);
    saveState(state);
    const agents = await refreshAgents();
    const safeState = sanitizeStateForClient(state);
    broadcast('snapshot', { state: safeState, agents, presets: PRESET_MAINLINES });
    return sendJson(res, 200, { state: safeState, agents });
  }

  return sendJson(res, 404, { error: 'API 路由不存在' });
}

function serveStatic(req, res, url) {
  if (!existsSync(DIST_DIR)) {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('QuietSea frontend not built yet. Run `npm run build` first.');
    return;
  }

  let safePath = normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.(\/|\\|$))+/, '');
  if (safePath === '/' || safePath === '') safePath = '/index.html';

  let fullPath = join(DIST_DIR, safePath);
  if (!existsSync(fullPath) || statSync(fullPath).isDirectory()) {
    fullPath = join(DIST_DIR, 'index.html');
  }

  const ext = extname(fullPath);
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': contentType });
  res.end(readFileSync(fullPath));
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || `${HOST}:${PORT}`}`);
  try {
    if (url.pathname.startsWith('/api/')) {
      await handleApi(req, res, url);
    } else {
      serveStatic(req, res, url);
    }
  } catch (err) {
    console.error('[QuietSea] error:', err);
    if (!res.headersSent) {
      sendJson(res, 500, { error: err?.message || '服务内部错误' });
    }
  }
});

// Optional combined dev mode: `node server/index.mjs --dev` spawns Vite dev server too
let viteProc = null;
if (process.argv.includes('--dev')) {
  viteProc = spawn(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['vite'], {
    stdio: 'inherit',
    cwd: process.cwd(),
  });
  process.on('exit', () => {
    try {
      viteProc?.kill();
    } catch {}
  });
}

server.listen(PORT, HOST, async () => {
  cachedAgents = await detectAgents(getActiveCounts());
  startDailyScheduler({
    state,
    cwd: DEFAULT_CWD,
    detectAgents: () => detectAgents(getActiveCounts()),
    saveState,
    broadcast,
  });
  const summary = cachedAgents
    .map((a) => `${a.emoji} ${a.id}:${a.available ? a.version || 'ok' : 'missing'}`)
    .join(' | ');
  console.log(`\n🌊 QuietSea 静界服务已启动 → http://${HOST}:${PORT}`);
  console.log(`   已探测本地 Agent: ${summary}`);
  console.log(`   ⏰ 每日 Memory & Skills 定时更新: ${state.automation.enabled ? state.automation.dailyTime : '已关闭'} (${state.automation.agent})\n`);
});
