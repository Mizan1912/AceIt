// Queues original art jobs on a local ComfyUI (http://127.0.0.1:8188) and
// copies results to D:/ai/art-gen/out. Usage: node gen.js jobs.json [onlyIds...]
const fs = require("fs");
const path = require("path");
const HOST = "http://127.0.0.1:8188";
const OUT = path.join(__dirname, "out");
fs.mkdirSync(OUT, { recursive: true });
const STYLE =
  "anime screencap, dark fantasy, gritty, thick lineart, heavy ink outlines, cross-hatching, screentone shading, dramatic cinematic lighting, desaturated colors, muted olive and rust palette, ember orange accents, masterpiece, high score, great score, absurdres";
const NEG =
  "lowres, bad anatomy, bad hands, text, error, missing finger, extra digits, fewer digits, cropped, worst quality, low quality, low score, bad score, average score, signature, watermark, username, logo, blurry, jpeg artifacts, chibi, bright pastel, cute";

function workflow(job) {
  const [w, h] = job.size;
  return {
    1: { class_type: "CheckpointLoaderSimple", inputs: { ckpt_name: "animagine-xl-4.0-opt.safetensors" } },
    2: { class_type: "CLIPTextEncode", inputs: { clip: ["1", 1], text: `${job.prompt}, ${STYLE}` } },
    3: { class_type: "CLIPTextEncode", inputs: { clip: ["1", 1], text: `${NEG}${job.neg ? ", " + job.neg : ""}` } },
    4: { class_type: "EmptyLatentImage", inputs: { width: w, height: h, batch_size: 1 } },
    5: {
      class_type: "KSampler",
      inputs: {
        model: ["1", 0], positive: ["2", 0], negative: ["3", 0], latent_image: ["4", 0],
        seed: job.seed, steps: job.steps ?? 26, cfg: 5, sampler_name: "euler_ancestral", scheduler: "normal", denoise: 1,
      },
    },
    6: { class_type: "VAEDecodeTiled", inputs: { samples: ["5", 0], vae: ["1", 2], tile_size: 512, overlap: 64, temporal_size: 64, temporal_overlap: 8 } },
    7: { class_type: "SaveImage", inputs: { images: ["6", 0], filename_prefix: `studyos/${job.id}` } },
  };
}

async function run(job) {
  const t0 = Date.now();
  const r = await fetch(`${HOST}/prompt`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ prompt: workflow(job) }) });
  const j = await r.json();
  if (!j.prompt_id) throw new Error(JSON.stringify(j).slice(0, 400));
  for (;;) {
    await new Promise((s) => setTimeout(s, 3000));
    const h = await (await fetch(`${HOST}/history/${j.prompt_id}`)).json();
    const e = h[j.prompt_id];
    if (!e) continue;
    if (e.status?.status_str === "error") throw new Error(JSON.stringify(e.status).slice(0, 600));
    const imgs = Object.values(e.outputs || {}).flatMap((o) => o.images || []);
    if (!imgs.length) continue;
    const im = imgs[0];
    const buf = Buffer.from(await (await fetch(`${HOST}/view?filename=${encodeURIComponent(im.filename)}&subfolder=${encodeURIComponent(im.subfolder)}&type=output`)).arrayBuffer());
    fs.writeFileSync(path.join(OUT, `${job.id}.png`), buf);
    return (Date.now() - t0) / 1000;
  }
}

(async () => {
  const jobs = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
  const only = process.argv.slice(3);
  for (const job of jobs) {
    if (only.length && !only.includes(job.id)) continue;
    if (fs.existsSync(path.join(OUT, `${job.id}.png`))) { console.log("skip", job.id); continue; }
    try {
      const s = await run(job);
      console.log(`done ${job.id} ${s.toFixed(0)}s`);
    } catch (e) {
      console.log(`FAIL ${job.id} ${e.message}`);
    }
  }
})();
