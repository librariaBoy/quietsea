import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  Send,
  Settings2,
  Code2,
  MessageSquare,
  Loader2,
  Copy,
  Check,
  Trash2,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import type {
  AgentId,
  AgentInfo,
  BotBackend,
  BotMessage,
  MainlineGoal,
  PersonalAgentConfig,
  SideQuest,
} from '../types';
import { AGENT_CREATURE_META } from '../types';

interface PersonalAgentModalProps {
  open: boolean;
  inline?: boolean;
  onClose: () => void;
  bot: PersonalAgentConfig;
  messages: BotMessage[];
  legacyMessages: BotMessage[];
  agents: AgentInfo[];
  quests: SideQuest[];
  activeMainline: MainlineGoal | null;
  memoriesCount: number;
  skillsCount: number;
  sending: boolean;
  onSendChat: (message: string, allowDispatch: boolean) => Promise<void>;
  onSaveConfig: (patch: Partial<PersonalAgentConfig> & { apiKey?: string; clearApiKey?: boolean }) => Promise<void>;
  onClearChat: () => Promise<void>;
  onReturn: () => void;
  onPark: (text:string) => Promise<boolean>;
  onOpenQuest: (questId: string) => void;
}

const AVATAR_PRESETS = ['🐋', '🧭', '🪼', '🦉', '🤖', '🌊'];

const STARTER_PROMPTS = ['把这一步拆成一个五分钟能完成的动作。','给我一道自测题，先不要给答案。','我聊偏了，帮我回到当前步骤。'];

export const PersonalAgentModal: React.FC<PersonalAgentModalProps> = ({
  open,
  inline = false,
  onClose,
  bot,
  messages, legacyMessages,
  agents,
  quests,
  activeMainline,
  memoriesCount,
  skillsCount,
  sending,
  onSendChat,
  onSaveConfig,
  onClearChat,
  onPark, onReturn, onOpenQuest,
}) => {
  const [tab, setTab] = useState<'chat' | 'config' | 'api'>('chat');
  const current = activeMainline?.steps.find(s => !s.done);
  const turns = messages.filter(m=>m.parentStepId===current?.id && m.role==='assistant').length;
  const [dismissed, setDismissed] = useState('');
  const reminder = current && turns > 0 && turns % 3 === 0 && dismissed !== current.id+':'+turns;
  const [draft, setDraft] = useState('');
  const [allowDispatch, setAllowDispatch] = useState(bot.autoDispatch);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  // Config form state
  const [name, setName] = useState(bot.name);
  const [avatar, setAvatar] = useState(bot.avatar);
  const [role, setRole] = useState(bot.role);
  const [systemPrompt, setSystemPrompt] = useState(bot.systemPrompt);
  const [backend, setBackend] = useState<BotBackend>(bot.backend);
  const [allowedWorkers, setAllowedWorkers] = useState<AgentId[]>(bot.allowedWorkers);
  const [autoDispatch, setAutoDispatch] = useState(bot.autoDispatch);
  const [includeMemoryContext, setIncludeMemoryContext] = useState(bot.includeMemoryContext);
  const [apiBaseUrl, setApiBaseUrl] = useState(bot.apiBaseUrl || '');
  const [apiModel, setApiModel] = useState(bot.apiModel || '');
  const [apiKeyDraft, setApiKeyDraft] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setName(bot.name);
    setAvatar(bot.avatar);
    setRole(bot.role);
    setSystemPrompt(bot.systemPrompt);
    setBackend(bot.backend);
    setAllowedWorkers(bot.allowedWorkers);
    setAutoDispatch(bot.autoDispatch);
    setAllowDispatch(bot.autoDispatch);
    setIncludeMemoryContext(bot.includeMemoryContext);
    setApiBaseUrl(bot.apiBaseUrl || '');
    setApiModel(bot.apiModel || '');
  }, [bot]);

  useEffect(() => {
    if (open && tab === 'chat') {
      window.setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
    }
  }, [open, tab, messages.length]);

  if (!open) return null;

  const copyText = (key: string, text: string) => {
    void navigator.clipboard?.writeText(text);
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey((p) => (p === key ? null : p)), 1800);
  };

  const handleChatSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const msg = draft.trim();
    if (!msg || sending) return;
    setDraft('');
    await onSendChat(msg, allowDispatch);
  };

  const toggleWorker = (wid: AgentId) => {
    setAllowedWorkers((prev) =>
      prev.includes(wid) ? prev.filter((x) => x !== wid) : [...prev, wid],
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSaveConfig({
        name,
        avatar,
        role,
        systemPrompt,
        backend,
        allowedWorkers,
        autoDispatch,
        includeMemoryContext,
        apiBaseUrl,
        apiModel,
        ...(apiKeyDraft.trim() ? { apiKey: apiKeyDraft.trim() } : {}),
      });
      setApiKeyDraft('');
      setTab('chat');
    } finally {
      setSaving(false);
    }
  };

  const curlChat = `curl -X POST http://127.0.0.1:4310/api/bot/chat \\
  -H "Content-Type: application/json" \\
  -d '{"message":"帮我把当前课题的实验对比派给 OMP，把 package.json 只读核查派给 Pi","allowDispatch":true,"source":"api"}'`;

  const curlDispatch = `curl -X POST http://127.0.0.1:4310/api/bot/dispatch \\
  -H "Content-Type: application/json" \\
  -d '{"agent":"codex","mode":"readonly","question":"只读检查 src/types.ts 的接口定义","sender":"MyExternalBot"}'`;

  const curlContext = `curl http://127.0.0.1:4310/api/bot/context`;

  const innerContent = (
    <div className={inline ? 'page-panel bot-inline-panel surface-card' : 'modal-card bot-modal glass'} onClick={(e) => e.stopPropagation()}>
      <div className="modal-head">
        <div className="bot-head-left">
          <span className="bot-hero-avatar">{bot.avatar}</span>
          <div>
            <div className="rail-eyebrow">Personal Agent · 主脑编排</div>
            <h2 className="modal-title">
              {bot.name} <span className="bot-role-sub">· {bot.role}</span>
            </h2>
          </div>
        </div>
        <button
          type="button"
          className="icon-btn-sm"
          onClick={onClose}
          aria-label="关闭主脑 Bot 面板"
        >
          <X size={16} />
        </button>
      </div>

        <div className="ms-tabs">
          <button
            type="button"
            className={`ms-tab ${tab === 'chat' ? 'active' : ''}`}
            onClick={() => setTab('chat')}
          >
            <MessageSquare size={14} />
            <span>主脑对话与派发</span>
          </button>
          <button
            type="button"
            className={`ms-tab ${tab === 'config' ? 'active' : ''}`}
            onClick={() => setTab('config')}
          >
            <Settings2 size={14} />
            <span>自定义 Bot</span>
          </button>
          <button
            type="button"
            className={`ms-tab ${tab === 'api' ? 'active' : ''}`}
            onClick={() => setTab('api')}
          >
            <Code2 size={14} />
            <span>外部接口 API</span>
          </button>
        </div>

        {/* ---- Tab 1: Chat & Sub-CLI Delegation ---- */}
        {tab === 'chat' && (
          <div className="bot-chat-wrap">
            <div className="bot-ctx-bar">
              <span className="ctx-pill">主线：{activeMainline?.title || '未设定'}</span>
              <span className="ctx-pill">{memoriesCount} 条记忆</span>
              <span className="ctx-pill">{skillsCount} 个 Skill</span>
              <span className="ctx-pill">
                引擎：{bot.backend === 'openai_compat' ? bot.apiModel || '自定义 API' : AGENT_CREATURE_META[bot.backend].name}
              </span>
              <button
                type="button"
                className="ghost-btn-xs ml-auto"
                onClick={() => {if(window.confirm('清空当前主线的聊天记录？')) void onClearChat()}}
                title="清空当前主线对话"
              >
                <Trash2 size={11} />
                <span>清空</span>
              </button>
            </div>

            {activeMainline && <button className="back-line" onClick={onReturn}>
              <span>{activeMainline.steps.find(s=>!s.done)?.title || '主线已完成'}</span>返回主线 ↗
            </button>}
            {reminder && !sending && <div className="refocus">
              这一步已聊了 {turns} 轮。现在能动手了吗？
              <button className="plain" onClick={onReturn}>返回主线</button>
              <button className="plain" onClick={()=>setDismissed(current.id+':'+turns)}>继续聊</button>
            </div>}
            <div className="bot-messages">
              {!!legacyMessages.length && activeMainline && <details className="old-chat">
                <summary>旧版对话 · 未关联主线（{legacyMessages.length}）</summary>
                {legacyMessages.map(m=><p key={m.id}>{m.role==='user'?'你':bot.name} · {m.text}</p>)}
              </details>}
              {!messages.length && current && <div className="chat-intro">
                <b>这一步要做什么？</b>
                <p>{current.description || current.title}</p>
                {current.note && <p>上次记录 · {current.note}</p>}
              </div>}
              {messages.map((m) => (
                <div key={m.id} className={`bot-msg role-${m.role}`}>
                  <div className="bm-head">
                    <span>{m.role === 'user' ? '你 · '+(activeMainline?.steps.find(s=>s.id===m.parentStepId)?.title || '自由对话') : `${bot.avatar} ${bot.name}`}</span>
                    {m.source === 'api' && <span className="bm-api-badge">API 调用</span>}
                    {m.durationMs && (
                      <span className="bm-meta">{(m.durationMs / 1000).toFixed(1)}s</span>
                    )}
                    {m.model && <span className="bm-meta">{m.model}</span>}
                  </div>
                  <div className="bm-text">{m.text}</div>

                  {m.delegations && m.delegations.length > 0 && (
                    <div className="bm-delegations">
                      <div className="bmd-title">
                        <Sparkles size={12} />
                        <span>已自动派发 {m.delegations.length} 个子 CLI 任务：</span>
                      </div>
                      {m.delegations.map((del) => {
                        const meta = AGENT_CREATURE_META[del.agent];
                        const liveQ = quests.find((q) => q.id === del.questId);
                        const status = liveQ?.status || 'queued';
                        return (
                          <button
                            key={del.questId}
                            type="button"
                            className={`bmd-card status-${status}`}
                            onClick={() => {
                              onOpenQuest(del.questId);
                              if (!inline) onClose();
                            }}
                          >
                            <span className="bmd-emoji">{meta.emoji}</span>
                            <div className="bmd-body">
                              <div className="bmd-q">
                                {del.mode === 'readonly' && <span className="readonly-mini-tag">只读</span>}
                                {del.question}
                              </div>
                              <div className="bmd-sub">
                                {meta.name} · {del.rationale}
                              </div>
                            </div>
                            <span className={`status-pill pill-${status}`}>
                              {status === 'waiting_challenge'
                                ? '待验收'
                                : status === 'mastered'
                                ? '已掌握'
                                : status === 'tool_use'
                                ? '调用工具'
                                : status === 'error'
                                ? '异常'
                                : '执行中'}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              ))}
              {sending && (
                <div className="bot-msg role-assistant thinking">
                  <Loader2 size={14} className="spin" />
                  <span>{bot.name} 正在思考并规划要派发给子 CLI 的任务…</span>
                </div>
              )}
              <div ref={bottomRef} />
            </div>

            {messages.length <= 2 && (
              <div className="bot-starters">
                {STARTER_PROMPTS.map((sp, i) => (
                  <button
                    key={i}
                    type="button"
                    className="starter-chip"
                    onClick={() => setDraft(sp)}
                  >
                    {sp}
                  </button>
                ))}
              </div>
            )}

            <form className="bot-input-bar" onSubmit={handleChatSubmit}>
              <div className="bot-input-row">
                <input
                  type="text"
                  className="bot-input"
                  placeholder={`向 ${bot.name} 提问，或自动派发子任务给 CLI…`}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                />
                {activeMainline && <button type="button" className="plain" disabled={!draft.trim()}
                  onClick={async () => {if(await onPark(draft)) {setDraft('');onReturn()}}}>暂存</button>}
                <button
                  type="submit"
                  className="dispatch-send-btn"
                  disabled={sending || !draft.trim()}
                >
                  {sending ? <Loader2 size={14} className="spin" /> : <Send size={14} />}
                  <span>发送</span>
                </button>
              </div>
              <label className="auto-dispatch-toggle">
                <input
                  type="checkbox"
                  checked={allowDispatch}
                  onChange={(e) => setAllowDispatch(e.target.checked)}
                />
                <span>自动拆解并派发子任务给 Pi / OMP / Codex</span>
              </label>
            </form>
          </div>
        )}

        {/* ---- Tab 2: Customize Bot Persona & Engine ---- */}
        {tab === 'config' && (
          <form className="bot-config-form" onSubmit={handleSave}>
            <div className="bc-grid-2">
              <label className="sc-field">
                <span>Bot 名称</span>
                <input
                  type="text"
                  className="sc-input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
              <label className="sc-field">
                <span>角色定位</span>
                <input
                  type="text"
                  className="sc-input"
                  value={role}
                  onChange={(e) => setRole(e.target.value)}
                />
              </label>
            </div>

            <div className="sc-field">
              <span>形象头像</span>
              <div className="avatar-row">
                {AVATAR_PRESETS.map((av) => (
                  <button
                    key={av}
                    type="button"
                    className={`avatar-chip ${avatar === av ? 'active' : ''}`}
                    onClick={() => setAvatar(av)}
                  >
                    {av}
                  </button>
                ))}
              </div>
            </div>

            <label className="sc-field">
              <span>人设与编排指令（System Prompt）</span>
              <textarea
                rows={3}
                className="planner-textarea"
                value={systemPrompt}
                onChange={(e) => setSystemPrompt(e.target.value)}
              />
            </label>

            <div className="sc-field">
              <span>主脑驱动引擎</span>
              <div className="engine-pills">
                {(['pi', 'omp', 'codex', 'openai_compat'] as BotBackend[]).map((bk) => (
                  <button
                    key={bk}
                    type="button"
                    className={`mini-pill ${backend === bk ? 'active' : ''}`}
                    onClick={() => setBackend(bk)}
                  >
                    {bk === 'openai_compat'
                      ? '🔌 自定义 OpenAI 兼容 API'
                      : `${AGENT_CREATURE_META[bk].emoji} ${AGENT_CREATURE_META[bk].name} CLI`}
                  </button>
                ))}
              </div>
            </div>

            {backend === 'openai_compat' && (
              <div className="api-fields-box">
                <label className="sc-field">
                  <span>API Base URL</span>
                  <input
                    type="text"
                    className="sc-input"
                    placeholder="https://api.openai.com/v1"
                    value={apiBaseUrl}
                    onChange={(e) => setApiBaseUrl(e.target.value)}
                  />
                </label>
                <div className="bc-grid-2">
                  <label className="sc-field">
                    <span>Model 名称</span>
                    <input
                      type="text"
                      className="sc-input"
                      placeholder="gpt-4o-mini / deepseek-chat"
                      value={apiModel}
                      onChange={(e) => setApiModel(e.target.value)}
                    />
                  </label>
                  <label className="sc-field">
                    <span>API Key（仅存本地服务端，不回传明文）</span>
                    <input
                      type="password"
                      className="sc-input"
                      placeholder={bot.hasApiKey ? `已配置 ${bot.apiKeyHint}（留空保持）` : 'sk-...'}
                      value={apiKeyDraft}
                      onChange={(e) => setApiKeyDraft(e.target.value)}
                    />
                  </label>
                </div>
                {bot.hasApiKey && (
                  <button
                    type="button"
                    className="ghost-btn-xs"
                    onClick={() => void onSaveConfig({ clearApiKey: true })}
                  >
                    清除已保存 Key
                  </button>
                )}
              </div>
            )}

            <div className="sc-field">
              <span>允许主脑自动调度的子 CLI 伙伴</span>
              <div className="worker-checks">
                {agents.map((a) => (
                  <label key={a.id} className="worker-check">
                    <input
                      type="checkbox"
                      checked={allowedWorkers.includes(a.id)}
                      onChange={() => toggleWorker(a.id)}
                    />
                    <span>
                      {a.emoji} {a.name}（{a.available ? `v${a.version}` : '未安装'}）
                    </span>
                  </label>
                ))}
              </div>
            </div>

            <div className="bc-toggles">
              <label className="worker-check">
                <input
                  type="checkbox"
                  checked={autoDispatch}
                  onChange={(e) => setAutoDispatch(e.target.checked)}
                />
                <span>默认允许自动派发子任务给 CLI</span>
              </label>
              <label className="worker-check">
                <input
                  type="checkbox"
                  checked={includeMemoryContext}
                  onChange={(e) => setIncludeMemoryContext(e.target.checked)}
                />
                <span>自动注入长期 Memory 与 Skills 上下文</span>
              </label>
            </div>

            <div className="sc-action-bar">
              <span className="sc-file-hint">
                配置保存到本地 <code>data/state.json</code>，API Key 绝不返回给前端。
              </span>
              <button type="submit" className="primary-btn-sm" disabled={saving}>
                {saving ? <Loader2 size={13} className="spin" /> : <CheckCircle2 size={13} />}
                <span>保存 Bot 配置</span>
              </button>
            </div>
          </form>
        )}

        {/* ---- Tab 3: External Bot REST API ---- */}
        {tab === 'api' && (
          <div className="api-doc-wrap">
            <div className="api-intro">
              <AlertTriangle size={14} className="gold-icon" />
              <span>
                任意外部 Personal Agent（飞书/Telegram Bot、脚本、n8n、OpenClaw 等）都可通过本地接口接入 QuietSea；如需鉴权，启动服务时设置环境变量 <code>QUIETSEA_BOT_TOKEN</code> 并在请求头携带 <code>Authorization: Bearer &lt;token&gt;</code>。
              </span>
            </div>

            <div className="cron-box">
              <div className="cron-head">
                <span>1. 获取实时学习上下文（主线 / Memory / Skills / 在线 CLI）</span>
                <button type="button" className="ghost-btn-xs" onClick={() => copyText('ctx', curlContext)}>
                  {copiedKey === 'ctx' ? <Check size={11} /> : <Copy size={11} />}
                  <span>{copiedKey === 'ctx' ? '已复制' : '复制'}</span>
                </button>
              </div>
              <code className="cron-code">{curlContext}</code>
            </div>

            <div className="cron-box">
              <div className="cron-head">
                <span>2. 与主脑 Bot 对话并自动派发子 CLI 任务</span>
                <button type="button" className="ghost-btn-xs" onClick={() => copyText('chat', curlChat)}>
                  {copiedKey === 'chat' ? <Check size={11} /> : <Copy size={11} />}
                  <span>{copiedKey === 'chat' ? '已复制' : '复制'}</span>
                </button>
              </div>
              <pre className="api-pre">{curlChat}</pre>
            </div>

            <div className="cron-box">
              <div className="cron-head">
                <span>3. 外部 Bot 直接派发指定 CLI 子任务（同步入海并实时推送 UI）</span>
                <button type="button" className="ghost-btn-xs" onClick={() => copyText('disp', curlDispatch)}>
                  {copiedKey === 'disp' ? <Check size={11} /> : <Copy size={11} />}
                  <span>{copiedKey === 'disp' ? '已复制' : '复制'}</span>
                </button>
              </div>
              <pre className="api-pre">{curlDispatch}</pre>
            </div>

            <div className="api-endpoints-list">
              <div><code>GET /api/bot/tasks</code> — 列出最近子任务与状态</div>
              <div><code>GET /api/bot/tasks/:id</code> — 查询单个任务的 Markdown 笔记、工具事件与验收题</div>
            </div>
          </div>
        )}
      </div>
  );

  if (inline) return innerContent;
  return (
    <div className="modal-backdrop" onClick={onClose}>
      {innerContent}
    </div>
  );
};
