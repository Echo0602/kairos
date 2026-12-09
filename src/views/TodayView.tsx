import { useMemo, useState, useEffect, useLayoutEffect, useRef } from 'react'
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
  const [dragDelta, setDragDelta] = useState(0)
  const [overIndex, setOverIndex] = useState(-1)
  // 渲染期需要的让位几何（起点行号 + 行距），与拖动态同批更新，避免 render 中读 ref。
  const [dragStart, setDragStart] = useState<{ index: number; step: number } | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  // 拖动期间冻结的各行静态几何与起点，避免实时重排 DOM 造成「跳」。
  const dragRef = useRef<{
    ids: string[]
    tops: number[]
    heights: number[]
    startIndex: number
    step: number
    startY: number
    overIndex: number
  } | null>(null)
  // 松手后做一次 FLIP：让被拖行从手指位置平滑落回新槽位。
  const pendingFlip = useRef<{ id: string; beforeTop: number } | null>(null)

  // 切换日期时退出排序态并清空顺序缓存，随后由 effect 载入该日的自定义顺序。
  if (loadedKey !== dateKey) {
    setLoadedKey(dateKey)
    setSortMode(false)
    setOrder([])
  }

  // getDayOrder 是 store 内 useCallback([]) 的稳定引用，用作依赖可避免每次数据变动都重读，
  // 顺序的更新统一由「切日期 / 拖动 / 导入回调」三处显式触发。
  // stale 标记防止切日期时晚回来的旧请求覆盖当前日期的顺序（否则 id 对不上会整体退回默认排序）。
  const loadDayOrder = store.getDayOrder
  useEffect(() => {
    let stale = false
    void loadDayOrder(dateKey).then((ids) => {
      if (!stale) setOrder(ids)
    })
    return () => {
      stale = true
    }
  }, [dateKey, loadDayOrder])

  const entries = useMemo(
    () => buildPlan(store.todos, store.items, dateKey, order),
    [store.todos, store.items, dateKey, order],
  )
  const movable = entries.filter((e) => e.type !== 'occurrence' && !entryDone(e))

  // 拖动排序：按住手柄后冻结各行几何，被拖行跟手指走、其余行平滑让位；松手一次性写库并做 FLIP 落位。
  const beginDrag = (e: React.PointerEvent, id: string) => {
    if (!sortMode) return
    e.preventDefault()
    const list = listRef.current
    if (!list) return
    const rows = [...list.querySelectorAll<HTMLElement>('.entry')]
    const ids = rows.map((r) => r.dataset.id ?? '')
    const startIndex = ids.indexOf(id)
    if (startIndex === -1) return
    const rects = rows.map((r) => r.getBoundingClientRect())
    const d = {
      ids,
      tops: rects.map((r) => r.top),
      heights: rects.map((r) => r.height),
      startIndex,
      step: rects[startIndex].height + 14,
      startY: e.clientY,
      overIndex: startIndex,
    }
    dragRef.current = d
    setDragId(id)
    setDragDelta(0)
    setOverIndex(startIndex)
    setDragStart({ index: startIndex, step: d.step })

    const onMove = (ev: PointerEvent) => {
      const delta = ev.clientY - d.startY
      const floatingCenter = d.tops[d.startIndex] + d.heights[d.startIndex] / 2 + delta
      let over = 0
      for (let i = 0; i < d.ids.length; i++) {
        if (i === d.startIndex) continue
        if (floatingCenter > d.tops[i] + d.heights[i] / 2) over++
      }
      d.overIndex = over
      setDragDelta(delta)
      setOverIndex(over)
    }
    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      const cur = dragRef.current
      dragRef.current = null
      setDragId(null)
      setDragDelta(0)
      setOverIndex(-1)
      setDragStart(null)
      if (!cur || cur.overIndex === cur.startIndex) return
      const draggedEl = listRef.current?.querySelector<HTMLElement>(
        `.entry[data-id="${CSS.escape(cur.ids[cur.startIndex])}"]`,
      )
      const beforeTop = draggedEl?.getBoundingClientRect().top ?? 0
      const next = cur.ids.slice()
      const [moved] = next.splice(cur.startIndex, 1)
      next.splice(cur.overIndex, 0, moved)
      pendingFlip.current = { id: cur.ids[cur.startIndex], beforeTop }
      setOrder(next)
      void store.setDayOrder(dateKey, next)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
  }

  // order 变化后（含松手落位）执行 FLIP：把被拖行临时移回手指位置，再动画归零。
  useLayoutEffect(() => {
    const flip = pendingFlip.current
    if (!flip) return
    pendingFlip.current = null
    const el = listRef.current?.querySelector<HTMLElement>(`.entry[data-id="${CSS.escape(flip.id)}"]`)
    if (!el) return
    const dy = flip.beforeTop - el.getBoundingClientRect().top
    if (Math.abs(dy) < 1) return
    el.style.transition = 'none'
    el.style.transform = `translateY(${dy}px)`
    requestAnimationFrame(() => {
      el.style.transition = 'transform 0.18s'
      el.style.transform = ''
    })
  }, [order])

  // 依据拖动状态计算某一行的内联样式：被拖行跟手、其余行按让位方向平移。
  const rowStyleFor = (i: number, id: string): React.CSSProperties | undefined => {
    if (dragId === null || !dragStart) return undefined
    if (id === dragId) {
      return {
        transform: `translateY(${dragDelta}px) scale(1.02)`,
        transition: 'none',
        position: 'relative',
        zIndex: 10,
      }
    }
    if (overIndex < 0) return undefined
    let shift = 0
    if (overIndex > dragStart.index && i > dragStart.index && i <= overIndex) shift = -dragStart.step
    else if (overIndex < dragStart.index && i >= overIndex && i < dragStart.index) shift = dragStart.step
    return shift ? { transform: `translateY(${shift}px)` } : undefined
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
                onDragStart={sortMode ? (ev) => beginDrag(ev, e.id) : undefined}
                dragging={dragId === e.id}
                rowStyle={rowStyleFor(i, e.id)}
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
