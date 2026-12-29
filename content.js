(() => {
  // video หนึ่งตัวต่อเข้า Web Audio ได้ครั้งเดียว จึงต้องจำกราฟไว้
  const graphs = new WeakMap();
  let ctx;
  let enabled = false;
  let strength = 1;
  let hard = false;

  const button = document.createElement("button");
  button.className = "ytp-button ytk-button";
  button.textContent = "🎤";

  const slider = document.createElement("input");
  slider.type = "range";
  slider.className = "ytk-slider";
  slider.min = "0";
  slider.max = "100";
  slider.value = "100";
  slider.title = "ความแรงในการตัดเสียงร้อง";

  const modeButton = document.createElement("button");
  modeButton.className = "ytp-button ytk-mode";

  const wrap = document.createElement("div");
  wrap.className = "ytk-wrap";
  wrap.append(modeButton, slider, button);

  function render() {
    button.classList.toggle("ytk-on", enabled);
    button.title = enabled ? "ปิดคาราโอเกะ" : "เปิดคาราโอเกะ (ตัดเสียงร้อง)";
    button.setAttribute("aria-pressed", String(enabled));
    slider.hidden = !enabled;
    modeButton.hidden = !enabled;
    modeButton.textContent = hard ? "แรง" : "นุ่ม";
    modeButton.title = hard
      ? "ตัดแรง: เสียงร้องเหลือน้อยสุด แต่ดนตรีบางลง (กดเพื่อสลับ)"
      : "ตัดนุ่ม: เก็บดนตรีและกลองไว้ (กดเพื่อสลับ)";
  }

  async function createGraph(video) {
    ctx ??= new AudioContext();
    let worklet = true;
    try {
      await ctx.audioWorklet.addModule(chrome.runtime.getURL("worklet.js"));
    } catch (error) {
      // โหลดตัวประมวลผลไม่ได้ ใช้วิธีตัดเสียงกลางแบบง่ายใน dsp.js แทน
      console.warn("[YouTube Karaoke]", error);
      worklet = false;
    }
    const source = ctx.createMediaElementSource(video);
    let graph;
    if (worklet) {
      const node = new AudioWorkletNode(ctx, "karaoke", {
        outputChannelCount: [2],
        channelCount: 2,
        channelCountMode: "explicit",
      });
      source.connect(node);
      graph = {
        output: node,
        update: () =>
          node.port.postMessage({ strength: enabled ? strength : 0, hard }),
      };
    } else {
      const simple = createKaraokeGraph(ctx, source);
      graph = {
        output: simple.output,
        update: () => simple.setStrength(enabled ? strength : 0),
      };
      modeButton.remove();
    }
    graph.output.connect(ctx.destination);
    // ถ้า context ถูกพักไว้ วิดีโอจะเงียบ จึงปลุกทุกครั้งที่กดเล่น
    video.addEventListener("play", () => ctx.resume());
    return graph;
  }

  async function apply() {
    const video = document.querySelector("video.html5-main-video");
    if (!video) return;
    if (!graphs.has(video)) {
      if (!enabled) return; // ยังไม่เคยเปิด ไม่ต้องยุ่งกับเสียง
      graphs.set(video, createGraph(video));
    }
    try {
      const graph = await graphs.get(video);
      ctx.resume();
      graph.update();
    } catch (error) {
      graphs.delete(video);
      enabled = false;
      render();
      console.error("[YouTube Karaoke]", error);
      alert("เปิดคาราโอเกะไม่ได้ อาจมี extension อื่นจับเสียงอยู่ ลองปิดแล้วรีเฟรชหน้า");
    }
  }

  button.addEventListener("click", () => {
    enabled = !enabled;
    render();
    apply();
  });

  modeButton.addEventListener("click", () => {
    hard = !hard;
    render();
    apply();
  });

  slider.addEventListener("input", () => {
    strength = slider.value / 100;
    apply();
  });
  // กันปุ่มลูกศรบนสไลเดอร์ไปกรอวิดีโอ
  slider.addEventListener("keydown", (event) => event.stopPropagation());

  // YouTube เปลี่ยนหน้าแบบไม่โหลดใหม่ จึงคอยใส่ปุ่มเมื่อเครื่องเล่นโผล่มา
  function mount() {
    const controls = document.querySelector("#movie_player .ytp-right-controls");
    if (!controls || controls.contains(wrap)) return;
    controls.prepend(wrap);
    if (enabled) apply();
  }

  render();
  mount();
  new MutationObserver(mount).observe(document.body, {
    childList: true,
    subtree: true,
  });
  document.addEventListener("yt-navigate-finish", () => {
    mount();
    if (enabled) apply();
  });
})();
