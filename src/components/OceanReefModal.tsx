import React from 'react';
import { X, RefreshCw, Lock, Zap, RotateCcw } from 'lucide-react';
import type { AgentInfo, OceanState } from '../types';
import { BIOME_META, CREATURE_CATALOG } from '../types';

interface OceanReefModalProps {
  open: boolean;
  onClose: () => void;
  ocean: OceanState;
  agents: AgentInfo[];
  onSwitchBiome: (biome: OceanState['biome']) => void;
  onRefreshAgents: () => void;
  onDemoBoost: () => void;
  onReset: () => void;
}

export const OceanReefModal: React.FC<OceanReefModalProps> = ({
  open,
  onClose,
  ocean,
  agents,
  onSwitchBiome,
  onRefreshAgents,
  onDemoBoost,
  onReset,
}) => {
  if (!open) return null;

  const focusMins = Math.floor(ocean.focusSecondsTotal / 60);
  const nextXp = ocean.xp < 180 ? 180 : ocean.xp < 420 ? 420 : 600;
  const xpPct = Math.min(100, Math.round((ocean.xp / nextXp) * 100));

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card reef-modal glass" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div>
            <div className="rail-eyebrow">海洋生态图鉴与本地 Agent 状态</div>
            <h2 className="modal-title">我的静界海域</h2>
          </div>
          <button type="button" className="icon-btn-sm" onClick={onClose} aria-label="关闭生态图鉴">
            <X size={16} />
          </button>
        </div>

        <div className="reef-stats-grid">
          <div className="reef-stat">
            <span className="rs-val">{ocean.xp} XP</span>
            <span className="rs-lbl">探索经验</span>
            <div className="progress-track mini">
              <div className="progress-fill" style={{ width: `${xpPct}%` }} />
            </div>
          </div>
          <div className="reef-stat">
            <span className="rs-val gold">{ocean.pearls}</span>
            <span className="rs-lbl">珍珠</span>
          </div>
          <div className="reef-stat">
            <span className="rs-val aqua">{focusMins}m</span>
            <span className="rs-lbl">累计专注</span>
          </div>
          <div className="reef-stat">
            <span className="rs-val jade">{ocean.repairedRuins}/5</span>
            <span className="rs-lbl">海底遗迹</span>
          </div>
        </div>

        {/* Biomes */}
        <div className="reef-section">
          <div className="section-label">海域主题（随学习进度解锁）</div>
          <div className="biome-grid">
            {(Object.keys(BIOME_META) as OceanState['biome'][]).map((bKey) => {
              const b = BIOME_META[bKey];
              const unlocked = ocean.unlockedBiomes.includes(bKey);
              const active = ocean.biome === bKey;
              return (
                <button
                  key={bKey}
                  type="button"
                  disabled={!unlocked}
                  className={`biome-card biome-${bKey} ${active ? 'active' : ''}`}
                  onClick={() => onSwitchBiome(bKey)}
                >
                  <div className="biome-name">
                    {!unlocked && <Lock size={12} />}
                    <span>{b.name}</span>
                  </div>
                  <div className="biome-sub">
                    {unlocked ? b.subtitle : `${b.unlockXp} XP 解锁`}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Creatures catalog */}
        <div className="reef-section">
          <div className="section-label">
            海洋生物图鉴（已解锁 {ocean.unlockedCreatures.length}/{CREATURE_CATALOG.length}）
          </div>
          <div className="creature-grid">
            {CREATURE_CATALOG.map((c) => {
              const unlocked = ocean.unlockedCreatures.includes(c.id);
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

        {/* Local CLI Agents diagnostics */}
        <div className="reef-section">
          <div className="section-label-row">
            <span>本地 AI Agent 连接状态</span>
            <button type="button" className="ghost-btn-xs" onClick={onRefreshAgents}>
              <RefreshCw size={11} />
              <span>重新探测</span>
            </button>
          </div>
          <div className="agent-diag-grid">
            {agents.map((a) => (
              <div key={a.id} className={`agent-diag-card ${a.available ? 'ok' : 'missing'}`}>
                <div className="ad-head">
                  <span>{a.emoji} {a.name}</span>
                  <span className={`ad-dot ${a.available ? 'on' : 'off'}`} />
                </div>
                <div className="ad-role">{a.role}</div>
                <div className="ad-ver">
                  {a.available ? `v${a.version || 'ready'}` : '未检测到 CLI'}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Demo utilities */}
        <div className="demo-footer">
          <button type="button" className="ghost-btn-sm" onClick={onDemoBoost}>
            <Zap size={13} />
            <span>演示加速（+10m 专注 / +95 XP）</span>
          </button>
          <button
            type="button"
            className="ghost-btn-sm subtle"
            onClick={() => {
              if (window.confirm('重置将恢复初始示例状态，确定吗？')) onReset();
            }}
          >
            <RotateCcw size={13} />
            <span>重置示例</span>
          </button>
        </div>
      </div>
    </div>
  );
};
