import React, { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  X,
  CheckCircle2,
  Lightbulb,
  Sparkles,
  RotateCcw,
  Square,
  ChevronDown,
  ChevronUp,
  Terminal,
  Loader2,
  AlertTriangle,
  Award,
  BookOpen,
  GitMerge,
} from 'lucide-react';
import type { AgentId, AgentInfo, SideQuest, TaskTrack } from '../types';
import { AGENT_CREATURE_META, CREATURE_CATALOG, TRACK_MECHANISM_META } from '../types';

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
}

const STATUS_LABEL: Record<SideQuest['status'], string> = {
  queued: '准备潜入',
  working: '海底探索中',
  tool_use: '翻找宝藏',
  waiting_challenge: '待验收宝箱',
  mastered: '已掌握',
  error: '遇到困难',
  cancelled: '已取消',
};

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
  onAnswer,
  onHint,
  onExplain,
  onMerge,
}) => {
  const [selectedOpt, setSelectedOpt] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [hintText, setHintText] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    correct: boolean;
    explanation: string;
    reward?: { xp: number; pearls: number; firstTry?: boolean; newlyUnlockedCreatures?: string[] } | null;
  } | null>(null);
  const [explaining, setExplaining] = useState(false);
  const [showLog, setShowLog] = useState(false);
  const [retryAgent, setRetryAgent] = useState<AgentId>('pi');
  const [mergeNote, setMergeNote] = useState('');
  const [merging, setMerging] = useState(false);
  const feedbackRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!quest) return;
    setSelectedOpt(quest.selectedOptionIndex ?? null);
    setHintText(quest.challengeHintsUsed > 0 ? quest.challenge?.hint || null : null);
    setFeedback(
      quest.status === 'mastered' && quest.challenge
        ? { correct: true, explanation: quest.challenge.explanation, reward: null }
        : null,
    );
    setRetryAgent(quest.agent);
    setMergeNote(quest.mergeNote || quest.takeaways?.[0] || '');
    setMerging(false);
    setShowLog(quest.status === 'working' || quest.status === 'tool_use' || quest.status === 'error');
  }, [quest?.id]);

  useEffect(() => {
    if (!quest) return;
    if (quest.mergeNote) {
      setMergeNote(quest.mergeNote);
    } else if (quest.takeaways?.[0]) {
      setMergeNote((prev) => prev || quest.takeaways![0]);
    }
  }, [quest?.id, quest?.mergeNote, quest?.takeaways?.[0]]);

  if (!quest) return null;

  const meta = AGENT_CREATURE_META[quest.agent];
  const resolvedTrack: TaskTrack = track || quest.track || 'study';
  const mech = TRACK_MECHANISM_META[resolvedTrack];
  const isRunning = quest.status === 'queued' || quest.status === 'working' || quest.status === 'tool_use';
  const elapsedSec = quest.durationMs
    ? (quest.durationMs / 1000).toFixed(1)
    : quest.startedAt
    ? ((Date.now() - quest.startedAt) / 1000).toFixed(0)
    : null;
  const mergedTimeLabel = quest.mergedAt
    ? new Date(quest.mergedAt).toLocaleString('zh-CN', {
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      })
    : null;

  const handleSubmit = async () => {
    if (selectedOpt === null || submitting) return;
    setSubmitting(true);
    try {
      const res = await onAnswer(quest.id, selectedOpt);
      if (res) {
        setFeedback(res);
        window.setTimeout(() => {
          feedbackRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }, 80);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleHint = async () => {
    const h = await onHint(quest.id);
    if (h) setHintText(h);
  };

  const handleExplain = async () => {
    if (explaining) return;
    setExplaining(true);
    try {
      await onExplain(quest.id, selectedOpt ?? undefined);
    } finally {
      setExplaining(false);
    }
  };

  const handleMerge = async () => {
    if (!onMerge || merging) return;
    setMerging(true);
    try {
      await onMerge(quest.id, mergeNote.trim());
    } finally {
      setMerging(false);
    }
  };

  return (
    <aside className={inline ? 'quest-inline-pane surface-card' : 'quest-drawer glass'}>
      <div className="drawer-header">
        <div className="drawer-agent-row">
          <div className="drawer-head-col">
            {onBack && (
              <button
                type="button"
                className="drawer-back-btn"
                onClick={onBack}
              >
                ← {backLabel}
              </button>
            )}
            <div className="drawer-agent-line">
              <span className="drawer-emoji">{meta.emoji}</span>
              <div>
                <div className="drawer-meta-top">
                  <span style={{ color: meta.accent, fontWeight: 600 }}>{meta.creatureName}</span>
                  <span className={`status-pill pill-${quest.status}`}>{STATUS_LABEL[quest.status]}</span>
                  {quest.merged && (
                    <span className="status-pill pill-merged">已合并</span>
                  )}
                  {elapsedSec && <span className="drawer-time">{elapsedSec}s</span>}
                </div>
                <h3 className="drawer-question">{quest.question}</h3>
              </div>
            </div>
          </div>
        </div>
        {(!inline || showClose) && (
          <button type="button" className="icon-btn-sm" onClick={onClose} title="关闭抽屉">
            <X size={16} />
          </button>
        )}
      </div>

      <div className="drawer-scroll">
        {/* Live status banner while running */}
        {isRunning && (
          <div className="live-banner">
            <div className="live-banner-row">
              <Loader2 size={15} className="spin" />
              <span>
                {quest.status === 'tool_use'
                  ? `正在翻找宝藏：${quest.toolName || '只读工具'}`
                  : quest.thinkingPreview || `${meta.name} 正在海底探索这个衍生问题，你可以安心回到主线…`}
              </span>
            </div>
            <button type="button" className="danger-btn-xs" onClick={() => onCancel(quest.id)}>
              <Square size={10} />
              <span>取消</span>
            </button>
          </div>
        )}

        {/* Error banner */}
        {quest.status === 'error' && (
          <div className="error-banner">
            <div className="error-banner-head">
              <AlertTriangle size={15} />
              <span>{quest.errorMessage || '探索遇到困难，可以重试或切换伙伴'}</span>
            </div>
            <div className="retry-row">
              <select
                className="mini-select"
                value={retryAgent}
                onChange={(e) => setRetryAgent(e.target.value as AgentId)}
              >
                {agents.map((a) => (
                  <option key={a.id} value={a.id} disabled={!a.available}>
                    {a.emoji} {a.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="primary-btn-sm"
                onClick={() => onRetry(quest.id, retryAgent)}
              >
                <RotateCcw size={12} />
                <span>重新派遣</span>
              </button>
            </div>
          </div>
        )}

        {/* Cancelled retry */}
        {quest.status === 'cancelled' && (
          <div className="cancelled-banner">
            <span>本次探索已取消</span>
            <button
              type="button"
              className="primary-btn-sm"
              onClick={() => onRetry(quest.id, retryAgent)}
            >
              <RotateCcw size={12} />
              <span>重新派遣</span>
            </button>
          </div>
        )}

        {/* Model & Command Badge */}
        {(quest.model || quest.commandPreview || quest.delegatedBy) && (
          <div className="model-line">
            <Terminal size={12} />
            <span>{quest.model || quest.agent}</span>
            {quest.delegatedBy && (
              <span className="delegated-chip">由 {quest.delegatedBy} 派发</span>
            )}
            {quest.usage?.totalTokens ? (
              <span className="token-chip">{quest.usage.totalTokens} tokens</span>
            ) : null}
          </div>
        )}

        {/* Research Markdown Output */}
        {quest.markdownResult && (
          <section className="drawer-section">
            <div className="section-head">
              <BookOpen size={14} />
              <span>宝箱 · {mech.chest}</span>
            </div>
            <div className="markdown-body">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{quest.markdownResult}</ReactMarkdown>
            </div>
            {quest.takeaways && quest.takeaways.length > 0 && (
              <div className="takeaways-box">
                <div className="takeaways-title">核心要点</div>
                <ul>
                  {quest.takeaways.map((t, i) => (
                    <li key={i}>{t}</li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        )}

        {/* Knowledge Verification Challenge */}
        {quest.challenge && (
          <section className={`drawer-section challenge-card ${quest.status === 'mastered' ? 'mastered' : ''}`}>
            <div className="challenge-head">
              <div className="section-head">
                <Award size={15} className="gold-icon" />
                <span>
                  {quest.status === 'mastered'
                    ? `宝箱已开启 · ${mech.verify}验收通过`
                    : `验收 · ${mech.verify}`}
                </span>
              </div>
              {quest.status !== 'mastered' && (
                <span className="reward-chip">+{quest.rewardXp} XP</span>
              )}
            </div>

            <p className="challenge-q">{quest.challenge.question}</p>

            <div className="challenge-options">
              {quest.challenge.options.map((opt, idx) => {
                const isSelected = selectedOpt === idx;
                const isCorrectOpt = idx === quest.challenge!.correctIndex;
                const revealResult = feedback?.correct || quest.status === 'mastered';
                const isWrongAttempt =
                  feedback && !feedback.correct && selectedOpt === idx;

                return (
                  <button
                    key={idx}
                    type="button"
                    disabled={quest.status === 'mastered'}
                    className={`option-btn ${isSelected ? 'selected' : ''} ${
                      revealResult && isCorrectOpt ? 'correct' : ''
                    } ${isWrongAttempt ? 'wrong' : ''}`}
                    onClick={() => {
                      setSelectedOpt(idx);
                      if (feedback && !feedback.correct) setFeedback(null);
                    }}
                  >
                    <span className="opt-letter">{String.fromCharCode(65 + idx)}</span>
                    <span className="opt-text">{opt}</span>
                  </button>
                );
              })}
            </div>

            {hintText && (
              <div className="hint-box">
                <Lightbulb size={13} />
                <span>{hintText}</span>
              </div>
            )}

            {feedback && (
              <div ref={feedbackRef} className={`feedback-box ${feedback.correct ? 'ok' : 'retry'}`}>
                <div className="feedback-title">
                  {feedback.correct ? (
                    <>
                      <CheckCircle2 size={15} />
                      <span>
                        掌握成功！
                        {feedback.reward
                          ? ` +${feedback.reward.xp} XP · +${feedback.reward.pearls} 珍珠${
                              feedback.reward.firstTry ? '（一次答对加成）' : ''
                            }`
                          : ''}
                      </span>
                    </>
                  ) : (
                    <span>再想一想，或点击「请求 AI 讲解」把卡点打通。</span>
                  )}
                </div>
                <p>{feedback.explanation}</p>
                {feedback.reward?.newlyUnlockedCreatures &&
                  feedback.reward.newlyUnlockedCreatures.length > 0 && (
                    <div className="unlock-toast">
                      {feedback.reward.newlyUnlockedCreatures.map((cid) => {
                        const c = CREATURE_CATALOG.find((x) => x.id === cid);
                        return c ? (
                          <span key={cid} className="unlock-badge">
                            {c.emoji} 解锁新伙伴：{c.name}
                          </span>
                        ) : null;
                      })}
                    </div>
                  )}
              </div>
            )}

            {quest.explainReply && (
              <div className="explain-box">
                <div className="explain-title">
                  <Sparkles size={13} />
                  <span>AI 助教讲解</span>
                </div>
                <p>{quest.explainReply}</p>
              </div>
            )}

            <div className="challenge-actions">
              {quest.status !== 'mastered' && (
                <>
                  <button
                    type="button"
                    className="primary-btn-sm"
                    disabled={selectedOpt === null || submitting}
                    onClick={handleSubmit}
                  >
                    {submitting ? <Loader2 size={13} className="spin" /> : <CheckCircle2 size={13} />}
                    <span>{mech.verifyVerb}</span>
                  </button>
                  <button type="button" className="ghost-btn-sm" onClick={handleHint}>
                    <Lightbulb size={13} />
                    <span>提示</span>
                  </button>
                </>
              )}
              <button
                type="button"
                className="ghost-btn-sm"
                disabled={explaining}
                onClick={handleExplain}
              >
                {explaining ? <Loader2 size={13} className="spin" /> : <Sparkles size={13} />}
                <span>{explaining ? '讲解中…' : 'AI 讲解'}</span>
              </button>
            </div>
          </section>
        )}

        {/* Merge Action Panel */}
        {quest.markdownResult && (
          <section className={`drawer-section merge-card ${quest.merged ? 'merged' : ''}`}>
            <div className="merge-head">
              <div className="section-head">
                {quest.merged ? (
                  <CheckCircle2 size={15} className="check-icon-done" />
                ) : (
                  <GitMerge size={14} />
                )}
                <span>
                  {quest.merged ? `已合并 · ${mech.mergedLabel}` : `副本合并 · ${mech.merge}`}
                </span>
              </div>
              {quest.merged ? (
                mergedTimeLabel && <span className="merge-time">{mergedTimeLabel}</span>
              ) : (
                <span className="reward-chip">+25 XP · +8 珍珠</span>
              )}
            </div>
            {quest.merged ? (
              <div className="merge-done-body">
                {quest.mergeNote && <p className="merge-done-note">{quest.mergeNote}</p>}
                <div className="merge-done-hint">
                  已回写至当前{mech.mainline}步骤笔记，并同步到长期记忆库。
                </div>
              </div>
            ) : (
              <div className="merge-form">
                <p className="merge-desc">
                  写一句合并结论，将本次「{mech.chest}」回写至{mech.mainline}步骤笔记与记忆库。
                </p>
                <div className="merge-input-row">
                  <input
                    type="text"
                    className="merge-note-input"
                    value={mergeNote}
                    onChange={(e) => setMergeNote(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && onMerge && !merging) {
                        e.preventDefault();
                        handleMerge();
                      }
                    }}
                    placeholder={`一句话总结要${mech.merge}的结论…`}
                  />
                  <button
                    type="button"
                    className="primary-btn-sm merge-btn"
                    disabled={!onMerge || merging}
                    onClick={handleMerge}
                  >
                    {merging ? <Loader2 size={13} className="spin" /> : <GitMerge size={13} />}
                    <span>{merging ? '合并中…' : mech.merge}</span>
                  </button>
                </div>
              </div>
            )}
          </section>
        )}

        {/* Collapsible Agent Execution Event Stream */}
        <section className="drawer-section log-section">
          <button
            type="button"
            className="log-toggle"
            onClick={() => setShowLog((v) => !v)}
          >
            <span>实时执行轨迹（{quest.events.length}）</span>
            {showLog ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>
          {showLog && (
            <div className="event-timeline">
              {quest.commandPreview && (
                <code className="cmd-preview">$ {quest.commandPreview}</code>
              )}
              {quest.events.map((ev) => (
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
        </section>
      </div>
    </aside>
  );
};
