// Makes the Android icon and splash sources (apps/web/assets) from the art originals,
// then: cd apps/web && npx capacitor-assets generate --android (see docs/ANDROID.md).
// Run from apps/web: node ../../scripts/app-icons.cjs
const path = require("path");
const sharp = require(require.resolve("sharp", { paths: [path.resolve("../../node_modules/.pnpm/node_modules")] }));
const src = "../../storage/art-originals";
(async () => {
  const aya = `${src}/aya-smile.png`;
  await sharp(aya).extract({ left: 210, top: 130, width: 600, height: 600 }).resize(1024, 1024).png().toFile("assets/icon-only.png");
  await sharp(aya).extract({ left: 110, top: 30, width: 800, height: 800 }).resize(1024, 1024).png().toFile("assets/icon-foreground.png");
  await sharp({ create: { width: 1024, height: 1024, channels: 4, background: "#14110d" } }).png().toFile("assets/icon-background.png");
  const bg = `${src}/bg-clash.png`;
  const meta = await sharp(bg).metadata();
  const side = Math.min(meta.width, meta.height);
  const splash = sharp(bg)
    .extract({ left: Math.floor((meta.width - side) / 2), top: Math.floor((meta.height - side) / 2), width: side, height: side })
    .resize(2732, 2732)
    .modulate({ brightness: 0.75 });
  await splash.clone().png().toFile("assets/splash.png");
  await splash.clone().png().toFile("assets/splash-dark.png");
  console.log("bg", meta.width, meta.height);
})();
