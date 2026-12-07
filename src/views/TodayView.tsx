import { useMemo, useState, useEffect, useRef } from 'react'
import { CarrySheet } from '@/components/CarrySheet'
import { EntryRow } from '@/components/EntryRow'
import { Icon } from '@/components/Icon'
import { ImportSheet } from '@/components/ImportSheet'
import { ItemEditor } from '@/components/ItemEditor'
import { MonthPicker } from '@/components/MonthPicker'
import { NextBanner } from '@/components/NextBanner'
import { ProgressRing } from '@/components/ProgressRing'
import { SharePreview } from '@/components/SharePreview'
import { TodoEditor } from '@/components/TodoEditor'
import { useToast } from '@/hooks/toast'
import { DEFAULTS } from '@/config'
import { useStore } from '@/data/store'
import type { DayItem, Todo } from '@/data/types'
import { addDaysKey, fmtDateZh, fmtTimeRange, todayKey } from '@/lib/date'
import { buildPlan, entryDone, entryTitle, planStats } from '@/lib/plan'
import { renderCard, type CardLine } from '@/lib/sharecard'
import { computeStreak } from '@/lib/stats'

export function TodayView() {
  const store = useStore()
  const toast = useToast()
  const today = todayKey()
  const [dateKey, setDateKey] = useState(today)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [quick, setQuick] = useState('')
  const [editing, setEditing] = useState<Todo | null | 'new'>(null)
  const [editingItem, setEditingItem] = useState<DayItem | null>(null)
  const [preview, setPreview] = useState<{ url: string; name: string } | null>(null)
  const [importOpen, setImportOpen] = useState(false)
  const [order, setOrder] = useState<string[]>([])
  const [sortMode, setSortMode] = useState(false)
  const [carryOpen, setCarryOpen] = useState(false)
  const [loadedKey, setLoadedKey] = useState<string | null>(null)
  const [dragId, setDragId] = useState<string | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const dragMoved = useRef(false)

  // 切换日期时退出排序态并清空顺序缓存，随后由 effect 载入该日的自定义顺序。
  if (loadedKey !== dateKey) {
    setLoadedKey(dateKey)
    setSortMode(false)
    setOrder([])
  }

  // getDayOrder 是 store 内 useCallback([]) 的稳定引用，用作依赖可避免每次数据变动都重读，
  // 顺序的更新统一由「切日期 / 拖动 / 导入回调」三处显式触发。
  const loadDayOrder = store.getDayOrder
  useEffect(() => {
    void loadDayOrder(dateKey).then(setOrder)
  }, [dateKey, loadDayOrder])

  const entries = useMemo(
    () => buildPlan(store.todos, store.items, dateKey, order),
    [store.todos, store.items, dateKey, order],
  )
  const movable = entries.filter((e) => e.type !== 'occurrence' && !entryDone(e))

  // 拖动排序：按住手柄拖动时按指针位置实时把条目插到对应行，松手后一次性写库。
  useEffect(() => {
    if (!dragId) return
    const onMove = (e: PointerEvent) => {
      const list = listRef.current
      if (!list) return
      const rows = [...list.querySelectorAll<HTMLElement>('.entry')]
      const ids = rows.map((r) => r.dataset.id ?? '')
      const from = ids.indexOf(dragId)
      if (from === -1) return
      let pos = 0
      for (let i = 0; i < rows.length; i++) {
        const rect = rows[i].getBoundingClientRect()
        if (e.clientY > rect.top + rect.height / 2) pos = i + 1
      }
      if (pos === from || pos === from + 1) return
      const next = ids.slice()
      next.splice(from, 1)
      next.splice(pos > from ? pos - 1 : pos, 0, dragId)
      dragMoved.current = true
      setOrder(next)
    }
    const onUp = () => {
      const list = listRef.current
      if (list && dragMoved.current) {
        const ids = [...list.querySelectorAll<HTMLElement>('.entry')].map((r) => r.dataset.id ?? '')
        void store.setDayOrder(dateKey, ids)
      }
      dragMoved.current = false
      setDragId(null)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
    }
  }, [dragId, dateKey, store])

  const beginDrag = (e: React.PointerEvent, id: string) => {
    if (!sortMode) return
    e.preventDefault()
    dragMoved.current = false
    setDragId(id)
  }
  const stats = planStats(entries)
  const streak = useMemo(
    () => computeStreak(store.todos, store.items, DEFAULTS.streakThreshold),
    [store.todos, store.items],
  )

  const lines: CardLine[] = entries.map((e) => ({
    text: entryTitle(e),
    done: entryDone(e),
    meta:
      e.type === 'occurrence'
        ? fmtTimeRange(e.occ.startAt, e.occ.endAt)
        : e.type === 'task'
          ? `截止 ${e.todo.dueDate ?? ''}`
          : '临时计划',
  }))

  const exportPlan = () => {
    const url = renderCard({
      title: '今日计划',
      dateLabel: `${dateKey.slice(0, 4)}年${fmtDateZh(dateKey)}`,
      lines: lines.map((l) => ({ ...l, done: false })),
      stats: [
        { label: '计划项', value: String(entries.length) },
        { label: '定时事件', value: String(entries.filter((e) => e.type === 'occurrence').length) },
        { label: '截止任务', value: String(entries.filter((e) => e.type === 'task').length) },
      ],
      footerNote: '列于一天开始之前 · 完成度规则：全部勾选即 100%',
      signature: store.settings.displayName,
    })
    setPreview({ url, name: `kairos-plan-${dateKey}.png` })
  }

  const exportReport = () => {
    const url = renderCard({
      title: '今日完成报告',
      dateLabel: `${dateKey.slice(0, 4)}年${fmtDateZh(dateKey)}`,
      lines,
      stats: [
        { label: '完成度', value: `${Math.round(stats.rate * 100)}%` },
        { label: '已完成', value: `${stats.done}/${stats.total}` },
        { label: '连续天数', value: String(streak) },
      ],
      footerNote: `完成度 ≥ ${Math.round(DEFAULTS.streakThreshold * 100)}% 计入连续天数`,
      signature: store.settings.displayName,
    })
    setPreview({ url, name: `kairos-report-${dateKey}.png` })
  }

  const addQuick = async () => {
    const text = quick.trim()
    if (!text) return
    await store.addItem(dateKey, text)
    setQuick('')
    toast('已加入今日计划')
  }

  return (
    <>
      {dateKey === today && <NextBanner />}

      <div className="row">
        <button className="icon-btn" onClick={() => setDateKey(addDaysKey(dateKey, -1))} aria-label="前一天">
          <Icon name="chevron-left" />
        </button>
        <div style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
          <button
            className="btn ghost small"
            style={{ fontSize: 15, fontWeight: 650 }}
            aria-expanded={pickerOpen}
            onClick={() => setPickerOpen((v) => !v)}
          >
            <Icon name="calendar" size={14} />
            {fmtDateZh(dateKey)}
          </button>
          {dateKey !== today && !pickerOpen && (
            <button className="btn ghost small" onClick={() => setDateKey(today)}>
              回到今天
            </button>
          )}
        </div>
        <button className="icon-btn" onClick={() => setDateKey(addDaysKey(dateKey, 1))} aria-label="后一天">
          <Icon name="chevron-right" />
        </button>
      </div>

      {pickerOpen && (
        <MonthPicker
          todos={store.todos}
          items={store.items}
          selected={dateKey}
          onPick={(key) => {
            setDateKey(key)
            setPickerOpen(false)
          }}
        />
      )}

      <div className="card">
        <div className="row">
          <div>
            <div style={{ fontSize: 15, fontWeight: 650 }}>今日完成度</div>
            <div className="small muted" style={{ marginTop: 4 }}>
              已完成 {stats.done} / {stats.total} 项 · 连续 {streak} 天
            </div>
            <div className="row" style={{ gap: 8, marginTop: 12 }}>
              <button className="btn small" onClick={exportPlan}>
                <Icon name="image" size={14} />
                导出计划
              </button>
              <button className="btn small" onClick={exportReport}>
                <Icon name="image" size={14} />
                导出报告
              </button>
              <button className="btn small" onClick={() => setImportOpen(true)}>
                <Icon name="download" size={14} />
                导入计划
              </button>
            </div>
          </div>
          <ProgressRing rate={stats.rate} size={84} stroke={8} />
        </div>
      </div>

      <div className="row" style={{ gap: 8 }}>
        <input
          className="input"
          placeholder="临时加一件事，回车确认"
          value={quick}
          onChange={(e) => setQuick(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void addQuick()
          }}
        />
        <button className="btn primary" onClick={() => void addQuick()} aria-label="添加">
          <Icon name="plus" />
        </button>
      </div>

      {entries.length === 0 ? (
        <div className="empty">
          <Icon name="calendar-check" />
          <div>这一天还没有安排</div>
          <button className="btn primary small" onClick={() => setEditing('new')}>
            新建一个待办
          </button>
        </div>
      ) : (
        <>
          <div className="row">
            <span className="small muted">共 {entries.length} 项</span>
            <div style={{ display: 'flex', gap: 8 }}>
              {movable.length > 0 && (
                <button className="btn small" onClick={() => setCarryOpen(true)}>
                  迁移到次日
                </button>
              )}
              {entries.length > 1 && (
                <button
                  className={`btn small${sortMode ? ' primary' : ''}`}
                  onClick={() => setSortMode((v) => !v)}
                >
                  {sortMode ? '完成排序' : '排序'}
                </button>
              )}
            </div>
          </div>
          {sortMode && (
            <div className="small muted">按住条目右侧手柄上下拖动调整顺序，顺序按天保存。</div>
          )}
          <div className="entry-list" ref={listRef}>
            {entries.map((e) => (
              <EntryRow
                key={e.id}
                entry={e}
                onToggle={() => void store.toggleEntry(e)}
                onEdit={
                  sortMode
                    ? undefined
                    : e.type === 'item'
                      ? () => setEditingItem(e.item)
                      : () => setEditing(e.todo)
                }
                onDragStart={sortMode ? (ev) => beginDrag(ev, e.id) : undefined}
                dragging={dragId === e.id}
              />
            ))}
          </div>
        </>
      )}

      {editing !== null && (
        <TodoEditor
          initial={editing === 'new' ? null : editing}
          defaultRemind={store.settings.defaultRemind}
          defaultLeadMin={store.settings.defaultLeadMin}
          onSave={store.saveTodo}
          onDelete={store.removeTodo}
          onClose={() => setEditing(null)}
        />
      )}
      {editingItem && (
        <ItemEditor
          initial={editingItem}
          onSave={store.updateItem}
          onDelete={store.removeItem}
          onClose={() => setEditingItem(null)}
        />
      )}
      {importOpen && (
        <ImportSheet dateKey={dateKey} onClose={() => setImportOpen(false)} onImported={setOrder} />
      )}
      {carryOpen && <CarrySheet entries={movable} dateKey={dateKey} onClose={() => setCarryOpen(false)} />}
      {preview && <SharePreview dataUrl={preview.url} filename={preview.name} onClose={() => setPreview(null)} />}
    </>
  )
}
