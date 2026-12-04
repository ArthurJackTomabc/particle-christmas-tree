import { useCallback, useEffect, useRef, useState } from 'react'

export interface Postcard {
  id: string
  src: string
  caption: string
  place: string
  blessing?: string
  /** 兼容历史本地数据；照片现在始终挂在树上，该字段不再控制可见性 */
  revealed: boolean
}

export const MAX_PHOTOS = 15

const STORAGE_KEY = 'christmas-tree-photos-v1'

const DEFAULT_CARDS: Postcard[] = [
  { id: 'default-01', src: `${import.meta.env.BASE_URL}photos/postcard-01.jpg`, caption: '雪夜重逢', place: 'MEMORY · 01', blessing: '愿这一树星光，照亮你所有的愿望。', revealed: true },
  { id: 'default-02', src: `${import.meta.env.BASE_URL}photos/postcard-02.jpg`, caption: '冬日暖意', place: 'MEMORY · 02', blessing: '岁岁常欢愉，年年皆胜意。', revealed: true },
  { id: 'default-03', src: `${import.meta.env.BASE_URL}photos/postcard-03.jpg`, caption: '森林微光', place: 'MEMORY · 03', blessing: '把今天的温柔，留给你和喜欢的人。', revealed: true },
  { id: 'default-04', src: `${import.meta.env.BASE_URL}photos/postcard-04.jpg`, caption: '雪中的家', place: 'MEMORY · 04', blessing: '愿所有美好，都如约而至。', revealed: true },
  { id: 'default-05', src: `${import.meta.env.BASE_URL}photos/postcard-05.jpg`, caption: '山野来信', place: 'MEMORY · 05', blessing: '希望你被这个世界温柔以待。', revealed: true },
  { id: 'default-06', src: `${import.meta.env.BASE_URL}photos/postcard-06.jpg`, caption: '圣诞心愿', place: 'MEMORY · 06', blessing: 'Merry Christmas · 愿你被爱包围。', revealed: true },
  { id: 'default-07', src: `${import.meta.env.BASE_URL}photos/postcard-07.jpg`, caption: '灯火街角', place: 'MEMORY · 07', blessing: '愿你的每一天，都有小小的欢喜。', revealed: true },
  { id: 'default-08', src: `${import.meta.env.BASE_URL}photos/postcard-08.jpg`, caption: '远方星河', place: 'MEMORY · 08', blessing: '愿你所念皆星河，所行皆坦途。', revealed: true },
  { id: 'default-09', src: `${import.meta.env.BASE_URL}photos/postcard-09.jpg`, caption: '星光之下', place: 'MEMORY · 09', blessing: '圣诞快乐，愿你被温柔眷顾。', revealed: true },
  { id: 'default-10', src: `${import.meta.env.BASE_URL}photos/postcard-10.jpg`, caption: '冬日灯火', place: 'MEMORY · 10', blessing: '愿星光不负赶路人，时光不负有心人。', revealed: true },
]

function loadStoredCards(): Postcard[] | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed) || parsed.length > MAX_PHOTOS) return null
    const valid = parsed.every(
      (item) =>
        item &&
        typeof item.id === 'string' &&
        typeof item.src === 'string' &&
        typeof item.caption === 'string' &&
        typeof item.revealed === 'boolean',
    )
    return valid ? (parsed as Postcard[]) : null
  } catch {
    return null
  }
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('读取失败'))
    reader.onload = () => {
      const image = new Image()
      image.onerror = () => reject(new Error('图片解码失败'))
      image.onload = () => {
        const scale = Math.min(1, 1000 / Math.max(image.width, image.height))
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.round(image.width * scale))
        canvas.height = Math.max(1, Math.round(image.height * scale))
        const context = canvas.getContext('2d')
        if (!context) {
          reject(new Error('画布不可用'))
          return
        }
        context.fillStyle = '#ffffff'
        context.fillRect(0, 0, canvas.width, canvas.height)
        context.drawImage(image, 0, 0, canvas.width, canvas.height)
        resolve(canvas.toDataURL('image/jpeg', 0.78))
      }
      image.src = reader.result as string
    }
    reader.readAsDataURL(file)
  })
}

export function usePostcards(onNotice?: (message: string) => void) {
  const addingRef = useRef(false)
  const cardsRef = useRef<Postcard[]>(DEFAULT_CARDS)
  const onNoticeRef = useRef(onNotice)
  const [cards, setCards] = useState<Postcard[]>(() => loadStoredCards() ?? DEFAULT_CARDS)
  const [layoutSeed, setLayoutSeed] = useState(0)

  cardsRef.current = cards
  onNoticeRef.current = onNotice

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(cards))
    } catch {
      onNoticeRef.current?.('本地存储空间不足，本次改动可能无法保留')
    }
  }, [cards])

  const revealCard = useCallback((id: string) => {
    setCards((previous) =>
      previous.map((item) => (item.id === id ? { ...item, revealed: true } : item)),
    )
  }, [])

  const removeCard = useCallback((id: string) => {
    setCards((previous) => previous.filter((item) => item.id !== id))
    onNoticeRef.current?.('照片已从树上移除')
  }, [])

  const addFiles = useCallback(async (files: FileList | File[]) => {
    if (addingRef.current) return
    const images = Array.from(files).filter((file) => file.type.startsWith('image/'))
    if (images.length === 0) return
    const remaining = MAX_PHOTOS - cardsRef.current.length
    if (remaining <= 0) {
      onNoticeRef.current?.(`树上最多挂 ${MAX_PHOTOS} 张照片，请先删除一些`)
      return
    }
    addingRef.current = true
    onNoticeRef.current?.(`正在处理 ${Math.min(images.length, remaining)} 张照片…`)
    try {
      const selected = images.slice(0, remaining)
      const sources = await Promise.all(selected.map((file) => fileToDataUrl(file)))
      const stamp = Date.now()
      const additions: Postcard[] = selected.map((file, index) => ({
        id: `upload-${stamp}-${index}`,
        src: sources[index],
        caption: file.name.replace(/\.[^.]+$/, '').slice(0, 16) || '我的照片',
        place: 'MY MEMORY',
        blessing: '愿这张照片，陪你度过温暖的冬天。',
        revealed: true,
      }))
      setCards((previous) => [...previous, ...additions].slice(0, MAX_PHOTOS))
      if (images.length > remaining) {
        onNoticeRef.current?.(`只添加了 ${remaining} 张，已达到 ${MAX_PHOTOS} 张上限`)
      } else {
        onNoticeRef.current?.(`已添加 ${additions.length} 张照片并保存到本地`)
      }
    } catch {
      onNoticeRef.current?.('照片处理失败，请换一张试试')
    } finally {
      addingRef.current = false
    }
  }, [])

  const clearAll = useCallback(() => {
    setCards([])
    onNoticeRef.current?.('已清空树上的照片')
  }, [])

  const shuffle = useCallback(() => {
    setLayoutSeed((seed) => seed + 1)
    onNoticeRef.current?.('已重新排列树上的照片与礼物')
  }, [])

  const reset = useCallback(() => {
    setCards(DEFAULT_CARDS)
    setLayoutSeed(0)
    onNoticeRef.current?.('已恢复默认 10 张照片')
  }, [])

  return {
    cards,
    layoutSeed,
    maxPhotos: MAX_PHOTOS,
    revealCard,
    removeCard,
    addFiles,
    clearAll,
    shuffle,
    reset,
  }
}
