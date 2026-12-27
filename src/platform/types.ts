/** 平台接口：core 之外的一切设备相关能力都通过这里。微信小游戏端实现同一组接口即可。 */
export interface InputFrame {
  mx: number; my: number; sprint: boolean;
  a: boolean;         // 按住：投篮 / 起跳
  bPressed: boolean;  // 边沿：传球 / 抢断
  cPressed: boolean;  // 边沿：变向 / 切人
  switchPressed: boolean;
  pausePressed: boolean;
  timeoutPressed: boolean;
}
export interface InputSource {
  poll(): InputFrame;
  dispose(): void;
}
export interface KeyValueStore {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
  keys(prefix: string): string[];
}
export type SfxName = 'bounce' | 'swish' | 'rim' | 'whistle' | 'buzzer' | 'squeak' | 'pass' | 'block' | 'cheer' | 'dunk' | 'click' | 'tick' | 'groan' | 'steal';
export interface AudioSink {
  unlock(): void;
  play(name: SfxName, intensity?: number): void;
  setCrowd(level: number): void;
  setMuted(m: boolean): void;
}
export interface ScreenInfo { width: number; height: number; dpr: number; landscape: boolean; touch: boolean }
