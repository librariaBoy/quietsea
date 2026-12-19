import React from 'react';
import { X, CheckCircle2, Sparkles, Compass, GitMerge } from 'lucide-react';
import type { MainlineGoal, SideQuest } from '../types';
import { AGENT_CREATURE_META, TRACK_MECHANISM_META } from '../types';

interface KnowledgeMapModalProps {
  open: boolean;
  onClose: () => void;
  mainline: MainlineGoal | null;
  quests: SideQuest[];
  onSelectQuest: (questId: string) => void;
}

export const KnowledgeMapModal: React.FC<KnowledgeMapModalProps> = ({
  open,
  onClose,
  mainline,
  quests,
  onSelectQuest,
}) => {
  if (!open) return null;

  const mech = TRACK_MECHANISM_META[mainline?.track || 'study'];
  const scopedQuests = mainline
    ? quests.filter((q) => !q.mainlineId || q.mainlineId === mainline.id)
    : quests;
  const masteredCount = scopedQuests.filter((q) => q.status === 'mastered').length;
  const mergedCount = scopedQuests.filter((q) => q.merged).length;
  const waitingCount = scopedQuests.filter((q) => q.status === 'waiting_challenge').length;
  const runningCount = scopedQuests.filter(
    (q) => q.status === 'queued' || q.status === 'working' || q.status === 'tool_use',
  ).length;

  const renderStatusText = (status: SideQuest['status']) => {
    if (status === 'mastered') return '已验收';
    if (status === 'waiting_challenge') return '待开箱';
    if (status === 'error') return '遇到困难';
    if (status === 'cancelled') return '已取消';
    return '探索中';
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card map-modal glass" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div>
            <div className="rail-eyebrow">
              {mech.mapTitle} · {mech.mainline} vs {mech.quest}
            </div>
            <h2 className="modal-title">
              {mech.mapTitle}
              {mainline?.title ? ` · ${mainline.title}` : ''}
            </h2>
          </div>
          <button type="button" className="icon-btn-sm" onClick={onClose} aria-label={`关闭${mech.mapTitle}`}>
            <X size={16} />
          </button>
        </div>

        <div className="map-stats-row map-stats-5">
          <div className="map-stat">
            <span className="map-stat-num">{scopedQuests.length}</span>
            <span className="map-stat-label">{mech.quest}（副本）</span>
          </div>
          <div className="map-stat">
            <span className="map-stat-num gold">{waitingCount}</span>
            <span className="map-stat-label">待验收 · {mech.chest}</span>
          </div>
          <div className="map-stat">
            <span className="map-stat-num jade">{masteredCount}</span>
            <span className="map-stat-label">已通过 · {mech.verify}</span>
          </div>
          <div className="map-stat">
            <span className="map-stat-num merged">{mergedCount}</span>
            <span className="map-stat-label">已合并 · {mech.merge}</span>
          </div>
          <div className="map-stat">
            <span className="map-stat-num aqua">{runningCount}</span>
            <span className="map-stat-label">伙伴{mech.dispatch}中</span>
          </div>
        </div>

        <div className="map-body">
          {/* Spine column: Mainline steps vs Branch quests */}
          <div className="map-spine">
            <div className="map-col-headers">
              <div className="map-col-title">
                <Compass size={13} />
                <span>{mech.mapColMain}</span>
              </div>
              <div />
              <div className="map-col-title">
                <GitMerge size={13} />
                <span>{mech.mapColBranch}</span>
              </div>
            </div>
            {(mainline?.steps || []).map((step, idx) => {
              const attached = scopedQuests.filter((q) => q.parentStepId === step.id);
              return (
                <div key={step.id} className="map-row">
                  <div className={`map-step-node ${step.done ? 'done' : ''}`}>
                    <div className="map-step-badge">{step.done ? <CheckCircle2 size={14} /> : idx + 1}</div>
                    <div>
                      <div className="map-step-name">{step.title}</div>
                      <div className="map-step-sub">{step.durationMin} 分钟</div>
                    </div>
                  </div>
                  <div className="map-connector" />
                  <div className="map-branches">
                    {attached.length === 0 ? (
                      <div className="map-empty-branch">专注中 · 暂无{mech.quest}</div>
                    ) : (
                      attached.map((q) => {
                        const meta = AGENT_CREATURE_META[q.agent];
                        return (
                          <button
                            key={q.id}
                            type="button"
                            className={`map-quest-node status-${q.status}${q.merged ? ' merged' : ''}`}
                            onClick={() => {
                              onSelectQuest(q.id);
                              onClose();
                            }}
                          >
                            <span className="mq-emoji">{meta.emoji}</span>
                            <div className="mq-text">
                              <div className="mq-q">{q.question}</div>
                              <div className="mq-meta">
                                <span>
                                  {meta.name} · {renderStatusText(q.status)}
                                </span>
                                {q.merged && (
                                  <span className="mq-merged-pill">
                                    <GitMerge size={10} />
                                    已合并
                                  </span>
                                )}
                              </div>
                            </div>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              );
            })}

            {/* Unattached quests */}
            {scopedQuests.filter((q) => !mainline?.steps.some((s) => s.id === q.parentStepId)).length > 0 && (
              <div className="map-row">
                <div className="map-step-node">
                  <div className="map-step-badge">
                    <Sparkles size={13} />
                  </div>
                  <div>
                    <div className="map-step-name">自由{mech.quest}</div>
                    <div className="map-step-sub">随时捕捉的支线</div>
                  </div>
                </div>
                <div className="map-connector" />
                <div className="map-branches">
                  {scopedQuests
                    .filter((q) => !mainline?.steps.some((s) => s.id === q.parentStepId))
                    .map((q) => {
                      const meta = AGENT_CREATURE_META[q.agent];
                      return (
                        <button
                          key={q.id}
                          type="button"
                          className={`map-quest-node status-${q.status}${q.merged ? ' merged' : ''}`}
                          onClick={() => {
                            onSelectQuest(q.id);
                            onClose();
                          }}
                        >
                          <span className="mq-emoji">{meta.emoji}</span>
                          <div className="mq-text">
                            <div className="mq-q">{q.question}</div>
                            <div className="mq-meta">
                              <span>
                                {meta.name} · {renderStatusText(q.status)}
                              </span>
                              {q.merged && (
                                <span className="mq-merged-pill">
                                  <GitMerge size={10} />
                                  已合并
                                </span>
                              )}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
