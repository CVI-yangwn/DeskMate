/**
 * 采集节奏：把"多久看一次屏幕"从固定定时器改成受电脑状态约束的三档。
 *
 *   paused  锁屏 / 睡眠 / 勿扰 —— 完全停，只留一个低频心跳兜底
 *   slow    用户长时间没有输入 —— 降档，抓到变化立刻回 active
 *   active  正常 —— 用配置的间隔（或 DESKMATE_FAST_CAPTURE=1 时 1 秒）
 *
 * 设计约束：
 * 1. 只用硬信号（锁屏、睡眠）暂停。idle 是软信号，只降档不暂停 ——
 *    看视频、读长文档时 idle 很大但屏幕在剧烈变化，暂停会瞎掉。
 * 2. paused 仍返回一个兜底间隔，防止事件丢失（例如休眠唤醒事件没触发）。
 * 3. 这里不碰阈值，也不碰 VLM；只决定"下一次采集什么时候发生"。
 */

export type CaptureTier = 'paused' | 'slow' | 'active';

export interface ScheduleSignals {
  /** 屏幕已锁定。硬信号，只能由系统事件更新。 */
  locked: boolean;
  /** 系统已挂起。硬信号，只能由系统事件更新。 */
  suspended: boolean;
  /** 勿扰或感知被用户手动暂停。 */
  dnd: boolean;
  /** 距离最后一次键鼠输入的秒数。软信号。 */
  idleSec: number;
  /** 当前是否在使用电池。 */
  onBattery: boolean;
}

export interface ScheduleConfig {
  /** 正常档的采集间隔。 */
  activeMs: number;
  /** 电池供电时的采集间隔。 */
  batteryMs: number;
  /** 长时间无输入时的采集间隔。 */
  slowMs: number;
  /** 处于 paused 时的心跳间隔，用于兜底事件丢失。 */
  pausedPollMs: number;
  /** idle 超过多少秒降到 slow。 */
  idleSlowSec: number;
}

export const DEFAULT_SCHEDULE: ScheduleConfig = {
  activeMs: 1_000,
  batteryMs: 3_000,
  slowMs: 15_000,
  pausedPollMs: 60_000,
  idleSlowSec: 120,
};

/** 只看软信号与暂停条件，决定档位。纯函数，方便单测。 */
export function tierOf(
  signals: Pick<ScheduleSignals, 'locked' | 'suspended' | 'dnd' | 'idleSec'>,
  config: ScheduleConfig = DEFAULT_SCHEDULE,
): CaptureTier {
  if (signals.locked || signals.suspended || signals.dnd) return 'paused';
  if (signals.idleSec >= config.idleSlowSec) return 'slow';
  return 'active';
}

/** 给定档位算出下一次采集的等待毫秒数。 */
export function delayFor(
  tier: CaptureTier,
  onBattery: boolean,
  config: ScheduleConfig = DEFAULT_SCHEDULE,
): number {
  if (tier === 'paused') return config.pausedPollMs;
  if (tier === 'slow') return config.slowMs;
  return onBattery ? config.batteryMs : config.activeMs;
}

export interface ScheduleStats {
  tier: CaptureTier;
  delayMs: number;
  scans: number;
  skipped: number;
  /** 按 active 档折算的、被省掉的等价采集次数。 */
  avoidedScans: number;
  savedRatio: number;
  locked: boolean;
  suspended: boolean;
  onBattery: boolean;
  idleSec: number;
  idleSlowSec: number;
}

export class CaptureSchedule {
  private signals: ScheduleSignals = {
    locked: false,
    suspended: false,
    dnd: false,
    idleSec: 0,
    onBattery: false,
  };

  private scans = 0;
  private skipped = 0;
  private avoided = 0;
  private config: ScheduleConfig;

  constructor(config: Partial<ScheduleConfig> = {}) {
    this.config = { ...DEFAULT_SCHEDULE, ...config };
  }

  update(patch: Partial<ScheduleSignals>): void {
    this.signals = { ...this.signals, ...patch };
  }

  get tier(): CaptureTier {
    return tierOf(this.signals, this.config);
  }

  get paused(): boolean {
    return this.tier === 'paused';
  }

  get currentConfig(): ScheduleConfig {
    return this.config;
  }

  /** 下一次采集该等多久。paused 也返回一个数，调用方无需特殊处理。 */
  delay(): number {
    return delayFor(this.tier, this.signals.onBattery, this.config);
  }

  noteScan(): void {
    this.scans += 1;
  }

  /**
   * 记一次被跳过的采集。
   * avoided 是"如果按 active 档跑，这段时间本会发生多少次采集" ——
   * 暂停时每 60 秒轮询一次，等价于省掉 60 次，而不是 1 次。
   */
  noteSkip(avoided = 1): void {
    this.skipped += 1;
    this.avoided += Math.max(0, avoided);
  }

  stats(): ScheduleStats {
    const total = this.scans + this.avoided;
    return {
      tier: this.tier,
      delayMs: this.delay(),
      scans: this.scans,
      skipped: this.skipped,
      avoidedScans: this.avoided,
      savedRatio: total === 0 ? 0 : this.avoided / total,
      locked: this.signals.locked,
      suspended: this.signals.suspended,
      onBattery: this.signals.onBattery,
      idleSec: this.signals.idleSec,
      idleSlowSec: this.config.idleSlowSec,
    };
  }
}
