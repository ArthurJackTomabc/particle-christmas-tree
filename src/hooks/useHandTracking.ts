import { useCallback, useEffect, useRef, useState } from 'react'
import {
  FilesetResolver,
  HandLandmarker,
  type NormalizedLandmark,
} from '@mediapipe/tasks-vision'
import type { TreeInput } from '../tree/ParticleTree'

export type TrackingStatus = 'idle' | 'loading' | 'running' | 'error'

const MODEL_PATH = `${import.meta.env.BASE_URL}models/hand_landmarker.task`
const WASM_PATH = `${import.meta.env.BASE_URL}mediapipe-wasm`

function distance(a: NormalizedLandmark, b: NormalizedLandmark) {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

export function useHandTracking(onGesture: (input: TreeInput) => void) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const landmarkerRef = useRef<HandLandmarker | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const frameRef = useRef(0)
  const lastVideoTimeRef = useRef(-1)
  const missedRef = useRef(0)
  const grabbingRef = useRef(false)
  const callbackRef = useRef(onGesture)
  const smoothedRef = useRef<Omit<TreeInput, 'present'>>({
    x: 0,
    y: 0,
    spread: 1,
    screenX: 0.5,
    screenY: 0.5,
    pinch: false,
  })
  const [status, setStatus] = useState<TrackingStatus>('idle')
  const [error, setError] = useState('')

  callbackRef.current = onGesture

  const drawOverlay = useCallback((landmarks: NormalizedLandmark[]) => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const width = canvas.width
    const height = canvas.height
    ctx.clearRect(0, 0, width, height)

    if (landmarks.length === 0) return

    ctx.strokeStyle = 'rgba(110, 245, 175, 0.9)'
    ctx.lineWidth = 2
    for (const { start, end } of HandLandmarker.HAND_CONNECTIONS) {
      const a = landmarks[start]
      const b = landmarks[end]
      ctx.beginPath()
      ctx.moveTo(a.x * width, a.y * height)
      ctx.lineTo(b.x * width, b.y * height)
      ctx.stroke()
    }
    ctx.fillStyle = '#ffe9a8'
    for (const point of landmarks) {
      ctx.beginPath()
      ctx.arc(point.x * width, point.y * height, 3.2, 0, Math.PI * 2)
      ctx.fill()
    }
  }, [])

  const detect = useCallback(() => {
    frameRef.current = requestAnimationFrame(detect)
    const video = videoRef.current
    const landmarker = landmarkerRef.current
    if (!video || !landmarker || video.readyState < 2) return
    if (video.currentTime === lastVideoTimeRef.current) return
    lastVideoTimeRef.current = video.currentTime

    let landmarks: NormalizedLandmark[] = []
    try {
      const result = landmarker.detectForVideo(video, performance.now())
      landmarks = result.landmarks[0] ?? []
    } catch {
      // 单帧识别失败时保持上一帧的控制值
    }
    drawOverlay(landmarks)

    if (landmarks.length === 0) {
      missedRef.current += 1
      grabbingRef.current = false
      if (missedRef.current > 8 && smoothedRef.current) {
        callbackRef.current({ ...smoothedRef.current, present: false, pinch: false })
      }
      return
    }
    missedRef.current = 0

    const palmIndices = [0, 5, 9, 13, 17]
    const palm = {
      x: palmIndices.reduce((sum, i) => sum + landmarks[i].x, 0) / palmIndices.length,
      y: palmIndices.reduce((sum, i) => sum + landmarks[i].y, 0) / palmIndices.length,
    }
    const handSize = Math.max(distance(landmarks[0], landmarks[9]), 0.05)

    // 每根手指的伸直程度：指尖到掌根的距离 / 近节关节到掌根的距离
    const tips = [8, 12, 16, 20]
    const pips = [6, 10, 14, 18]
    let extension = 0
    for (let i = 0; i < tips.length; i++) {
      const tipRatio = distance(landmarks[tips[i]], landmarks[0]) / handSize
      const pipRatio = distance(landmarks[pips[i]], landmarks[0]) / handSize
      extension += clamp((tipRatio / Math.max(pipRatio, 0.1) - 1.05) / 0.75, 0, 1)
    }
    extension /= tips.length

    // 捏合（拇指与食指靠近）时视为握拳，用于触发绽放或抓取照片
    const pinchRatio = distance(landmarks[4], landmarks[8]) / handSize
    if (!grabbingRef.current && pinchRatio < 0.42) grabbingRef.current = true
    else if (grabbingRef.current && pinchRatio > 0.6) grabbingRef.current = false
    const pinchFactor = clamp((pinchRatio - 0.35) / 0.35, 0, 1)
    const spread = clamp(extension * pinchFactor, 0, 1)

    const pinchPoint = {
      x: (landmarks[4].x + landmarks[8].x) / 2,
      y: (landmarks[4].y + landmarks[8].y) / 2,
    }
    const target = {
      x: clamp((1 - palm.x - 0.5) * 2.6, -1, 1),
      y: clamp((palm.y - 0.5) * 2.6, -1, 1),
      spread,
      screenX: clamp(1 - pinchPoint.x, 0, 1),
      screenY: clamp(pinchPoint.y, 0, 1),
    }
    const previous = smoothedRef.current
    smoothedRef.current = {
      x: previous.x + (target.x - previous.x) * 0.3,
      y: previous.y + (target.y - previous.y) * 0.3,
      spread: previous.spread + (spread - previous.spread) * 0.25,
      screenX: (previous.screenX ?? 0.5) + (target.screenX - (previous.screenX ?? 0.5)) * 0.4,
      screenY: (previous.screenY ?? 0.5) + (target.screenY - (previous.screenY ?? 0.5)) * 0.4,
      pinch: grabbingRef.current,
    }
    callbackRef.current({ ...smoothedRef.current, present: true })
  }, [drawOverlay])

  const stop = useCallback(() => {
    cancelAnimationFrame(frameRef.current)
    landmarkerRef.current?.close()
    landmarkerRef.current = null
    streamRef.current?.getTracks().forEach((track) => track.stop())
    streamRef.current = null
    if (videoRef.current) videoRef.current.srcObject = null
    grabbingRef.current = false
    callbackRef.current({ ...smoothedRef.current, present: false, pinch: false })
    drawOverlay([])
    setStatus('idle')
  }, [drawOverlay])

  const start = useCallback(async () => {
    if (status === 'loading' || status === 'running') return
    setStatus('loading')
    setError('')
    let stream: MediaStream | null = null
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('当前浏览器不支持摄像头访问，请使用 HTTPS 或 localhost 打开页面')
      }
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
      })
      const video = videoRef.current
      if (!video) throw new Error('视频元素尚未就绪')
      video.srcObject = stream
      await video.play()

      const canvas = canvasRef.current
      if (canvas) {
        canvas.width = video.videoWidth || 640
        canvas.height = video.videoHeight || 480
      }

      const fileset = await FilesetResolver.forVisionTasks(WASM_PATH)
      const options = {
        baseOptions: { modelAssetPath: MODEL_PATH, delegate: 'GPU' as const },
        runningMode: 'VIDEO' as const,
        numHands: 1,
        minHandDetectionConfidence: 0.5,
        minHandPresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
      }
      let landmarker: HandLandmarker
      try {
        landmarker = await HandLandmarker.createFromOptions(fileset, options)
      } catch {
        landmarker = await HandLandmarker.createFromOptions(fileset, {
          ...options,
          baseOptions: { modelAssetPath: MODEL_PATH, delegate: 'CPU' },
        })
      }

      streamRef.current = stream
      landmarkerRef.current = landmarker
      lastVideoTimeRef.current = -1
      missedRef.current = 0
      setStatus('running')
      frameRef.current = requestAnimationFrame(detect)
    } catch (err) {
      stream?.getTracks().forEach((track) => track.stop())
      setStatus('error')
      setError(err instanceof Error ? err.message : '摄像头或手势模型加载失败')
    }
  }, [detect, status])

  useEffect(() => () => stop(), [stop])

  return { videoRef, canvasRef, status, error, start, stop }
}
