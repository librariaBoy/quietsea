import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  ArrowUp,
  ChevronRight,
  ChevronDown,
  Copy,
  Check,
  Loader2,
  RotateCcw,
  Square,
  GitMerge,
  CheckCircle2,
  Award,
  Sparkles,
  Search,
  AlertTriangle,
} from 'lucide-react';
import { MarkdownMath } from './MarkdownMath';
import { CustomSelect } from './CustomSelect';
import type {
  AgentId,
  AgentInfo,
  ExploreMode,
  QuestChatMessage,
  SideQuest,
  TaskTrack,
} from '../types';
import { AGENT_CREATURE_META, TRACK_MECHANISM_META } from '../types';

interface QuestDrawerProps {
  quest: SideQuest | null;
  agents: AgentInfo[];
  track?: TaskTrack;
  inline?: boolean;
  showClose?: boolean;
  onBack?: () => void;
  backLabel?: string;
  onClose: () => void;
  onCancel: (id: string) => void;
  onRetry: (id: string, agent: AgentId) => void;
  onAnswer: (id: string, optionIndex: number) => Promise<{
    correct: boolean;
    explanation: string;
    reward?: { xp: number; pearls: number; firstTry?: boolean; newlyUnlockedCreatures?: string[] } | null;
  } | null>;
  onHint: (id: string) => Promise<string | null>;
  onExplain: (id: string, optionIndex?: number) => Promise<string | null>;
  onMerge?: (id: string, note: string) => Promise<void>;
  onRecall?: (id: string, recall: string) => Promise<{
    evaluation: {
      score: number;
      masteryLevel: 'weak' | 'partial' | 'solid';
      understood: string[];
      misconceptions: string[];
      feedback: string;
      nextReviewDays: number;
    };
    recordedMisconception?: boolean;
  } | null>;
  onExploreNow?: (id: string) => Promise<void>;
  onSendMessage?: (id: string, message: string, agent: AgentId, mode: ExploreMode) => Promise<void>;
}

const STATUS_LABEL: Record<SideQuest['status'], string> = {
  parked: '已暂存',
  queued: '准备中',
  working: '思考中',
  tool_use: '查证中',
  waiting_challenge: '待验收',
  mastered: '已掌握',
  error: '异常',
  cancelled: '已取消',
};

const MASTERY_LABEL = {
  unverified: '未验证',
  weak: '仍薄弱',
  partial: '初步掌握',
  solid: '牢固掌握',
};

function formatClock(ts?: number): string {
  if (!ts) return '';
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function formatDuration(ms?: number): string {
  if (!ms) return '';
  const s = ms / 1000;
  if (s >= 60) {
    const m = Math.floor(s / 60);
    const rem = Math.round(s % 60);
    return `${m}m ${rem}s`;
  }
  return `${s.toFixed(1)}s`;
}

export const QuestDrawer: React.FC<QuestDrawerProps> = ({
  quest,
  agents,
  track,
  inline = false,
  showClose = false,
  onBack,
  backLabel = '返回主脑',
  onClose,
  onCancel,
  onRetry,
  onMerge,
  onRecall,
  onExploreNow,
  onSendMessage,
}) => {
  const [composerText, setComposerText] = useState('');
  const [composerAgent, setComposerAgent] = useState<AgentId>('pi');
  const [composerMode, setComposerMode] = useState<ExploreMode>('knowledge');
  const [sending, setSending] = useState(false);

  // Per-message collapsible trace ("工作了 21.7s ›")
  const [expandedTraceIds, setExpandedTraceIds] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Optional clean overlays inside the thread (recall / merge)
  const [activeTool, setActiveTool] = useState<'none' | 'recall' | 'merge'>('none');
  const [recallText, setRecallText] = useState('');
  const [gradingRecall, setGradingRecall] = useState(false);
  const [mergeNote, setMergeNote] = useState('');
  const [merging, setMerging] = useState(false);

  const threadEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (!quest) return;
    setComposerAgent(quest.agent);
    setComposerMode(quest.mode || 'knowledge');
    setActiveTool('none');
    setRecallText('');
    setMergeNote(quest.mergeNote || quest.takeaways?.[0] || '');
    setExpandedTraceIds({});
  }, [quest?.id]);

  // Build unified multi-turn thread (seamlessly upgrades legacy quests!)
  const threadMessages = useMemo<QuestChatMessage[]>(() => {
    if (!quest) return [];
    if (Array.isArray(quest.messages) && quest.messages.length > 0) {
      return quest.messages;
    }
    const items: QuestChatMessage[] = [
      {
        id: `${quest.id}-u0`,
        role: 'user',
        text: quest.question,
        ts: quest.createdAt,
      },
    ];
    if (quest.markdownResult) {
      items.push({
        id: `${quest.id}-a0`,
        role: 'assistant',
        text: quest.markdownResult,
        ts: quest.finishedAt || quest.createdAt,
        agent: quest.agent,
        model: quest.model,
        durationMs: quest.durationMs,
        commandPreview: quest.commandPreview,
        events: quest.events,
      });
    }
    return items;
  }, [quest]);

  useEffect(() => {
    if (activeTool === 'none') {
      window.setTimeout(() => {
        threadEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
      }, 60);
    }
  }, [threadMessages.length, quest?.chatBusy, activeTool]);

  if (!quest) return null;

  const meta = AGENT_CREATURE_META[quest.agent];
  const resolvedTrack: TaskTrack = track || quest.track || 'study';
  const mech = TRACK_MECHANISM_META[resolvedTrack];
  const isRunning = quest.status === 'queued' || quest.status === 'working' || quest.status === 'tool_use';
  const isBusy = isRunning || Boolean(quest.chatBusy) || sending;

  const toggleTrace = (id: string) => {
    setExpandedTraceIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleCopy = (id: string, text: string) => {
    void navigator.clipboard?.writeText(text);
    setCopiedId(id);
    window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1600);
  };

  const handleSend = async () => {
    const clean = composerText.trim();
    if (!clean || !onSendMessage || isBusy) return;
    setSending(true);
    setComposerText('');
    setActiveTool('none');
    try {
      await onSendMessage(quest.id, clean, composerAgent, composerMode);
    } finally {
      setSending(false);
    }
  };

  const handleMergeSubmit = async () => {
    if (!onMerge || merging) return;
    setMerging(true);
    try {
      await onMerge(quest.id, mergeNote.trim() || quest.takeaways?.[0] || quest.question);
      setActiveTool('none');
    } finally {
      setMerging(false);
    }
  };

  const latestEval = quest.recallHistory?.[0];

  return (
    <aside className={inline ? 'qt-shell surface-card' : 'quest-drawer glass qt-shell'}>
      {/* Slim Orca-inspired Top Header */}
      <header className="qt-header">
        <div className="qt-header-left">
          {onBack && (
            <button type="button" className="drawer-back-btn" onClick={onBack}>
              ← {backLabel}
            </button>
          )}
          <div className="qt-title-line">
            <span className="qt-emoji">{meta.emoji}</span>
            <h3 className="qt-title" title={quest.question}>
              {quest.question}
            </h3>
          </div>
          <div className="qt-meta-line">
            <span className={`status-pill pill-${quest.merged ? 'merged' : quest.status}`}>
              {quest.merged ? '已合并' : STATUS_LABEL[quest.status]}
            </span>
            {quest.masteryLevel && quest.masteryLevel !== 'unverified' && (
              <span className={`mastery-pill m-${quest.masteryLevel}`}>
                {MASTERY_LABEL[quest.masteryLevel]}
              </span>
            )}
            <span className="qt-meta-dim">
              {meta.name} · {quest.mode === 'readonly' ? '只读工具' : '知识探索'}
            </span>
            {quest.delegatedBy && <span className="delegated-chip">由 {quest.delegatedBy} 派发</span>}
          </div>
        </div>

        <div className="qt-header-actions">
          {quest.markdownResult && onRecall && (
            <button
              type="button"
              className={`qt-head-btn ${activeTool === 'recall' ? 'active' : ''}`}
              onClick={() => setActiveTool((t) => (t === 'recall' ? 'none' : 'recall'))}
              title="隐藏对话，闭卷复述检验掌握度"
            >
              <Award size={13} />
              <span>验收</span>
            </button>
          )}
          {quest.markdownResult && onMerge && (
            <button
              type="button"
              className={`qt-head-btn ${activeTool === 'merge' || quest.merged ? 'active' : ''}`}
              onClick={() => setActiveTool((t) => (t === 'merge' ? 'none' : 'merge'))}
              title={mech.merge}
            >
              <GitMerge size={13} />
              <span>{quest.merged ? '已合并' : '合并'}</span>
            </button>
          )}
          {(!inline || showClose) && (
            <button type="button" className="icon-btn-sm" onClick={onClose} aria-label="关闭抽屉">
              <X size={15} />
            </button>
          )}
        </div>
      </header>

      {/* Scrollable Thread (or focused closed-book recall mode) */}
      <div className="qt-scroll">
        {/* Optional compact verdict strip */}
        {quest.verdict && (
          <div className={`verdict-banner v-${quest.verdict}`}>
            <div className="vb-head">
              <span>
                {quest.verdict === 'essential'
                  ? '🔴 必须现在懂 · 最小必要解释'
                  : quest.verdict === 'defer'
                  ? '🟡 可以推迟 · 已静默转后台'
                  : '⚪ 偏离目标 · 已拦截暂存'}
              </span>
            </div>
            {quest.verdictReason && <div className="vb-reason">{quest.verdictReason}</div>}
          </div>
        )}

        {/* Closed-Book Recall Mode (hides conversation text so you genuinely test memory!) */}
        {activeTool === 'recall' && onRecall ? (
          <section className="drawer-section recall-card">
            <div className="challenge-head">
              <div className="section-head">
                <Award size={15} className="gold-icon" />
                <span>闭卷复述验收</span>
              </div>
              <button type="button" className="ghost-btn-xs" onClick={() => setActiveTool('none')}>
                返回对话
              </button>
            </div>
            <div className="recall-hidden-note">已隐藏对话与笔记，请用自己的话解释这个问题</div>
            <textarea
              rows={5}
              className="clean-textarea"
              placeholder="像讲给同学听一样复述核心机制、前提条件或关键权衡…"
              value={recallText}
              onChange={(e) => setRecallText(e.target.value)}
            />
            <div className="challenge-actions">
              <button
                type="button"
                className="primary-btn-sm"
                disabled={gradingRecall || recallText.trim().length < 6}
                onClick={async () => {
                  setGradingRecall(true);
                  try {
                    const res = await onRecall(quest.id, recallText.trim());
                    if (res) {
                      setRecallText('');
                      setActiveTool('none');
                    }
                  } finally {
                    setGradingRecall(false);
                  }
                }}
              >
                {gradingRecall ? <Loader2 size={13} className="spin" /> : <CheckCircle2 size={13} />}
                <span>{gradingRecall ? '诊断中…' : '提交 AI 诊断'}</span>
              </button>
            </div>
          </section>
        ) : (
          <>
            {/* Optional inline Merge Panel */}
            {activeTool === 'merge' && onMerge && (
              <section className={`drawer-section merge-card ${quest.merged ? 'merged' : ''}`}>
                <div className="merge-head">
                  <div className="section-head">
                    <GitMerge size={14} />
                    <span>{quest.merged ? mech.mergedLabel : mech.merge}</span>
                  </div>
                  <button type="button" className="ghost-btn-xs" onClick={() => setActiveTool('none')}>
                    收起
                  </button>
                </div>
                {quest.merged ? (
                  <div className="merge-done-body">
                    <div className="merge-done-note">{quest.mergeNote}</div>
                    <div className="merge-done-hint">已回写至父主线步骤笔记并同步至 MEMORY.md。</div>
                  </div>
                ) : (
                  <div className="merge-form">
                    <p className="merge-desc">提炼一句结论合并回主线步骤笔记，并写入长期记忆库。</p>
                    <div className="merge-input-row">
                      <input
                        type="text"
                        className="merge-note-input"
                        value={mergeNote}
                        onChange={(e) => setMergeNote(e.target.value)}
                        placeholder="一句话总结最终结论…"
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') void handleMergeSubmit();
                        }}
                      />
                      <button
                        type="button"
                        className="primary-btn-sm merge-btn"
                        disabled={merging}
                        onClick={() => void handleMergeSubmit()}
                      >
                        {merging ? <Loader2 size={13} className="spin" /> : <GitMerge size={13} />}
                        <span>{mech.merge}</span>
                      </button>
                    </div>
                  </div>
                )}
              </section>
            )}

            {/* ===== Orca-style Multi-Turn Conversation Thread ===== */}
            <div className="qt-thread">
              {threadMessages.map((msg) => {
                if (msg.role === 'user') {
                  return (
                    <div key={msg.id} className="qt-user-row">
                      <div className="qt-user-bubble">{msg.text}</div>
                    </div>
                  );
                }

                const msgEvents = msg.events || [];
                const toolEvents = msgEvents.filter((e) => e.kind === 'tool');
                const traceOpen = Boolean(expandedTraceIds[msg.id]);
                const dur = formatDuration(msg.durationMs);
                const traceSummary = dur
                  ? `工作了 ${dur}${toolEvents.length ? ` · 调用了 ${toolEvents.length} 个工具` : ''}`
                  : msgEvents.length
                  ? `查看执行过程（${msgEvents.length}）`
                  : '';
                const agentInfo = msg.agent ? AGENT_CREATURE_META[msg.agent] : meta;

                return (
                  <div key={msg.id} className={`qt-assistant-turn ${msg.isError ? 'is-error' : ''}`}>
                    {traceSummary && (
                      <button
                        type="button"
                        className="qt-trace-toggle"
                        onClick={() => toggleTrace(msg.id)}
                      >
                        {traceOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                        <span>{traceSummary}</span>
                      </button>
                    )}

                    {traceOpen && (
                      <div className="qt-trace-body">
                        {msg.commandPreview && (
                          <code className="cmd-preview">$ {msg.commandPreview}</code>
                        )}
                        {msgEvents.map((ev) => (
                          <div key={ev.id} className={`event-item ev-${ev.kind}`}>
                            <div className="ev-dot" />
                            <div className="ev-body">
                              <div className="ev-title">{ev.title}</div>
                              {ev.detail && <div className="ev-detail">{ev.detail}</div>}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="markdown-body qt-md">
                      <MarkdownMath>{msg.text}</MarkdownMath>
                    </div>

                    <div className="qt-turn-foot">
                      <button
                        type="button"
                        className="qt-foot-icon"
                        title="复制本条回复"
                        onClick={() => handleCopy(msg.id, msg.text)}
                      >
                        {copiedId === msg.id ? <Check size={12} /> : <Copy size={12} />}
                      </button>
                      <span className="qt-foot-meta">
                        {agentInfo.emoji} {agentInfo.name}
                        {msg.model ? ` · ${msg.model}` : ''}
                        {msg.ts ? ` · ${formatClock(msg.ts)}` : ''}
                      </span>
                    </div>
                  </div>
                );
              })}

              {/* Parked curiosity callout */}
              {quest.status === 'parked' && (
                <div className="parked-box">
                  <p className="parked-desc">
                    这个问题已先拦截至好奇心清单，未占用主线时间。随时可点击下面开始探索。
                  </p>
                  {onExploreNow && (
                    <button
                      type="button"
                      className="primary-btn-sm"
                      onClick={() => void onExploreNow(quest.id)}
                    >
                      <Sparkles size={13} />
                      <span>现在展开探索</span>
                    </button>
                  )}
                </div>
              )}

              {/* Live running indicator right inside the thread */}
              {isBusy && (
                <div className="qt-working-row">
                  <Loader2 size={14} className="spin" />
                  <span>
                    {quest.status === 'tool_use'
                      ? `正在调用工具：${quest.toolName || '只读工具'}…`
                      : quest.thinkingPreview || `${meta.name} 正在思考并整理回复…`}
                  </span>
                  {isRunning && (
                    <button
                      type="button"
                      className="danger-btn-xs ml-auto"
                      onClick={() => onCancel(quest.id)}
                    >
                      <Square size={10} />
                      <span>停止</span>
                    </button>
                  )}
                </div>
              )}

              {/* Initial task error recovery */}
              {quest.status === 'error' && (
                <div className="error-banner">
                  <div className="error-banner-head">
                    <AlertTriangle size={14} />
                    <span>{quest.errorMessage || '执行异常，可以重试或切换伙伴'}</span>
                  </div>
                  <div className="retry-row">
                    <CustomSelect
                      ariaLabel="切换重试伙伴"
                      value={composerAgent}
                      onChange={(val) => setComposerAgent(val as AgentId)}
                      options={agents.map((a) => ({
                        value: a.id,
                        label: `${a.emoji} ${a.name}`,
                        disabled: !a.available,
                      }))}
                    />
                    <button
                      type="button"
                      className="primary-btn-sm"
                      onClick={() => onRetry(quest.id, composerAgent)}
                    >
                      <RotateCcw size={12} />
                      <span>重试</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Latest Recall Evaluation Summary inside thread */}
              {latestEval && (
                <div className={`recall-result m-${latestEval.masteryLevel}`}>
                  <div className="rr-head">
                    <span>
                      闭卷复述：{latestEval.score} 分 · {MASTERY_LABEL[latestEval.masteryLevel]}
                    </span>
                    <span className="rr-review">建议 {latestEval.nextReviewDays} 天后复习</span>
                  </div>
                  <div className="markdown-body rr-feedback">
                    <MarkdownMath>{latestEval.feedback}</MarkdownMath>
                  </div>
                  {latestEval.misconceptions.length > 0 && (
                    <div className="rr-list warn">
                      <strong>需补缺口（已记入记忆）：</strong>
                      {latestEval.misconceptions.join('；')}
                    </div>
                  )}
                </div>
              )}

              <div ref={threadEndRef} />
            </div>
          </>
        )}
      </div>

      {/* Pinned Bottom Orca-style Composer */}
      {onSendMessage && activeTool !== 'recall' && (
        <div className="qt-composer-wrap">
          <div className="qt-composer">
            <textarea
              ref={textareaRef}
              rows={2}
              className="qt-composer-input"
              placeholder="继续追问、要求举例、或核对代码细节…（Enter 发送，Shift+Enter 换行）"
              value={composerText}
              onChange={(e) => setComposerText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
            />
            <div className="qt-composer-bar">
              <div className="qt-composer-left">
                <CustomSelect
                  ariaLabel="选择回复伙伴"
                  placement="top"
                  value={composerAgent}
                  onChange={(val) => setComposerAgent(val as AgentId)}
                  options={agents.map((a) => ({
                    value: a.id,
                    label: `${a.emoji} ${a.name}`,
                    disabled: !a.available,
                  }))}
                />
                <button
                  type="button"
                  className={`mode-chip ${composerMode === 'readonly' ? 'on' : ''}`}
                  onClick={() => setComposerMode((m) => (m === 'knowledge' ? 'readonly' : 'knowledge'))}
                  title="只读模式允许检查本地项目文件"
                >
                  <Search size={11} />
                  <span>{composerMode === 'readonly' ? '只读' : '知识'}</span>
                </button>
              </div>
              <button
                type="button"
                className="qt-send-circle"
                disabled={isBusy || !composerText.trim()}
                onClick={() => void handleSend()}
                aria-label="发送追问"
              >
                {isBusy ? <Loader2 size={14} className="spin" /> : <ArrowUp size={15} strokeWidth={2.5} />}
              </button>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
};
