// ตัดเสียงที่อยู่ "ตรงกลาง" ของสเตอริโอ (ตำแหน่งที่มักมิกซ์เสียงร้องไว้)
//   M = (L+R)/2 (กลาง), S = (L-R)/2 (ข้าง)
//   เก็บ S ทั้งหมด และเก็บ M เฉพาะเสียงต่ำ (เบส/กลอง) กับเสียงแหลม
// strength = 0 คือเสียงเดิม, 1 คือตัดเต็มที่
function createKaraokeGraph(ctx, source) {
  const LOW_CUT_HZ = 160;
  const HIGH_CUT_HZ = 7000;

  const gain = (value) => new GainNode(ctx, { gain: value });
  // Butterworth สองชั้นต่อกัน (Linkwitz-Riley) ค่า Q ของ Web Audio หน่วยเป็น dB
  const filter = (input, type, frequency) => {
    for (let i = 0; i < 2; i++) {
      const node = new BiquadFilterNode(ctx, { type, frequency, Q: -3.0103 });
      input.connect(node);
      input = node;
    }
    return input;
  };

  // บังคับให้เป็น 2 แชนเนลก่อนแยก (คลิปโมโนจะถูกก็อปเป็น L=R)
  const input = new GainNode(ctx, {
    channelCount: 2,
    channelCountMode: "explicit",
  });
  source.connect(input);
  const splitter = ctx.createChannelSplitter(2);
  input.connect(splitter);

  const mid = gain(1);
  const side = gain(1);
  const halfL = gain(0.5);
  const halfR = gain(0.5);
  const negR = gain(-0.5);
  const halfL2 = gain(0.5);
  splitter.connect(halfL, 0);
  splitter.connect(halfR, 1);
  splitter.connect(halfL2, 0);
  splitter.connect(negR, 1);
  halfL.connect(mid);
  halfR.connect(mid);
  halfL2.connect(side);
  negR.connect(side);

  const dryMid = gain(1); // M เดิม
  const wetMid = gain(0); // M ที่เอาช่วงเสียงร้องออกแล้ว
  mid.connect(dryMid);
  filter(mid, "lowpass", LOW_CUT_HZ).connect(wetMid);
  filter(mid, "highpass", HIGH_CUT_HZ).connect(wetMid);

  const merger = ctx.createChannelMerger(2);
  const invertedSide = gain(-1);
  side.connect(invertedSide);
  for (const node of [dryMid, wetMid]) {
    node.connect(merger, 0, 0);
    node.connect(merger, 0, 1);
  }
  side.connect(merger, 0, 0); // L = M + S
  invertedSide.connect(merger, 0, 1); // R = M - S

  return {
    output: merger,
    setStrength(strength) {
      dryMid.gain.value = 1 - strength;
      wetMid.gain.value = strength;
    },
  };
}
