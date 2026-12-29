// ตัดเสียงร้องแบบแยกทีละความถี่ (STFT)
//   โหมด soft: ตัดเฉพาะเสียงที่อยู่ตรงกลางชัด ๆ และเป็นเสียงลากยาว (แบบเสียงร้อง)
//              ดนตรีที่อยู่ข้าง ๆ และเสียงเคาะอย่างกลองยังอยู่
//   โหมด hard: ตัดเสียงกลางทั้งช่วงความถี่เสียงร้อง
const SIZE = 2048;
const HOP = 512;
const HISTORY = 9; // จำนวนเฟรมย้อนหลังที่ใช้ดูว่าเสียงลากยาวแค่ไหน (~0.1 วินาที)
const SPREAD = 8; // จำนวนความถี่ข้างเคียงแต่ละด้านที่ใช้ดูว่าเป็นเสียงเคาะ

const median = (values) => values.sort()[values.length >> 1];

function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const angle = (-2 * Math.PI) / len;
    const wr = Math.cos(angle);
    const wi = Math.sin(angle);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k;
        const b = a + len / 2;
        const xr = re[b] * cr - im[b] * ci;
        const xi = re[b] * ci + im[b] * cr;
        re[b] = re[a] - xr;
        im[b] = im[a] - xi;
        re[a] += xr;
        im[a] += xi;
        const t = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = t;
      }
    }
  }
}

// 0 ที่ from, 1 ที่ to (ไล่ระดับเส้นตรง)
const ramp = (x, from, to) => Math.min(1, Math.max(0, (x - from) / (to - from)));

class KaraokeCore {
  constructor(rate) {
    this.strength = 1;
    this.hard = false;
    this.fill = 0;
    this.window = Float64Array.from({ length: SIZE }, (_, i) =>
      Math.sin((Math.PI * i) / SIZE),
    );
    // ช่วงความถี่ที่ตัด โหมด soft แคบกว่า เพื่อเก็บเนื้อเสียงดนตรีไว้
    const band = (low, lowEnd, high, highEnd) =>
      Float64Array.from({ length: SIZE / 2 + 1 }, (_, k) => {
        const hz = (k * rate) / SIZE;
        return ramp(hz, low, lowEnd) * (1 - ramp(hz, high, highEnd));
      });
    this.softBand = band(180, 280, 7000, 9000);
    this.hardBand = band(120, 180, 9000, 11000);
    this.magnitude = new Float64Array(SIZE / 2 + 1);
    this.history = Array.from({ length: HISTORY }, () => new Float64Array(SIZE / 2 + 1));
    this.frames = 0;
    this.overTime = new Float64Array(HISTORY);
    this.overFrequency = new Float64Array(2 * SPREAD + 1);
    this.last = new Float64Array(SIZE / 2 + 1);
    const channels = (length) => [new Float32Array(length), new Float32Array(length)];
    this.input = channels(SIZE);
    this.overlap = channels(SIZE);
    this.ready = channels(HOP);
    this.re = [new Float64Array(SIZE), new Float64Array(SIZE)];
    this.im = [new Float64Array(SIZE), new Float64Array(SIZE)];
  }

  // inL/inR/outL/outR ยาวเท่ากัน และ HOP ต้องหารความยาวลงตัว (Web Audio ใช้ 128)
  process(inL, inR, outL, outR) {
    this.input[0].set(inL, SIZE - HOP + this.fill);
    this.input[1].set(inR, SIZE - HOP + this.fill);
    outL.set(this.ready[0].subarray(this.fill, this.fill + inL.length));
    outR.set(this.ready[1].subarray(this.fill, this.fill + inL.length));
    this.fill += inL.length;
    if (this.fill === HOP) {
      this.fill = 0;
      this.frame();
    }
  }

  // 0 = เสียงลากยาว (ร้อง/คอร์ด), 1 = เสียงเคาะ (กลอง) ที่ดังกระจายหลายความถี่พร้อมกัน
  percussive(k) {
    const { overTime, overFrequency, history, magnitude } = this;
    for (let i = 0; i < HISTORY; i++) overTime[i] = history[i][k];
    for (let i = -SPREAD; i <= SPREAD; i++) {
      overFrequency[i + SPREAD] = magnitude[Math.min(SIZE / 2, Math.max(0, k + i))];
    }
    const steady = median(overTime) ** 2;
    const hit = median(overFrequency) ** 2;
    return hit / (steady + hit + 1e-12);
  }

  frame() {
    const { window, re, im } = this;
    for (let c = 0; c < 2; c++) {
      for (let i = 0; i < SIZE; i++) {
        re[c][i] = this.input[c][i] * window[i];
        im[c][i] = 0;
      }
      fft(re[c], im[c]);
    }

    const band = this.hard ? this.hardBand : this.softBand;
    const magnitude = this.magnitude;
    for (let k = 0; k <= SIZE / 2; k++) {
      magnitude[k] = Math.hypot(re[0][k] + re[1][k], im[0][k] + im[1][k]);
    }
    this.history[this.frames++ % HISTORY].set(magnitude);

    for (let k = 0; k <= SIZE / 2; k++) {
      const lr = re[0][k];
      const li = im[0][k];
      const rr = re[1][k];
      const ri = im[1][k];
      let center = 1;
      if (!this.hard) {
        // 1 = ซ้ายขวาเหมือนกันทุกอย่าง, 0 = อยู่ข้างเดียวหรือไม่เกี่ยวกัน
        const power = lr * lr + li * li + rr * rr + ri * ri;
        const similarity = power ? (2 * (lr * rr + li * ri)) / power : 0;
        center = ramp(similarity, 0.6, 0.95);
        if (center && band[k]) center *= 1 - this.percussive(k);
      }
      // ให้ค่าคลายตัวช้าลงเล็กน้อย ลดเสียงซ่าแบบน้ำไหล
      const wanted = center * band[k];
      // เสียงเคาะต้องคืนกลับทันที จึงหน่วงเฉพาะโหมด hard
      const smooth = this.hard ? Math.max(wanted, this.last[k] * 0.5 * band[k]) : wanted;
      this.last[k] = smooth;

      const gain = smooth * this.strength;
      const cr = (gain * (lr + rr)) / 2;
      const ci = (gain * (li + ri)) / 2;
      for (let c = 0; c < 2; c++) {
        re[c][k] -= cr;
        im[c][k] -= ci;
        if (k > 0 && k < SIZE / 2) {
          re[c][SIZE - k] = re[c][k];
          im[c][SIZE - k] = -im[c][k];
        }
      }
    }

    for (let c = 0; c < 2; c++) {
      // inverse FFT ด้วยการกลับเครื่องหมายส่วนจินตภาพ
      for (let i = 0; i < SIZE; i++) im[c][i] = -im[c][i];
      fft(re[c], im[c]);
      const overlap = this.overlap[c];
      // หน้าต่าง sine สองรอบ ซ้อนกัน 4 ชั้น รวมได้ 2
      for (let i = 0; i < SIZE; i++) overlap[i] += (re[c][i] * window[i]) / SIZE / 2;
      this.ready[c].set(overlap.subarray(0, HOP));
      overlap.copyWithin(0, HOP);
      overlap.fill(0, SIZE - HOP);
      this.input[c].copyWithin(0, HOP);
    }
  }
}

if (typeof registerProcessor === "function") {
  registerProcessor(
    "karaoke",
    class extends AudioWorkletProcessor {
      constructor() {
        super();
        this.core = new KaraokeCore(sampleRate);
        this.silence = new Float32Array(128);
        this.port.onmessage = ({ data }) => Object.assign(this.core, data);
      }

      process([input], [output]) {
        const left = input[0] ?? this.silence;
        this.core.process(left, input[1] ?? left, output[0], output[1]);
        return true;
      }
    },
  );
}
