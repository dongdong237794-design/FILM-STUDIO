# FILM STUDIO

เว็บแอปกล้องฟิล์มพรีเมียม ทำงานบนมือถือ (Android / iPhone) ภาพทุกใบประมวลผลและเก็บในเครื่องเท่านั้น ไม่มีการอัปโหลดไปเซิร์ฟเวอร์

React 19 · TypeScript · Tailwind CSS 4 · Lucide Icons · WebGL + Canvas · MediaDevices API · IndexedDB

## เริ่มใช้งาน

```bash
npm install
npm run dev        # เปิด https://localhost:5173 (และ https://<IP เครื่อง>:5173 สำหรับทดสอบบนมือถือ)
npm run build      # ได้โฟลเดอร์ dist/
npm run preview
```

กล้องใช้ได้เฉพาะ **HTTPS** (หรือ localhost) dev server ใส่ใบรับรองชั่วคราวให้แล้ว (`@vitejs/plugin-basic-ssl`)
เปิดบนมือถือผ่าน Wi-Fi เดียวกัน กด “ดำเนินการต่อ” ที่หน้าเตือนใบรับรองได้เลย

### ขึ้นเว็บจริง

อัปโหลดโฟลเดอร์ `dist/` ไปที่โฮสต์ที่มี HTTPS เช่น Netlify, Vercel, Cloudflare Pages, GitHub Pages เป็นไฟล์ static ล้วน ไม่ต้องมี backend

บน iPhone: Safari → แชร์ → “เพิ่มไปยังหน้าจอโฮม” จะเปิดแบบเต็มจอ
บน Android: Chrome → เมนู → “ติดตั้งแอป / เพิ่มลงในหน้าจอหลัก”

## โครงสร้างไฟล์

```
src/
  film/
    presets.ts        ฟิล์ม 8 แบบ: ค่า WB, channel mixer, เส้นโค้ง, toe/shoulder, สีแยกช่วง, split-tone
    look.ts           อ่านโทนจากรูปอ้างอิง (analyzer) · lut.ts สร้างตารางเส้นโค้ง 256 ค่า · selection.ts เลือกฟิล์ม/โทนของฉัน
    pipeline.ts       แปลง preset + ค่าปรับ + เอฟเฟกต์ เป็น uniforms เดียวที่ใช้ทั้งพรีวิว ถ่ายจริง และแก้ไข
    shaders.ts        GLSL: highlight → blur → develop (grain, halation, bloom, light leak, vignette)
    glRenderer.ts     WebGL multi-pass renderer
    cpuRenderer.ts    ตัวสำรองสำหรับเครื่องที่ไม่มี WebGL (สูตรเดียวกัน)
    compose.ts        ขอบฟิล์ม 35mm / กรอบอินสแตนต์ + ตัวเลขวันที่สีส้ม
    process.ts        ล้างภาพความละเอียดเต็ม, เข้ารหัส JPEG, ดึงเฟรมจากกล้อง
  camera/
    useCamera.ts      getUserMedia, หน้า/หลัง, zoom, exposure, focus, จัดการสิทธิ์และ error
    shutterSound.ts   เสียงชัตเตอร์และกรอฟิล์มสังเคราะห์ด้วย Web Audio
  storage/db.ts       IndexedDB (ภาพต้นฉบับ + ภาพที่ล้างแล้ว + thumbnail)
  components/         CameraScreen, Viewfinder, ExposureDial, PresetStrip, Gallery, Viewer, Editor, ui
scripts/build-offline.mjs   build สำรองด้วย esbuild (ใช้เมื่อ npm install ไม่ได้)
tests/e2e.mjs               ทดสอบทุกฟีเจอร์ด้วย Chromium + กล้องจำลอง
```

## ฟีเจอร์

- **กล้อง**: พรีวิวเรียลไทม์ผ่านฟิล์มที่เลือก, กล้องหน้า/หลัง, แตะเพื่อโฟกัส, บีบนิ้วซูม (ซูมฮาร์ดแวร์เมื่ออุปกรณ์รองรับ ไม่งั้นครอปดิจิทัล), ชดเชยแสง ±2 EV ทีละ 1/3 สต็อป, โฟกัสมือเมื่อรองรับ, เสียงชัตเตอร์ + สั่น, ม่านชัตเตอร์, ตัวนับม้วน 24/36 ภาพ
- **ฟิล์ม 8 แบบ**: Fujifilm Classic Chrome, Pro 400H · Kodak Portra 400, Gold 200, Ektar 100 · Leica Natural Color · Polaroid Vintage · Cinestill 800T แต่ละแบบมีสีแยกช่วง (ผิว/ใบไม้/ท้องฟ้า), เงา/ไฮไลต์, จุดดำ-ขาว และเกรนของตัวเอง
- **Alpine Frost**: โทนสำเร็จรูปที่สกัดจากรูปอ้างอิงภูเขาหิมะ (ฟ้าสด เงาเข้ม คอนทราสต์ชัด)
- **My Looks · นำเข้าโทนจากรูป**: กดปุ่ม “+ นำเข้าโทน” ท้ายแถบฟิล์ม เลือกรูปที่ชอบ (รูปถ่ายหรือภาพหน้าจอ แถบดำจะถูกตัดออกอัตโนมัติ) แอปอ่านเส้นโค้งโทนต่อช่องสี RGB และความสดของรูปนั้น แล้วใช้กับภาพที่ถ่ายและแก้ไขทั้งหมด ปรับความแรง ตั้งชื่อ ลบได้ เก็บใน IndexedDB ประมวลผลในเครื่อง
- **เอฟเฟกต์**: Grain, Vignette, Halation, Light Leak (ตำแหน่งสุ่มต่อภาพ), Bloom, Vintage Color, Film Border (เนกาทีฟ 35mm / กรอบอินสแตนต์), Date Timestamp
- **Darkroom (แก้ไขหลังถ่าย)**: Brightness, Contrast, Saturation, Temperature, Tint, Highlights, Shadows, Grain, Vignette, เปลี่ยนฟิล์ม, สลับเอฟเฟกต์, กดค้างดูต้นฉบับ, กลับเป็นค่าตอนถ่าย (ภาพต้นฉบับเก็บไว้ จึงแก้ซ้ำได้ไม่เสียคุณภาพ)
- **คลังภาพ**: แยกตามม้วน, ดูเต็มจอปัดซ้าย-ขวา, ดาวน์โหลด (ไฟล์ที่ล้างฟิล์มแล้ว), แชร์/บันทึกลงรูปภาพบนมือถือ, ลบ

## ทดสอบ

```bash
npm run build
npx playwright install chromium          # ครั้งแรกเท่านั้น
ffmpeg -loop 1 -i tests/fixtures/scene.png -t 3 -r 15 -vf format=yuv420p tests/fixtures/scene.y4m
npx vite preview --port 4173 &
FAKE_VIDEO=$PWD/tests/fixtures/scene.y4m node tests/e2e.mjs http://localhost:4173/ ./e2e-out
```

สคริปต์เปิด Chromium จริงพร้อมกล้องจำลองที่ป้อนภาพ `scene.png` แล้วตรวจ 50 ข้อ: เปิดกล้อง, พรีวิว WebGL, exposure/zoom/flip/focus, ถ่ายครบ 8 ฟิล์มและวัดว่าสีต่างกันจริง, ตัวนับม้วน, IndexedDB หลังรีโหลด, ดาวน์โหลด JPEG ที่ผ่านฟิล์มแล้ว, ลบ, ทุกสไลเดอร์ใน Darkroom, ขอบฟิล์ม/วันที่, ปฏิเสธสิทธิ์กล้อง/ไม่พบกล้อง, layout บนจอเล็ก-ใหญ่

## ข้อจำกัดที่ควรรู้

- โทนจากรูปอ้างอิงเป็นการ “ประมาณ” จากรูปเดียว ระบบไม่รู้ว่ารูปนั้นก่อนแต่งหน้าตาเป็นอย่างไร จึงอ่านความต่างจากรูปถ่ายทั่วไปแทน (แสงเงา คอนทราสต์ สีที่เอนไปทางไหนในส่วนมืด/กลาง/สว่าง ความสด) รูปที่มีสีเด่นมาก เช่น หิมะสีฟ้าทั้งภาพ อาจทำให้ผลเอนสีนั้น ลดความแรงได้ที่ My Looks หรือใน Darkroom

- iOS Safari ไม่รองรับ Vibration API (ไม่สั่น) และไม่ให้ควบคุม zoom/exposure/focus ฮาร์ดแวร์ แอปจะใช้ครอปดิจิทัลและชดเชยแสงในซอฟต์แวร์แทน ภาพที่ได้ยังผ่านฟิล์มเหมือนกัน
- ความละเอียดภาพที่ได้เท่ากับสตรีมที่เบราว์เซอร์ให้ (ปกติ 1920×1440 ขึ้นไป) ไม่ใช่ความละเอียดสูงสุดของเซนเซอร์
- สีของฟิล์มเป็นการจำลองด้วยสูตรสี ไม่ใช่ข้อมูลวัดจากฟิล์มจริง
- ฟอนต์โหลดจาก Google Fonts ถ้าออฟไลน์จะใช้ฟอนต์ระบบแทน


## ทำเป็นแอป Android (APK)

เครื่องที่ใช้สร้างโปรเจกต์นี้ไม่มี Android SDK จึงยังไม่ได้ build APK ให้ ไฟล์ที่เตรียมไว้: `capacitor.config.json` และ `.github/workflows/android-apk.yml`

1. อัปโหลดโฟลเดอร์โปรเจกต์ขึ้น GitHub (repo ส่วนตัวก็ได้)
2. เปิดแท็บ **Actions** → **Build Android APK** → **Run workflow**
3. รอประมาณ 5–10 นาที แล้วดาวน์โหลด artifact `film-studio-apk` (ไฟล์ `app-debug.apk`)
4. ส่งเข้ามือถือ เปิดไฟล์ อนุญาต "ติดตั้งจากแหล่งที่ไม่รู้จัก" แล้วติดตั้ง

ไม่ต้องใช้ GitHub: ติดตั้ง Android Studio, รัน `npm i && npm i @capacitor/core @capacitor/cli @capacitor/android && npm run build && npx cap add android && npx cap sync && npx cap open android` แล้วกด Build APK

## คุณภาพภาพ

ตัวแอปขอรูปนิ่งความละเอียดเต็มจากเซนเซอร์ผ่าน `ImageCapture.takePhoto()` (Chrome/WebView บน Android) ซึ่งใช้ระบบประมวลผลภาพของกล้องมือถือ ได้ภาพคมและสะอาดกว่าการจับเฟรมวิดีโอมาก ถ้าเครื่องไม่รองรับ (เช่น iOS Safari) จะ fallback เป็นเฟรมวิดีโอ


## หน้าตากล้องเปลี่ยนตามยี่ห้อฟิล์ม

ตัวกล้อง (สีบอดี้ แผ่นด้านบน กรอบจอ ปุ่มชัตเตอร์ สีเน้น) เปลี่ยนตามยี่ห้อของฟิล์มที่เลือก: Fujifilm = เทาแกรไฟต์ + เงินแฮร์ไลน์, Kodak = ดำ + เหลือง, Leica = ดำ-โครม, Polaroid = ตัวเครื่องสีขาว, Cinestill = ดำด้าน + ส้มทังสเตน, โทนอ้างอิง/โทนที่นำเข้า = แผงควบคุมสีเข้มแบบสตูดิโอ ค่าสีทั้งหมดอยู่ใน `src/film/skins.ts` แก้หรือเพิ่มแบบใหม่ได้ที่ไฟล์เดียว เป็นการจัดชุดสีเท่านั้น ไม่ได้ใช้โลโก้ของแบรนด์

## Action plate, manual controls and one skin everywhere

- **Action plate**: film ring (FILM), white-balance ring (WB), AF ring, SS / EV / ISO readouts, a ruler above the shutter, M/S/I/A mode switch, gallery thumbnail and a T/W zoom rocker. Tap a readout to put its scale on the ruler.
- **What the web allows**: Chrome on Android (and the APK WebView on many phones) exposes shutter, ISO, white balance and focus; iPhone and desktop browsers do not. Locked controls show AUTO and a hint, WB falls back to a digital colour shift, and S/I priority modes are driven by a software light meter.
- **Flash**: rear camera uses the real flash through `ImageCapture.takePhoto({fillLightMode})` when the phone offers it, otherwise the torch (warmed up when the shutter is pressed, switched off right after the frame). If neither works the app says so instead of silently shooting without flash. The front camera uses a white screen flash.
- **One skin**: the film you load picks the camera body (colours only, no logos). The contact sheet, viewer, darkroom, MENU sheet, dialogs and toasts all follow it. The viewer shows a data back (film, mode, SS, ISO, EV, WB, flash, lens) for every frame.

## Saving pictures on Android

A WebView cannot download blobs or share files, so the APK carries a small native plugin (`native/PhotoSaverPlugin.java`, copied in by the workflow). The viewer's save button writes the processed JPEG to the phone gallery under Pictures/Film Studio through MediaStore (Android 10 and newer, no storage permission needed).

## App icon

The launcher icon (a film camera, original artwork) lives in `native/icons/` as SVG sources plus rendered Android densities in `native/icons/res/`. The APK workflow copies them over the default Capacitor icon and sets the adaptive-icon background to #2B1D14. `public/icon.svg` is the browser favicon.

### Native bridge details

`PhotoSaver` receives the picture in 512 KB base64 pieces (`append`), then either `commit`s it to MediaStore (Android 10+; Android 9 and older ask for the storage permission) or `share`s it through the Android share sheet. `ping` lets MENU show whether the native side is reachable.

### How the web layer finds the native side

The Android app exposes `window.FilmNative` (a plain WebView JavaScript interface, `native/FilmNativeBridge.java`). If it is missing, the web layer falls back to Capacitor's bare bridge (`window.Capacitor.nativePromise`). It does not rely on `@capacitor/core` being bundled, which is why `registerPlugin` and `isNativePlatform` cannot be assumed. MENU prints what it can see when the native side is not found.

## Colour science (film looks)

Each film is a set of numbers in `src/film/presets.ts`, applied by one pipeline (WebGL, with an identical CPU fallback):
white balance → 3×3 channel mix → contrast around a pivot with toe and a long highlight shoulder → saturation that
falls off in deep shadows and bright highlights (film saturation peaks in the mid-tones) → six hue bands (red,
orange/skin, yellow, green, cyan, blue; each with hue shift, saturation and density) → split-toning → grain / halation / bloom.

The traits each stock should show were taken from published reviews and manufacturer descriptions (Portra 400: warm
reserved skin, soft contrast, olive greens; Gold 200: yellow cast, strong reds/greens; Ektar 100: very saturated,
deep blacks; Pro 400H: pale, minty greens, cool shadows; Classic Chrome: muted, cool shadows, hard tone; 800T:
tungsten balance so cool in daylight, red halation; instant: pink highlights, green shadows, narrow range).
These are my reading of those descriptions, not densitometer data, so treat them as a look, not a calibration.

Tools (Node + Playwright, no network):

- `node tools/probe.mjs [preset…]` runs a chart of known patches (greys, three skin tones, foliage, sky, primaries) through the real pipeline and prints in→out RGB, hue and saturation.
- `node tools/grade-spec.mjs` checks every preset against the traits above (black/white level, colour cast, skin hue, saturation, …). Currently 59/59.
- `node tools/contact.mjs out.png` renders `tests/fixtures/scene.png` through every film into a contact sheet.
- `node tools/distinct.mjs` prints the closest pairs of films (e2e requires distance > 25).

## Selecting many photos

In the gallery tap **เลือก** (or press and hold a photo) to select. Tap photos to toggle them, **เลือกทั้งม้วน** picks a whole roll, **เลือกทั้งหมด** picks everything.
The bottom bar then offers **ดาวน์โหลด**, **ส่งต่อ** (one share sheet for all photos) and **ลบ** (asks first). Messages are short:
"กำลังดาวน์โหลด" → "ดาวน์โหลดเสร็จแล้ว". In the Android app the share sheet for several photos uses two extra native methods,
`stage` (keep a received picture under its name) and `shareStaged` (one ACTION_SEND_MULTIPLE), on both `window.FilmNative` and the Capacitor plugin.
Saved file names are ASCII only (`FILMSTUDIO_<date>_<film>_<frame>A.jpg`) because some browsers turn a Thai file name into plain "download".
