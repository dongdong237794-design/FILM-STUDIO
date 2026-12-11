import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import basicSsl from "@vitejs/plugin-basic-ssl";

// Camera access (getUserMedia) only works on HTTPS or localhost.
// basicSsl gives the dev server a self-signed certificate so you can open
// https://<your-computer-ip>:5173 on a phone on the same Wi-Fi.
export default defineConfig({
  plugins: [react(), tailwindcss(), basicSsl()],
  base: "./",
  server: { host: true, port: 5173 },
  preview: { host: true, port: 4173 },
  build: { target: "es2020", sourcemap: false },
});
