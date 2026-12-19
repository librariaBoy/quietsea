import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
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
  Search,
  Brain,
  Inbox,
  Compass,
  Plus,
  Circle,
  FileText,
  Lock,
  Zap,
  RefreshCw,
  Settings,
  X,
  GitCommitHorizontal,
  Network,
} from 'lucide-react';
import { OceanCanvas } from './components/OceanCanvas';
import { RoadmapProgress } from './components/RoadmapProgress';
import { ProgressMindmap } from './components/ProgressMindmap';
import { QuestDrawer } from './components/QuestDrawer';
import { MemorySkillsModal } from './components/MemorySkillsModal';
import { PersonalAgentModal } from './components/PersonalAgentModal';
import { ThemeSwitcher, useTheme } from './components/ThemeSwitcher';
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

type NavView = 'plan' | 'explore' | 'archive';
type PlanVisual = 'roadmap' | 'mindmap';
type QuestFilter = 'all' | 'waiting' | 'active' | 'merged';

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
  const [composerTarget, setComposerTarget] = useState<AgentId | 'bot'>('pi');

  // Lightweight utility overlays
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

  // Quick dispatch bar
  const [questionInput, setQuestionInput] = useState('');
  const [selectedAgent, setSelectedAgent] = useState<AgentId>('pi');
  const [exploreMode, setExploreMode] = useState<ExploreMode>('knowledge');
  const [dispatching, setDispatching] = useState(false);
  const [botSending, setBotSending] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  // Focus timer
  const [timerDurationMin, setTimerDurationMin] = useState(25);
  const [remainingSec, setRemainingSec] = useState(25 * 60);
  const [timerRunning, setTimerRunning] = useState(false);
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
        window.setTimeout(() => inputRef.current?.focus(), 40);
      } else if (e.key === 'Escape') {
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
    const id = window.setInterval(() => {
      unsyncedFocusRef.current += 1;
      if (unsyncedFocusRef.current >= 30) {
        const chunk = unsyncedFocusRef.current;
        unsyncedFocusRef.current = 0;
        void flushFocusTick(chunk, false);
      }
      setRemainingSec((prev) => {
        if (prev <= 1) {
          setTimerRunning(false);
          const leftover = unsyncedFocusRef.current;
          unsyncedFocusRef.current = 0;
          void flushFocusTick(leftover, true);
          return timerDurationMin * 60;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [timerRunning, timerDurationMin, flushFocusTick]);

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
    agent: AgentId = selectedAgent,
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
          suggestedId,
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
      setView('plan');
      showToast(`已切换至「${data.mainline.title}」`, 'info');
    } catch {
      showToast('规划请求失败', 'warn');
    } finally {
      setPlanning(false);
    }
  };

  const handleSelectMainline = async (id: string) => {
    await fetch(`/api/mainlines/${id}/select`, { method: 'POST' });
  };

  const handleToggleStep = async (mlId: string, stepId: string, done?: boolean, note?: string) => {
    const res = await fetch(`/api/mainlines/${mlId}/steps/${stepId}/toggle`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ done, note }),
    });
    if (res.ok) {
      const data = await res.json();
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
    }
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
        body: JSON.stringify({ message, allowDispatch, source: 'ui' }),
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
    await fetch('/api/bot/clear', { method: 'POST' });
  };

  const activeMainline = useMemo(
    () => state?.mainlines.find((m) => m.id === state.activeMainlineId) || state?.mainlines[0] || null,
    [state],
  );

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

  const filteredQuests = useMemo(() => {
    const list = state?.quests || [];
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
  const mech = TRACK_MECHANISM_META[curTrack];
  const trackPresets = presets.filter((p) => !p.track || p.track === planTrack);
  const focusMins = Math.floor(state.ocean.focusSecondsTotal / 60);
  const onlineCli = agents.filter((a) => a.available).length;
  const undispatchedSuggestions = (activeMainline?.suggestedQuests || []).filter(
    (s) => !s.dispatchedQuestId,
  );

  return (
    <div className="v2-shell">
      {/* ========== Minimal Calm Sidebar (3 tabs only) ========== */}
      <aside className="v2-sidebar">
        <div className="sb-brand">
          <div className="sb-brand-row">
            <span className="sb-brand-logo">🌊</span>
            <span className="sb-brand-name">静界</span>
            <span className="sb-brand-en">QuietSea</span>
          </div>
          <div className="sb-status">
            <span className={`sb-dot ${connected ? 'on' : 'off'}`} />
            <span>{onlineCli}/3 CLI 在线</span>
          </div>
        </div>

        <nav className="sb-nav" aria-label="主导航">
          <button
            type="button"
            className={`sb-item ${view === 'plan' ? 'active' : ''}`}
            onClick={() => setView('plan')}
          >
            <Compass size={16} />
            <span>计划</span>
          </button>

          <button
            type="button"
            className={`sb-item ${view === 'explore' ? 'active' : ''}`}
            onClick={() => setView('explore')}
          >
            <Inbox size={16} />
            <span>探索</span>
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
            <span>沉淀</span>
            {state.automation?.isRunning ? (
              <Loader2 size={12} className="spin ml-auto" />
            ) : state.automation?.enabled ? (
              <span className="sb-mini-dot ml-auto" title={`每日 ${state.automation.dailyTime} 自动更新`} />
            ) : null}
          </button>
        </nav>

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

          {/* Compact Focus Timer */}
          <div className="sb-timer-row">
            <span className="sbt-time">{formatTimer(remainingSec)}</span>
            <button
              type="button"
              className="sbt-btn primary"
              onClick={() => setTimerRunning((v) => !v)}
              aria-label={timerRunning ? '暂停专注' : '开始专注'}
            >
              {timerRunning ? <Pause size={12} /> : <Play size={12} />}
            </button>
            <button
              type="button"
              className="sbt-btn"
              onClick={() => {
                setTimerRunning(false);
                setRemainingSec(timerDurationMin * 60);
                unsyncedFocusRef.current = 0;
              }}
              aria-label="重置专注"
            >
              <RotateCcw size={11} />
            </button>
          </div>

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
            <button
              type="button"
              className={`sb-micro-btn ${sidePanel?.kind === 'bot' ? 'on' : ''}`}
              onClick={openBotDrawer}
              title="在右侧展开主脑 Bot 对话与派发"
            >
              <span>{state.personalAgent?.avatar || '🐋'}</span>
              <span>主脑</span>
            </button>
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
          <div className="plan-page">
            {/* Calm minimal header */}
            <header className="plan-header">
              <div className="ph-left">
                <div className="ph-meta-row">
                  <span
                    className="track-chip-xs"
                    style={{ color: trackMeta.accent, background: trackMeta.softBg }}
                  >
                    {trackMeta.emoji} {trackMeta.label}
                  </span>
                  <span className="ph-slogan">让好奇心自由探索，让注意力留在主线</span>
                </div>
                <div className="ph-title-row">
                  {state.mainlines.length > 1 ? (
                    <select
                      className="ph-plan-select"
                      value={activeMainline?.id || ''}
                      onChange={(e) => void handleSelectMainline(e.target.value)}
                    >
                      {state.mainlines.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.title}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <h1 className="ph-title">{activeMainline?.title || '个人计划'}</h1>
                  )}
                  <button
                    type="button"
                    className="ghost-btn-sm"
                    onClick={() => setPlannerOpen(true)}
                  >
                    <Plus size={13} />
                    <span>新建计划</span>
                  </button>
                </div>
              </div>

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
            </header>

            {/* Hero Progress Visualization */}
            <section className="plan-visual-section">
              {planVisual === 'roadmap' ? (
                <RoadmapProgress
                  mainline={activeMainline}
                  quests={state.quests}
                  onSelectQuest={openQuest}
                  onToggleStep={(mlId, stepId) => void handleToggleStep(mlId, stepId)}
                />
              ) : (
                <ProgressMindmap
                  mainline={activeMainline}
                  quests={state.quests}
                  agents={agents}
                  onSelectQuest={openQuest}
                  onToggleStep={(mlId, stepId) => void handleToggleStep(mlId, stepId)}
                />
              )}
            </section>

            {/* Single Clean Omni Input Bar: Ask Master Bot OR Dispatch Directly to CLI */}
            <form
              className="v2-dispatch-bar surface-card"
              onSubmit={(e) => {
                e.preventDefault();
                const text = questionInput.trim();
                if (!text) return;
                if (composerTarget === 'bot') {
                  setQuestionInput('');
                  setSidePanel({ kind: 'bot' });
                  void handleBotSendChat(text, true);
                } else {
                  void handleDispatch(text, composerTarget, exploreMode);
                }
              }}
            >
              <div className="agent-pills">
                <button
                  type="button"
                  className={`agent-pill ${composerTarget === 'bot' ? 'active' : ''}`}
                  style={
                    composerTarget === 'bot'
                      ? { borderColor: 'var(--purple)', background: 'rgba(199, 146, 234, 0.16)' }
                      : undefined
                  }
                  onClick={() => setComposerTarget('bot')}
                  title="主脑会结合主线与记忆，自动拆解并派发子任务给 CLI"
                >
                  <span>{state.personalAgent?.avatar || '🐋'}</span>
                  <span>主脑</span>
                </button>
                {(['pi', 'omp', 'codex'] as AgentId[]).map((aid) => {
                  const meta = AGENT_CREATURE_META[aid];
                  const info = agents.find((a) => a.id === aid);
                  const active = composerTarget === aid;
                  return (
                    <button
                      key={aid}
                      type="button"
                      disabled={info && !info.available}
                      className={`agent-pill ${active ? 'active' : ''}`}
                      style={active ? { borderColor: meta.accent, background: meta.softBg } : undefined}
                      onClick={() => {
                        setComposerTarget(aid);
                        setSelectedAgent(aid);
                      }}
                    >
                      <span>{meta.emoji}</span>
                      <span>{meta.name}</span>
                    </button>
                  );
                })}
              </div>
              <input
                ref={inputRef}
                type="text"
                className="v2-dispatch-input"
                placeholder={
                  composerTarget === 'bot'
                    ? `直接对 ${state.personalAgent?.name || '主脑'} 提问，它会在右侧回复并自动派发子任务（⌘K）`
                    : mech.questPlaceholder
                }
                value={questionInput}
                onChange={(e) => setQuestionInput(e.target.value)}
              />
              {composerTarget !== 'bot' && (
                <button
                  type="button"
                  className={`mode-chip ${exploreMode === 'readonly' ? 'on' : ''}`}
                  onClick={() => setExploreMode((m) => (m === 'knowledge' ? 'readonly' : 'knowledge'))}
                  title="只读模式会真实查看当前项目文件"
                >
                  <Search size={12} />
                  <span>{exploreMode === 'readonly' ? '只读' : '知识'}</span>
                </button>
              )}
              <button
                type="submit"
                className="primary-btn-sm"
                disabled={(composerTarget === 'bot' ? botSending : dispatching) || !questionInput.trim()}
              >
                {(composerTarget === 'bot' ? botSending : dispatching) ? (
                  <Loader2 size={13} className="spin" />
                ) : (
                  <Send size={13} />
                )}
                <span>{composerTarget === 'bot' ? '发送' : '派发'}</span>
              </button>
            </form>

            {/* Optional subtle recommendation chips */}
            {undispatchedSuggestions.length > 0 && (
              <div className="v2-sug-row">
                <span className="v2-sug-label">推荐派发：</span>
                {undispatchedSuggestions.map((sq) => {
                  const meta = AGENT_CREATURE_META[sq.recommendedAgent];
                  return (
                    <button
                      key={sq.id}
                      type="button"
                      className="v2-sug-chip"
                      onClick={() =>
                        void handleDispatch(
                          sq.question,
                          sq.recommendedAgent,
                          sq.recommendedMode || 'knowledge',
                          sq.id,
                        )
                      }
                    >
                      <span>{meta.emoji}</span>
                      <span>{sq.question}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Concise Action Checklist for Current Mainline */}
            {activeMainline && (
              <section className="v2-steps-section surface-card">
                <div className="v2-sec-head">
                  <span className="v2-sec-title">{mech.mainline}清单</span>
                  <span className="v2-sec-hint">点击圆圈勾选进度 · 点击笔记记录结论</span>
                </div>
                <div className="v2-steps-list">
                  {activeMainline.steps.map((step, idx) => {
                    const isEditing = editingNoteStepId === step.id;
                    return (
                      <div key={step.id} className={`v2-step-row ${step.done ? 'done' : ''}`}>
                        <button
                          type="button"
                          className="step-check"
                          onClick={() => void handleToggleStep(activeMainline.id, step.id)}
                        >
                          {step.done ? (
                            <CheckCircle2 size={17} className="check-icon-done" />
                          ) : (
                            <Circle size={17} className="check-icon-todo" />
                          )}
                        </button>
                        <div className="v2-step-body">
                          <div className="v2-step-title-row">
                            <span className="v2-step-title">
                              {idx + 1}. {step.title}
                            </span>
                            <span className="step-min">{step.durationMin}m</span>
                          </div>
                          {isEditing ? (
                            <div className="note-editor">
                              <input
                                type="text"
                                autoFocus
                                value={noteDraft}
                                placeholder="记一句话收获…"
                                onChange={(e) => setNoteDraft(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    void handleToggleStep(activeMainline.id, step.id, step.done, noteDraft.trim());
                                    setEditingNoteStepId(null);
                                  } else if (e.key === 'Escape') {
                                    setEditingNoteStepId(null);
                                  }
                                }}
                              />
                              <button
                                type="button"
                                className="mini-save-btn"
                                onClick={() => {
                                  void handleToggleStep(activeMainline.id, step.id, step.done, noteDraft.trim());
                                  setEditingNoteStepId(null);
                                }}
                              >
                                保存
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              className="step-note-btn"
                              onClick={() => {
                                setEditingNoteStepId(step.id);
                                setNoteDraft(step.note || '');
                              }}
                            >
                              <FileText size={11} />
                              <span>{step.note || step.description}</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}
          </div>
        )}

        {/* ===== TAB 2: 探索 (Quest Inbox + Verification + Merge + Bot Trigger) ===== */}
        {view === 'explore' && (
          <div className="inbox-layout">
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
                />
              ) : (
                <div className="surface-card empty-detail">
                  <p>左侧还没有探索任务，去「计划」页派发一个问题吧。</p>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ===== TAB 3: 沉淀 (Daily Memory & Skills) ===== */}
        {view === 'archive' && (
          <div className="page-container">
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
          </div>
        )}
      </main>

      {/* ===== LIGHTWEIGHT OVERLAY: 新建计划 ===== */}
      {plannerOpen && (
        <div className="modal-backdrop" onClick={() => setPlannerOpen(false)}>
          <div className="modal-card compact-modal glass" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <div>
                <div className="rail-eyebrow">新建主线计划</div>
                <h2 className="modal-title">选择场景或让 AI 拆解</h2>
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

              <textarea
                rows={3}
                className="clean-textarea"
                placeholder={TRACK_META[planTrack].placeholder}
                value={goalInput}
                onChange={(e) => setGoalInput(e.target.value)}
              />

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
                <select
                  className="mini-select"
                  value={planAgent}
                  onChange={(e) => setPlanAgent(e.target.value as AgentId)}
                >
                  {agents.map((a) => (
                    <option key={a.id} value={a.id} disabled={!a.available}>
                      {a.emoji} {a.name} 拆解
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="primary-btn-sm ml-auto"
                  disabled={planning || !goalInput.trim()}
                  onClick={() =>
                    void handlePlanMainline({
                      goal: goalInput.trim(),
                      totalMinutes: planMinutes,
                      agent: planAgent,
                      track: planTrack,
                    })
                  }
                >
                  {planning ? <Loader2 size={13} className="spin" /> : <Sparkles size={13} />}
                  <span>{planning ? '拆解中…' : '生成计划'}</span>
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
                messages={state.botMessages || []}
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
                  <QuestDrawer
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
                  />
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
