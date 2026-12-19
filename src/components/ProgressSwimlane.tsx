import React, { useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Clock,
  GitMerge,
  Layers,
  AlertTriangle,
  Ban,
  Sparkles,
  Wrench,
  Package,
  GitBranch,
  Users,
} from 'lucide-react';
import type { AgentId, AgentInfo, MainlineGoal, SideQuest } from '../types';
import { AGENT_CREATURE_META, TRACK_MECHANISM_META } from '../types';
import './ProgressSwimlane.css';

export interface ProgressSwimlaneProps {
  mainline: MainlineGoal | null;
  quests: SideQuest[];
  agents: AgentInfo[];
  onSelectQuest: (questId: string) => void;
  onToggleStep?: (mainlineId: string, stepId: string) => void;
}

type SwimlaneMode = 'agent' | 'stage';
type LaneBucket = 'active' | 'waiting' | 'mastered' | 'merged' | 'issue';
type ColumnKey = Exclude<LaneBucket, 'issue'>;

const AGENT_ORDER: AgentId[] = ['pi', 'omp', 'codex'];

const COLUMN_ORDER: ColumnKey[] = ['active', 'waiting', 'mastered', 'merged'];

const COLUMN_META: Record<
  ColumnKey,
  { label: string; dotClass: string; emptyHint: string }
> = {
  active: { label: '探索中 / 工具', dotClass: 'dot-aqua', emptyHint: '—' },
  waiting: { label: '待验收宝箱', dotClass: 'dot-gold', emptyHint: '—' },
  mastered: { label: '已验收', dotClass: 'dot-jade', emptyHint: '—' },
  merged: { label: '已合并', dotClass: 'dot-purple', emptyHint: '—' },
};

function getQuestBucket(q: SideQuest): LaneBucket {
  if (q.merged) return 'merged';
  if (q.status === 'waiting_challenge') return 'waiting';
  if (q.status === 'mastered') return 'mastered';
  if (q.status === 'error' || q.status === 'cancelled') return 'issue';
  return 'active';
}

function getQuestStatusBadge(q: SideQuest): { label: string; tone: string } {
  if (q.merged) return { label: '已合并', tone: 'merged' };
  switch (q.status) {
    case 'queued':
      return { label: '排队中', tone: 'active' };
    case 'working':
      return { label: '探索中', tone: 'active' };
    case 'tool_use':
      return { label: q.toolName ? `工具` : '调用工具', tone: 'tool' };
    case 'waiting_challenge':
      return { label: '待验收', tone: 'waiting' };
    case 'mastered':
      return { label: '已验收', tone: 'mastered' };
    case 'error':
      return { label: '异常', tone: 'error' };
    case 'cancelled':
      return { label: '已取消', tone: 'cancelled' };
  }
}

function formatDurationSec(durationMs?: number): string | null {
  if (typeof durationMs !== 'number' || !Number.isFinite(durationMs) || durationMs <= 0) {
    return null;
  }
  return `${(durationMs / 1000).toFixed(1)}s`;
}

function sortQuests(list: SideQuest[]): SideQuest[] {
  const priority = (q: SideQuest): number => {
    if (q.status === 'tool_use') return 0;
    if (q.status === 'working') return 1;
    if (q.status === 'queued') return 2;
    if (q.status === 'waiting_challenge') return 3;
    if (q.status === 'mastered' && !q.merged) return 4;
    if (q.merged) return 5;
    if (q.status === 'error') return 6;
    return 7;
  };
  return [...list].sort((a, b) => {
    const pDiff = priority(a) - priority(b);
    if (pDiff !== 0) return pDiff;
    return (b.createdAt || 0) - (a.createdAt || 0);
  });
}

const CompletionRing: React.FC<{ pct: number; complete: boolean }> = ({ pct, complete }) => {
  const radius = 12;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, pct));
  const offset = circumference - (clamped / 100) * circumference;

  return (
    <svg className="psl-ring" width="32" height="32" viewBox="0 0 32 32" aria-hidden="true">
      <circle
        className="psl-ring-track"
        cx="16"
        cy="16"
        r={radius}
        strokeWidth="3"
        fill="none"
      />
      <circle
        className={`psl-ring-progress ${complete ? 'is-complete' : ''}`}
        cx="16"
        cy="16"
        r={radius}
        strokeWidth="3"
        fill="none"
        strokeLinecap="round"
        strokeDasharray={circumference}
        strokeDashoffset={offset}
        transform="rotate(-90 16 16)"
      />
    </svg>
  );
};

interface QuestCardProps {
  quest: SideQuest;
  onSelect: (questId: string) => void;
  variant: 'column' | 'stage';
  agentAccent?: string;
}

const QuestCard: React.FC<QuestCardProps> = ({ quest, onSelect, variant, agentAccent }) => {
  const meta = AGENT_CREATURE_META[quest.agent];
  const bucket = getQuestBucket(quest);
  const badge = getQuestStatusBadge(quest);
  const durationLabel = formatDurationSec(quest.durationMs);
  const isLive = quest.status === 'queued' || quest.status === 'working' || quest.status === 'tool_use';
  const accentStyle =
    variant === 'stage' && agentAccent
      ? ({ '--psl-card-accent': agentAccent } as React.CSSProperties)
      : undefined;

  return (
    <button
      type="button"
      className={`psl-qcard psl-qcard-${variant} tone-${bucket}${quest.status === 'tool_use' ? ' is-tool' : ''}${
        quest.status === 'cancelled' ? ' is-cancelled' : ''
      }`}
      style={accentStyle}
      onClick={() => onSelect(quest.id)}
      title={`${quest.question}${quest.toolName ? ` · 当前工具：${quest.toolName}` : ''}`}
    >
      {variant === 'stage' && (
        <div className="psl-qcard-top">
          <span className="psl-qcard-agent">
            <span aria-hidden="true">{meta.emoji}</span>
            <span>{meta.name}</span>
          </span>
          <span className={`psl-badge badge-${badge.tone}`}>
            {isLive && <span className="psl-live-dot" aria-hidden="true" />}
            {badge.label}
          </span>
        </div>
      )}

      <div className="psl-qcard-title">{quest.question}</div>

      <div className="psl-qcard-foot">
        <div className="psl-tags">
          {quest.mode === 'readonly' && <span className="psl-tag tag-readonly">只读</span>}
          {quest.delegatedBy && <span className="psl-tag tag-delegated">主脑</span>}
          {quest.status === 'tool_use' && quest.toolName && (
            <span className="psl-tag tag-tool" title={quest.toolName}>
              <Wrench size={9} aria-hidden="true" />
              <span className="psl-tag-truncate">{quest.toolName}</span>
            </span>
          )}
          {variant === 'column' && quest.status === 'working' && (
            <span className="psl-inline-live">
              <span className="psl-live-dot" aria-hidden="true" />
              运行
            </span>
          )}
          {variant === 'column' && quest.status === 'queued' && (
            <span className="psl-inline-queued">排队</span>
          )}
        </div>
        {durationLabel ? (
          <span className="psl-duration">{durationLabel}</span>
        ) : (
          isLive && <span className="psl-duration psl-duration-live">进行中</span>
        )}
      </div>
    </button>
  );
};

const IssueQuestChip: React.FC<{ quest: SideQuest; onSelect: (questId: string) => void }> = ({
  quest,
  onSelect,
}) => {
  const isError = quest.status === 'error';
  const durationLabel = formatDurationSec(quest.durationMs);

  return (
    <button
      type="button"
      className={`psl-issue-chip ${isError ? 'is-error' : 'is-cancelled'}`}
      onClick={() => onSelect(quest.id)}
      title={`${isError ? '异常' : '已取消'}：${quest.question}${quest.errorMessage ? `（${quest.errorMessage}）` : ''}`}
    >
      {isError ? (
        <AlertTriangle size={11} className="psl-issue-icon" aria-hidden="true" />
      ) : (
        <Ban size={11} className="psl-issue-icon" aria-hidden="true" />
      )}
      <span className="psl-issue-label">{isError ? '异常' : '取消'}</span>
      <span className="psl-issue-title">{quest.question}</span>
      {quest.mode === 'readonly' && <span className="psl-tag tag-readonly">只读</span>}
      {quest.delegatedBy && <span className="psl-tag tag-delegated">主脑</span>}
      {durationLabel && <span className="psl-duration">{durationLabel}</span>}
    </button>
  );
};

export const ProgressSwimlane: React.FC<ProgressSwimlaneProps> = ({
  mainline,
  quests,
  agents,
  onSelectQuest,
  onToggleStep,
}) => {
  const [mode, setMode] = useState<SwimlaneMode>('agent');

  const mech = TRACK_MECHANISM_META[mainline?.track || 'study'];
  const steps = mainline?.steps || [];

  const scopedQuests = useMemo(
    () =>
      mainline ? quests.filter((q) => !q.mainlineId || q.mainlineId === mainline.id) : quests,
    [mainline, quests],
  );

  const stats = useMemo(() => {
    const totalSteps = steps.length;
    const doneSteps = steps.filter((s) => s.done).length;
    const pct = totalSteps > 0 ? Math.round((doneSteps / totalSteps) * 100) : 0;
    const stepMinutesSum = steps.reduce((acc, s) => acc + (s.durationMin || 0), 0);
    const totalMinutes = stepMinutesSum > 0 ? stepMinutesSum : mainline?.totalMinutes || 0;
    const doneMinutes = steps
      .filter((s) => s.done)
      .reduce((acc, s) => acc + (s.durationMin || 0), 0);

    let runningCount = 0;
    let waitingCount = 0;
    let masteredCount = 0;
    let mergedCount = 0;
    let issueCount = 0;

    for (const q of scopedQuests) {
      const b = getQuestBucket(q);
      if (b === 'active') runningCount += 1;
      else if (b === 'waiting') waitingCount += 1;
      else if (b === 'mastered') masteredCount += 1;
      else if (b === 'merged') mergedCount += 1;
      else issueCount += 1;
    }

    return {
      totalSteps,
      doneSteps,
      pct,
      totalMinutes,
      doneMinutes,
      parallelCount: scopedQuests.length,
      runningCount,
      waitingCount,
      masteredCount,
      mergedCount,
      issueCount,
    };
  }, [steps, mainline?.totalMinutes, scopedQuests]);

  const activeStepIdx = useMemo(() => steps.findIndex((s) => !s.done), [steps]);

  const agentMap = useMemo(() => {
    const map = new Map<AgentId, AgentInfo>();
    for (const a of agents) map.set(a.id, a);
    return map;
  }, [agents]);

  const linkedCountByStep = useMemo(() => {
    const map = new Map<string, number>();
    for (const q of scopedQuests) {
      if (q.parentStepId) {
        map.set(q.parentStepId, (map.get(q.parentStepId) || 0) + 1);
      }
    }
    return map;
  }, [scopedQuests]);

  const questsByAgentBucket = useMemo(() => {
    const result: Record<AgentId, Record<LaneBucket, SideQuest[]>> = {
      pi: { active: [], waiting: [], mastered: [], merged: [], issue: [] },
      omp: { active: [], waiting: [], mastered: [], merged: [], issue: [] },
      codex: { active: [], waiting: [], mastered: [], merged: [], issue: [] },
    };
    for (const q of scopedQuests) {
      const bucket = getQuestBucket(q);
      if (result[q.agent]) {
        result[q.agent][bucket].push(q);
      }
    }
    for (const id of AGENT_ORDER) {
      for (const b of ['active', 'waiting', 'mastered', 'merged', 'issue'] as LaneBucket[]) {
        result[id][b] = sortQuests(result[id][b]);
      }
    }
    return result;
  }, [scopedQuests]);

  const columnTotals = useMemo<Record<ColumnKey, number>>(
    () => ({
      active: stats.runningCount,
      waiting: stats.waitingCount,
      mastered: stats.masteredCount,
      merged: stats.mergedCount,
    }),
    [stats],
  );

  const stageGroups = useMemo(() => {
    const stepIdSet = new Set(steps.map((s) => s.id));
    const byStep = new Map<string, SideQuest[]>();
    const free: SideQuest[] = [];

    for (const q of scopedQuests) {
      if (q.parentStepId && stepIdSet.has(q.parentStepId)) {
        const list = byStep.get(q.parentStepId) || [];
        list.push(q);
        byStep.set(q.parentStepId, list);
      } else {
        free.push(q);
      }
    }

    for (const [k, list] of byStep.entries()) {
      byStep.set(k, sortQuests(list));
    }

    return { byStep, free: sortQuests(free) };
  }, [steps, scopedQuests]);

  const canToggleStep = Boolean(onToggleStep && mainline);
  const isAllDone = stats.totalSteps > 0 && stats.doneSteps === stats.totalSteps;

  const handleToggle = (stepId: string) => {
    if (!onToggleStep || !mainline) return;
    onToggleStep(mainline.id, stepId);
  };

  return (
    <section className="psl-shell" aria-label="泳道进度视图">
      {/* Header & Mode Switch */}
      <div className="psl-head">
        <div className="psl-head-info">
          <div className="psl-title-row">
            <Layers size={15} className="psl-title-icon" aria-hidden="true" />
            <h3 className="psl-title">泳道进度视图</h3>
            <span className="psl-track-chip" title={mech.mainline}>
              {mech.mainline}
            </span>
          </div>
          {mainline?.title && (
            <div className="psl-subtitle" title={mainline.title}>
              {mainline.title}
            </div>
          )}
        </div>

        <div className="psl-mode-pill" role="tablist" aria-label="泳道视角切换">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'agent'}
            className={`psl-mode-btn${mode === 'agent' ? ' active' : ''}`}
            onClick={() => setMode('agent')}
          >
            <Users size={13} aria-hidden="true" />
            <span>按执行伙伴</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'stage'}
            className={`psl-mode-btn${mode === 'stage' ? ' active' : ''}`}
            onClick={() => setMode('stage')}
          >
            <GitBranch size={13} aria-hidden="true" />
            <span>按主线阶段</span>
          </button>
        </div>
      </div>

      {/* Slim KPI Summary Strip */}
      <div className="psl-kpi-strip">
        <div className="psl-kpi psl-kpi-progress">
          <CompletionRing pct={stats.pct} complete={isAllDone} />
          <div className="psl-kpi-body">
            <div className="psl-kpi-value-row">
              <span className={`psl-kpi-num${isAllDone ? ' is-jade' : ''}`}>{stats.pct}%</span>
              <span className="psl-kpi-meta">
                {stats.doneSteps}/{stats.totalSteps} 步
              </span>
            </div>
            <div className="psl-kpi-label">{mech.mainline}完成度</div>
          </div>
        </div>

        <div className="psl-kpi">
          <div className="psl-kpi-value-row">
            <Clock size={13} className="psl-kpi-icon" aria-hidden="true" />
            <span className="psl-kpi-num">{stats.totalMinutes}</span>
            <span className="psl-kpi-unit">分钟</span>
          </div>
          <div className="psl-kpi-label">
            预计总时长
            {stats.doneMinutes > 0 && <span className="psl-kpi-hint"> · 已完成 {stats.doneMinutes}m</span>}
          </div>
        </div>

        <div className="psl-kpi">
          <div className="psl-kpi-value-row">
            <span className="psl-kpi-num is-aqua">{stats.parallelCount}</span>
            {stats.runningCount > 0 && (
              <span className="psl-kpi-live-pill">
                <span className="psl-live-dot" aria-hidden="true" />
                {stats.runningCount} 进行中
              </span>
            )}
          </div>
          <div className="psl-kpi-label" title={mech.quest}>
            并行子任务
          </div>
        </div>

        <div className="psl-kpi">
          <div className="psl-kpi-value-row">
            <Package size={13} className="psl-kpi-icon is-gold" aria-hidden="true" />
            <span className={`psl-kpi-num${stats.waitingCount > 0 ? ' is-gold' : ''}`}>
              {stats.waitingCount}
            </span>
          </div>
          <div className="psl-kpi-label" title={mech.chest}>
            待验收宝箱
          </div>
        </div>

        <div className="psl-kpi">
          <div className="psl-kpi-value-row">
            <GitMerge size={13} className="psl-kpi-icon is-purple" aria-hidden="true" />
            <span className={`psl-kpi-num${stats.mergedCount > 0 ? ' is-purple' : ''}`}>
              {stats.mergedCount}
            </span>
          </div>
          <div className="psl-kpi-label" title={mech.mergedLabel}>
            已合并
          </div>
        </div>
      </div>

      {/* Main Swimlane Viewport */}
      <div className="psl-scroll-viewport">
        {mode === 'agent' ? (
          <div className="psl-board psl-board-agents">
            {/* Column Headers */}
            <div className="psl-agent-grid psl-col-header-row">
              <div className="psl-lane-label psl-corner-cell">执行伙伴 / 泳道</div>
              {COLUMN_ORDER.map((colKey) => {
                const col = COLUMN_META[colKey];
                const count = columnTotals[colKey];
                const tip =
                  colKey === 'active'
                    ? `伙伴${mech.dispatch}或调用工具中`
                    : colKey === 'waiting'
                    ? mech.chest
                    : colKey === 'mastered'
                    ? `已通过：${mech.verify}`
                    : mech.mergedLabel;
                return (
                  <div key={colKey} className="psl-col-head" title={tip}>
                    <span className={`psl-dot ${col.dotClass}`} aria-hidden="true" />
                    <span className="psl-col-title">{col.label}</span>
                    <span className={`psl-col-count${count > 0 ? ` count-${colKey}` : ''}`}>
                      {count}
                    </span>
                  </div>
                );
              })}
            </div>

            {/* Lane 1: Human Mainline */}
            <div className="psl-agent-grid psl-lane-row psl-lane-human">
              <div className="psl-lane-label psl-human-label">
                <div className="psl-lane-name-row">
                  <span className="psl-lane-emoji" aria-hidden="true">
                    👤
                  </span>
                  <span className="psl-lane-name" title={`我 · ${mech.mainline}`}>
                    我 · {mech.mainline}
                  </span>
                </div>
                <div className="psl-lane-sub">
                  {steps.length > 0
                    ? `${stats.doneSteps}/${stats.totalSteps} 步 · ${stats.totalMinutes} 分钟`
                    : '尚未设定阶段'}
                </div>
              </div>

              <div className="psl-human-track">
                {steps.length === 0 ? (
                  <div className="psl-human-empty">
                    暂无{mech.mainline}步骤 · 规划主线后将按时长比例展示
                  </div>
                ) : (
                  <div className="psl-step-bars">
                    {steps.map((step, idx) => {
                      const isActive = idx === activeStepIdx;
                      const stateClass = step.done
                        ? 'is-done'
                        : isActive
                        ? 'is-active'
                        : 'is-pending';
                      const weight = Math.max(step.durationMin || 15, 1);
                      const linkedCount = linkedCountByStep.get(step.id) || 0;
                      const tip = `${idx + 1}. ${step.title} · ${step.durationMin} 分钟${
                        step.description ? `\n${step.description}` : ''
                      }${canToggleStep ? '\n点击切换完成状态' : ''}`;

                      const barContent = (
                        <>
                          <div className="psl-step-bar-top">
                            <span className="psl-step-idx">
                              {step.done ? (
                                <Check size={11} strokeWidth={2.8} aria-hidden="true" />
                              ) : (
                                idx + 1
                              )}
                            </span>
                            {isActive && <span className="psl-step-now">当前</span>}
                            <span className="psl-step-min">{step.durationMin}m</span>
                          </div>
                          <div className="psl-step-bar-title">{step.title}</div>
                          {linkedCount > 0 && (
                            <span className="psl-step-fanout" title={`关联 ${linkedCount} 个并行子任务`}>
                              ↳ {linkedCount}
                            </span>
                          )}
                        </>
                      );

                      return canToggleStep ? (
                        <button
                          key={step.id}
                          type="button"
                          className={`psl-step-bar ${stateClass}`}
                          style={{ flexGrow: weight }}
                          onClick={() => handleToggle(step.id)}
                          title={tip}
                          aria-pressed={step.done}
                        >
                          {barContent}
                        </button>
                      ) : (
                        <div
                          key={step.id}
                          className={`psl-step-bar ${stateClass} is-static`}
                          style={{ flexGrow: weight }}
                          title={tip}
                        >
                          {barContent}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Lanes 2–4: AI Agents */}
            {AGENT_ORDER.map((agentId) => {
              const meta = AGENT_CREATURE_META[agentId];
              const info = agentMap.get(agentId);
              const buckets = questsByAgentBucket[agentId];
              const totalForAgent =
                buckets.active.length +
                buckets.waiting.length +
                buckets.mastered.length +
                buckets.merged.length +
                buckets.issue.length;
              const liveForAgent = buckets.active.length;
              const isAvailable = info ? info.available : true;
              const accent = info?.accent || meta.accent;

              return (
                <div
                  key={agentId}
                  className="psl-agent-grid psl-lane-row psl-lane-agent"
                  style={{ '--psl-lane-accent': accent } as React.CSSProperties}
                >
                  <div className="psl-lane-label psl-agent-label">
                    <div className="psl-lane-name-row">
                      <span className="psl-lane-emoji" aria-hidden="true">
                        {meta.emoji}
                      </span>
                      <span className="psl-lane-name">{meta.name}</span>
                      <span
                        className={`psl-avail-dot${liveForAgent > 0 ? ' is-busy' : isAvailable ? ' is-online' : ' is-offline'}`}
                        title={
                          liveForAgent > 0
                            ? `${liveForAgent} 个任务运行中`
                            : isAvailable
                            ? '就绪'
                            : '离线'
                        }
                      />
                    </div>
                    <div className="psl-lane-sub" title={info?.role || meta.role}>
                      {totalForAgent > 0 ? (
                        <>
                          <span>{totalForAgent} 个任务</span>
                          {liveForAgent > 0 && (
                            <span className="psl-sub-live"> · {liveForAgent} 运行</span>
                          )}
                        </>
                      ) : (
                        <span>{info?.available === false ? '未连接' : '待命'}</span>
                      )}
                    </div>
                  </div>

                  <div className="psl-agent-track-area">
                    <div className="psl-agent-cols">
                      {COLUMN_ORDER.map((colKey) => {
                        const list = buckets[colKey];
                        return (
                          <div
                            key={colKey}
                            className={`psl-cell psl-cell-${colKey}${list.length === 0 ? ' is-empty' : ''}`}
                          >
                            {list.length === 0 ? (
                              <span className="psl-cell-dash" aria-hidden="true">
                                {COLUMN_META[colKey].emptyHint}
                              </span>
                            ) : (
                              list.map((q) => (
                                <QuestCard
                                  key={q.id}
                                  quest={q}
                                  onSelect={onSelectQuest}
                                  variant="column"
                                />
                              ))
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {buckets.issue.length > 0 && (
                      <div className="psl-issue-strip">
                        <span className="psl-issue-strip-label">异常 / 取消</span>
                        <div className="psl-issue-list">
                          {buckets.issue.map((q) => (
                            <IssueQuestChip
                              key={q.id}
                              quest={q}
                              onSelect={onSelectQuest}
                            />
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          /* Mode 2: By Mainline Stage */
          <div className="psl-board psl-board-stages">
            {steps.length === 0 && stageGroups.free.length === 0 ? (
              <div className="psl-empty-state">
                <Sparkles size={18} className="psl-empty-icon" aria-hidden="true" />
                <div className="psl-empty-title">暂无{mech.mainline}阶段与支线任务</div>
                <div className="psl-empty-desc">
                  设定{mech.mainline}或派发伙伴执行{mech.quest}后，这里将展示每个阶段向并行子任务的扇出关系
                </div>
              </div>
            ) : (
              <>
                <div className="psl-stage-grid psl-col-header-row">
                  <div className="psl-lane-label psl-corner-cell">{mech.mainline}阶段</div>
                  <div className="psl-stage-head-track">
                    <span>并行支线 · {mech.quest}</span>
                    {scopedQuests.length > 0 && (
                      <span className="psl-col-count">{scopedQuests.length}</span>
                    )}
                  </div>
                </div>

                {steps.map((step, idx) => {
                  const attached = stageGroups.byStep.get(step.id) || [];
                  const isActive = idx === activeStepIdx;
                  const stateClass = step.done
                    ? 'is-done'
                    : isActive
                    ? 'is-active'
                    : 'is-pending';

                  return (
                    <div
                      key={step.id}
                      className={`psl-stage-grid psl-lane-row psl-stage-row ${stateClass}`}
                    >
                      <div className="psl-lane-label psl-stage-header">
                        {canToggleStep ? (
                          <button
                            type="button"
                            className={`psl-stage-toggle ${stateClass}`}
                            onClick={() => handleToggle(step.id)}
                            aria-label={`${step.done ? '取消完成' : '标记完成'}：${step.title}`}
                            aria-pressed={step.done}
                            title={step.done ? '点击取消完成' : '点击标记完成'}
                          >
                            {step.done ? <CheckCircle2 size={15} /> : <span>{idx + 1}</span>}
                          </button>
                        ) : (
                          <div className={`psl-stage-toggle ${stateClass} is-static`}>
                            {step.done ? <CheckCircle2 size={15} /> : <span>{idx + 1}</span>}
                          </div>
                        )}

                        <div className="psl-stage-meta">
                          <div className="psl-stage-title" title={step.title}>
                            {step.title}
                          </div>
                          <div className="psl-stage-sub">
                            <span className="psl-mono">{step.durationMin} 分钟</span>
                            {isActive && <span className="psl-stage-now">当前</span>}
                            {attached.length > 0 && (
                              <span className="psl-stage-count">· {attached.length} 并行</span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="psl-stage-track">
                        <div className={`psl-fanout-line${attached.length > 0 ? ' has-cards' : ''}`} aria-hidden="true" />
                        {attached.length === 0 ? (
                          <div className="psl-stage-empty">专注推进中 · 暂无关联支线</div>
                        ) : (
                          <div className="psl-stage-cards">
                            {attached.map((q) => {
                              const agentInfo = agentMap.get(q.agent);
                              const accent = agentInfo?.accent || AGENT_CREATURE_META[q.agent].accent;
                              return (
                                <QuestCard
                                  key={q.id}
                                  quest={q}
                                  onSelect={onSelectQuest}
                                  variant="stage"
                                  agentAccent={accent}
                                />
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}

                {/* Free Exploration Lane */}
                <div
                  className={`psl-stage-grid psl-lane-row psl-stage-row psl-stage-free${
                    stageGroups.free.length === 0 ? ' is-compact' : ''
                  }`}
                >
                  <div className="psl-lane-label psl-stage-header">
                    <div className="psl-stage-toggle is-free is-static" aria-hidden="true">
                      <Sparkles size={13} />
                    </div>
                    <div className="psl-stage-meta">
                      <div className="psl-stage-title">自由探索</div>
                      <div className="psl-stage-sub">
                        {stageGroups.free.length > 0
                          ? `未绑定阶段 · ${stageGroups.free.length} 个`
                          : '随时捕捉的支线'}
                      </div>
                    </div>
                  </div>

                  <div className="psl-stage-track">
                    <div
                      className={`psl-fanout-line${stageGroups.free.length > 0 ? ' has-cards is-free' : ''}`}
                      aria-hidden="true"
                    />
                    {stageGroups.free.length === 0 ? (
                      <div className="psl-stage-empty">暂无自由探索任务</div>
                    ) : (
                      <div className="psl-stage-cards">
                        {stageGroups.free.map((q) => {
                          const agentInfo = agentMap.get(q.agent);
                          const accent = agentInfo?.accent || AGENT_CREATURE_META[q.agent].accent;
                          return (
                            <QuestCard
                              key={q.id}
                              quest={q}
                              onSelect={onSelectQuest}
                              variant="stage"
                              agentAccent={accent}
                            />
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        )}
      </div>

      {/* Subtle Footer Legend */}
      <div className="psl-legend" aria-label="图例">
        <span className="psl-legend-item">
          <span className="psl-swatch is-jade" />
          已完成
        </span>
        <span className="psl-legend-item">
          <span className="psl-swatch is-aqua" />
          当前推进
        </span>
        <span className="psl-legend-item">
          <span className="psl-swatch is-slate" />
          待开始
        </span>
        <span className="psl-legend-sep" aria-hidden="true" />
        <span className="psl-legend-item">
          <span className="psl-tag tag-readonly">只读</span>
          查看本地文件
        </span>
        <span className="psl-legend-item">
          <span className="psl-tag tag-delegated">主脑</span>
          自动派发
        </span>
      </div>
    </section>
  );
};
