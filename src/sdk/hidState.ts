import { HID_KEYS, HidKeyName } from './abi3dsx';

export interface TouchReadState {
  px: number;
  py: number;
  touched: boolean;
}

class HardwareHidBridge {
  private mask = 0;
  private touch: TouchReadState = { px: 0, py: 0, touched: false };

  setKey(bit: number, pressed: boolean): void {
    if (pressed) {
      this.mask = (this.mask | bit) >>> 0;
    } else {
      this.mask = (this.mask & ~bit) >>> 0;
    }
  }

  setNamedKey(name: HidKeyName, pressed: boolean): void {
    this.setKey(HID_KEYS[name], pressed);
  }

  pulseNamedKey(name: HidKeyName, ms = 90): void {
    const bit = HID_KEYS[name];
    this.setKey(bit, true);
    if (typeof window !== 'undefined') {
      window.setTimeout(() => this.setKey(bit, false), ms);
    }
  }

  setTouch(px: number, py: number, touched: boolean): void {
    const clampedX = Math.max(0, Math.min(319, Math.round(px)));
    const clampedY = Math.max(0, Math.min(239, Math.round(py)));
    this.touch = {
      px: touched ? clampedX : this.touch.px,
      py: touched ? clampedY : this.touch.py,
      touched,
    };
    this.setKey(HID_KEYS.KEY_TOUCH, touched);
  }

  getMask(): number {
    return this.mask >>> 0;
  }

  getTouch(): TouchReadState {
    return { ...this.touch };
  }

  resetAll(): void {
    this.mask = 0;
    this.touch = { px: 0, py: 0, touched: false };
  }
}

export const hidBridge = new HardwareHidBridge();
