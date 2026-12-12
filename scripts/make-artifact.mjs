// Bundle dist/ into ONE html file for hosted previews (no doctype/html/head/body: the host adds them).
import fs from "node:fs";
const css = fs.readFileSync("dist/assets/app.css", "utf8");
const js = fs.readFileSync("dist/assets/app.js", "utf8").replace(/<\/script/gi, "<\\/script").replace(/<!--/g, "<\\!--");
const out = `<title>Film Studio</title>
<meta name="claude:search" content="A retro analog film camera in the browser. Shoot with the camera or load a photo from your device, pick a film stock such as Portra, Kodak Gold, Fuji Classic Chrome, Polaroid or Cinestill, import a photo to copy its colour tone, then develop, edit and download the photos. Warm cream and dark brown vintage look. Also called a film filter or disposable camera app.">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@62..125,400..800&family=IBM+Plex+Mono:wght@400;500;600&family=IBM+Plex+Sans+Thai:wght@400;500;600&display=swap">
<style>html,body{height:100%;background:#2b1d14}</style>
<style>${css}</style>
<div id="root"></div>
<script type="module">${js}</script>
`;
fs.mkdirSync("dist-single", { recursive: true });
fs.writeFileSync("dist-single/film-studio.html", out);
console.log("single file", out.length, "bytes");
