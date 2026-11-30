window.__ModuleLoader__.load({
  id: '@sanmumu/dsh-qwenwork-models',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useCallback, useRef } = React

    const NS = 'qwenwork-models'

    const ZH = {
      'login.add':'网页登录添加账号', 'login.open':'打开官方登录页（登录后保持此设置页打开）', 'login.cancel':'取消登录',
      'login.starting':'正在创建授权链接…', 'login.pending':'等待在官方页面完成登录/扫码…', 'login.verifying':'正在验证模型并加入账号池…',
      'login.complete':'已加入账号池', 'login.failed':'登录未完成', 'login.expired':'授权链接已过期', 'login.cancelled':'已取消',
      'disclaimer.title': '非官方集成 · 仅限本人账号自用',
      'disclaimer.body': '本插件与千问办公/阿里无隶属关系，未获授权。它读取你本机客户端的登录凭证来调用该账号的模型服务，可能违反厂商服务条款并导致账号受限，风险自负。插件不代为登录、不伪造身份、不分享或导出账号。需要正式接入请使用厂商官方 API。',
      'section.label': '千问办公模型',
      'meta.title': '千问办公模型',
      'page.title': '千问办公模型',
      'page.subtitle': '把本机「千问办公」桌面端的对话模型接入 Harness 模型列表。凭证由千问办公自己签发，每次启动都会变，这里每次刷新都重新读取。',
      'page.refresh': '刷新状态',
      'page.checking': '检查中…',
      'page.status': '通道状态',
      'page.ready': '可用',
      'page.notReady': '不可用',
      'page.baseUrl': '推理地址',
      'page.expiresAt': '凭证到期',
      'pool.title': '账号池',
      'pool.hint': '在千问办公桌面端手动切换账号后，点击「添加当前桌面账号」。这里只添加当前账号，不会自动切换或添加。',
      'pool.label': '账号备注',
      'pool.capture': '添加当前桌面账号',
      'pool.empty': '尚未添加账号。',
      'pool.save': '保存备注',
      'pool.enable': '启用',
      'pool.disable': '停用',
      'pool.enabled': '已启用',
      'pool.disabled': '已停用',
      'pool.remove': '移除',
      'pool.confirmRemove': '确定从账号池移除「{label}」？这不会退出千问办公桌面端。',
      'pool.cooldown': '冷却至',
      'pool.lastError': '最近错误',
      'pool.state': '状态',
      'pool.state.ready': '可用',
      'pool.state.disabled': '已停用',
      'pool.state.cooldown': '冷却中',
      'pool.state.expired': '凭证已过期',
      'pool.state.renewal-error': '续签异常',
      'pool.balance': '积分余额',
      'pool.balance.unknown': '尚未查询',
      'pool.balance.unavailable': '此账号没有余额查询授权，请重新网页登录添加',
      'pool.balance.error': '余额查询失败',
      'pool.balance.exhausted': '已用尽',
      'pool.balanceUnit': '{amount} 积分',
      'pool.balanceDetail': '已用 {used} / 总额 {total}',
      'pool.balanceCheckedAt': '查询于 {time}',
      'pool.refreshingBalance': '正在查询余额…',
      'watchdog.title': '保活看护',
      'watchdog.healthy': '全部账号正常',
      'watchdog.attention': '有账号需要处理',
      'watchdog.error': '巡检失败',
      'watchdog.never': '尚未巡检',
      'watchdog.lastRun': '上次巡检：{time}',
      'watchdog.alarm': '重新登录或重新导入该账号',
      'pool.preferred': '当前使用账号',
      'pool.preferredAuto': '自动（轮换 + 故障切换）',
      'pool.preferredHint': '选定后新请求优先使用该账号；它失效时仍会自动切换到其他可用账号，不会中断。',
      'pool.preferredActive': '当前固定',
      'pool.preferredInvalid': '指定账号已不存在，已回退自动轮换',
      'pool.setPreferred': '设为当前使用',
      'modelSettings.title': '模型设置',
      'modelSettings.hint': '关闭后该模型不出现在选择器；上下文窗口留空表示用默认值；输入类型决定能否发送图片。图片能力需模型实际支持，填写不当会由上游报错。',
      'modelSettings.enabled': '启用',
      'modelSettings.contextWindow': '上下文窗口',
      'modelSettings.contextPlaceholder': '留空=默认 {defaultValue}',
      'modelSettings.protocol': '协议',
      'modelSettings.protocolOpenai': 'OpenAI 兼容',
      'modelSettings.protocolAnthropic': 'Anthropic',
      'modelSettings.inputTypes': '输入类型',
      'modelSettings.text': '文本',
      'modelSettings.image': '图片',
      'modelSettings.save': '保存',
      'modelSettings.reset': '恢复默认',
      'modelSettings.saved': '模型设置已保存，模型目录将刷新。',
      'modelSettings.invalidContext': '上下文窗口需为正整数',
      'modelSettings.disabledTag': '已关闭',
      'modelSettings.visionYes': '实测支持图片',
      'modelSettings.visionNo': '实测不支持图片',
      'pool.strategy': '策略',
      'pool.sticky': '会话固定账号',
      'pool.storage': '凭证存储',
      'pool.working': '处理中…',
      'pool.error': '账号操作失败',
      'pool.success': '账号操作已完成。',
      'pool.unavailable': '账号池状态暂不可用，请刷新后重试。',
      'page.models': '可用模型',
      'page.modelsHint': '在模型选择器里选「千问办公」分组即可。',
      'page.howto': '怎么用',
      'page.howtoBody': '打开任意对话，点右下角模型名 → 选「千问办公」→ 选具体模型。',
      'page.fix': '凭证过期或读不到时，打开「千问办公」随便发一句话让它自动续签，再回来刷新。',
      'page.error': '读取失败',
      'page.checkedAt': '上次检查：{time}',
    }

    const EN = {
      'login.add':'Add account via web login', 'login.open':'Open official login (keep this settings page open)', 'login.cancel':'Cancel login',
      'login.starting':'Creating authorization link…', 'login.pending':'Waiting for official login or QR approval…', 'login.verifying':'Verifying model access…',
      'login.complete':'Account added', 'login.failed':'Login failed', 'login.expired':'Link expired', 'login.cancelled':'Cancelled',
      'disclaimer.title': 'Unofficial integration · your own account only',
      'disclaimer.body': 'This plugin is not affiliated with or authorized by QwenWork/Alibaba. It reads your local client credential to call that account\'s model service, which may violate the vendor\'s terms and can get the account restricted. Use at your own risk. It never signs in for you, fakes identity, or shares/exports accounts. For supported access, use the vendor\'s official API.',
      'section.label': 'QwenWork Models',
      'meta.title': 'QwenWork Models',
      'page.title': 'QwenWork Models',
      'page.subtitle': "Registers the chat models of the local QwenWork desktop app as a Harness provider. Its credentials are issued by QwenWork itself and change on every launch, so this page re-reads them each time.",
      'page.refresh': 'Refresh status',
      'page.checking': 'Checking…',
      'page.status': 'Channel status',
      'page.ready': 'Ready',
      'page.notReady': 'Unavailable',
      'page.baseUrl': 'Inference endpoint',
      'page.expiresAt': 'Credential expires',
      'pool.title': 'Account pool',
      'pool.hint': 'Switch accounts manually in the QwenWork desktop app, then click “Add current desktop account”. This only captures the current account; it never switches or adds accounts automatically.',
      'pool.label': 'Account label',
      'pool.capture': 'Add current desktop account',
      'pool.empty': 'No accounts added yet.',
      'pool.save': 'Save label',
      'pool.enable': 'Enable',
      'pool.disable': 'Disable',
      'pool.enabled': 'Enabled',
      'pool.disabled': 'Disabled',
      'pool.remove': 'Remove',
      'pool.confirmRemove': 'Remove “{label}” from the account pool? This does not sign out of the QwenWork desktop app.',
      'pool.cooldown': 'Cooldown until',
      'pool.lastError': 'Last error',
      'pool.state': 'Status',
      'pool.state.ready': 'Ready',
      'pool.state.disabled': 'Disabled',
      'pool.state.cooldown': 'Cooling down',
      'pool.state.expired': 'Credential expired',
      'pool.state.renewal-error': 'Renewal error',
      'pool.balance': 'Credit balance',
      'pool.balance.unknown': 'Not queried yet',
      'pool.balance.unavailable': 'This account has no balance authorization; add it again via web login',
      'pool.balance.error': 'Balance query failed',
      'pool.balance.exhausted': 'Exhausted',
      'pool.balanceUnit': '{amount} credits',
      'pool.balanceDetail': 'Used {used} / total {total}',
      'pool.balanceCheckedAt': 'Queried at {time}',
      'pool.refreshingBalance': 'Querying balance…',
      'watchdog.title': 'Keep-alive watchdog',
      'watchdog.healthy': 'All accounts healthy',
      'watchdog.attention': 'Accounts need attention',
      'watchdog.error': 'Check failed',
      'watchdog.never': 'Not checked yet',
      'watchdog.lastRun': 'Last check: {time}',
      'watchdog.alarm': 'Sign in again or re-import this account',
      'pool.preferred': 'Active account',
      'pool.preferredAuto': 'Automatic (rotate + failover)',
      'pool.preferredHint': 'New requests prefer this account; if it becomes unavailable the pool still fails over to another usable account.',
      'pool.preferredActive': 'Pinned',
      'pool.preferredInvalid': 'The pinned account no longer exists; falling back to automatic rotation.',
      'pool.setPreferred': 'Use this account',
      'modelSettings.title': 'Model settings',
      'modelSettings.hint': 'Disabled models disappear from the picker. Leave the context window empty to use the default. Input types control whether images can be sent; the model must actually support images or the upstream will reject the request.',
      'modelSettings.enabled': 'Enabled',
      'modelSettings.contextWindow': 'Context window',
      'modelSettings.contextPlaceholder': 'Empty = default {defaultValue}',
      'modelSettings.protocol': 'Protocol',
      'modelSettings.protocolOpenai': 'OpenAI compatible',
      'modelSettings.protocolAnthropic': 'Anthropic',
      'modelSettings.inputTypes': 'Input types',
      'modelSettings.text': 'Text',
      'modelSettings.image': 'Image',
      'modelSettings.save': 'Save',
      'modelSettings.reset': 'Reset to default',
      'modelSettings.saved': 'Model settings saved; the model catalog will refresh.',
      'modelSettings.invalidContext': 'Context window must be a positive integer',
      'modelSettings.disabledTag': 'Disabled',
      'modelSettings.visionYes': 'image input verified',
      'modelSettings.visionNo': 'image input unsupported',
      'pool.strategy': 'Strategy',
      'pool.sticky': 'Session-sticky',
      'pool.storage': 'Credential storage',
      'pool.working': 'Working…',
      'pool.error': 'Account action failed',
      'pool.success': 'Account action completed.',
      'pool.unavailable': 'Account pool status is unavailable. Refresh and try again.',
      'page.models': 'Available models',
      'page.modelsHint': 'Pick the “QwenWork Models” group in the model selector.',
      'page.howto': 'How to use',
      'page.howtoBody': 'Open any conversation, click the model name at the bottom right, choose “QwenWork Models”, then pick a model.',
      'page.fix': 'If the credential expired or is unreadable, send any message in the QwenWork app so it re-signs, then refresh here.',
      'page.error': 'Read failed',
      'page.checkedAt': 'Last checked: {time}',
    }

    const css = {
      page: {
        display: 'flex',
        flexDirection: 'column',
        gap: '16px',
        padding: '4px 2px 24px',
        color: 'var(--dsw-alias-label-primary)',
      },
      headerRow: {
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'space-between',
        gap: '16px',
        flexWrap: 'wrap',
      },
      subtitle: {
        margin: 0,
        maxWidth: '62ch',
        fontSize: '12.5px',
        lineHeight: 1.6,
        color: 'var(--dsw-alias-label-secondary)',
      },
      disclaimer: {
        background: 'var(--dsw-alias-bg-layer-2)',
        border: '1px solid var(--dsw-alias-state-warn-primary)',
        borderRadius: '10px',
        padding: '10px 12px',
        fontSize: '12px',
        lineHeight: 1.65,
        color: 'var(--dsw-alias-label-secondary)',
      },
      card: {
        background: 'var(--dsw-alias-bg-layer-1)',
        border: '1px solid var(--dsw-alias-border-l1)',
        borderRadius: '12px',
        padding: '14px 16px',
      },
      cardTitle: {
        margin: '0 0 10px',
        fontSize: '13px',
        fontWeight: 600,
      },
      statGrid: {
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
        gap: '12px',
      },
      statLabel: {
        fontSize: '11px',
        color: 'var(--dsw-alias-label-tertiary)',
        marginBottom: '3px',
      },
      statValue: {
        fontSize: '13px',
        wordBreak: 'break-all',
        fontVariantNumeric: 'tabular-nums',
      },
      pill: on => ({
        display: 'inline-flex',
        alignItems: 'center',
        gap: '6px',
        padding: '3px 10px',
        borderRadius: '999px',
        fontSize: '11.5px',
        fontWeight: 600,
        lineHeight: 1.6,
        background: 'var(--dsw-alias-bg-layer-2)',
        border: '1px solid ' + (on ? 'var(--dsw-alias-state-success-primary)' : 'var(--dsw-alias-state-warn-primary)'),
        color: on ? 'var(--dsw-alias-state-success-primary)' : 'var(--dsw-alias-state-warn-primary)',
      }),
      dot: on => ({
        width: '7px',
        height: '7px',
        borderRadius: '50%',
        background: on ? 'var(--dsw-alias-state-success-primary)' : 'var(--dsw-alias-state-warn-primary)',
      }),
      button: {
        appearance: 'none',
        border: '1px solid var(--dsw-alias-border-l2)',
        background: 'var(--dsw-alias-bg-layer-2)',
        color: 'var(--dsw-alias-label-primary)',
        borderRadius: '8px',
        padding: '5px 12px',
        fontSize: '12px',
        fontWeight: 500,
        cursor: 'pointer',
        lineHeight: 1.5,
      },
      input: {
        minWidth: 0,
        flex: '1 1 180px',
        border: '1px solid var(--dsw-alias-border-l2)',
        background: 'var(--dsw-alias-bg-layer-2)',
        color: 'var(--dsw-alias-label-primary)',
        borderRadius: '8px',
        padding: '6px 10px',
        fontSize: '12px',
      },
      poolActions: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' },
      account: {
        border: '1px solid var(--dsw-alias-border-l1)',
        borderRadius: '8px',
        padding: '12px',
        display: 'flex',
        flexDirection: 'column',
        gap: '8px',
      },
      notice: tone => ({
        borderRadius: '10px',
        padding: '10px 12px',
        fontSize: '12.5px',
        lineHeight: 1.6,
        background: 'var(--dsw-alias-bg-layer-2)',
        border: '1px solid ' + (tone === 'error'
          ? 'var(--dsw-alias-state-error-primary)'
          : 'var(--dsw-alias-state-warn-primary)'),
      }),
      list: {
        display: 'flex',
        flexDirection: 'column',
        gap: '2px',
        marginTop: '8px',
      },
      row: {
        display: 'flex',
        alignItems: 'baseline',
        gap: '10px',
        padding: '6px 8px',
        borderRadius: '7px',
      },
      rowName: {
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
        fontSize: '12px',
      },
      rowDesc: {
        fontSize: '11.5px',
        color: 'var(--dsw-alias-label-tertiary)',
      },
      hint: {
        fontSize: '11.5px',
        color: 'var(--dsw-alias-label-tertiary)',
        lineHeight: 1.7,
      },
    }

    async function fetchStatus() {
      const response = await fetch('/plugins/qwenwork-models/status', {
        headers: { accept: 'application/json' },
      })
      if (!response.ok) throw new Error('status ' + response.status)
      return response.json()
    }

    async function mutatePool(payload) {
      const response = await fetch('/plugins/qwenwork-models/pool', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          accept: 'application/json',
          'content-type': 'application/json',
          'x-qwenwork-action': 'pool-v1',
        },
        body: JSON.stringify(payload),
      })
      const text = await response.text()
      let result
      try { result = text ? JSON.parse(text) : null } catch { result = null }
      if (!response.ok || result?.ok === false) {
        const detail = result?.message ?? result?.error
        throw new Error(typeof detail === 'string' ? detail : 'pool ' + response.status)
      }
      return result
    }

    function formatBalance(balance, t) {
      if (!balance) return t('pool.balance.unknown')
      if (balance.state === 'unavailable') return String(balance.message || t('pool.balance.unavailable'))
      if (balance.state === 'error') return t('pool.balance.error') + '：' + String(balance.message || '') + (balance.checkedAt ? ' · ' + t('pool.balanceCheckedAt', { time: new Date(balance.checkedAt).toLocaleTimeString() }) : '')
      if (balance.state !== 'ok' || typeof balance.remaining !== 'number') return t('pool.balance.unknown')
      let text = t('pool.balanceUnit', { amount: balance.remaining })
      if (balance.exhausted) text += ' · ' + t('pool.balance.exhausted')
      if (typeof balance.used === 'number' && typeof balance.total === 'number') text += ' · ' + t('pool.balanceDetail', { used: balance.used, total: balance.total })
      if (balance.checkedAt) text += ' · ' + t('pool.balanceCheckedAt', { time: new Date(balance.checkedAt).toLocaleTimeString() })
      return text
    }

    function PoolAccount({ account, t, disabled, onAction }) {
      const [label, setLabel] = useState(account.label ?? '')
      useEffect(() => { setLabel(account.label ?? '') }, [account.label])
      return h('div', { style: css.account },
        h('div', { style: css.poolActions },
          h('input', {
            style: css.input,
            value: label,
            'aria-label': t('pool.label') + ': ' + (account.label || account.id),
            disabled,
            onChange: event => setLabel(event.target.value),
          }),
          h('button', {
            type: 'button', style: css.button,
            disabled: disabled || label.trim() === (account.label ?? ''),
            onClick: () => onAction({ action: 'update', id: account.id, label: label.trim() }),
          }, t('pool.save')),
          h('button', {
            type: 'button', style: css.button, disabled,
            onClick: () => onAction({ action: 'update', id: account.id, enabled: !account.enabled }),
          }, t(account.enabled ? 'pool.disable' : 'pool.enable')),
          h('button', {
            type: 'button', style: css.button, disabled,
            onClick: () => {
              if (window.confirm(t('pool.confirmRemove', { label: account.label || account.id }))) {
                onAction({ action: 'remove', id: account.id })
              }
            },
          }, t('pool.remove'))),
        h('div', { style: css.hint }, t(account.enabled ? 'pool.enabled' : 'pool.disabled')),
        h('div', { style: css.hint }, t('pool.state') + ': ' + t('pool.state.' + String(account.state ?? 'ready'))),
        h('div', { style: css.hint }, t('pool.balance') + ': ' + formatBalance(account.balance, t)),
        h('div', { style: css.hint }, t('page.expiresAt') + ': ' + (account.expiresAt || '—')),
        account.cooldownUntil ? h('div', { style: css.hint }, t('pool.cooldown') + ': ' + account.cooldownUntil) : null,
        account.lastError ? h('div', { style: { ...css.hint, overflowWrap: 'anywhere' } }, t('pool.lastError') + ': ' + String(account.lastError)) : null)
    }

    function ModelRow({ model, t, disabled, onSave, onReset }) {
      const [context, setContext] = useState(model.contextWindow === null || model.contextWindow === undefined ? '' : String(model.contextWindow))
      useEffect(() => { setContext(model.contextWindow === null || model.contextWindow === undefined ? '' : String(model.contextWindow)) }, [model.contextWindow])
      const [enabled, setEnabled] = useState(model.enabled !== false)
      useEffect(() => { setEnabled(model.enabled !== false) }, [model.enabled])
      const [types, setTypes] = useState(Array.isArray(model.inputModalities) ? model.inputModalities : ['text'])
      useEffect(() => { setTypes(Array.isArray(model.inputModalities) ? model.inputModalities : ['text']) }, [model.inputModalities])
      const toggleType = value => setTypes(prev => prev.includes(value) ? (prev.length > 1 ? prev.filter(x => x !== value) : prev) : [...prev, value])
      const dirty = enabled !== (model.enabled !== false) || context !== (model.contextWindow === null || model.contextWindow === undefined ? '' : String(model.contextWindow)) || types.join(',') !== (Array.isArray(model.inputModalities) ? model.inputModalities : ['text']).join(',')
      return h('div', { style: css.account },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' } },
          h('span', { style: css.rowName }, model.id),
          h('span', { style: css.rowDesc }, model.name),
          model.protocol ? h('span', { style: { ...css.rowDesc, color: 'var(--dsw-alias-label-secondary)' } }, t('modelSettings.protocol') + ': ' + (model.protocol === 'anthropic' ? t('modelSettings.protocolAnthropic') : t('modelSettings.protocolOpenai'))) : null,
          model.vision ? h('span', { style: { ...css.rowDesc, color: 'var(--dsw-alias-state-success-primary)' } }, t('modelSettings.visionYes')) : null,
          model.vision === false ? h('span', { style: { ...css.rowDesc, color: 'var(--dsw-alias-label-tertiary)' } }, t('modelSettings.visionNo')) : null,
          h('label', { style: { display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px', cursor: 'pointer' } },
            h('input', { type: 'checkbox', checked: enabled, disabled, onChange: e => setEnabled(e.target.checked) }),
            t('modelSettings.enabled'))),
        h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', marginTop: '8px', flexWrap: 'wrap' } },
          h('label', { style: { fontSize: '12px' } }, t('modelSettings.contextWindow')),
          h('input', {
            style: { ...css.input, maxWidth: '180px' }, inputMode: 'numeric', value: context,
            placeholder: t('modelSettings.contextPlaceholder', { defaultValue: String(model.defaultContextWindow ?? 200000) }),
            disabled, 'aria-label': t('modelSettings.contextWindow') + ': ' + model.id,
            onChange: e => setContext(e.target.value.replace(/[^\d]/g, '')),
          }),
          h('span', { style: { fontSize: '12px' } }, t('modelSettings.inputTypes') + ':'),
          ['text', 'image'].map(value => h('label', { key: value, style: { display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '12px', cursor: 'pointer' } },
            h('input', { type: 'checkbox', checked: types.includes(value), disabled, onChange: () => toggleType(value) }),
            t('modelSettings.' + value)))),
        h('div', { style: { display: 'flex', gap: '8px', marginTop: '8px' } },
          h('button', {
            type: 'button', style: css.button, disabled: disabled || !dirty,
            onClick: () => onSave({ action: 'model-update', id: model.id, enabled, contextWindow: context === '' ? null : Number(context), inputModalities: types }),
          }, t('modelSettings.save')),
          h('button', { type: 'button', style: css.button, disabled, onClick: () => onReset({ action: 'model-reset', id: model.id }) }, t('modelSettings.reset'))))
    }

    function QwenWorkModelsSection() {
      const locale = window.__dshQwenWorkModelsLocale
      const t = useCallback((key, vars) => {
        let text
        try {
          text = locale ? locale(key) : key
        } catch {
          text = key
        }
        if (typeof text !== 'string' || text === key) text = ZH[key] ?? EN[key] ?? key
        if (vars) {
          for (const [name, value] of Object.entries(vars)) {
            text = text.split('{' + name + '}').join(String(value))
          }
        }
        return text
      }, [locale])

      const [status, setStatus] = useState(null)
      const [error, setError] = useState(null)
      const [busy, setBusy] = useState(true)
      const [captureLabel, setCaptureLabel] = useState('')
      const [poolBusy, setPoolBusy] = useState(false)
      const [poolError, setPoolError] = useState(null)
      const [poolSuccess, setPoolSuccess] = useState(false)
      const [login, setLogin] = useState(null)
      const loginRequest = useCallback(async payload => {
        const r = await fetch('/plugins/qwenwork-models/pool',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json','x-qwenwork-action':'pool-v1'},body:JSON.stringify(payload)})
        const data = await r.json()
        if (!r.ok || !data.ok) throw new Error(data.error || 'Authorization failed')
        return data.login
      }, [])
      const poolPending = useRef(false)
      const mounted = useRef(true)

      const load = useCallback(async () => {
        setBusy(true)
        setError(null)
        try {
          const next = await fetchStatus()
          if (!mounted.current) return
          setStatus(next)
        } catch (cause) {
          if (!mounted.current) return
          setError(cause instanceof Error ? cause.message : String(cause))
        } finally {
          if (mounted.current) setBusy(false)
        }
      }, [])

      useEffect(() => {
        mounted.current = true
        load()
        return () => {
          mounted.current = false
        }
      }, [load])

      const actOnPool = useCallback(async payload => {
        if (poolPending.current) return
        poolPending.current = true
        setPoolBusy(true)
        setPoolError(null)
        setPoolSuccess(false)
        try {
          await mutatePool(payload)
          if (!mounted.current) return
          if (payload.action === 'capture') setCaptureLabel('')
          setPoolSuccess(true)
          await load()
        } catch (cause) {
          if (mounted.current) setPoolError(cause instanceof Error ? cause.message : String(cause))
        } finally {
          poolPending.current = false
          if (mounted.current) setPoolBusy(false)
        }
      }, [load])

      useEffect(() => {
        if (!login || !['pending','verifying'].includes(login.phase)) return
        let disposed=false
        const timer=setTimeout(async()=>{
          try {const next=await loginRequest({action:'login-poll',id:login.id});if(!disposed){setLogin(next);if(next.phase==='complete')load()}}
          catch(e){if(!disposed)setLogin({...login,phase:'failed',message:e.message})}
        },2000)
        return ()=>{disposed=true;clearTimeout(timer)}
      },[login,loginRequest,load])

      const ready = status?.ok === true
      const models = Array.isArray(status?.models) ? status.models : []
      const children = []

      children.push(h('div', { key: 'disclaimer', style: css.disclaimer },
        h('strong', null, t('disclaimer.title')),
        h('div', { style: { marginTop: '4px' } }, t('disclaimer.body'))))

      const badge = h('span', { style: css.pill(ready) },
        h('span', { style: css.dot(ready) }),
        status === null ? t('page.checking') : ready ? t('page.ready') : t('page.notReady'))

      const button = h('button', {
        type: 'button',
        style: css.button,
        onClick: load,
        disabled: busy || poolBusy,
      }, busy ? t('page.checking') : t('page.refresh'))

      children.push(h('div', { key: 'head', style: css.headerRow },
        h('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px', flex: 1, minWidth: 0 } },
          h('p', { style: css.subtitle }, t('page.subtitle')),
          h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } }, badge)),
        h('div', { style: { display: 'flex', gap: '8px' } }, button)))

      if (error !== null) {
        children.push(h('div', { key: 'err', style: css.notice('error') }, t('page.error') + '：' + error))
      }

      if (status !== null && !ready) {
        children.push(h('div', { key: 'warn', style: css.notice('warn') },
          String(status.message ?? t('page.fix'))))
      }

      const stats = [
        { key: 'page.status', value: status === null ? '—' : ready ? t('page.ready') : t('page.notReady') },
        { key: 'page.baseUrl', value: status?.baseUrl ?? '—' },
        { key: 'page.expiresAt', value: status?.expiresAt ?? '—' },
      ]

      children.push(h('section', { key: 'stats', style: css.card },
        h('div', { style: css.statGrid },
          stats.map(stat => h('div', { key: stat.key },
            h('div', { style: css.statLabel }, t(stat.key)),
            h('div', { style: css.statValue }, stat.value)))),
        status !== null
          ? h('div', { style: { ...css.hint, marginTop: '12px' } },
            t('page.checkedAt', { time: new Date().toLocaleTimeString() }))
          : null))

      const pool = status?.pool
      const accounts = Array.isArray(pool?.accounts) ? pool.accounts : []
      children.push(h('section', { key: 'pool', style: css.card },
        h('h3', { style: css.cardTitle }, t('pool.title')),
        h('p', { style: css.hint }, t('pool.hint')),
        h('button',{type:'button',style:css.button,disabled:!!login&&['pending','verifying','starting'].includes(login.phase),onClick:async()=>{
          setLogin({phase:'starting'});try{setLogin(await loginRequest({action:'login-start',label:captureLabel.trim()}))}catch(e){setLogin({phase:'failed',message:e.message})}
        }},t('login.add')),
        login ? h('div',{style:css.hint,role:'status'},
          t('login.'+login.phase),login.message ? ' · '+login.message : '',
          login.url ? h('a',{href:login.url,target:'_blank',rel:'noreferrer noopener',style:{display:'block',color:'var(--dsw-alias-brand-primary)'}},t('login.open')) : null,
          ['pending','verifying'].includes(login.phase) ? h('button',{type:'button',style:css.button,onClick:async()=>setLogin(await loginRequest({action:'login-cancel'}))},t('login.cancel')) : null
        ) : null,
        h('div', { style: css.poolActions },
          h('input', {
            style: css.input, value: captureLabel,
            placeholder: t('pool.label'), 'aria-label': t('pool.label'),
            disabled: busy || poolBusy || !pool,
            onChange: event => setCaptureLabel(event.target.value),
          }),
          h('button', {
            type: 'button', style: css.button,
            disabled: busy || poolBusy || !pool,
            onClick: () => actOnPool({ action: 'capture', label: captureLabel.trim() }),
          }, poolBusy ? t('pool.working') : t('pool.capture'))),
        poolError !== null ? h('div', { role: 'alert', style: { ...css.notice('error'), marginTop: '10px' } }, t('pool.error') + ': ' + poolError) : null,
        poolSuccess ? h('div', { role: 'status', style: css.hint }, t('pool.success')) : null,
        pool ? h('div', { style: { ...css.hint, marginTop: '10px' } },
          t('pool.strategy') + ': ' + (pool.strategy === 'session-sticky' ? t('pool.sticky') : String(pool.strategy ?? '—')) +
          ' · ' + t('pool.storage') + ': ' + String(pool.storage ?? '—')) : null,
        h('div', { style: { ...css.list, gap: '10px' }, 'aria-busy': poolBusy },
          !pool ? h('div', { style: css.hint }, t('pool.unavailable'))
            : accounts.length === 0 ? h('div', { style: css.hint }, t('pool.empty'))
              : accounts.map(account => h(PoolAccount, {
                key: account.id, account, t,
                disabled: busy || poolBusy,
                onAction: actOnPool,
              })))))

      children.push(h('section', { key: 'preferred', style: css.card },
        h('h3', { style: css.cardTitle }, t('pool.preferred')),
        h('div', { style: css.hint }, t('pool.preferredHint')),
        pool && pool.preferredValid === false ? h('div', { style: css.notice('warn'), marginTop: '8px' }, t('pool.preferredInvalid')) : null,
        h('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '10px' } },
          h('label', { style: { display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12.5px', cursor: 'pointer' } },
            h('input', {
              type: 'radio', name: 'qwenwork-preferred', checked: !pool || pool.preferred === 'auto',
              disabled: busy || poolBusy || !pool,
              onChange: () => actOnPool({ action: 'preferred', id: 'auto' }),
            }), t('pool.preferredAuto')),
          h('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px' } },
            accounts.map(account => h('label', { key: 'pref-' + account.id, style: { display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12.5px', cursor: 'pointer' } },
              h('input', {
                type: 'radio', name: 'qwenwork-preferred', checked: pool?.preferred === account.id,
                disabled: busy || poolBusy || !pool,
                onChange: () => actOnPool({ action: 'preferred', id: account.id }),
              }),
              (account.label || account.id) + (account.preferred ? ' · ' + t('pool.preferredActive') : '')))))))

      const wd = status?.watchdog
      if (wd) {
        const tone = wd.lastResult === 'healthy' ? 'healthy' : wd.lastResult === 'attention' ? 'attention' : wd.lastResult === 'error' ? 'error' : 'never'
        children.push(h('section', { key: 'watchdog', style: css.card },
          h('h3', { style: css.cardTitle }, t('watchdog.title')),
          h('div', { style: css.hint }, t('watchdog.' + (tone === 'never' ? 'never' : tone))),
          wd.lastRunAt ? h('div', { style: css.hint }, t('watchdog.lastRun', { time: new Date(wd.lastRunAt).toLocaleTimeString() })) : null,
          Array.isArray(wd.alarms) && wd.alarms.length
            ? h('div', { style: css.list }, wd.alarms.map(a => h('div', { key: a.id, style: { ...css.hint, overflowWrap: 'anywhere' } },
              (a.label || a.id) + '：' + String(a.reason) + ' · ' + t('watchdog.alarm'))))
            : null))
      }

      children.push(h('section', { key: 'models', style: css.card },
        h('h3', { style: css.cardTitle }, t('page.models')),
        h('div', { style: css.hint }, t('page.modelsHint')),
        h('div', { style: css.list },
          models.length === 0 ? h('div', { style: css.hint }, '(none)')
            : models.map(model => h('div', { key: model.id, style: css.row },
              h('span', { style: css.rowName }, model.id),
              h('span', { style: css.rowDesc }, model.name),
              model.enabled === false ? h('span', { style: { ...css.rowDesc, color: 'var(--dsw-alias-state-warn-primary)' } }, t('modelSettings.disabledTag')) : null)))))

      children.push(h('section', { key: 'modelSettings', style: css.card },
        h('h3', { style: css.cardTitle }, t('modelSettings.title')),
        h('div', { style: css.hint }, t('modelSettings.hint')),
        h('div', { style: { ...css.list, gap: '10px' } },
          models.map(model => h(ModelRow, {
            key: model.id, model, t,
            disabled: busy || poolBusy,
            onSave: actOnPool,
            onReset: actOnPool,
          })))))

      children.push(h('section', { key: 'howto', style: css.card },
        h('h3', { style: css.cardTitle }, t('page.howto')),
        h('div', { style: css.hint }, t('page.howtoBody'))))

      if (status !== null && !ready) {
        children.push(h('div', { key: 'fix', style: css.hint }, t('page.fix')))
      }

      return h('div', { style: css.page }, children)
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        const locale = ctx.locale

        ctx.effect(() => {
          const register = (ns, lang, dict) => {
            try {
              return locale.register(ns, lang, dict) ?? (() => {})
            } catch (cause) {
              if (/already has locale/i.test(String(cause?.message ?? cause))) return () => {}
              throw cause
            }
          }
          const disposers = []
          disposers.push(register(NS, 'zh', ZH))
          disposers.push(register(NS, 'en', EN))
          return () => {
            for (const dispose of disposers) {
              try {
                dispose()
              } catch {
                // 卸载清理失败不影响其它字典。
              }
            }
          }
        }, 'qwenwork-models: locale dictionaries')

        const bound = (() => {
          try {
            return locale.bind(NS)
          } catch {
            return key => key
          }
        })()
        window.__dshQwenWorkModelsLocale = bound

        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section',
          id: 'qwenwork-models',
          order: 18,
          label: () => bound('section.label'),
          locale: NS,
        }, QwenWorkModelsSection))
      },
    }
  },
})
