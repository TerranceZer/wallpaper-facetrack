import { FaceDetector, FilesetResolver } from '@mediapipe/tasks-vision'
import wallpaperArtwork from '../img/1.png'
import pausedArtwork from '../img/2.png'
import './style.css'

document.querySelector<HTMLDivElement>('#app')!.innerHTML = `
  <main class="scene-shell">
    <section class="scene">
      <div class="layer layer-back"></div>
      <div class="layer layer-mid">
        <img class="artwork artwork-main" src="${wallpaperArtwork}" alt="" />
      </div>
      <div class="layer layer-front"></div>
      <div class="scene-overlay">
        <p class="eyebrow">Wallpaper Headtrack</p>
        <h1>Calibracion sobre arte real</h1>
        <p class="scene-copy">
          El tracking ya usa webcam y bounding box. Ahora la calibracion ocurre sobre
          una propuesta visual real antes de pasar a recorte por capas y empaque final.
        </p>
      </div>
      <div class="debug-panel">
        <div class="debug-row"><span>Camara</span><span data-cam-status>Inicializando...</span></div>
        <div class="debug-row"><span>Detector</span><span data-detector-status>Cargando...</span></div>
        <div class="debug-row"><span>Rostro</span><span data-face-status>Sin datos</span></div>
        <div class="debug-row"><span>Target</span><span data-target-output>x 0.00 / y 0.00</span></div>
      </div>
      <div class="camera-shell">
        <video class="camera-feed" autoplay playsinline muted></video>
        <div class="face-box" hidden></div>
      </div>
    </section>
  </main>
`

type Point = {
  x: number
  y: number
}

const layers = Array.from(document.querySelectorAll<HTMLElement>('.layer'))
const video = document.querySelector<HTMLVideoElement>('.camera-feed')!
const faceBox = document.querySelector<HTMLDivElement>('.face-box')!
const artworkMain = document.querySelector<HTMLImageElement>('.artwork-main')!
const cameraStatus = document.querySelector<HTMLElement>('[data-cam-status]')!
const detectorStatus = document.querySelector<HTMLElement>('[data-detector-status]')!
const faceStatus = document.querySelector<HTMLElement>('[data-face-status]')!
const targetOutput = document.querySelector<HTMLElement>('[data-target-output]')!

const target: Point = { x: 0, y: 0 }
const current: Point = { x: 0, y: 0 }
const layerDepth = [36, 68, 112]
const PARALLAX_STRENGTH_X = 2
const PARALLAX_STRENGTH_Y = 1.45
const DETECTION_BLEND = 0.35

const DETECTION_INTERVAL_MS = 66
const MIN_RENDER_FPS = 30
let lastDetectionTime = 0
let lastRenderTime = 0
let renderFps = MIN_RENDER_FPS
let isPaused = false

type WallpaperGeneralProperties = {
  fps?: number
}

type WallpaperPropertyListener = {
  applyGeneralProperties?: (properties: WallpaperGeneralProperties) => void
  setPaused?: (paused: boolean) => void
}

declare global {
  interface Window {
    wallpaperPropertyListener?: WallpaperPropertyListener
  }
}

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max)
}

function updateTargetFromFacePoint(faceX: number, faceY: number) {
  const halfWidth = video.videoWidth / 2
  const halfHeight = video.videoHeight / 2

  if (halfWidth === 0 || halfHeight === 0) {
    return
  }

  const mirroredFaceX = video.videoWidth - faceX

  const nextX = clamp((mirroredFaceX - halfWidth) / halfWidth, -1, 1)
  const nextY = clamp((faceY - halfHeight) / halfHeight, -1, 1)

  // Blend detector measurements so jumps between sampled frames feel less mechanical.
  target.x += (nextX - target.x) * DETECTION_BLEND
  target.y += (nextY - target.y) * DETECTION_BLEND

  targetOutput.textContent = `x ${target.x.toFixed(2)} / y ${target.y.toFixed(2)}`
}

function setFaceBox(originX: number, originY: number, width: number, height: number) {
  const scaleX = video.clientWidth / video.videoWidth
  const scaleY = video.clientHeight / video.videoHeight
  const mirroredOriginX = video.videoWidth - originX - width

  faceBox.hidden = false
  faceBox.style.transform = `translate(${mirroredOriginX * scaleX}px, ${originY * scaleY}px)`
  faceBox.style.width = `${width * scaleX}px`
  faceBox.style.height = `${height * scaleY}px`
}

function resetFaceBox() {
  faceBox.hidden = true
}

function setWallpaperActive(active: boolean) {
  isPaused = !active
  artworkMain.src = active ? wallpaperArtwork : pausedArtwork

  if (!active) {
    target.x = 0
    target.y = 0
    faceStatus.textContent = 'Pausado'
  }
}

window.wallpaperPropertyListener = {
  applyGeneralProperties(properties) {
    if (typeof properties.fps === 'number') {
      renderFps = Math.max(MIN_RENDER_FPS, properties.fps)
    }
  },
  setPaused(paused) {
    setWallpaperActive(!paused)
  },
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    setWallpaperActive(false)
  } else {
    setWallpaperActive(true)
  }
})

async function startCamera() {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: {
      width: { ideal: 640 },
      height: { ideal: 480 },
      facingMode: 'user',
    },
    audio: false,
  })

  video.srcObject = stream
  await video.play()
}

async function createFaceDetector() {
  const vision = await FilesetResolver.forVisionTasks('./mediapipe')

  return FaceDetector.createFromOptions(vision, {
    baseOptions: {
      modelAssetPath: './models/blaze_face_short_range.tflite',
    },
    runningMode: 'VIDEO',
    minDetectionConfidence: 0.6,
  })
}

function animate(now: number) {
  const frameDuration = 1000 / renderFps

  if (now - lastRenderTime < frameDuration) {
    window.requestAnimationFrame(animate)
    return
  }

  lastRenderTime = now
  current.x += (target.x - current.x) * 0.08
  current.y += (target.y - current.y) * 0.08

  layers.forEach((layer, index) => {
    const depth = layerDepth[index]
    const moveX = current.x * depth * PARALLAX_STRENGTH_X
    const moveY = current.y * depth * PARALLAX_STRENGTH_Y

    layer.style.transform = `translate3d(${moveX}px, ${moveY}px, 0)`
  })

  window.requestAnimationFrame(animate)
}

async function main() {
  window.requestAnimationFrame(animate)

  try {
    await startCamera()
    cameraStatus.textContent = 'Activa'
  } catch (error) {
    cameraStatus.textContent = 'Error'
    detectorStatus.textContent = 'Pendiente'
    faceStatus.textContent = 'Sin camara'
    console.error('No se pudo abrir la webcam.', error)
    return
  }

  let faceDetector: FaceDetector

  try {
    faceDetector = await createFaceDetector()
    detectorStatus.textContent = 'Listo'
  } catch (error) {
    detectorStatus.textContent = 'Error'
    faceStatus.textContent = 'Sin detector'
    console.error('No se pudo inicializar el detector facial.', error)
    return
  }

  function detectFrame(now: number) {
    if (!isPaused && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
      const enoughTimePassed = now - lastDetectionTime >= DETECTION_INTERVAL_MS

      if (enoughTimePassed) {
        lastDetectionTime = now

        const result = faceDetector.detectForVideo(video, now)
        const detection = result.detections[0]
        const box = detection?.boundingBox

        if (box) {
          const centerX = box.originX + box.width / 2
          const centerY = box.originY + box.height / 2

          setFaceBox(box.originX, box.originY, box.width, box.height)
          updateTargetFromFacePoint(centerX, centerY)
          faceStatus.textContent = `Detectado ${box.width.toFixed(0)}x${box.height.toFixed(0)}`
        } else {
          faceStatus.textContent = 'No detectado'
          resetFaceBox()
        }
      }
    } else if (isPaused) {
      resetFaceBox()
    }

    window.requestAnimationFrame(detectFrame)
  }

  window.requestAnimationFrame(detectFrame)
}

void main()
