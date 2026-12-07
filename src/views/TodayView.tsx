import { useMemo, useState, useEffect } from 'react'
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

  // 切换日期时退出排序态并清空顺序缓存，随后由 effect 载入该日的自定义顺序。
  if (loadedKey !== dateKey) {
    setLoadedKey(dateKey)
    setSortMode(false)
    setOrder([])
  }

  useEffect(() => {
    void store.getDayOrder(dateKey).then(setOrder)
  }, [dateKey, store])

  const entries = useMemo(
    () => buildPlan(store.todos, store.items, dateKey, order),
    [store.todos, store.items, dateKey, order],
  )
  const movable = entries.filter((e) => e.type !== 'occurrence' && !entryDone(e))

  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir
    if (j < 0 || j >= entries.length) return
    const ids = entries.map((e) => e.id)
    ;[ids[i], ids[j]] = [ids[j], ids[i]]
    setOrder(ids)
    void store.setDayOrder(dateKey, ids)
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
            <div className="small muted">点条目右侧的箭头调整顺序，顺序按天保存。</div>
          )}
          {entries.map((e, i) => (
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
              onUp={sortMode ? (i > 0 ? () => move(i, -1) : undefined) : undefined}
              onDown={
                sortMode ? (i < entries.length - 1 ? () => move(i, 1) : undefined) : undefined
              }
            />
          ))}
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
      {importOpen && <ImportSheet dateKey={dateKey} onClose={() => setImportOpen(false)} />}
      {carryOpen && <CarrySheet entries={movable} dateKey={dateKey} onClose={() => setCarryOpen(false)} />}
      {preview && <SharePreview dataUrl={preview.url} filename={preview.name} onClose={() => setPreview(null)} />}
    </>
  )
}
