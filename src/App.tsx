import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Flag, ScanLine, Clock3, Check, Route, Lightbulb, MessageCircle, Bookmark, BookOpen, FlaskConical, Folder, LayoutDashboard,
  Play,
  Pause,
  RotateCcw,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  Send,
  Waves,
  Sparkles,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Brain,
  Inbox,
  Plus,
  FileText,
  Lock,
  Zap,
  RefreshCw,
  Settings,
  X,
  GitCommitHorizontal,
  Network,
} from 'lucide-react';
import { NightSea } from './components/NightSea';
import { OceanCanvas } from './components/OceanCanvas';

import { PersonalAgentModal } from './components/PersonalAgentModal';
import { ThemeSwitcher, useTheme } from './components/ThemeSwitcher';
import { PlanSwitcher } from './components/PlanSwitcher';
import { CustomSelect } from './components/CustomSelect';
import { MarkdownMath } from './components/MarkdownMath';
import { type PresetMainline } from './components/MainlinePanel';
import { useNoiseMonitor } from './hooks/useNoiseMonitor';
import { oceanAudio } from './audio/oceanAudio';
import type {
  AgentId,
  AgentInfo,
  AppState,
  AutomationConfig,
  ExploreMode,
  MainlineGoal,
  OceanState,
  PersonalAgentConfig,
  SideQuest,
  TaskTrack,
} from './types';
import {
  AGENT_CREATURE_META,
  BIOME_META,
  CREATURE_CATALOG,
  TRACK_MECHANISM_META,
  TRACK_META,
} from './types';

const QuestDrawer = React.lazy(() => import('./components/QuestDrawer').then(m => ({ default: m.QuestDrawer })));
const MemorySkillsModal = React.lazy(() => import('./components/MemorySkillsModal').then(m => ({ default: m.MemorySkillsModal })));
const ProgressMindmap = React.lazy(() => import('./components/ProgressMindmap').then(m => ({default:m.ProgressMindmap})));
const RoadmapProgress = React.lazy(() => import('./components/RoadmapProgress').then(m => ({default:m.RoadmapProgress})));

type NavView = 'plan' | 'explore' | 'archive';
type PlanVisual = 'roadmap' | 'mindmap';
type QuestFilter = 'all' | 'parked' | 'waiting' | 'active' | 'merged';

function formatTimer(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export default function App() {
  const { theme, setTheme } = useTheme();

  const [state, setState] = useState<AppState | null>(null);
  const [agents, setAgents] = useState<AgentInfo[]>([]);
  const [presets, setPresets] = useState<PresetMainline[]>([]);
  const [connected, setConnected] = useState(false);

  // Only 3 clear destinations
  const [view, setView] = useState<NavView>('plan');
  const [planVisual, setPlanVisual] = useState<PlanVisual>('roadmap');
  const [questFilter, setQuestFilter] = useState<QuestFilter>('all');
  const [selectedQuestId, setSelectedQuestId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; tone?: 'gold' | 'info' | 'warn' } | null>(null);
  const [burstSeq, setBurstSeq] = useState(0);

  // Unified right slide-over panel (eliminates page hopping!)
  const [sidePanel, setSidePanel] = useState<
    | null
    | { kind: 'bot' }
    | { kind: 'quest'; questId: string; fromBot?: boolean }
  >(null);

  // Unified input mode on Plan page: direct CLI OR Master Bot
  const [composerTarget, setComposerTarget] = useState<AgentId | 'bot'>('bot');

  // Lightweight utility overlays
  const [manual, setManual] = useState(false);
  const [manualSteps, setManualSteps] = useState('');
  const [savingIdea, setSavingIdea] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);
  const [plannerOpen, setPlannerOpen] = useState(false);
  const [oceanOpen, setOceanOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  // Planner form
  const [goalInput, setGoalInput] = useState('');
  const [planMinutes, setPlanMinutes] = useState(90);
  const [planTrack, setPlanTrack] = useState<TaskTrack>('study');
  const [planAgent, setPlanAgent] = useState<AgentId>('pi');
  const [planning, setPlanning] = useState(false);
  const [editingNoteStepId, setEditingNoteStepId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState('');

  // Quick dispatch bar & Knowledge Gatekeeper triage
  const [questionInput, setQuestionInput] = useState('');
  const [exploreMode, setExploreMode] = useState<ExploreMode>('knowledge');
  const [dispatching, setDispatching] = useState(false);
  const [triaging, setTriaging] = useState(false);
  const [latestTriage, setLatestTriage] = useState<{
    questId: string;
    question: string;
    verdict: 'essential' | 'defer' | 'park';
    verdictReason: string;
    minimalAnswer: string;
  } | null>(null);
  const [botSending, setBotSending] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  // Focus timer (synced live to homepage KPI + backend!)
  const [timerDurationMin, setTimerDurationMin] = useState(25);
  const [remainingSec, setRemainingSec] = useState(25 * 60);
  const [timerRunning, setTimerRunning] = useState(false);
  const [liveUnsyncedSec, setLiveUnsyncedSec] = useState(0);
  const unsyncedFocusRef = useRef(0);
  const [ambienceOn, setAmbienceOn] = useState(false);
  const noise = useNoiseMonitor();

  const showToast = useCallback((text: string, tone: 'gold' | 'info' | 'warn' = 'info') => {
    setToast({ text, tone });
    window.setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 3400);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setView('plan');
        setSidePanel(null);
        window.setTimeout(() => inputRef.current?.focus(), 40);
      } else if (e.key === 'Escape') {
        setMapOpen(false);
        setEditingNoteStepId(null);
        setPlannerOpen(false);
        setOceanOpen(false);
        setSidePanel(null);
        setSettingsOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Real-time SSE sync
  useEffect(() => {
    let es: EventSource | null = null;
    let retryTimer: number | null = null;
    let disposed = false;

    const connect = () => {
      if (disposed) return;
      es = new EventSource('/api/stream');
      es.onopen = () => setConnected(true);
      es.onerror = () => {
        setConnected(false);
        es?.close();
        if (!disposed) retryTimer = window.setTimeout(connect, 2200);
      };
      es.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === 'snapshot') {
            setState(msg.payload.state);
            setAgents(msg.payload.agents || []);
            setPresets(msg.payload.presets || []);
          } else if (msg.type === 'agents_updated') {
            setAgents(msg.payload || []);
          } else if (msg.type === 'ocean_updated') {
            setState((prev) => (prev ? { ...prev, ocean: msg.payload } : prev));
          } else if (msg.type === 'automation_updated') {
            const { automation, memories, skills } = msg.payload;
            setState((prev) => (prev ? { ...prev, automation, memories, skills } : prev));
          } else if (msg.type === 'bot_updated') {
            const { personalAgent, botMessages } = msg.payload;
            setState((prev) => (prev ? { ...prev, personalAgent, botMessages } : prev));
          } else if (msg.type === 'mainline_updated') {
            const { mainline, activeMainlineId } = msg.payload as {
              mainline: MainlineGoal;
              activeMainlineId: string;
            };
            setState((prev) => {
              if (!prev) return prev;
              const exists = prev.mainlines.some((m) => m.id === mainline.id);
              const nextMainlines = exists
                ? prev.mainlines.map((m) => (m.id === mainline.id ? mainline : m))
                : [mainline, ...prev.mainlines];
              return { ...prev, activeMainlineId, mainlines: nextMainlines };
            });
          } else if (msg.type === 'quest_updated') {
            const q = msg.payload as SideQuest;
            setState((prev) => {
              if (!prev) return prev;
              const exists = prev.quests.some((item) => item.id === q.id);
              const nextQuests = exists
                ? prev.quests.map((item) => (item.id === q.id ? q : item))
                : [q, ...prev.quests];
              return { ...prev, quests: nextQuests };
            });
          }
        } catch {
          // ignore malformed SSE chunk
        }
      };
    };

    connect();
    return () => {
      disposed = true;
      es?.close();
      if (retryTimer) clearTimeout(retryTimer);
    };
  }, []);

  const flushFocusTick = useCallback(async (seconds: number, completedSession = false) => {
    if (seconds <= 0 && !completedSession) return;
    try {
      const res = await fetch('/api/focus/tick', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ seconds, completedSession }),
      });
      if (res.ok && completedSession) {
        const data = await res.json();
        setBurstSeq((b) => b + 1);
        oceanAudio.playChime('chest');
        const cNames = (data.unlocks?.newlyUnlockedCreatures || [])
          .map((id: string) => CREATURE_CATALOG.find((c) => c.id === id)?.name)
          .filter(Boolean);
        showToast(`专注完成 +35 XP${cNames.length ? ` · 解锁 ${cNames.join('、')}` : ''}`, 'gold');
      }
    } catch {
      // ignore transient error
    }
  }, [showToast]);

  useEffect(() => {
    if (!timerRunning) return;
    // Count elapsed seconds even when a background tab throttles intervals.
    const start = Date.now();
    const initial = remainingSec;
    let counted = 0;
    const id = window.setInterval(() => {
      const elapsed = Math.min(initial, Math.floor((Date.now() - start) / 1000));
      if (elapsed <= counted) return;
      unsyncedFocusRef.current += elapsed - counted;
      counted = elapsed;
      const finished = elapsed >= initial;
      if (finished || unsyncedFocusRef.current >= 30) {
        void flushFocusTick(unsyncedFocusRef.current, finished);
        unsyncedFocusRef.current = 0;
        setLiveUnsyncedSec(0);
      } else {
        setLiveUnsyncedSec(unsyncedFocusRef.current);
      }
      if (finished) setTimerRunning(false);
      setRemainingSec(finished ? timerDurationMin * 60 : initial - elapsed);
    }, 250);
    return () => clearInterval(id);
  }, [timerRunning, timerDurationMin, flushFocusTick, state?.activeMainlineId]);

  const toggleAmbience = () => {
    if (ambienceOn) {
      oceanAudio.stopAmbience();
      setAmbienceOn(false);
    } else {
      oceanAudio.startAmbience();
      setAmbienceOn(true);
    }
  };

  // Stay on the current page! Open quest right in the unified slide-over drawer (or inline in 探索).
  const openQuest = useCallback(
    (questId: string, fromBot = false) => {
      setSelectedQuestId(questId);
      setOceanOpen(false);
      if (view === 'explore') {
        setSidePanel(fromBot ? { kind: 'quest', questId, fromBot: true } : null);
      } else {
        setSidePanel({ kind: 'quest', questId, fromBot });
      }
    },
    [view],
  );

  const openBotDrawer = useCallback(() => {
    setOceanOpen(false);
    setSidePanel({ kind: 'bot' });
  }, []);

  const handleDispatch = async (
    question: string,
    agent: AgentId,
    mode: ExploreMode = exploreMode,
    suggestedId?: string,
  ) => {
    const clean = question.trim();
    if (!clean || dispatching) return;
    setDispatching(true);
    try {
      const res = await fetch('/api/quests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: clean,
          agent,
          mode,
          mainlineId: state?.activeMainlineId,
          parentStepId: current?.id,
          suggestedId: suggestedId || undispatchedSuggestions.find(q => q.question === clean)?.id,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || '派发失败', 'warn');
        return;
      }
      oceanAudio.playChime('dispatch');
      setQuestionInput('');
      showToast(`已派 ${AGENT_CREATURE_META[agent].emoji} ${AGENT_CREATURE_META[agent].name} 后台探索`, 'info');
    } catch {
      showToast('无法连接本地服务', 'warn');
    } finally {
      setDispatching(false);
    }
  };

  const handlePlanMainline = async (payload: {
    goal?: string;
    totalMinutes?: number;
    agent?: AgentId;
    track?: TaskTrack;
    presetId?: string;
    steps?: string[];
  }) => {
    setPlanning(true);
    try {
      const res = await fetch('/api/mainlines/plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || '创建失败', 'warn');
        return;
      }
      oceanAudio.playChime('step');
      setPlannerOpen(false);
      setGoalInput('');
      setManualSteps('');
      setView('plan');
      showToast(`已切换至「${data.mainline.title}」`, 'info');
    } catch {
      showToast('规划请求失败', 'warn');
    } finally {
      setPlanning(false);
    }
  };

  const handleSelectMainline = async (id: string) => {
    try {
      const res = await fetch(`/api/mainlines/${id}/select`, { method: 'POST' });
      if (!res.ok) throw new Error();
    } catch { showToast('切换失败，请检查本地服务', 'warn'); }
  };

  const handleToggleStep = async (mlId: string, stepId: string, done?: boolean, note?: string) => {
    try {
      const res = await fetch(`/api/mainlines/${mlId}/steps/${stepId}/toggle`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ done, note }),
      });
      if (res.ok) {
        const data = await res.json();
        setEditingNoteStepId(null);
        if (note !== undefined && done === undefined) showToast('笔记已保存');
        if (data.reward) {
          setBurstSeq((b) => b + 1);
          oceanAudio.playChime(data.reward.mainlineCompleted ? 'chest' : 'step');
          showToast(
            data.reward.mainlineCompleted
              ? `主线完成！+${data.reward.xp} XP · 星斑蝠鲼已解锁`
              : `完成一步 +${data.reward.xp} XP`,
            data.reward.mainlineCompleted ? 'gold' : 'info',
          );
        }
      } else throw new Error();
    } catch { showToast('步骤更新失败，请重试','warn'); }
  };

  const handleCancelQuest = async (id: string) => {
    await fetch(`/api/quests/${id}/cancel`, { method: 'POST' });
    showToast('已召回伙伴', 'info');
  };

  const handleRetryQuest = async (id: string, agent: AgentId) => {
    await fetch(`/api/quests/${id}/retry`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ agent }),
    });
    oceanAudio.playChime('dispatch');
    showToast(`已重新派给 ${AGENT_CREATURE_META[agent].name}`, 'info');
  };

  const handleAnswerChallenge = async (id: string, optionIndex: number) => {
    const res = await fetch(`/api/quests/${id}/challenge/answer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ optionIndex }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (data.correct && data.reward) {
      setBurstSeq((b) => b + 1);
      oceanAudio.playChime('chest');
      showToast(`验收通过 +${data.reward.xp} XP · +${data.reward.pearls} 珍珠`, 'gold');
    }
    return data;
  };

  const handleHint = async (id: string) => {
    const res = await fetch(`/api/quests/${id}/challenge/hint`, { method: 'POST' });
    return res.ok ? (await res.json()).hint : null;
  };

  const handleTriage = async (rawQuestion: string) => {
    const clean = rawQuestion.trim();
    if (!clean || triaging) return;
    setTriaging(true);
    try {
      const remMins = Math.max(1, Math.round(remainingSec / 60));
      const res = await fetch('/api/triage', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: clean,
          mode: exploreMode,
          mainlineId: state?.activeMainlineId,
          remainingMinutes: remMins,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(data.error || '守门员判断失败', 'warn');
        return;
      }
      setQuestionInput('');
      setLatestTriage({
        questId: data.quest.id,
        question: clean,
        verdict: data.verdict,
        verdictReason: data.verdictReason,
        minimalAnswer: data.minimalAnswer || '',
      });
      oceanAudio.playChime(data.verdict === 'essential' ? 'step' : 'dispatch');
      showToast(
        data.verdict === 'essential'
          ? '🔴 必须现在懂 · 已给出最小解释'
          : data.verdict === 'defer'
          ? '🟡 可以推迟 · 已静默转入后台整理'
          : '⚪ 偏离目标 · 已拦截至好奇心清单',
        'info',
      );
    } catch {
      showToast('无法连接本地 QuietSea 服务', 'warn');
    } finally {
      setTriaging(false);
    }
  };

  const handleExploreNow = async (id: string) => {
    const res = await fetch(`/api/quests/${id}/explore-now`, { method: 'POST' });
    if (res.ok) {
      oceanAudio.playChime('dispatch');
      showToast('已开始后台整理这个问题', 'info');
    }
  };

  const handleQuestSendMessage = async (
    id: string,
    message: string,
    agent: AgentId,
    mode: ExploreMode,
  ) => {
    const res = await fetch(`/api/quests/${id}/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message, agent, mode }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      showToast(err.error || '追问发送失败', 'warn');
    }
  };

  const handleRecall = async (id: string, recall: string) => {
    const res = await fetch(`/api/quests/${id}/recall`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ recall }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showToast(data.error || '闭卷复述评估失败', 'warn');
      return null;
    }
    const lv = data.evaluation?.masteryLevel;
    if (lv === 'solid') {
      setBurstSeq((b) => b + 1);
      oceanAudio.playChime('chest');
      showToast(`牢固掌握！${data.evaluation.score} 分 · 建议 ${data.evaluation.nextReviewDays} 天后复习`, 'gold');
    } else {
      showToast(
        `诊断完成：${data.evaluation.score} 分（${lv === 'partial' ? '初步掌握' : '仍薄弱'}）${
          data.recordedMisconception ? ' · 误区已记入记忆' : ''
        }`,
        'info',
      );
    }
    return data;
  };

  const handleExplain = async (id: string, optionIndex?: number) => {
    const res = await fetch(`/api/quests/${id}/explain`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ optionIndex }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      showToast(err.error || 'AI 讲解失败', 'warn');
      return null;
    }
    return (await res.json()).reply;
  };

  const handleMergeQuest = async (id: string, note: string) => {
    const res = await fetch(`/api/quests/${id}/merge`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ note, addToMemory: true }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showToast(data.error || '合并失败', 'warn');
      return;
    }
    setBurstSeq((b) => b + 1);
    oceanAudio.playChime('chest');
    const qTrack = (data.quest?.track || activeMainline?.track || 'study') as TaskTrack;
    showToast(
      `${TRACK_MECHANISM_META[qTrack].mergedLabel}${data.reward ? ` · +${data.reward.xp} XP` : ''}`,
      'gold',
    );
  };

  const handleSwitchBiome = async (biome: OceanState['biome']) => {
    await fetch('/api/ocean/biome', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ biome }),
    });
  };

  const handleRefreshAgents = async () => {
    const res = await fetch('/api/agents/status');
    if (res.ok) {
      const data = await res.json();
      setAgents(data.agents || []);
      showToast('已重新探测本地 CLI', 'info');
    }
  };

  const handleDemoBoost = async () => {
    const res = await fetch('/api/ocean/demo-boost', { method: 'POST' });
    if (res.ok) {
      setBurstSeq((b) => b + 1);
      oceanAudio.playChime('chest');
      showToast('演示加速：+10m 专注 / +95 XP', 'gold');
    }
  };

  const handleReset = async () => {
    const res = await fetch('/api/reset', { method: 'POST' });
    if (res.ok) {
      setSelectedQuestId(null);
      setSettingsOpen(false);
      showToast('已重置为初始示例数据', 'info');
    }
  };

  const handleSaveAutomationConfig = async (
    patch: Partial<Pick<AutomationConfig, 'enabled' | 'dailyTime' | 'agent' | 'tracks'>>,
  ) => {
    const res = await fetch('/api/automation/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (res.ok) showToast('定时设置已保存', 'info');
  };

  const handleRunDistillationNow = async (agent?: AgentId) => {
    const res = await fetch('/api/automation/run', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ agent }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showToast(data.error || '更新失败', 'warn');
      return;
    }
    setBurstSeq((b) => b + 1);
    oceanAudio.playChime('chest');
    showToast(`新增 ${data.runLog?.addedMemories ?? 0} 条记忆 · 更新 ${data.runLog?.updatedSkills ?? 0} 个 Skill`, 'gold');
  };

  const handleAddMemory = async (payload: {
    track: TaskTrack;
    title: string;
    content: string;
    tags: string;
  }) => {
    const res = await fetch('/api/memories', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (res.ok) showToast('已保存到 MEMORY.md', 'info');
  };

  const handleDeleteMemory = async (id: string) => {
    await fetch(`/api/memories/${id}`, { method: 'DELETE' });
  };

  const handleDeleteSkill = async (id: string) => {
    await fetch(`/api/skills/${id}`, { method: 'DELETE' });
  };

  const handleBotSendChat = async (message: string, allowDispatch: boolean) => {
    setBotSending(true);
    try {
      const res = await fetch('/api/bot/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message, allowDispatch, source: 'ui', mainlineId: state?.activeMainlineId, stepId: current?.id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(data.error || '主脑响应失败', 'warn');
        return;
      }
      const count = data.delegatedQuests?.length || 0;
      if (count > 0) {
        oceanAudio.playChime('dispatch');
        showToast(`主脑已自动派发 ${count} 个子任务`, 'gold');
      }
    } catch {
      showToast('主脑请求异常', 'warn');
    } finally {
      setBotSending(false);
    }
  };

  const handleBotSaveConfig = async (
    patch: Partial<PersonalAgentConfig> & { apiKey?: string; clearApiKey?: boolean },
  ) => {
    const res = await fetch('/api/bot/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (res.ok) showToast('Bot 配置已保存', 'info');
  };

  const handleBotClearChat = async () => {
    await fetch('/api/bot/clear', { method: 'POST', body: JSON.stringify({ mainlineId: activeMainline?.id }) });
  };

  const activeMainline = useMemo(
    () => state?.mainlines.find((m) => m.id === state.activeMainlineId) || state?.mainlines[0] || null,
    [state],
  );

  const steps = activeMainline?.steps || [];
  const current = steps.find(step => !step.done);
  const done = steps.filter(step => step.done).length;
  const percent = steps.length ? Math.round(done / steps.length * 100) : 0;
  const editing = steps.find(step => step.id === editingNoteStepId);
  const editStep = (step: MainlineGoal['steps'][number]) => {
    setEditingNoteStepId(step.id);
    setNoteDraft(step.note || '');
  };
  const resetClock = useCallback(() => {
    setTimerRunning(false);
    setRemainingSec(timerDurationMin * 60);
    void flushFocusTick(unsyncedFocusRef.current);
    unsyncedFocusRef.current = 0;
    setLiveUnsyncedSec(0);
  }, [timerDurationMin, flushFocusTick]);
  useEffect(resetClock, [current?.id, activeMainline?.id, resetClock]);
  useEffect(() => { setQuestionInput(''); setEditingNoteStepId(null); }, [activeMainline?.id]);

  const parkIdea = async (text: string, removeId?: string) => {
    if (savingIdea || !activeMainline) return false;
    setSavingIdea(true);
    try {
      const res = await fetch(`/api/mainlines/${activeMainline.id}/ideas`, {
        method: 'POST', body: JSON.stringify({ text, removeId, stepId: current?.id }),
      });
      if (!res.ok) throw new Error();
      showToast(removeId ? '已移除' : '已暂存到这条主线，稍后再探索');
      return true;
    } catch {
      showToast('暂存更新失败，请重试', 'warn');
      return false;
    } finally { setSavingIdea(false); }
  };

  const waitingQuests = useMemo(
    () => (state?.quests || []).filter((q) => q.status === 'waiting_challenge'),
    [state],
  );
  const runningQuests = useMemo(
    () =>
      (state?.quests || []).filter(
        (q) => q.status === 'queued' || q.status === 'working' || q.status === 'tool_use',
      ),
    [state],
  );

  const parkedQuests = useMemo(
    () => (state?.quests || []).filter((q) => q.status === 'parked'),
    [state],
  );

  const filteredQuests = useMemo(() => {
    const list = state?.quests || [];
    if (questFilter === 'parked') return list.filter((q) => q.status === 'parked');
    if (questFilter === 'waiting') return list.filter((q) => q.status === 'waiting_challenge');
    if (questFilter === 'active') {
      return list.filter((q) => ['queued', 'working', 'tool_use', 'error'].includes(q.status));
    }
    if (questFilter === 'merged') return list.filter((q) => q.merged);
    return list;
  }, [state, questFilter]);

  const activeQuest = useMemo(() => {
    if (!state) return null;
    if (selectedQuestId) {
      const found = state.quests.find((q) => q.id === selectedQuestId);
      if (found) return found;
    }
    return filteredQuests[0] || state.quests[0] || null;
  }, [state, selectedQuestId, filteredQuests]);

  if (!state) {
    return (
      <div className="loading-screen">
        <Waves size={26} className="pulse-icon" />
        <p>正在打开静界 QuietSea…</p>
      </div>
    );
  }

  const curTrack: TaskTrack = activeMainline?.track || 'study';
  const trackMeta = TRACK_META[curTrack];

  const trackPresets = presets.filter((p) => !p.track || p.track === planTrack);
  const totalFocusSecLive = state.ocean.focusSecondsTotal + liveUnsyncedSec;
  const focusMins = Math.floor(totalFocusSecLive / 60);
  const focusSecsRem = totalFocusSecLive % 60;
  const focusDisplay = focusMins > 0 ? `${focusMins} 分钟` : `${focusSecsRem} 秒`;
  const onlineCli = agents.filter((a) => a.available).length;
  const undispatchedSuggestions = (activeMainline?.suggestedQuests || []).filter(
    (s) => !s.dispatchedQuestId,
  );

  return (
    <div className="v2-shell">
      {/* ========== Minimal Calm Sidebar (3 tabs only) ========== */}
      <aside className="v2-sidebar">
        <div className="sea-brand"><Waves size={28}/>QuietSea</div>
        <nav className="sb-nav" aria-label="主导航">
          <button
            type="button"
            className={`sb-item ${view === 'plan' ? 'active' : ''}`}
            onClick={() => setView('plan')}
          >
            <LayoutDashboard size={17} />
            <span>工作区</span>
          </button>

          <button
            type="button"
            className={`sb-item ${view === 'explore' ? 'active' : ''}`}
            onClick={() => setView('explore')}
          >
            <Inbox size={16} />
            <span>探索任务</span>
            {(waitingQuests.length > 0 || runningQuests.length > 0) && (
              <span className="sb-badge">
                {waitingQuests.length > 0 ? waitingQuests.length : `${runningQuests.length}…`}
              </span>
            )}
          </button>

          <button
            type="button"
            className={`sb-item ${view === 'archive' ? 'active' : ''}`}
            onClick={() => setView('archive')}
          >
            <Brain size={16} />
            <span>知识沉淀</span>
            {state.automation?.isRunning ? (
              <Loader2 size={12} className="spin ml-auto" />
            ) : state.automation?.enabled ? (
              <span className="sb-mini-dot ml-auto" title={`每日 ${state.automation.dailyTime} 自动更新`} />
            ) : null}
          </button>
          <button className="sb-item" onClick={openBotDrawer}><MessageCircle size={17}/><span>主脑对话</span></button>
        </nav>
        <div className="my-plans">
          <div>我的主线<button aria-label="添加主线" onClick={() => setPlannerOpen(true)}><Plus size={16}/></button></div>
          {state.mainlines.map(m => <button key={m.id} title={m.title} className={m.id===activeMainline?.id?'chosen':''}
            onClick={() => {setView('plan');void handleSelectMainline(m.id)}}>
            {m.track==='project'?<Folder size={16}/>:m.track==='research'?<FlaskConical size={16}/>:<BookOpen size={16}/>}
            <span>{m.title}</span>
          </button>)}
        </div>

        <div className="sb-footer">
          {/* Calm ambient ocean micro-window (click to open Sanctuary & Mic controls) */}
          <button
            type="button"
            className="ocean-mini-card"
            onClick={() => setOceanOpen(true)}
            title="打开海洋生态与环境音量"
          >
            <OceanCanvas
              variant="micro"
              ocean={state.ocean}
              agents={agents}
              quests={state.quests}
              noiseState={noise.noiseState}
              noiseLevel={noise.level}
              burstSeq={burstSeq}
              selectedQuestId={null}
              onSelectQuest={() => setOceanOpen(true)}
            />
            <div className="omc-overlay">
              <span className="omc-xp">{state.ocean.xp} XP</span>
              <span className="omc-biome">
                {noise.noiseState === 'noisy' ? '偏吵' : BIOME_META[state.ocean.biome].name}
              </span>
            </div>
          </button>

          {timerRunning && <button className="sb-item" onClick={() => setView('plan')}><Clock3 size={16}/>{formatTimer(remainingSec)} · 返回专注</button>}
          <ThemeSwitcher theme={theme} onChange={setTheme} />

          <div className="sb-bottom-actions">
            <button
              type="button"
              className={`sb-micro-btn ${noise.enabled ? 'on' : ''}`}
              onClick={noise.toggle}
              title="本地麦克风检测（不录音）"
            >
              {noise.enabled ? <Mic size={13} /> : <MicOff size={13} />}
              <span>{noise.enabled ? '收音' : '静音'}</span>
            </button>
            <span className="sb-status"><span className={`sb-dot ${connected?'on':'off'}`}/>{connected ? onlineCli+' 在线':'离线'}</span>
            <button
              type="button"
              className="sb-micro-btn icon-only"
              onClick={() => setSettingsOpen(true)}
              title="设置与 CLI 状态"
              aria-label="设置与 CLI 状态"
            >
              <Settings size={13} />
            </button>
          </div>
        </div>
      </aside>

      {/* ========== Clean Single-Focus Main Stage ========== */}
      <main className={`v2-main ${view === 'explore' || view === 'archive' ? 'locked-scroll' : ''}`}>
        {toast && (
          <div className={`toast-banner tone-${toast.tone || 'info'}`}>
            {toast.tone === 'gold' ? (
              <Sparkles size={14} />
            ) : toast.tone === 'warn' ? (
              <AlertCircle size={14} />
            ) : (
              <CheckCircle2 size={14} />
            )}
            <span>{toast.text}</span>
          </div>
        )}

        {/* ===== TAB 1: 计划 (Home + Mainline Progress + Quick Dispatch) ===== */}
        {view === 'plan' && (
          <div className="plan-page workspace">
            <header className="work-head">
              <h1>个人工作区</h1>
              <button className="plain mobile-settings" onClick={() => setSettingsOpen(true)} aria-label="偏好设置"><Settings size={16}/></button>
              <button className="plain" onClick={toggleAmbience} title="海浪白噪音">
                {ambienceOn ? <Volume2 size={17}/> : <VolumeX size={17}/>} 海浪声
              </button>
              <button className="outline" onClick={() => setPlannerOpen(true)}><Plus size={16}/>新建主线</button>
            </header>
            <section className="voyage">
              <NightSea/>
              <div className="voyage-copy">
                <div className="voyage-type"><Flag size={15}/> 当前主线 <i/> {trackMeta.label}</div>
                <PlanSwitcher plans={state.mainlines} activePlan={activeMainline}
                  onSelect={id => void handleSelectMainline(id)} onCreateNew={() => setPlannerOpen(true)}/>
                <div className="journey"><div><div style={{width: percent + '%'}}/></div><b>{percent}%</b></div>
                <div className="voyage-detail">
                  已完成 {done} / {steps.length} 步　·　累计专注 <b>{focusDisplay}</b>　·　已拦截 {parkedQuests.length} 个　·　待验收 {waitingQuests.length} 个
                </div>
              </div>
            </section>

            <div className="work-grid">
              <section className="work-card now">
                <div className="work-label"><ScanLine size={19}/>当前专注
                  {current && <span className="duration"><Clock3 size={14}/>预计 {current.durationMin} 分钟</span>}
                </div>
                {current && activeMainline ? <>
                  <h2>{current.title}</h2>
                  <p>{current.description || '写下这一步的完成标准，结束时对照检查。'}</p>
                  <div className="clock-row">
                    <button className="time" onClick={() => setSettingsOpen(true)} title="调整专注时长">{formatTimer(remainingSec)}</button>
                    <button className="solid" onClick={() => {
                      if (timerRunning) {
                        void flushFocusTick(unsyncedFocusRef.current);
                        unsyncedFocusRef.current = 0;
                        setLiveUnsyncedSec(0);
                      }
                      setTimerRunning(v => !v);
                    }}>
                      {timerRunning ? <Pause size={15} fill="currentColor"/> : <Play size={15} fill="currentColor"/>}
                      {timerRunning ? '暂停专注' : remainingSec < timerDurationMin*60 ? '继续专注' : '开始专注'}
                    </button>
                    <button className="plain" aria-label="重置专注" onClick={resetClock}><RotateCcw size={17}/></button>
                    <span className="focus-acc-pill" title="已同步至首页与海洋生态">
                      累计专注 {focusDisplay}
                    </span>
                  </div>
                  <div className="bottom-line">
                    <button className="plain note-link" onClick={() => editStep(current)}>
                      <FileText size={16}/><span>{current.note || '记录进展'}</span>
                    </button>
                    <button className="outline" onClick={() => void handleToggleStep(activeMainline.id,current.id,true)}>
                      <Check size={16}/>完成此步
                    </button>
                  </div>
                </> : <>
                  <h2>{activeMainline ? '主线已完成' : '从一个明确的目标开始'}</h2>
                  <p>{activeMainline ? '回顾步骤笔记，整理暂存的想法，再决定下一条主线。' : '选择模板或自己列出步骤。'}</p>
                  <button className="solid" onClick={() => setPlannerOpen(true)}><Plus size={15}/>新建主线</button>
                </>}
              </section>
              <section className="work-card route">
                <div className="work-label"><Route size={19}/>主线路径
                  <button className="plain" onClick={() => setMapOpen(true)}><Network size={15}/>查看全图</button>
                </div>
                {steps.map((step,i) => <button key={step.id} className={'waypoint '+(step.done?'past':current===step?'present':'')} onClick={() => editStep(step)}>
                  <span>{step.done ? <Check size={14} strokeWidth={3}/> : i+1}</span>
                  <strong>{step.title}</strong>
                  <small>{current===step?'进行中':step.durationMin+' min'}</small>
                </button>)}
                {!steps.length && <p>创建计划后，这里会显示你的步骤。</p>}
              </section>
            </div>

            <section className="work-card capture">
              <div className="work-label">
                <Lightbulb size={19}/>防套娃守门员
                <span className="muted">先判断现在值不值得问，避免越学越偏</span>
                <button className="plain" onClick={openBotDrawer}><MessageCircle size={16}/>主脑对话</button>
              </div>
              <form className="capture-form" onSubmit={e => {
                e.preventDefault();
                if (!questionInput.trim()) return;
                void handleTriage(questionInput);
              }}>
                <input
                  ref={inputRef}
                  placeholder="冒出疑问了？输入后让 QuietSea 判断「必须懂 / 可推迟 / 先跳过」…"
                  value={questionInput}
                  maxLength={2000}
                  onChange={e => setQuestionInput(e.target.value)}
                />
                <button
                  type="button"
                  className="plain park"
                  disabled={!activeMainline || savingIdea || !questionInput.trim()}
                  onClick={async () => { if (await parkIdea(questionInput)) setQuestionInput(''); }}
                  title="不调用 AI，直接先记下稍后再看"
                >
                  <Bookmark size={15}/>仅暂存
                </button>
                <button className="solid" disabled={triaging || !questionInput.trim()}>
                  {triaging ? <Loader2 size={15} className="spin"/> : <Sparkles size={15}/>}
                  {triaging ? '判断中…' : '先判优先级'}
                </button>
              </form>

              {latestTriage && (
                <div className={`triage-result-card v-${latestTriage.verdict}`}>
                  <div className="trc-head">
                    <span className="trc-badge">
                      {latestTriage.verdict === 'essential'
                        ? '🔴 必须现在懂 · 最小必要解释'
                        : latestTriage.verdict === 'defer'
                        ? '🟡 可以推迟 · 已静默转入后台'
                        : '⚪ 偏离目标 · 已拦截暂存'}
                    </span>
                    <button
                      type="button"
                      className="plain"
                      onClick={() => openQuest(latestTriage.questId)}
                    >
                      查看详情 →
                    </button>
                  </div>
                  <div className="trc-q">问题：{latestTriage.question}</div>
                  <div className="trc-reason">{latestTriage.verdictReason}</div>
                  {latestTriage.minimalAnswer && (
                    <div className="markdown-body trc-answer">
                      <MarkdownMath>{latestTriage.minimalAnswer}</MarkdownMath>
                    </div>
                  )}
                </div>
              )}

              {activeMainline?.ideas?.map(idea => <div className="idea" key={idea.id}>
                <Bookmark size={14}/><span>{idea.text}</span><small>{steps.find(s => s.id===idea.stepId)?.title}</small>
                <button className="plain" onClick={() => {setQuestionInput(idea.text);inputRef.current?.focus()}}>填入</button>
                <button className="plain" aria-label="移除想法" onClick={() => void parkIdea('',idea.id)}><X size={15}/></button>
              </div>)}

              <details className="adv-dispatch-details">
                <summary>高级：手动指定后台工具直接派发</summary>
                <div className="adv-dispatch-row">
                  <CustomSelect
                    ariaLabel="选择底层助手"
                    value={composerTarget}
                    onChange={(val) => setComposerTarget(val as AgentId | 'bot')}
                    options={[
                      { value: 'bot', label: '🐋 主脑自动分发' },
                      ...agents.map((a) => ({
                        value: a.id,
                        label: `${a.emoji} ${a.name}`,
                        disabled: !a.available,
                      })),
                    ]}
                  />
                  {composerTarget !== 'bot' && (
                    <button type="button" className="ghost-btn-xs" onClick={() => setExploreMode(m => m === 'readonly' ? 'knowledge' : 'readonly')}>
                      {exploreMode === 'readonly' ? '只读查代码' : '纯知识探索'}
                    </button>
                  )}
                  <button
                    type="button"
                    className="ghost-btn-sm"
                    disabled={dispatching || botSending || !questionInput.trim()}
                    onClick={() => {
                      const text = questionInput.trim();
                      if (!text) return;
                      if (composerTarget === 'bot') {
                        openBotDrawer();
                        void handleBotSendChat(text, state.personalAgent.autoDispatch);
                        setQuestionInput('');
                      } else {
                        void handleDispatch(text, composerTarget, exploreMode);
                      }
                    }}
                  >
                    <Send size={13}/>跳过守门员直接派发
                  </button>
                </div>
              </details>
            </section>
          </div>
        )}
        {/* ===== TAB 2: 探索 (Quest Inbox + Verification + Merge + Bot Trigger) ===== */}
        {view === 'explore' && (
          <React.Suspense fallback="正在载入探索任务…"><div className="inbox-layout">
            <div className="inbox-list-col surface-card">
              <div className="il-head">
                <h2 className="il-title">探索任务</h2>
                <button
                  type="button"
                  className="ghost-btn-xs"
                  onClick={openBotDrawer}
                  title="在右侧展开主脑 Bot 自动拆解并派发子任务"
                >
                  <span>{state.personalAgent?.avatar || '🐋'}</span>
                  <span>问主脑</span>
                </button>
              </div>
              <div className="il-filters">
                {(
                  [
                    ['all', '全部'],
                    ['parked', `已暂存 (${parkedQuests.length})`],
                    ['waiting', `待验收 (${waitingQuests.length})`],
                    ['active', '进行中'],
                    ['merged', '已合并'],
                  ] as Array<[QuestFilter, string]>
                ).map(([k, lbl]) => (
                  <button
                    key={k}
                    type="button"
                    className={`mini-pill ${questFilter === k ? 'active' : ''}`}
                    onClick={() => setQuestFilter(k)}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
              <div className="il-items">
                {filteredQuests.length === 0 ? (
                  <div className="simple-empty">该分类下暂无任务</div>
                ) : (
                  filteredQuests.map((q) => {
                    const meta = AGENT_CREATURE_META[q.agent];
                    const active = activeQuest?.id === q.id;
                    return (
                      <button
                        key={q.id}
                        type="button"
                        className={`il-item ${active ? 'active' : ''}`}
                        onClick={() => setSelectedQuestId(q.id)}
                      >
                        <div className="ili-top">
                          <span>
                            {meta.emoji} {meta.name}
                            {q.delegatedBy && <span className="dock-del-badge" style={{ marginLeft: 5 }}>主脑</span>}
                          </span>
                          <span className={`status-pill pill-${q.merged ? 'merged' : q.status}`}>
                            {q.merged
                              ? '已合并'
                              : q.status === 'parked'
                              ? '已暂存'
                              : q.status === 'waiting_challenge'
                              ? '待验收'
                              : q.status === 'mastered'
                              ? '已掌握'
                              : q.status === 'error'
                              ? '异常'
                              : q.status === 'cancelled'
                              ? '已取消'
                              : q.status === 'tool_use'
                              ? '工具'
                              : '探索中'}
                          </span>
                        </div>
                        <div className="ili-q">{q.question}</div>
                        <div className="ili-meta">
                          <span>{q.mode === 'readonly' ? '只读' : '知识'}</span>
                          {q.durationMs && <span>{(q.durationMs / 1000).toFixed(1)}s</span>}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            <div className="inbox-detail-col">
              {activeQuest ? (
                <QuestDrawer
                  inline
                  quest={activeQuest}
                  track={activeQuest.track || curTrack}
                  agents={agents}
                  onClose={() => setSelectedQuestId(null)}
                  onCancel={(id) => void handleCancelQuest(id)}
                  onRetry={(id, agent) => void handleRetryQuest(id, agent)}
                  onAnswer={handleAnswerChallenge}
                  onHint={handleHint}
                  onExplain={handleExplain}
                  onMerge={handleMergeQuest}
                  onRecall={handleRecall}
                  onExploreNow={handleExploreNow}
                  onSendMessage={handleQuestSendMessage}
                />
              ) : (
                <div className="surface-card empty-detail">
                  <p>去「工作区」的支线收集箱派发一个问题吧。</p>
                </div>
              )}
            </div>
          </div></React.Suspense>
        )}

        {/* ===== TAB 3: 沉淀 (Daily Memory & Skills) ===== */}
        {view === 'archive' && (
          <div className="page-container">
            <React.Suspense fallback="正在载入知识沉淀…">
            <MemorySkillsModal
              open
              inline
              onClose={() => setView('plan')}
              automation={state.automation}
              memories={state.memories || []}
              skills={state.skills || []}
              agents={agents}
              onSaveConfig={handleSaveAutomationConfig}
              onRunNow={handleRunDistillationNow}
              onAddMemory={handleAddMemory}
              onDeleteMemory={handleDeleteMemory}
              onDeleteSkill={handleDeleteSkill}
            />
            </React.Suspense>
          </div>
        )}
      </main>

      {mapOpen && <div className="modal-backdrop" onClick={() => setMapOpen(false)}>
        <div className="modal-card glass full-route" onClick={e => e.stopPropagation()}>
          <button className="icon-btn-sm" style={{float:'right'}} onClick={() => setMapOpen(false)} aria-label="关闭全图"><X size={16}/></button>
              <div className="progress-mode-switch" role="tablist" aria-label="切换进度视图">
                <button
                  type="button"
                  role="tab"
                  aria-selected={planVisual === 'roadmap'}
                  className={`pms-btn ${planVisual === 'roadmap' ? 'active' : ''}`}
                  onClick={() => setPlanVisual('roadmap')}
                >
                  <GitCommitHorizontal size={14} />
                  <span>进度路线</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={planVisual === 'mindmap'}
                  className={`pms-btn ${planVisual === 'mindmap' ? 'active' : ''}`}
                  onClick={() => setPlanVisual('mindmap')}
                >
                  <Network size={14} />
                  <span>思维导图</span>
                </button>
              </div>


            {/* Hero Progress Visualization */}
            <section className="plan-visual-section"><React.Suspense fallback="正在加载路线…">
              {planVisual === 'roadmap' ? (
                <RoadmapProgress
                  mainline={activeMainline}
                  quests={state.quests}
                  onSelectQuest={id => {setMapOpen(false);openQuest(id)}}
                  onToggleStep={(mlId, stepId) => void handleToggleStep(mlId, stepId)}
                />
              ) : (
                <ProgressMindmap
                  mainline={activeMainline}
                  quests={state.quests}
                  agents={agents}
                  onSelectQuest={id => {setMapOpen(false);openQuest(id)}}
                  onToggleStep={(mlId, stepId) => void handleToggleStep(mlId, stepId)}
                />
              )}
            </React.Suspense></section>


        </div>
      </div>}
      {editing && activeMainline && <div className="modal-backdrop" onClick={() => setEditingNoteStepId(null)}>
        <div className="modal-card compact-modal glass step-edit" onClick={e => e.stopPropagation()}>
          <div className="modal-head"><h2 className="modal-title">{editing.title}</h2>
            <button className="icon-btn-sm" onClick={() => setEditingNoteStepId(null)} aria-label="关闭笔记"><X size={16}/></button></div>
          <p>{editing.description}</p>
          <textarea autoFocus className="clean-textarea" rows={5} value={noteDraft} onChange={e => setNoteDraft(e.target.value)}
            placeholder="已经完成了什么？还有什么疑问？下次从哪里继续？"/>
          <div className="bottom-line">
            <button className="plain" onClick={() => void handleToggleStep(activeMainline.id,editing.id,!editing.done,noteDraft.trim())}>
              {editing.done?'重新打开此步':'保存并完成此步'}</button>
            <button className="solid" onClick={() => void handleToggleStep(activeMainline.id,editing.id,undefined,noteDraft.trim())}>保存笔记</button>
          </div>
        </div>
      </div>}
      {/* ===== LIGHTWEIGHT OVERLAY: 新建计划 ===== */}
      {plannerOpen && (
        <div className="modal-backdrop" onClick={() => setPlannerOpen(false)}>
          <div className="modal-card compact-modal glass" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <div>
                <div className="rail-eyebrow">新建主线计划</div>
                <h2 className="modal-title">选择模板或制定自己的计划</h2>
              </div>
              <button
                type="button"
                className="icon-btn-sm"
                onClick={() => setPlannerOpen(false)}
                aria-label="关闭新建计划"
              >
                <X size={16} />
              </button>
            </div>
            <div className="inline-planner">
              <div className="track-switch-row">
                {(['study', 'research', 'project'] as TaskTrack[]).map((tr) => {
                  const tm = TRACK_META[tr];
                  const active = planTrack === tr;
                  return (
                    <button
                      key={tr}
                      type="button"
                      className={`track-switch-btn ${active ? 'active' : ''}`}
                      style={active ? { color: tm.accent, borderColor: tm.accent, background: tm.softBg } : undefined}
                      onClick={() => setPlanTrack(tr)}
                    >
                      {tm.emoji} {tr === 'study' ? '学习' : tr === 'research' ? '科研' : '项目'}
                    </button>
                  );
                })}
              </div>

              <div className="preset-chips">
                {trackPresets.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className="preset-chip"
                    disabled={planning}
                    onClick={() => void handlePlanMainline({ presetId: p.id })}
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              <div className="minute-pills">
                <button className={`mini-pill ${!manual?'active':''}`} onClick={() => setManual(false)}>AI 拆解</button>
                <button className={`mini-pill ${manual?'active':''}`} onClick={() => setManual(true)}>手动列步骤</button>
              </div>
              <textarea
                rows={manual ? 2 : 3}
                className="clean-textarea"
                placeholder={TRACK_META[planTrack].placeholder}
                value={goalInput}
                onChange={(e) => setGoalInput(e.target.value)}
              />

              {manual && <textarea className="clean-textarea" rows={5} placeholder="每行一个可完成的步骤，最多 20 步" value={manualSteps} onChange={e => setManualSteps(e.target.value)}/>}
              <div className="planner-row">
                <div className="minute-pills">
                  {[60, 90, 120].map((m) => (
                    <button
                      key={m}
                      type="button"
                      className={`mini-pill ${planMinutes === m ? 'active' : ''}`}
                      onClick={() => setPlanMinutes(m)}
                    >
                      {m}m
                    </button>
                  ))}
                </div>
                {!manual && (
                  <CustomSelect
                    ariaLabel="选择拆解伙伴"
                    placement="top"
                    value={planAgent}
                    onChange={(val) => setPlanAgent(val as AgentId)}
                    options={agents.map((a) => ({
                      value: a.id,
                      label: `${a.emoji} ${a.name} 拆解`,
                      hint: a.available ? `v${a.version || 'ready'}` : '未安装',
                      disabled: !a.available,
                    }))}
                  />
                )}
                <button
                  type="button"
                  className="primary-btn-sm ml-auto"
                  disabled={planning || !goalInput.trim() || (manual && !manualSteps.trim())}
                  onClick={() =>
                    void handlePlanMainline({
                      goal: goalInput.trim(),
                      totalMinutes: planMinutes,
                      steps: manual ? manualSteps.split('\n') : undefined,
                      agent: planAgent,
                      track: planTrack,
                    })
                  }
                >
                  {planning ? <Loader2 size={13} className="spin" /> : <Sparkles size={13} />}
                  <span>{planning ? '创建中…' : manual ? '创建计划' : '生成计划'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ===== LIGHTWEIGHT OVERLAY: 海洋生态与环境音量 ===== */}
      {oceanOpen && (
        <div className="modal-backdrop" onClick={() => setOceanOpen(false)}>
          <div className="modal-card ocean-modal glass" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <div>
                <div className="rail-eyebrow">海洋生态与环境音</div>
                <h2 className="modal-title">
                  {BIOME_META[state.ocean.biome].name} · {state.ocean.xp} XP · 专注 {focusMins}m
                </h2>
              </div>
              <button
                type="button"
                className="icon-btn-sm"
                onClick={() => setOceanOpen(false)}
                aria-label="关闭海洋生态"
              >
                <X size={16} />
              </button>
            </div>

            <div className="sanctuary-canvas-wrap compact">
              <OceanCanvas
                variant="full"
                ocean={state.ocean}
                agents={agents}
                quests={state.quests}
                noiseState={noise.noiseState}
                noiseLevel={noise.level}
                burstSeq={burstSeq}
                selectedQuestId={selectedQuestId}
                onSelectQuest={openQuest}
              />
              {noise.noiseState === 'noisy' && (
                <div className="sanctuary-noise-banner">海域有点吵，鱼群已躲进珊瑚礁…</div>
              )}
            </div>

            <div className="ocean-modal-controls">
              <div className="noise-ctrl-row">
                <button type="button" className="ghost-btn-sm" onClick={noise.toggle}>
                  {noise.enabled ? <Mic size={13} /> : <MicOff size={13} />}
                  <span>{noise.enabled ? '关闭麦克风' : '开启麦克风（不录音）'}</span>
                </button>
                <button type="button" className="ghost-btn-sm" onClick={toggleAmbience}>
                  {ambienceOn ? <Volume2 size={13} /> : <VolumeX size={13} />}
                  <span>{ambienceOn ? '关闭海浪' : '海浪白噪音'}</span>
                </button>
                <button type="button" className="ghost-btn-sm" onClick={() => noise.simulateSpike('noisy')}>
                  模拟嘈杂
                </button>
                <div className="noise-bar-track wide">
                  <div
                    className={`noise-bar-fill state-${noise.noiseState}`}
                    style={{ width: `${Math.max(noise.enabled || noise.level > 0 ? 6 : 0, noise.level)}%` }}
                  />
                </div>
              </div>

              <div className="biome-grid">
                {(Object.keys(BIOME_META) as OceanState['biome'][]).map((bKey) => {
                  const b = BIOME_META[bKey];
                  const unlocked = state.ocean.unlockedBiomes.includes(bKey);
                  const active = state.ocean.biome === bKey;
                  return (
                    <button
                      key={bKey}
                      type="button"
                      disabled={!unlocked}
                      className={`biome-card biome-${bKey} ${active ? 'active' : ''}`}
                      onClick={() => void handleSwitchBiome(bKey)}
                    >
                      <div className="biome-name">
                        {!unlocked && <Lock size={11} />}
                        <span>{b.name}</span>
                      </div>
                      <div className="biome-sub">{unlocked ? b.subtitle : `${b.unlockXp} XP`}</div>
                    </button>
                  );
                })}
              </div>

              <div className="creature-grid-8">
                {CREATURE_CATALOG.map((c) => {
                  const unlocked = state.ocean.unlockedCreatures.includes(c.id);
                  return (
                    <div key={c.id} className={`creature-tile ${unlocked ? 'unlocked' : 'locked'}`}>
                      <span className="ct-emoji">{unlocked ? c.emoji : '？'}</span>
                      <div className="ct-name">{unlocked ? c.name : '待发现'}</div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ===== UNIFIED RIGHT SLIDE-OVER DRAWER (Bot ↔ Child Quest, zero page jumping!) ===== */}
      {sidePanel && (
        <div className="side-drawer-shell">
          <div className="side-drawer-backdrop" onClick={() => setSidePanel(null)} />
          <div className="side-drawer-panel" role="dialog" aria-label="详情侧栏">
            {sidePanel.kind === 'bot' && state.personalAgent ? (
              <PersonalAgentModal
                open
                inline
                onClose={() => setSidePanel(null)}
                bot={state.personalAgent}
                key={activeMainline?.id}
                legacyMessages={(state.botMessages || []).filter(m => !m.mainlineId)}
                onPark={parkIdea}
                onReturn={() => {setSidePanel(null);setView('plan');document.querySelector('.v2-main')?.scrollTo(0,0)}}
                messages={(state.botMessages || []).filter(m => m.mainlineId === activeMainline?.id)}
                agents={agents}
                quests={state.quests}
                activeMainline={activeMainline}
                memoriesCount={(state.memories || []).length}
                skillsCount={(state.skills || []).length}
                sending={botSending}
                onSendChat={handleBotSendChat}
                onSaveConfig={handleBotSaveConfig}
                onClearChat={handleBotClearChat}
                onOpenQuest={(qid) => setSidePanel({ kind: 'quest', questId: qid, fromBot: true })}
              />
            ) : sidePanel.kind === 'quest' ? (
              (() => {
                const q = state.quests.find((item) => item.id === sidePanel.questId) || null;
                return q ? (
                  <React.Suspense fallback="正在载入探索任务…"><QuestDrawer
                    inline
                    showClose
                    quest={q}
                    track={q.track || curTrack}
                    agents={agents}
                    onBack={sidePanel.fromBot ? () => setSidePanel({ kind: 'bot' }) : undefined}
                    backLabel="返回主脑"
                    onClose={() => setSidePanel(null)}
                    onCancel={(id) => void handleCancelQuest(id)}
                    onRetry={(id, agent) => void handleRetryQuest(id, agent)}
                    onAnswer={handleAnswerChallenge}
                    onHint={handleHint}
                    onExplain={handleExplain}
                    onMerge={handleMergeQuest}
                    onRecall={handleRecall}
                    onExploreNow={handleExploreNow}
                    onSendMessage={handleQuestSendMessage}
                  /></React.Suspense>
                ) : null;
              })()
            ) : null}
          </div>
        </div>
      )}

      {/* ===== LIGHTWEIGHT OVERLAY: 设置与 CLI 状态 ===== */}
      {settingsOpen && (
        <div className="modal-backdrop" onClick={() => setSettingsOpen(false)}>
          <div className="modal-card compact-modal glass" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <div>
                <div className="rail-eyebrow">系统设置</div>
                <h2 className="modal-title">CLI 伙伴与偏好</h2>
              </div>
              <button
                type="button"
                className="icon-btn-sm"
                onClick={() => setSettingsOpen(false)}
                aria-label="关闭设置"
              >
                <X size={16} />
              </button>
            </div>

            <div className="settings-stack">
              <div className="sc-field">
                <span>专注时长</span>
                <div className="minute-pills">
                  {[1, 10, 25, 45].map((m) => (
                    <button
                      key={m}
                      type="button"
                      className={`mini-pill ${timerDurationMin === m ? 'active' : ''}`}
                      onClick={() => {
                        setTimerDurationMin(m);
                        setRemainingSec(m * 60);
                        setTimerRunning(false);
                      }}
                    >
                      {m === 1 ? '1m 演示' : `${m}m`}
                    </button>
                  ))}
                </div>
              </div>

              <div className="sc-field">
                <div className="scb-title-row">
                  <span>本地 CLI 连接状态</span>
                  <button type="button" className="ghost-btn-xs" onClick={handleRefreshAgents}>
                    <RefreshCw size={11} />
                    <span>重新探测</span>
                  </button>
                </div>
                <div className="settings-cli-list">
                  {agents.map((a) => (
                    <div key={a.id} className="scli-row">
                      <span>{a.emoji} {a.name}</span>
                      <span className="scli-ver">
                        {a.available ? `v${a.version || 'ready'}` : '未安装'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="settings-actions">
                <button type="button" className="ghost-btn-sm" onClick={() => void handleDemoBoost()}>
                  <Zap size={13} />
                  <span>演示加速（+10m / +95 XP）</span>
                </button>
                <button
                  type="button"
                  className="ghost-btn-sm"
                  onClick={() => {
                    if (window.confirm('确认重置为初始示例数据？')) void handleReset();
                  }}
                >
                  <RotateCcw size={13} />
                  <span>重置示例</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
