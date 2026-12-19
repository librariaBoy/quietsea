import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Plus } from 'lucide-react';
import type { MainlineGoal, TaskTrack } from '../types';
import { TRACK_META } from '../types';
import './PlanSwitcher.css';

interface PlanSwitcherProps {
  plans: MainlineGoal[];
  activePlan: MainlineGoal | null;
  onSelect: (id: string) => void;
  onCreateNew: () => void;
}

export const PlanSwitcher: React.FC<PlanSwitcherProps> = ({
  plans,
  activePlan,
  onSelect,
  onCreateNew,
}) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open]);

  return (
    <div className="ps-wrap" ref={rootRef}>
      <button
        type="button"
        className={`ps-trigger ${open ? 'is-open' : ''}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="ps-trigger-title">{activePlan?.title || '选择计划'}</span>
        <ChevronDown size={17} className={`ps-chevron ${open ? 'rot' : ''}`} />
      </button>

      {open && (
        <div className="ps-menu" role="listbox" aria-label="切换主线计划">
          <div className="ps-menu-label">切换主线计划（{plans.length}）</div>
          <div className="ps-menu-list">
            {plans.map((plan) => {
              const track: TaskTrack = plan.track || 'study';
              const tm = TRACK_META[track];
              const steps = plan.steps || [];
              const done = steps.filter((s) => s.done).length;
              const pct = steps.length ? Math.round((done / steps.length) * 100) : 0;
              const active = plan.id === activePlan?.id;

              return (
                <button
                  key={plan.id}
                  type="button"
                  role="option"
                  aria-selected={active}
                  className={`ps-item ${active ? 'active' : ''}`}
                  onClick={() => {
                    onSelect(plan.id);
                    setOpen(false);
                  }}
                >
                  <div className="ps-item-icon" style={{ background: tm.softBg, color: tm.accent }}>
                    {tm.emoji}
                  </div>
                  <div className="ps-item-body">
                    <div className="ps-item-top">
                      <span className="ps-item-title">{plan.title}</span>
                      <span className="ps-item-pct">{pct}%</span>
                    </div>
                    <div className="ps-item-meta">
                      <span>{tm.label}</span>
                      <span>·</span>
                      <span>{done}/{steps.length} 步</span>
                      <span>·</span>
                      <span>{plan.totalMinutes}m</span>
                    </div>
                  </div>
                  <span className="ps-item-check">
                    {active && <Check size={14} strokeWidth={2.5} />}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="ps-menu-foot">
            <button
              type="button"
              className="ps-create-btn"
              onClick={() => {
                setOpen(false);
                onCreateNew();
              }}
            >
              <Plus size={14} />
              <span>新建主线计划</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
