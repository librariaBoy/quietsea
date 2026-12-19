import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Brain,
  CheckCircle2,
  Clock,
  Fish,
  Inbox,
  LayoutList,
  Network,
  Plus,
  Sparkles,
} from 'lucide-react';
import { OceanCanvas } from './OceanCanvas';
import { ProgressSwimlane } from './ProgressSwimlane';
import { ProgressMindmap } from './ProgressMindmap';
import type {
  AgentInfo,
  AppState,
  MainlineGoal,
  NoiseState,
  TaskTrack,
} from '../types';
import { BIOME_META, TRACK_MECHANISM_META, TRACK_META } from '../types';
import './HomeView.css';

export interface HomeViewProps {
  state: AppState;
  agents: AgentInfo[];
  noiseState: NoiseState;
  noiseLevel: number;
  burstSeq: number;
  onSelectMainline: (id: string) => void;
  onToggleStep: (mlId: string, stepId: string) => void;
  onSelectQuest: (questId: string) => void;
  onNavigate: (view: 'today' | 'quests' | 'progress' | 'bot' | 'memory' | 'ocean') => void;
  onStartNewPlan: () => void;
}

type PanoramaMode = 'swimlane' | 'mindmap';

export const HomeView: React.FC<HomeViewProps> = ({
  state,
  agents,
  noiseState,
  noiseLevel,
  burstSeq,
  onSelectMainline,
  onToggleStep,
  onSelectQuest,
  onNavigate,
  onStartNewPlan,
}) => {
  const [panoramaMode, setPanoramaMode] = useState<PanoramaMode>('mindmap');
  const [trackFilter, setTrackFilter] = useState<'all' | TaskTrack>('all');

  const activeMainline = useMemo<MainlineGoal | null>(
    () => state.mainlines.find((m) => m.id === state.activeMainlineId) || state.mainlines[0] || null,
    [state.mainlines, state.activeMainlineId],
  );

  const curTrack: TaskTrack = activeMainline?.track || 'study';
  const mech = TRACK_MECHANISM_META[curTrack];

  const filteredPlans = useMemo(
    () =>
      trackFilter === 'all'
        ? state.mainlines
        : state.mainlines.filter((m) => (m.track || 'study') === trackFilter),
    [state.mainlines, trackFilter],
  );

  const activeSteps = activeMainline?.steps || [];
  const activeDone = activeSteps.filter((s) => s.done).length;
  const activePct = activeSteps.length ? Math.round((activeDone / activeSteps.length) * 100) : 0;

  const waitingCount = state.quests.filter((q) => q.status === 'waiting_challenge').length;
  const runningCount = state.quests.filter((q) =>
    ['queued', 'working', 'tool_use'].includes(q.status),
  ).length;
  const focusMins = Math.floor(state.ocean.focusSecondsTotal / 60);
  const onlineCli = agents.filter((a) => a.available).length;

  const hour = new Date().getHours();
  const greeting = hour < 12 ? '早安' : hour < 18 ? '下午好' : '晚上好';

  return (
    <div className="home-view">
      {/* Hero Banner with Subtle Live Ocean */}
      <section className="home-hero">
        <div className="home-hero-ocean">
          <OceanCanvas
            variant="banner"
            ocean={state.ocean}
            agents={agents}
            quests={state.quests}
            noiseState={noiseState}
            noiseLevel={noiseLevel}
            burstSeq={burstSeq}
            selectedQuestId={null}
            onSelectQuest={onSelectQuest}
          />
          <div className="home-hero-scrim" />
          <div className="home-hero-content">
            <div className="hh-text">
              <div className="hh-eyebrow">
                {greeting} · {BIOME_META[state.ocean.biome].name} · {onlineCli}/3 CLI 在线
              </div>
              <h1 className="hh-title">让好奇心自由探索，让注意力留在主线</h1>
              <p className="hh-sub">
                统一管理你的学习目标、科研课题与个人项目，后台派发 Pi / OMP / Codex 并行探索，沉淀每日 Memory &amp; Skills。
              </p>
            </div>
            <div className="hh-actions">
              <button
                type="button"
                className="hh-btn-primary"
                onClick={() => onNavigate('today')}
              >
                <span>进入专注台</span>
                <ArrowRight size={14} />
              </button>
              <button
                type="button"
                className="hh-btn-secondary"
                onClick={onStartNewPlan}
              >
                <Plus size={14} />
                <span>新建计划</span>
              </button>
              <button
                type="button"
                className="hh-btn-secondary"
                onClick={() => onNavigate('bot')}
              >
                <span>{state.personalAgent?.avatar || '🐋'} 主脑 Bot</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* 4 Calm Actionable KPI Cards */}
      <section className="home-kpi-grid">
        <button
          type="button"
          className="surface-card home-kpi"
          onClick={() => onNavigate('today')}
        >
          <div className="hk-top">
            <span className="hk-label">当前{mech.mainline}</span>
            <CheckCircle2 size={15} className="hk-icon jade" />
          </div>
          <div className="hk-value tabular-nums">{activePct}%</div>
          <div className="hk-foot">
            已完成 {activeDone}/{activeSteps.length} 步 · {activeMainline?.title || '暂无'}
          </div>
        </button>

        <button
          type="button"
          className="surface-card home-kpi"
          onClick={() => onNavigate('quests')}
        >
          <div className="hk-top">
            <span className="hk-label">待验收 · {mech.chest}</span>
            <Inbox size={15} className="hk-icon gold" />
          </div>
          <div className="hk-value tabular-nums gold">{waitingCount}</div>
          <div className="hk-foot">
            {runningCount > 0 ? `${runningCount} 个伙伴探索中` : '全部子任务已返回'}
          </div>
        </button>

        <button
          type="button"
          className="surface-card home-kpi"
          onClick={() => onNavigate('memory')}
        >
          <div className="hk-top">
            <span className="hk-label">记忆与技能库</span>
            <Brain size={15} className="hk-icon purple" />
          </div>
          <div className="hk-value tabular-nums">
            {(state.memories || []).length}
            <span className="hk-unit"> / {(state.skills || []).length}</span>
          </div>
          <div className="hk-foot">
            {state.automation?.enabled
              ? `每日 ${state.automation.dailyTime} 自动蒸馏`
              : '定时更新已暂停'}
          </div>
        </button>

        <button
          type="button"
          className="surface-card home-kpi"
          onClick={() => onNavigate('ocean')}
        >
          <div className="hk-top">
            <span className="hk-label">静界生态成长</span>
            <Fish size={15} className="hk-icon aqua" />
          </div>
          <div className="hk-value tabular-nums aqua">{state.ocean.xp} XP</div>
          <div className="hk-foot">
            专注 {focusMins} 分钟 · {state.ocean.pearls} 珍珠 · {state.ocean.unlockedCreatures.length} 种伙伴
          </div>
        </button>
      </section>

      {/* Personal Plans & Mainlines Switcher Row */}
      <section className="home-section">
        <div className="home-sec-head">
          <div>
            <h2 className="home-sec-title">个人计划与主线任务</h2>
            <p className="home-sec-sub">点击任意计划卡片，下方全景图立即切换为对应进度</p>
          </div>
          <div className="home-sec-tools">
            <div className="home-filter-pills">
              <button
                type="button"
                className={`mini-pill ${trackFilter === 'all' ? 'active' : ''}`}
                onClick={() => setTrackFilter('all')}
              >
                全部 ({state.mainlines.length})
              </button>
              {(['study', 'research', 'project'] as TaskTrack[]).map((tr) => (
                <button
                  key={tr}
                  type="button"
                  className={`mini-pill ${trackFilter === tr ? 'active' : ''}`}
                  onClick={() => setTrackFilter(tr)}
                >
                  {TRACK_META[tr].emoji} {tr === 'study' ? '学习' : tr === 'research' ? '科研' : '项目'}
                </button>
              ))}
            </div>
            <button type="button" className="ghost-btn-sm" onClick={onStartNewPlan}>
              <Plus size={13} />
              <span>新建主线</span>
            </button>
          </div>
        </div>

        <div className="home-plans-grid">
          {filteredPlans.length === 0 ? (
            <div className="surface-card home-empty-plans">
              <Sparkles size={16} />
              <span>该分类下暂无计划，点击「新建主线」快速创建一个。</span>
            </div>
          ) : (
            filteredPlans.map((ml) => {
              const tm = TRACK_META[ml.track || 'study'];
              const mSteps = ml.steps || [];
              const mDone = mSteps.filter((s) => s.done).length;
              const mPct = mSteps.length ? Math.round((mDone / mSteps.length) * 100) : 0;
              const linkedQuests = state.quests.filter((q) => q.mainlineId === ml.id);
              const linkedMerged = linkedQuests.filter((q) => q.merged).length;
              const isSelected = activeMainline?.id === ml.id;

              return (
                <button
                  key={ml.id}
                  type="button"
                  className={`surface-card plan-card ${isSelected ? 'active' : ''}`}
                  onClick={() => onSelectMainline(ml.id)}
                >
                  <div className="pc-top">
                    <span
                      className="track-chip-xs"
                      style={{ color: tm.accent, background: tm.softBg }}
                    >
                      {tm.emoji} {tm.label}
                    </span>
                    <span className="pc-time tabular-nums">
                      <Clock size={11} />
                      {ml.totalMinutes}m
                    </span>
                  </div>
                  <div className="pc-title">{ml.title}</div>
                  <div className="progress-track">
                    <div className="progress-fill" style={{ width: `${mPct}%` }} />
                  </div>
                  <div className="pc-foot">
                    <span className="tabular-nums">
                      主线 {mDone}/{mSteps.length} 步 ({mPct}%)
                    </span>
                    <span>
                      {linkedQuests.length} 支线 · {linkedMerged} 已合并
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </section>

      {/* Embedded Swimlane & Mindmap Panorama */}
      <section className="home-section">
        <div className="home-sec-head">
          <div>
            <h2 className="home-sec-title">
              {activeMainline?.title || '主线任务'} · 进度全景
            </h2>
            <p className="home-sec-sub">
              {panoramaMode === 'mindmap'
                ? `用${mech.mapTitle}俯瞰主线与分支脉络，点击节点直达详情或验收`
                : '用泳道图看清每个伙伴的分工与任务阻塞瓶颈，点击步骤可直接勾选完成'}
            </p>
          </div>
          <div className="progress-mode-switch" role="tablist" aria-label="切换全景视图">
            <button
              type="button"
              role="tab"
              aria-selected={panoramaMode === 'mindmap'}
              className={`pms-btn ${panoramaMode === 'mindmap' ? 'active' : ''}`}
              onClick={() => setPanoramaMode('mindmap')}
            >
              <Network size={14} />
              <span>思维导图</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={panoramaMode === 'swimlane'}
              className={`pms-btn ${panoramaMode === 'swimlane' ? 'active' : ''}`}
              onClick={() => setPanoramaMode('swimlane')}
            >
              <LayoutList size={14} />
              <span>泳道图</span>
            </button>
          </div>
        </div>

        <div className="home-panorama-box">
          {panoramaMode === 'mindmap' ? (
            <ProgressMindmap
              mainline={activeMainline}
              quests={state.quests}
              agents={agents}
              onSelectQuest={onSelectQuest}
              onToggleStep={onToggleStep}
            />
          ) : (
            <ProgressSwimlane
              mainline={activeMainline}
              quests={state.quests}
              agents={agents}
              onSelectQuest={onSelectQuest}
              onToggleStep={onToggleStep}
            />
          )}
        </div>
      </section>
    </div>
  );
};
