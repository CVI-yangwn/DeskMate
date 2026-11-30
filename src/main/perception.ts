import { desktopCapturer, powerMonitor, screen, systemPreferences } from 'electron';
import type { Display, NativeImage } from 'electron';
import { activeWindow, openWindows } from 'get-windows';
import { readFocusedText } from './ax';
import type { ScreenStatus } from '../shared/types';

export interface WindowBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ActiveWindowInfo {
  app: string;
  title: string;
  id?: number;
  url?: string;
  bounds?: WindowBounds;
}

export type CaptureKind = 'display' | 'window';

export interface CapturedFrame {
  base64: string;
  app: string;
  title: string;
  width: number;
  height: number;
  hash: string;
  capturedAt: number;
  captureKind: CaptureKind;
  displayId?: string;
  displayName?: string;
  /** 整屏截图被裁到前台窗口边界：同屏其它窗口不在画面里 */
  windowCropped?: boolean;
}

export function getScreenStatus(): ScreenStatus {
  if (process.platform !== 'darwin') return 'unavailable';
  try {
    const status = systemPreferences.getMediaAccessStatus('screen');
    return status as ScreenStatus;
  } catch {
    return 'unknown';
  }
}

function perceptualHash(image: NativeImage): string {
  const small = image.resize({ width: 16, height: 16, quality: 'good' });
  const bitmap = small.toBitmap();
  if (bitmap.length < 16 * 16 * 3) return '';

  const gray: number[] = [];
  for (let index = 0; index < 16 * 16; index += 1) {
    const offset = index * 4;
    gray.push(
      0.299 * (bitmap[offset] ?? 0) +
        0.587 * (bitmap[offset + 1] ?? 0) +
        0.114 * (bitmap[offset + 2] ?? 0),
    );
  }
  const average = gray.reduce((sum, value) => sum + value, 0) / gray.length;
  const bytes = Buffer.alloc(32);
  for (let index = 0; index < gray.length; index += 1) {
    if (gray[index] > average) {
      bytes[Math.floor(index / 8)] |= 1 << (7 - (index % 8));
    }
  }
  return bytes.toString('hex');
}

export function hashDistance(a: string, b: string): number {
  if (!a || !b || a.length !== b.length) return 256;
  let distance = 0;
  for (let index = 0; index < a.length; index += 2) {
    let xor = parseInt(a.slice(index, index + 2), 16) ^ parseInt(b.slice(index, index + 2), 16);
    while (xor) {
      distance += xor & 1;
      xor >>= 1;
    }
  }
  return distance;
}

export function getIdleSeconds(): number {
  try {
    return powerMonitor.getSystemIdleTime();
  } catch {
    return 0;
  }
}

export function rectsIntersect(a: WindowBounds, b: WindowBounds): boolean {
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  );
}

async function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((resolve) => {
        timer = setTimeout(() => resolve(fallback), ms);
        timer.unref?.();
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function isSelfWindow(app: string, title: string): boolean {
  return app === 'DeskMate' || app === 'Electron' || title.includes('DeskMate');
}

function toInfo(win: {
  title: string;
  id: number;
  owner: { name: string };
  bounds: WindowBounds;
  url?: string;
}): ActiveWindowInfo {
  return {
    app: win.owner.name,
    title: win.title,
    id: win.id,
    url: win.url,
    bounds: {
      x: win.bounds.x,
      y: win.bounds.y,
      width: win.bounds.width,
      height: win.bounds.height,
    },
  };
}

function sourceWindowId(sourceId: string): string | null {
  const match = /^window:(\d+):/.exec(sourceId);
  return match?.[1] ?? null;
}

// openWindows() 一旦开始超时，每轮扫描都会白等 5 秒；熔断几分钟。
let openWindowsMutedUntil = 0;

export async function readOpenWindows(): Promise<ActiveWindowInfo[]> {
  if (Date.now() < openWindowsMutedUntil) return [];
  try {
    const windows = await withTimeout(openWindows(), 5_000, null);
    if (!windows) {
      openWindowsMutedUntil = Date.now() + 5 * 60_000;
      console.info('[perception] openWindows 超时，暂停 5 分钟（隐私回退暂时只覆盖前台）');
      return [];
    }
    return windows
      .filter((candidate) => !isSelfWindow(candidate.owner.name, candidate.title))
      .map(toInfo);
  } catch {
    return [];
  }
}

/**
 * get-windows 在这台机器上偶尔会卡满超时（4s + 5s），一次扫描白等 9 秒。
 * 先用 native/ax 走快路：一次调用 ~几十毫秒，还能顺带给出窗口位置。
 */
async function readActiveWindowNative(): Promise<ActiveWindowInfo | null> {
  const info = await withTimeout(readFocusedText(), 2_500, null);
  if (!info?.app) return null;
  return {
    app: info.app,
    title: info.title ?? '',
    ...(info.bounds ? { bounds: info.bounds } : {}),
  };
}

export async function readActiveWindow(): Promise<ActiveWindowInfo | null> {
  const native = await readActiveWindowNative();
  if (native) return native;

  try {
    const win = await withTimeout(activeWindow(), 4_000, null);
    if (win && !isSelfWindow(win.owner.name, win.title)) {
      return toInfo(win);
    }

    // 面板打开时，前台窗口是 DeskMate 自己；退回到下一个真实窗口。
    return (await readOpenWindows())[0] ?? null;
  } catch {
    return null;
  }
}

export function displayForWindow(win: ActiveWindowInfo | null): Display {
  if (win?.bounds) {
    try {
      return screen.getDisplayMatching(win.bounds);
    } catch {
      // fall through to the display under the cursor
    }
  }
  return screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
}

export function displayLabel(display: Display): string {
  const label = display.label?.trim();
  return label || `显示器 ${display.id}`;
}

function encodeThumbnail(image: NativeImage, maxWidth: number): NativeImage {
  const size = image.getSize();
  if (size.width <= maxWidth) return image;
  return image.resize({
    width: maxWidth,
    height: Math.round((size.height * maxWidth) / size.width),
  });
}

/**
 * 把整屏缩略图裁到前台窗口边界。
 *
 * 这是“别把别的应用混着看”的第一道闸：模型的输入里就只有用户正在操作的那个窗口，
 * 同屏背景里的 Word、聊天窗口、通知都不会进画面。
 * 坐标系：display.bounds 是 DIP，缩略图按 maxWidth 等比缩放，两者用比例换算。
 */
function windowCropRect(
  display: Display,
  bounds: WindowBounds,
  size: { width: number; height: number },
): { x: number; y: number; width: number; height: number } | null {
  const displayWidth = display.bounds.width;
  const displayHeight = display.bounds.height;
  if (displayWidth <= 0 || displayHeight <= 0) return null;

  const scaleX = size.width / displayWidth;
  const scaleY = size.height / displayHeight;
  const left = (bounds.x - display.bounds.x) * scaleX;
  const top = (bounds.y - display.bounds.y) * scaleY;
  const right = (bounds.x + bounds.width - display.bounds.x) * scaleX;
  const bottom = (bounds.y + bounds.height - display.bounds.y) * scaleY;

  const x = Math.max(0, Math.round(left));
  const y = Math.max(0, Math.round(top));
  const width = Math.min(size.width - x, Math.round(right - left));
  const height = Math.min(size.height - y, Math.round(bottom - top));
  // 窗口被最小化/移出屏幕时裁出来会是一条边，交给调用方回退到窗口截图。
  if (width < 40 || height < 40) return null;
  return { x, y, width, height };
}

function cropToWindow(
  image: NativeImage,
  display: Display,
  bounds: WindowBounds,
): NativeImage | null {
  const rect = windowCropRect(display, bounds, image.getSize());
  if (!rect) return null;
  try {
    return image.crop(rect);
  } catch {
    return null;
  }
}

async function captureDisplay(
  display: Display,
  active: ActiveWindowInfo | null,
  maxWidth: number,
  cropTo?: WindowBounds,
): Promise<CapturedFrame | null> {
  const aspect = display.size.width > 0 ? display.size.height / display.size.width : 0.75;
  const thumbnailHeight = Math.max(1, Math.round(maxWidth * aspect));
  const sources = await withTimeout(
    desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: { width: maxWidth, height: thumbnailHeight },
    }),
    8_000,
    [],
  );

  const source =
    sources.find((item) => item.display_id === String(display.id)) ??
    (sources.length === 1 ? sources[0] : undefined);

  if (!source || source.thumbnail.isEmpty()) return null;

  const raw = source.thumbnail;
  const cropped = cropTo ? cropToWindow(raw, display, cropTo) : null;
  const image = encodeThumbnail(cropped ?? raw, maxWidth);
  const resized = image.getSize();
  const jpeg = image.toJPEG(72);
  const name = displayLabel(display);

  return {
    base64: jpeg.toString('base64'),
    app: active?.app ?? 'Desktop',
    title: active?.title ?? name,
    width: resized.width,
    height: resized.height,
    hash: perceptualHash(image),
    capturedAt: Date.now(),
    captureKind: cropped ? 'window' : 'display',
    displayId: String(display.id),
    displayName: name,
    ...(cropped ? { windowCropped: true } : {}),
  };
}

/**
 * 抓当前前台窗口所在显示器的整屏。找不到对应显示器 source 时返回 null，
 * 调用方可以退回到 captureActiveWindow()。
 */
export async function captureFocusedDisplay(
  active: ActiveWindowInfo | null,
  maxWidth = 1280,
): Promise<CapturedFrame | null> {
  if (getScreenStatus() === 'denied' || getScreenStatus() === 'restricted') {
    return null;
  }

  const display = displayForWindow(active);
  try {
    return await captureDisplay(display, active, maxWidth);
  } catch {
    return null;
  }
}

/**
 * 抓“用户正在看的那个窗口”，不抓整屏。
 *
 * 优先从前台显示器截图里裁出窗口矩形（保留 Retina 缩略图的清晰度），
 * 裁不出来时才退回到窗口源截图。两条路都不会把同屏背景窗口带进来。
 */
export async function captureForegroundWindow(
  active: ActiveWindowInfo | null,
  maxWidth = 1280,
): Promise<CapturedFrame | null> {
  if (getScreenStatus() === 'denied' || getScreenStatus() === 'restricted') {
    return null;
  }
  if (!active?.app) return null;

  if (active.bounds) {
    try {
      const frame = await captureDisplay(
        displayForWindow(active),
        active,
        maxWidth,
        active.bounds,
      );
      if (frame?.windowCropped) return frame;
      // 裁切失败（窗口最小化、坐标越界）时，窗口源截图仍然只含这个窗口。
    } catch {
      // fall through
    }
  }
  return captureActiveWindow(maxWidth);
}

/**
 * 一次扫描的输入：第 1 张只有前台窗口，其余显示器只作环境。
 *
 * 关键取舍：**前台显示器上被挡住的窗口不再截图**。以前抓整屏时，
 * 同屏的 Word、聊天窗口会跟知识库一起进模型，模型再把“Word 里那栏还空着”
 * 拼进“你正在做的事”。裁到窗口边界后，这类串味在输入端就没有素材了。
 */
export async function captureForegroundScene(
  active: ActiveWindowInfo | null,
  maxWidth = 1280,
  includeAmbient = true,
): Promise<CapturedFrame[]> {
  if (getScreenStatus() === 'denied' || getScreenStatus() === 'restricted') {
    return [];
  }

  const primary = await captureForegroundWindow(active, maxWidth);
  if (!primary) return [];
  const frames: CapturedFrame[] = [primary];
  if (!includeAmbient) return frames;

  const activeDisplay = displayForWindow(active);
  for (const display of screen.getAllDisplays()) {
    if (display.id === activeDisplay.id) continue;
    try {
      const frame = await captureDisplay(display, active, maxWidth);
      if (!frame) continue;
      // 副屏不是用户正在做的事：把 app 标成“环境”，别再冒充前台任务。
      frames.push({ ...frame, app: '环境', title: displayLabel(display) });
    } catch {
      // try the remaining displays
    }
  }
  return frames;
}

export async function captureAllDisplays(
  active: ActiveWindowInfo | null,
  maxWidth = 1280,
): Promise<CapturedFrame[]> {
  if (getScreenStatus() === 'denied' || getScreenStatus() === 'restricted') {
    return [];
  }

  const activeDisplay = displayForWindow(active);
  const displays = screen.getAllDisplays();
  const ordered = [
    activeDisplay,
    ...displays.filter((display) => display.id !== activeDisplay.id),
  ];

  const frames: CapturedFrame[] = [];
  for (const display of ordered) {
    try {
      const frame = await captureDisplay(display, active, maxWidth);
      if (frame) frames.push(frame);
    } catch {
      // try the remaining displays
    }
  }
  return frames;
}

export async function captureActiveWindow(maxWidth = 1280): Promise<CapturedFrame | null> {
  if (getScreenStatus() === 'denied' || getScreenStatus() === 'restricted') {
    return null;
  }

  const current = await readActiveWindow();
  try {
    const sources = await withTimeout(
      desktopCapturer.getSources({
        types: ['window'],
        thumbnailSize: {
          width: maxWidth,
          height: Math.round(maxWidth * 0.75),
        },
      }),
      8_000,
      [],
    );

    if (sources.length === 0) return null;

    const source =
      (current?.id
        ? sources.find((item) => sourceWindowId(item.id) === String(current.id))
        : undefined) ??
      sources.find((item) => item.name === current?.title) ??
      sources[0];

    if (!source || source.thumbnail.isEmpty()) return null;

    const image = encodeThumbnail(source.thumbnail, maxWidth);
    const resized = image.getSize();
    const jpeg = image.toJPEG(72);

    return {
      base64: jpeg.toString('base64'),
      app: current?.app ?? source.name,
      title: current?.title ?? source.name,
      width: resized.width,
      height: resized.height,
      hash: perceptualHash(image),
      capturedAt: Date.now(),
      captureKind: 'window',
    };
  } catch {
    return null;
  }
}
