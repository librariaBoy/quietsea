import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  Map as MapIcon,
  Fish,
  Send,
  Waves,
  Sparkles,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Search,
  Brain,
  Inbox,
  Home,
  Plus,
  Circle,
  FileText,
  Clock,
  Lock,
  Zap,
  RefreshCw,
  GitBranch,
  LayoutList,
  Network,
  Target,
} from 'lucide-react';
import { OceanCanvas } from './components/OceanCanvas';
import { HomeView } from './components/HomeView';
import { ThemeSwitcher, useTheme } from './components/ThemeSwitcher';
import { type PresetMainline } from './components/MainlinePanel';
import { QuestDrawer } from './components/QuestDrawer';
import { KnowledgeMapModal } from './components/KnowledgeMapModal';
import { MemorySkillsModal } from './components/MemorySkillsModal';
import { PersonalAgentModal } from './components/PersonalAgentModal';
import { ProgressSwimlane } from './components/ProgressSwimlane';
import { ProgressMindmap } from './components/ProgressMindmap';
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

type NavView = 'home' | 'today' | 'quests' | 'progress' | 'bot' | 'memory' | 'ocean';
type ProgressMode = 'swimlane' | 'mindmap';
type QuestFilter = 'all' | 'active' | 'waiting' | 'mastered';

function formatTimer(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export default function App() {
  const [state, setState] = useState<AppState | null>(null);
  const [agents, setAgents] = useState<AgentInfo[]>([]);
  const [presets, setPresets] = useState<PresetMainline[]>([]);
  const [connected, setConnected] = useState(false);

  // Theme
  const { theme, setTheme } = useTheme();

  // Simple top-level navigation
  const [view, setView] = useState<NavView>('home');
  const [progressMode, setProgressMode] = useState<ProgressMode>('mindmap');
  const [questFilter, setQuestFilter] = useState<QuestFilter>('all');
  const [selectedQuestId, setSelectedQuestId] = useState<string | null>(null);
  const [mapOpen, setMapOpen] = useState(false);
  const [toast, setToast] = useState<{ text: string; tone?: 'gold' | 'info' | 'warn' } | null>(null);
  const [burstSeq, setBurstSeq] = useState(0);

  // Planner on Today view
  const [showPlanner, setShowPlanner] = useState(false);
  const [goalInput, setGoalInput] = useState('');
  const [planMinutes, setPlanMinutes] = useState(90);
  const [planTrack, setPlanTrack] = useState<TaskTrack>('study');
  const [planAgent, setPlanAgent] = useState<AgentId>('pi');
  const [planning, setPlanning] = useState(false);
  const [editingNoteStepId, setEditingNoteStepId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState('');

  // Dispatch form
  const [questionInput, setQuestionInput] = useState('');
  const [selectedAgent, setSelectedAgent] = useState<AgentId>('pi');
  const [exploreMode, setExploreMode] = useState<ExploreMode>('knowledge');
  const [dispatching, setDispatching] = useState(false);
  const [botSending, setBotSending] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  // Focus timer
  const [timerDurationMin, setTimerDurationMin] = useState(25);
  const [remainingSec, setRemainingSec] = useState(25 * 60);
  const [timerRunning, setTimerRunning] = useState(false);
  const unsyncedFocusRef = useRef(0);

  // Ambient sound
  const [ambienceOn, setAmbienceOn] = useState(false);

  // Local mic noise monitor
  const noise = useNoiseMonitor();

  const showToast = useCallback((text: string, tone: 'gold' | 'info' | 'warn' = 'info') => {
    setToast({ text, tone });
    window.setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 3600);
  }, []);

  // Cmd/Ctrl+K jumps to Today dispatch box
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setView('today');
        window.setTimeout(() => inputRef.current?.focus(), 40);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // SSE live updates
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

  // Focus timer tick + sync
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
        showToast(
          `专注完成 +35 XP${cNames.length ? ` · 解锁 ${cNames.join('、')}` : ''}`,
          'gold',
        );
      }
    } catch {
      // ignore transient offline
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

  // Actions
  const openQuestInInbox = useCallback((questId: string) => {
    setSelectedQuestId(questId);
    setView('quests');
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
      showToast(`已派 ${AGENT_CREATURE_META[agent].emoji} ${AGENT_CREATURE_META[agent].name} 后台探索，请安心继续主线`, 'info');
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
        showToast(data.error || '生成主线失败', 'warn');
        return;
      }
      oceanAudio.playChime('step');
      setShowPlanner(false);
      setGoalInput('');
      showToast(`已切换到主线「${data.mainline.title}」`, 'info');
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
      const biomeNames = (data.reward.newlyUnlockedBiomes || []).map(
        (b: OceanState['biome']) => BIOME_META[b]?.name,
      );
      showToast(
        `验收通过 +${data.reward.xp} XP · +${data.reward.pearls} 珍珠${
          biomeNames.length ? ` · 解锁海域：${biomeNames.join('、')}` : ''
        }`,
        'gold',
      );
    }
    return data;
  };

  const handleHint = async (id: string) => {
    const res = await fetch(`/api/quests/${id}/challenge/hint`, { method: 'POST' });
    if (!res.ok) return null;
    return (await res.json()).hint;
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
      showToast(data.error || '副本合并失败', 'warn');
      return;
    }
    setBurstSeq((b) => b + 1);
    oceanAudio.playChime('chest');
    const qTrack = (data.quest?.track || activeMainline?.track || 'study') as TaskTrack;
    const label = TRACK_MECHANISM_META[qTrack].mergedLabel;
    showToast(
      `${label}${data.reward ? ` · +${data.reward.xp} XP · +${data.reward.pearls} 珍珠` : ''}${
        data.memoryAdded ? ' · 已写入 MEMORY.md' : ''
      }`,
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
      showToast('已重新检测本地 CLI', 'info');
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

  const activeMainline = useMemo(() => {
    if (!state) return null;
    return state.mainlines.find((m) => m.id === state.activeMainlineId) || state.mainlines[0] || null;
  }, [state]);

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
    if (questFilter === 'active') {
      return list.filter((q) => q.status === 'queued' || q.status === 'working' || q.status === 'tool_use' || q.status === 'error');
    }
    if (questFilter === 'waiting') return list.filter((q) => q.status === 'waiting_challenge');
    if (questFilter === 'mastered') return list.filter((q) => q.status === 'mastered');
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

  const availableAgentsCount = agents.filter((a) => a.available).length;
  const steps = activeMainline?.steps || [];
  const doneCount = steps.filter((s) => s.done).length;
  const stepPct = steps.length ? Math.round((doneCount / steps.length) * 100) : 0;
  const curTrack: TaskTrack = activeMainline?.track || 'study';
  const trackMeta = TRACK_META[curTrack];
  const mech = TRACK_MECHANISM_META[curTrack];
  const trackPresets = presets.filter((p) => !p.track || p.track === planTrack);
  const focusMins = Math.floor(state.ocean.focusSecondsTotal / 60);

  return (
    <div className="workspace-shell">
      {/* Slim Calm Sidebar */}
      <aside className="sidebar">
        <div className="sb-brand">
          <div className="sb-brand-row">
            <span className="sb-brand-logo">🌊</span>
            <span className="sb-brand-name">静界</span>
            <span className="sb-brand-en">QuietSea</span>
          </div>
          <div className="sb-status">
            <span className={`sb-dot ${connected ? 'on' : 'off'}`} />
            <span>{availableAgentsCount}/3 本地 CLI 在线</span>
          </div>
        </div>

        <nav className="sb-nav" aria-label="主导航">
          <button
            type="button"
            className={`sb-item ${view === 'home' ? 'active' : ''}`}
            onClick={() => setView('home')}
          >
            <Home size={16} />
            <span>首页</span>
          </button>

          <button
            type="button"
            className={`sb-item ${view === 'today' ? 'active' : ''}`}
            onClick={() => setView('today')}
          >
            <Target size={16} />
            <span>专注台</span>
          </button>

          <button
            type="button"
            className={`sb-item ${view === 'quests' ? 'active' : ''}`}
            onClick={() => setView('quests')}
          >
            <Inbox size={16} />
            <span>任务箱</span>
            {(waitingQuests.length > 0 || runningQuests.length > 0) && (
              <span className="sb-badge">
                {waitingQuests.length > 0 ? waitingQuests.length : `${runningQuests.length}…`}
              </span>
            )}
          </button>

          <button
            type="button"
            className={`sb-item ${view === 'progress' ? 'active' : ''}`}
            onClick={() => setView('progress')}
          >
            <GitBranch size={16} />
            <span>进度全景</span>
          </button>

          <button
            type="button"
            className={`sb-item ${view === 'bot' ? 'active' : ''}`}
            onClick={() => setView('bot')}
          >
            <span className="sb-emoji">{state.personalAgent?.avatar || '🐋'}</span>
            <span>主脑 Bot</span>
          </button>

          <button
            type="button"
            className={`sb-item ${view === 'memory' ? 'active' : ''}`}
            onClick={() => setView('memory')}
          >
            <Brain size={16} />
            <span>记忆技能</span>
            {state.automation?.isRunning ? (
              <Loader2 size={12} className="spin ml-auto" />
            ) : state.automation?.enabled ? (
              <span className="sb-mini-dot ml-auto" title="每日定时更新已开启" />
            ) : null}
          </button>

          <button
            type="button"
            className={`sb-item ${view === 'ocean' ? 'active' : ''}`}
            onClick={() => setView('ocean')}
          >
            <Fish size={16} />
            <span>海洋生态</span>
          </button>
        </nav>

        {/* Pinned Focus & Noise Controls */}
        <div className="sb-footer">
          <div className="sb-timer-card">
            <div className="sbt-top">
              <span className="sbt-label">专注计时</span>
              <select
                className="sbt-select"
                value={timerDurationMin}
                onChange={(e) => {
                  const m = Number(e.target.value);
                  setTimerDurationMin(m);
                  setRemainingSec(m * 60);
                  setTimerRunning(false);
                }}
              >
                <option value={1}>1m</option>
                <option value={10}>10m</option>
                <option value={25}>25m</option>
                <option value={45}>45m</option>
              </select>
            </div>
            <div className="sbt-controls">
              <span className="sbt-time">{formatTimer(remainingSec)}</span>
              <button
                type="button"
                className="sbt-btn primary"
                onClick={() => setTimerRunning((v) => !v)}
                aria-label={timerRunning ? '暂停专注' : '开始专注'}
              >
                {timerRunning ? <Pause size={13} /> : <Play size={13} />}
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
                <RotateCcw size={12} />
              </button>
            </div>
          </div>

          <div className="sb-quick-row">
            <button
              type="button"
              className={`sb-icon-pill ${noise.enabled ? 'on' : ''}`}
              onClick={noise.toggle}
              title="本地麦克风音量检测（不录音）"
            >
              {noise.enabled ? <Mic size={13} /> : <MicOff size={13} />}
              <span>{noise.noiseState === 'noisy' ? '偏吵' : noise.enabled ? '收音' : '静音'}</span>
            </button>
            <button
              type="button"
              className={`sb-icon-pill ${ambienceOn ? 'on' : ''}`}
              onClick={toggleAmbience}
              title="海浪白噪音"
            >
              {ambienceOn ? <Volume2 size={13} /> : <VolumeX size={13} />}
              <span>海浪</span>
            </button>
          </div>

          <ThemeSwitcher theme={theme} onChange={setTheme} />
        </div>
      </aside>

      {/* Main Content Workspace */}
      <main className={`main-stage ${view === 'ocean' ? 'is-ocean' : ''}`}>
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

        {/* ========== VIEW 0: HOME OVERVIEW (Personal Plans & Panorama) ========== */}
        {view === 'home' && (
          <HomeView
            state={state}
            agents={agents}
            noiseState={noise.noiseState}
            noiseLevel={noise.level}
            burstSeq={burstSeq}
            onSelectMainline={(id) => void handleSelectMainline(id)}
            onToggleStep={(mlId, stepId) => void handleToggleStep(mlId, stepId)}
            onSelectQuest={openQuestInInbox}
            onNavigate={(nextView) => setView(nextView)}
            onStartNewPlan={() => {
              setView('today');
              setShowPlanner(true);
            }}
          />
        )}

        {/* ========== VIEW 1: TODAY (Simple 1-2-3 Focus Desk) ========== */}
        {view === 'today' && (
          <div className="today-container">
            {/* Compact Living Ocean Window */}
            <div className="ocean-window">
              <OceanCanvas
                variant="banner"
                ocean={state.ocean}
                agents={agents}
                quests={state.quests}
                noiseState={noise.noiseState}
                noiseLevel={noise.level}
                burstSeq={burstSeq}
                selectedQuestId={null}
                onSelectQuest={openQuestInInbox}
              />
              <div className="ow-overlay-left">
                <div className="ow-tagline">让好奇心自由探索，让注意力留在主线</div>
                <div className="ow-stats">
                  <span>{BIOME_META[state.ocean.biome].name}</span>
                  <span>·</span>
                  <span>{state.ocean.xp} XP</span>
                  <span>·</span>
                  <span>{state.ocean.pearls} 珍珠</span>
                  <span>·</span>
                  <span>专注 {focusMins} 分钟</span>
                </div>
              </div>
              <div className="ow-overlay-right">
                <button
                  type="button"
                  className="ow-btn"
                  onClick={() => {
                    setProgressMode('mindmap');
                    setView('progress');
                  }}
                >
                  <MapIcon size={13} />
                  <span>{mech.mapTitle}</span>
                </button>
              </div>
              {noise.noiseState === 'noisy' && (
                <div className="ow-noise-note">海域有点吵，鱼群已躲进珊瑚礁…</div>
              )}
            </div>

            {/* Clean Two-Column Workbench */}
            <div className="today-grid">
              {/* Column 1: Mainline Task Card */}
              <section className="surface-card today-card">
                <div className="tc-head">
                  <div>
                    <div className="tc-step-label">
                      <span>第一步 · {mech.mainline}</span>
                      <span
                        className="track-chip-xs"
                        style={{ color: trackMeta.accent, background: trackMeta.softBg }}
                      >
                        {trackMeta.emoji} {trackMeta.label}
                      </span>
                    </div>
                    {state.mainlines.length > 1 && !showPlanner ? (
                      <select
                        className="tc-title-select"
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
                      <h2 className="tc-title">{activeMainline?.title || '尚未设定主线'}</h2>
                    )}
                  </div>
                  <button
                    type="button"
                    className="ghost-btn-sm"
                    onClick={() => setShowPlanner((v) => !v)}
                  >
                    <Plus size={13} />
                    <span>{showPlanner ? '返回' : '新建'}</span>
                  </button>
                </div>

                {showPlanner ? (
                  <div className="inline-planner">
                    <div className="track-switch-row">
                      {(['study', 'project', 'research'] as TaskTrack[]).map((tr) => {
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
                            {tm.emoji} {tr === 'study' ? '学习' : tr === 'project' ? '项目' : '科研'}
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
                        className="primary-btn-sm"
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
                        <span>{planning ? '拆解中…' : 'AI 拆解'}</span>
                      </button>
                    </div>
                  </div>
                ) : activeMainline ? (
                  <>
                    <div className="progress-block">
                      <div className="progress-meta">
                        <span>进度 {doneCount}/{steps.length}</span>
                        <span className="progress-time">
                          <Clock size={11} />
                          共 {activeMainline.totalMinutes} 分钟
                        </span>
                      </div>
                      <div className="progress-track">
                        <div className="progress-fill" style={{ width: `${stepPct}%` }} />
                      </div>
                    </div>

                    <div className="simple-steps">
                      {steps.map((step, idx) => {
                        const isEditing = editingNoteStepId === step.id;
                        return (
                          <div key={step.id} className={`simple-step ${step.done ? 'done' : ''}`}>
                            <button
                              type="button"
                              className="step-check"
                              onClick={() => void handleToggleStep(activeMainline.id, step.id)}
                            >
                              {step.done ? (
                                <CheckCircle2 size={18} className="check-icon-done" />
                              ) : (
                                <Circle size={18} className="check-icon-todo" />
                              )}
                            </button>
                            <div className="ss-body">
                              <div className="ss-title-row">
                                <span className="ss-title">
                                  {idx + 1}. {step.title}
                                </span>
                                <span className="step-min">{step.durationMin}m</span>
                              </div>
                              <p className="ss-desc">{step.description}</p>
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
                                  <span>{step.note || '记一句笔记'}</span>
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </>
                ) : null}
              </section>

              {/* Column 2: Single Clear Background Dispatch + Waiting Chests */}
              <div className="today-right-stack">
                <section className="surface-card today-card">
                  <div className="tc-step-label">
                    第二步 · {mech.dispatch}（{mech.quest}）
                  </div>
                  <form
                    className="clean-dispatch-form"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void handleDispatch(questionInput);
                    }}
                  >
                    <textarea
                      ref={inputRef}
                      rows={3}
                      className="clean-textarea"
                      placeholder={mech.questPlaceholder}
                      value={questionInput}
                      onChange={(e) => setQuestionInput(e.target.value)}
                      onKeyDown={(e) => {
                        if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                          e.preventDefault();
                          void handleDispatch(questionInput);
                        }
                      }}
                    />
                    <div className="cdf-toolbar">
                      <div className="agent-pills">
                        {(['pi', 'omp', 'codex'] as AgentId[]).map((aid) => {
                          const meta = AGENT_CREATURE_META[aid];
                          const info = agents.find((a) => a.id === aid);
                          const active = selectedAgent === aid;
                          return (
                            <button
                              key={aid}
                              type="button"
                              disabled={info && !info.available}
                              className={`agent-pill ${active ? 'active' : ''}`}
                              style={active ? { borderColor: meta.accent, background: meta.softBg } : undefined}
                              onClick={() => setSelectedAgent(aid)}
                            >
                              <span>{meta.emoji}</span>
                              <span>{meta.name}</span>
                            </button>
                          );
                        })}
                      </div>
                      <button
                        type="button"
                        className={`mode-chip ${exploreMode === 'readonly' ? 'on' : ''}`}
                        onClick={() => setExploreMode((m) => (m === 'knowledge' ? 'readonly' : 'knowledge'))}
                        title="只读工具会真实查看当前项目文件"
                      >
                        <Search size={12} />
                        <span>{exploreMode === 'readonly' ? '只读查代码' : '知识探索'}</span>
                      </button>
                      <button
                        type="submit"
                        className="primary-btn-sm ml-auto"
                        disabled={dispatching || !questionInput.trim()}
                      >
                        {dispatching ? <Loader2 size={13} className="spin" /> : <Send size={13} />}
                        <span>派发探索</span>
                      </button>
                    </div>
                  </form>

                  {/* Recommended side-quests */}
                  {activeMainline && activeMainline.suggestedQuests.length > 0 && (
                    <div className="quick-sug-block">
                      <div className="qs-label">或一键派发本主线推荐问题：</div>
                      <div className="qs-list">
                        {activeMainline.suggestedQuests.map((sq) => {
                          const meta = AGENT_CREATURE_META[sq.recommendedAgent];
                          const existing = sq.dispatchedQuestId
                            ? state.quests.find((q) => q.id === sq.dispatchedQuestId)
                            : undefined;
                          return (
                            <button
                              key={sq.id}
                              type="button"
                              className="qs-row"
                              onClick={() => {
                                if (existing) openQuestInInbox(existing.id);
                                else void handleDispatch(sq.question, sq.recommendedAgent, sq.recommendedMode || 'knowledge', sq.id);
                              }}
                            >
                              <span className="qs-text">
                                {sq.recommendedMode === 'readonly' && (
                                  <span className="readonly-mini-tag">只读</span>
                                )}
                                {sq.question}
                              </span>
                              <span className="qs-cta" style={{ color: existing?.status === 'waiting_challenge' ? 'var(--gold)' : meta.accent }}>
                                {existing
                                  ? existing.status === 'waiting_challenge'
                                    ? '待验收'
                                    : existing.status === 'mastered'
                                    ? '已掌握'
                                    : '查看'
                                  : `派 ${meta.emoji} ${meta.name}`}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </section>

                {/* Step 3: Live Progress & Waiting Chests */}
                <section className="surface-card today-card">
                  <div className="tc-head compact">
                    <div className="tc-step-label">
                      第三步 · 查收{mech.chest}与{mech.verify}（{waitingQuests.length} 待验收 · {runningQuests.length} 进行中）
                    </div>
                    <button
                      type="button"
                      className="link-btn"
                      onClick={() => setView('quests')}
                    >
                      查看全部 →
                    </button>
                  </div>

                  {state.quests.length === 0 ? (
                    <div className="simple-empty">暂无后台任务，派一个疑问试试看。</div>
                  ) : (
                    <div className="compact-quest-list">
                      {state.quests.slice(0, 4).map((q) => {
                        const meta = AGENT_CREATURE_META[q.agent];
                        const isRun = q.status === 'queued' || q.status === 'working' || q.status === 'tool_use';
                        return (
                          <button
                            key={q.id}
                            type="button"
                            className={`cq-row status-${q.status}`}
                            onClick={() => openQuestInInbox(q.id)}
                          >
                            <span className="cq-emoji">{meta.emoji}</span>
                            <div className="cq-body">
                              <div className="cq-q">
                                {q.delegatedBy && <span className="dock-del-badge">主脑</span>}
                                {q.question}
                              </div>
                              <div className="cq-sub">
                                {isRun
                                  ? q.status === 'tool_use'
                                    ? `正在调用 ${q.toolName}`
                                    : `${meta.name} 探索中…`
                                  : q.status === 'waiting_challenge'
                                  ? '点击阅读笔记并完成知识验收'
                                  : q.status === 'mastered'
                                  ? '已掌握'
                                  : q.status === 'error'
                                  ? '遇到困难，点击重试'
                                  : '已取消'}
                              </div>
                            </div>
                            <span className={`status-pill pill-${q.merged ? 'merged' : q.status}`}>
                              {q.merged
                                ? '已合并'
                                : isRun
                                ? '探索中'
                                : q.status === 'waiting_challenge'
                                ? '待验收'
                                : q.status === 'mastered'
                                ? '已掌握'
                                : q.status === 'error'
                                ? '异常'
                                : '已取消'}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </section>
              </div>
            </div>
          </div>
        )}

        {/* ========== VIEW 2: QUESTS INBOX (Clean Master-Detail) ========== */}
        {view === 'quests' && (
          <div className="inbox-layout">
            <div className="inbox-list-col surface-card">
              <div className="il-head">
                <h2 className="il-title">任务箱</h2>
                <button type="button" className="ghost-btn-xs" onClick={() => setMapOpen(true)}>
                  <MapIcon size={12} />
                  <span>{mech.mapTitle}</span>
                </button>
              </div>
              <div className="il-filters">
                {(
                  [
                    ['all', '全部'],
                    ['waiting', `待验收 (${waitingQuests.length})`],
                    ['active', '进行中'],
                    ['mastered', '已掌握'],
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
                  <div className="simple-empty">该筛选下暂无任务</div>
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
                            {q.delegatedBy && <span className="dock-del-badge" style={{ marginLeft: 6 }}>主脑</span>}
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
                          <span>{q.mode === 'readonly' ? '只读工具' : '知识探索'}</span>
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
                  <p>左侧还没有任务。去「今天」派一个问题试试吧。</p>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ========== VIEW 2.5: PROGRESS LANDSCAPE (Swimlane vs Mindmap) ========== */}
        {view === 'progress' && (
          <div className="progress-page">
            <div className="progress-page-head">
              <div>
                <div className="rail-eyebrow">
                  {trackMeta.emoji} {trackMeta.label} · 进度对比视图
                </div>
                <h2 className="progress-page-title">
                  {activeMainline?.title || '进度全景'}
                </h2>
              </div>
              <div className="progress-mode-switch" role="tablist" aria-label="切换进度视图">
                <button
                  type="button"
                  role="tab"
                  aria-selected={progressMode === 'swimlane'}
                  className={`pms-btn ${progressMode === 'swimlane' ? 'active' : ''}`}
                  onClick={() => setProgressMode('swimlane')}
                >
                  <LayoutList size={14} />
                  <span>泳道图</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={progressMode === 'mindmap'}
                  className={`pms-btn ${progressMode === 'mindmap' ? 'active' : ''}`}
                  onClick={() => setProgressMode('mindmap')}
                >
                  <Network size={14} />
                  <span>思维导图全景</span>
                </button>
              </div>
            </div>

            <div className="progress-page-body">
              {progressMode === 'swimlane' ? (
                <ProgressSwimlane
                  mainline={activeMainline}
                  quests={state.quests}
                  agents={agents}
                  onSelectQuest={openQuestInInbox}
                  onToggleStep={(mlId, stepId) => void handleToggleStep(mlId, stepId)}
                />
              ) : (
                <ProgressMindmap
                  mainline={activeMainline}
                  quests={state.quests}
                  agents={agents}
                  onSelectQuest={openQuestInInbox}
                  onToggleStep={(mlId, stepId) => void handleToggleStep(mlId, stepId)}
                />
              )}
            </div>
          </div>
        )}

        {/* ========== VIEW 3: PERSONAL AGENT BOT (Full Page) ========== */}
        {view === 'bot' && state.personalAgent && (
          <div className="page-container">
            <PersonalAgentModal
              open
              inline
              onClose={() => setView('today')}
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
              onOpenQuest={openQuestInInbox}
            />
          </div>
        )}

        {/* ========== VIEW 4: MEMORY & SKILLS (Full Page) ========== */}
        {view === 'memory' && (
          <div className="page-container">
            <MemorySkillsModal
              open
              inline
              onClose={() => setView('today')}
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

        {/* ========== VIEW 5: OCEAN SANCTUARY (Calm Full View + Controls) ========== */}
        {view === 'ocean' && (
          <div className="sanctuary-view">
            <div className="sanctuary-canvas-wrap">
              <OceanCanvas
                variant="full"
                ocean={state.ocean}
                agents={agents}
                quests={state.quests}
                noiseState={noise.noiseState}
                noiseLevel={noise.level}
                burstSeq={burstSeq}
                selectedQuestId={selectedQuestId}
                onSelectQuest={openQuestInInbox}
              />
              {noise.noiseState === 'noisy' && (
                <div className="sanctuary-noise-banner">海域需要一点安静，鱼群已躲进珊瑚礁…</div>
              )}
            </div>

            <div className="sanctuary-panel">
              <div className="sp-stats-row">
                <div className="surface-card mini-kpi">
                  <span className="mk-num">{state.ocean.xp} XP</span>
                  <span className="mk-lbl">探索经验</span>
                </div>
                <div className="surface-card mini-kpi">
                  <span className="mk-num gold">{state.ocean.pearls}</span>
                  <span className="mk-lbl">珍珠</span>
                </div>
                <div className="surface-card mini-kpi">
                  <span className="mk-num aqua">{focusMins}m</span>
                  <span className="mk-lbl">累计专注</span>
                </div>
                <div className="surface-card mini-kpi">
                  <span className="mk-num jade">{state.ocean.repairedRuins}/5</span>
                  <span className="mk-lbl">海底遗迹</span>
                </div>
              </div>

              <div className="sanctuary-controls-grid">
                <div className="surface-card sc-box">
                  <div className="scb-title">环境音量互动（仅本地分析，不录音）</div>
                  <div className="noise-ctrl-row">
                    <button type="button" className="ghost-btn-sm" onClick={noise.toggle}>
                      {noise.enabled ? <Mic size={13} /> : <MicOff size={13} />}
                      <span>{noise.enabled ? '关闭麦克风' : '开启麦克风'}</span>
                    </button>
                    <button type="button" className="ghost-btn-sm" onClick={() => noise.simulateSpike('spike')}>
                      试探突响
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
                  <label className="threshold-inline">
                    <span>提醒阈值 {noise.threshold}</span>
                    <input
                      type="range"
                      min={20}
                      max={85}
                      value={noise.threshold}
                      onChange={(e) => noise.setThreshold(Number(e.target.value))}
                    />
                  </label>
                  {noise.error && <div className="pop-error">{noise.error}</div>}
                </div>

                <div className="surface-card sc-box">
                  <div className="scb-title-row">
                    <span className="scb-title">海域与图鉴</span>
                    <div className="sp-btn-group">
                      <button type="button" className="ghost-btn-xs" onClick={handleRefreshAgents}>
                        <RefreshCw size={11} />
                        <span>探测 CLI</span>
                      </button>
                      <button type="button" className="ghost-btn-xs" onClick={() => void handleDemoBoost()}>
                        <Zap size={11} />
                        <span>演示加速</span>
                      </button>
                      <button
                        type="button"
                        className="ghost-btn-xs"
                        onClick={() => {
                          if (window.confirm('重置为初始示例状态？')) void handleReset();
                        }}
                      >
                        <RotateCcw size={11} />
                        <span>重置</span>
                      </button>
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
                          <div className="biome-sub">
                            {unlocked ? b.subtitle : `${b.unlockXp} XP`}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="surface-card sc-box">
                <div className="scb-title">
                  海洋生物图鉴（已解锁 {state.ocean.unlockedCreatures.length}/{CREATURE_CATALOG.length}）
                </div>
                <div className="creature-grid-8">
                  {CREATURE_CATALOG.map((c) => {
                    const unlocked = state.ocean.unlockedCreatures.includes(c.id);
                    return (
                      <div key={c.id} className={`creature-tile ${unlocked ? 'unlocked' : 'locked'}`}>
                        <span className="ct-emoji">{unlocked ? c.emoji : '？'}</span>
                        <div className="ct-name">{unlocked ? c.name : '待发现'}</div>
                        <div className="ct-rule">{c.unlockRule}</div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        )}
      </main>

      <KnowledgeMapModal
        open={mapOpen}
        onClose={() => setMapOpen(false)}
        mainline={activeMainline}
        quests={state.quests}
        onSelectQuest={openQuestInInbox}
      />
    </div>
  );
}
