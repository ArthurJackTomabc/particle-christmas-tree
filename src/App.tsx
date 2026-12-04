import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ParticleTree,
  createTreeAnchor,
  type PickResult,
  type TreeInput,
  type TreeItemData,
} from './tree/ParticleTree'
import { useHandTracking } from './hooks/useHandTracking'
import { usePostcards, type Postcard } from './hooks/usePostcards'
import './App.css'

const statusText = {
  idle: '无摄像头模式 · 按钮可用',
  loading: '正在加载手势识别…',
  running: '手势识别运行中',
  error: '手势识别不可用',
} as const

type Theme = 'classic' | 'ice' | 'champagne'
type Drawer = 'album' | 'settings' | null

const themes: { id: Theme; label: string }[] = [
  { id: 'classic', label: '经典红金' },
  { id: 'ice', label: '冰雪极光' },
  { id: 'champagne', label: '香槟星辰' },
]

export default function App() {
  const mountRef = useRef<HTMLDivElement>(null)
  const treeRef = useRef<ParticleTree | null>(null)
  const gestureRef = useRef<TreeInput | null>(null)
  const detectedRef = useRef(false)
  const draggingRef = useRef(false)
  const lastPointerRef = useRef({ x: 0, y: 0 })
  const pointerStartRef = useRef({ x: 0, y: 0 })
  const lastPickRef = useRef(0)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const noticeTimerRef = useRef(0)
  const activateRef = useRef<(hit: PickResult) => void>(() => {})

  const [autoSpin, setAutoSpin] = useState(true)
  const [showSnow, setShowSnow] = useState(true)
  const [bloom, setBloom] = useState(0.34)
  const [handDetected, setHandDetected] = useState(false)
  const [theme, setTheme] = useState<Theme>('classic')
  const [drawer, setDrawer] = useState<Drawer>(null)
  const [cleanMode, setCleanMode] = useState(false)
  const [canFullscreen, setCanFullscreen] = useState(false)
  const [selectedPhoto, setSelectedPhoto] = useState<Postcard | null>(null)
  const [notice, setNotice] = useState('')

  const showNotice = useCallback((message: string) => {
    setNotice(message)
    window.clearTimeout(noticeTimerRef.current)
    noticeTimerRef.current = window.setTimeout(() => setNotice(''), 2800)
  }, [])

  const handleGesture = useCallback((input: TreeInput) => {
    gestureRef.current = input
    if (input.present !== detectedRef.current) {
      detectedRef.current = input.present
      setHandDetected(input.present)
    }
  }, [])

  const { videoRef, canvasRef, status, error, start, stop } = useHandTracking(handleGesture)
  const postcards = usePostcards(showNotice)

  const activateItem = useCallback(
    (hit: PickResult) => {
      const index =
        hit.kind === 'gift'
          ? hit.photoIndex
          : postcards.cards.findIndex((item) => item.id === hit.id)
      const card = postcards.cards[index]
      if (!card) {
        showNotice('礼物里还没有照片，先上传几张吧')
        return
      }
      setSelectedPhoto(card)
      showNotice(hit.kind === 'gift' ? '礼物 · 打开照片' : '照片 · 已放大')
    },
    [postcards.cards, showNotice],
  )
  activateRef.current = activateItem

  useEffect(() => {
    if (!mountRef.current) return
    const tree = new ParticleTree(mountRef.current)
    treeRef.current = tree
    let frame = 0

    const loop = () => {
      frame = requestAnimationFrame(loop)
      const gesture = gestureRef.current
      if (gesture?.present) {
        tree.setInput(gesture)
        if (
          gesture.pinch &&
          gesture.screenX !== undefined &&
          gesture.screenY !== undefined &&
          performance.now() - lastPickRef.current > 650
        ) {
          const container = mountRef.current
          if (container) {
            const hit = tree.pickItem(
              gesture.screenX * container.clientWidth,
              gesture.screenY * container.clientHeight,
            )
            if (hit) {
              lastPickRef.current = performance.now()
              activateRef.current(hit)
            }
          }
        }
      } else {
        tree.setInput({ x: 0, y: 0, spread: 1, present: false })
      }
    }
    loop()

    return () => {
      cancelAnimationFrame(frame)
      treeRef.current = null
      tree.dispose()
    }
  }, [])

  useEffect(() => {
    const cards = postcards.cards
    const items: TreeItemData[] = cards.map((card, index) => ({
      ...card,
      anchor: createTreeAnchor(index, cards.length, postcards.layoutSeed, 'photo'),
      kind: 'photo',
      photoIndex: -1,
    }))
    const giftCount = cards.length ? Math.min(8, Math.max(4, cards.length)) : 6
    for (let index = 0; index < giftCount; index++) {
      const photoIndex = cards.length ? index % cards.length : -1
      items.push({
        id: `gift-${index}`,
        src: cards[photoIndex]?.src ?? '',
        caption: '礼物',
        revealed: false,
        anchor: createTreeAnchor(index, giftCount, postcards.layoutSeed, 'gift'),
        kind: 'gift',
        photoIndex,
      })
    }
    treeRef.current?.syncItems(items)
  }, [postcards.cards, postcards.layoutSeed])

  useEffect(() => {
    treeRef.current?.setAutoSpin(autoSpin)
  }, [autoSpin])

  useEffect(() => {
    treeRef.current?.setSnowVisible(showSnow)
  }, [showSnow])

  useEffect(() => {
    treeRef.current?.setBloom(bloom)
  }, [bloom])

  useEffect(() => {
    setCanFullscreen(Boolean(document.documentElement.requestFullscreen))
  }, [])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code === 'Space') {
        event.preventDefault()
        treeRef.current?.toggleExplode()
      } else if (event.key.toLowerCase() === 'r') {
        treeRef.current?.resetView()
      } else if (event.key === 'Escape') {
        if (selectedPhoto) setSelectedPhoto(null)
        else if (drawer) setDrawer(null)
        else if (cleanMode) setCleanMode(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [selectedPhoto, drawer, cleanMode])

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    draggingRef.current = true
    pointerStartRef.current = { x: event.clientX, y: event.clientY }
    lastPointerRef.current = { x: event.clientX, y: event.clientY }
    event.currentTarget.setPointerCapture(event.pointerId)
    event.currentTarget.style.cursor = 'grabbing'
    treeRef.current?.setHoveredItem(null)
  }

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (draggingRef.current) {
      if (gestureRef.current?.present) return
      const dx = event.clientX - lastPointerRef.current.x
      const dy = event.clientY - lastPointerRef.current.y
      lastPointerRef.current = { x: event.clientX, y: event.clientY }
      treeRef.current?.rotateBy(dx, dy)
      return
    }
    const hit = treeRef.current?.pickItem(event.clientX, event.clientY)
    treeRef.current?.setHoveredItem(hit?.id ?? null)
    event.currentTarget.style.cursor = hit ? 'pointer' : 'grab'
  }

  const onPointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    const moved = Math.hypot(
      event.clientX - pointerStartRef.current.x,
      event.clientY - pointerStartRef.current.y,
    )
    draggingRef.current = false
    event.currentTarget.style.cursor = 'grab'
    if (moved < 7) {
      const hit = treeRef.current?.pickItem(event.clientX, event.clientY)
      if (hit) activateRef.current(hit)
    }
  }

  const onWheel = (event: React.WheelEvent<HTMLDivElement>) => {
    treeRef.current?.zoomBy(event.deltaY)
  }

  const onFilesSelected = (event: React.ChangeEvent<HTMLInputElement>) => {
    if (event.target.files) void postcards.addFiles(event.target.files)
    event.target.value = ''
  }

  const onDropFiles = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    if (event.dataTransfer.files.length) void postcards.addFiles(event.dataTransfer.files)
  }

  const stepPhoto = (delta: number) => {
    if (!selectedPhoto || postcards.cards.length === 0) return
    const current = postcards.cards.findIndex((card) => card.id === selectedPhoto.id)
    if (current < 0) return
    const next = (current + delta + postcards.cards.length) % postcards.cards.length
    setSelectedPhoto(postcards.cards[next])
  }

  const resetAll = () => {
    treeRef.current?.resetView()
    setAutoSpin(true)
    setShowSnow(true)
    setBloom(0.34)
    setTheme('classic')
    showNotice('已复位全部')
  }

  const toggleFullscreen = () => {
    if (document.fullscreenElement) {
      void document.exitFullscreen()
    } else if (document.documentElement.requestFullscreen) {
      void document.documentElement.requestFullscreen().catch(() => showNotice('当前浏览器不支持全屏'))
    }
  }

  const toggleDrawer = (next: Exclude<Drawer, null>) => {
    setDrawer((current) => (current === next ? null : next))
  }

  const appClass = ['app', drawer ? 'app--drawer-open' : '', cleanMode ? 'app--clean' : '']
    .filter(Boolean)
    .join(' ')

  return (
    <main className={appClass} data-theme={theme}>
      <div
        className="scene"
        ref={mountRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onWheel={onWheel}
      />

      <div className="vignette" aria-hidden="true" />

      <header className="masthead">
        <div className="mark" aria-hidden="true">✳</div>
        <div>
          <h1>Christmas Tree</h1>
          <p>手势 · 按钮 · 照片，三种方式点亮它</p>
        </div>
      </header>

      <nav className="top-nav" aria-label="主控制">
        <button
          className={`pill ${status === 'running' ? 'pill--active' : ''}`}
          onClick={status === 'running' ? stop : start}
          disabled={status === 'loading'}
        >
          {status === 'loading' ? '加载中…' : status === 'running' ? '关闭手势' : '开启手势'}
        </button>
        <button
          className={`pill ${drawer === 'album' ? 'pill--active' : ''}`}
          onClick={() => toggleDrawer('album')}
        >
          回忆相册
        </button>
        <button
          className={`pill ${drawer === 'settings' ? 'pill--active' : ''}`}
          onClick={() => toggleDrawer('settings')}
        >
          设置
        </button>
        <button className="pill pill--icon" onClick={toggleFullscreen} disabled={!canFullscreen} title="全屏" aria-label="全屏">
          ⛶
        </button>
        <button className="pill pill--icon" onClick={() => setCleanMode(true)} title="净屏观赏" aria-label="净屏观赏">
          ◉
        </button>
      </nav>

      <div className="mode-badge">
        {handDetected && status === 'running' ? '已识别手掌' : statusText[status]}
      </div>

      <aside className="quick-controls" aria-label="快捷控制">
        <div className="quick-controls__head">
          <strong>快捷控制</strong>
          <span>没有摄像头也能玩</span>
        </div>
        <div className="quick-controls__grid">
          <button onClick={() => treeRef.current?.assemble()}>聚合</button>
          <button onClick={() => treeRef.current?.disperse()}>散开</button>
          <button className={autoSpin ? 'is-active' : ''} onClick={() => setAutoSpin((value) => !value)}>旋转</button>
          <button onClick={() => treeRef.current?.zoomBy(-140)}>放大</button>
          <button onClick={() => treeRef.current?.zoomBy(140)}>缩小</button>
          <button onClick={() => treeRef.current?.sparkle()}>星光</button>
          <button className="quick-controls__wide" onClick={resetAll}>复位全部</button>
        </div>
      </aside>

      <aside className={`drawer drawer--album ${drawer === 'album' ? 'is-open' : ''}`}>
        <div className="drawer__head">
          <div>
            <h2>回忆相册</h2>
            <span>{postcards.cards.length}/{postcards.maxPhotos} 张照片挂在树上</span>
          </div>
          <button className="icon-btn" onClick={() => setDrawer(null)} aria-label="关闭相册">×</button>
        </div>
        <input
          ref={fileInputRef}
          className="visually-hidden"
          type="file"
          accept="image/*"
          multiple
          onChange={onFilesSelected}
        />
        <div
          className="photo-dropzone"
          onClick={() => fileInputRef.current?.click()}
          onDragOver={(event) => event.preventDefault()}
          onDrop={onDropFiles}
        >
          <span aria-hidden="true">＋</span>
          <strong>点击选择图片，或把图片拖到这里</strong>
          <small>转成 base64 保存在本机，最多 {postcards.maxPhotos} 张</small>
        </div>
        <div className="photo-grid">
          {postcards.cards.map((card) => (
            <div className="photo-thumb" key={card.id}>
              <img src={card.src} alt={card.caption} />
              <button
                type="button"
                onClick={() => postcards.removeCard(card.id)}
                aria-label={`删除${card.caption}`}
                title="移除这张"
              >
                ×
              </button>
            </div>
          ))}
          {postcards.cards.length === 0 && <p className="photo-empty">树上还没有照片，选几张挂上去吧</p>}
        </div>
        <div className="drawer__footer">
          <button onClick={postcards.shuffle}>随机排布</button>
          <button onClick={postcards.reset}>恢复默认</button>
          <button onClick={postcards.clearAll}>清空所有照片</button>
        </div>
      </aside>

      <aside className={`drawer drawer--settings ${drawer === 'settings' ? 'is-open' : ''}`}>
        <div className="drawer__head">
          <div>
            <h2>设置与手势</h2>
            <span>画面只在本地处理</span>
          </div>
          <button className="icon-btn" onClick={() => setDrawer(null)} aria-label="关闭设置">×</button>
        </div>
        <button
          className={`camera-button ${status === 'running' ? 'camera-button--active' : ''}`}
          onClick={status === 'running' ? stop : start}
          disabled={status === 'loading'}
        >
          {status === 'loading' ? '正在加载模型…' : status === 'running' ? '关闭手势控制' : '开启手势控制'}
        </button>
        {error && <p className="error">{error}</p>}
        <div className="camera-preview">
          <video ref={videoRef} className="camera-preview__video" playsInline muted />
          <canvas ref={canvasRef} className="camera-preview__overlay" />
          {status !== 'running' && (
            <div className="camera-preview__placeholder">开启摄像头后可在这里看到手势画面</div>
          )}
        </div>
        <div className="gesture-guide">
          <div className="guide-row"><span className="guide-row__icon">↔</span><span>左右移动手掌</span><b>旋转圣诞树</b></div>
          <div className="guide-row"><span className="guide-row__icon">↕</span><span>上下移动手掌</span><b>调整俯仰角</b></div>
          <div className="guide-row"><span className="guide-row__icon">◍</span><span>握拳 / 张开</span><b>绽放 / 聚合</b></div>
          <div className="guide-row"><span className="guide-row__icon">✧</span><span>抓取礼物</span><b>打开照片</b></div>
          <div className="guide-row"><span className="guide-row__icon">▣</span><span>点击照片</span><b>放大查看</b></div>
        </div>
        <div className="divider" />
        <div className="section-title"><span>场景主题</span></div>
        <div className="theme-row">
          {themes.map((item) => (
            <button
              key={item.id}
              className={`theme-chip ${theme === item.id ? 'theme-chip--active' : ''}`}
              onClick={() => setTheme(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
        <div className="divider" />
        <label className="switch-row">
          <span>自动旋转</span>
          <input type="checkbox" checked={autoSpin} onChange={(event) => setAutoSpin(event.target.checked)} />
          <i className="switch" aria-hidden="true" />
        </label>
        <label className="switch-row">
          <span>飘雪效果</span>
          <input type="checkbox" checked={showSnow} onChange={(event) => setShowSnow(event.target.checked)} />
          <i className="switch" aria-hidden="true" />
        </label>
        <label className="slider-row">
          <span>光晕强度 <b>{bloom.toFixed(2)}</b></span>
          <input type="range" min="0" max="1.5" step="0.05" value={bloom} onChange={(event) => setBloom(Number(event.target.value))} />
        </label>
        <p className="panel__note">拖动空白处旋转 · 滚轮缩放 · 空格绽放 · R 重置</p>
      </aside>

      {cleanMode && <button className="clean-exit" onClick={() => setCleanMode(false)}>退出净屏 ✕</button>}

      {selectedPhoto && (
        <div className="lightbox" onClick={() => setSelectedPhoto(null)}>
          <div className="lightbox__card" onClick={(event) => event.stopPropagation()}>
            <img src={selectedPhoto.src} alt={selectedPhoto.caption} />
            <div className="lightbox__meta">
              <h2>{selectedPhoto.caption}</h2>
              <p>{selectedPhoto.place}</p>
            </div>
            {selectedPhoto.blessing && <p className="lightbox__blessing">{selectedPhoto.blessing}</p>}
            <div className="lightbox__nav">
              <button type="button" onClick={() => stepPhoto(-1)}>上一张</button>
              <button type="button" onClick={() => stepPhoto(1)}>下一张</button>
            </div>
            <button className="lightbox__close" onClick={() => setSelectedPhoto(null)}>关闭</button>
          </div>
        </div>
      )}

      {notice && <div className="toast">{notice}</div>}
    </main>
  )
}
