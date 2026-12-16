/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: { extend: { fontFamily: { sans: ['"Plus Jakarta Sans"', "Inter", "system-ui", "sans-serif"] },
    colors: { ink: "#050509", coral: "#FF5A4E", cyanx: "#5CE1E6", violetx: "#7C74FF" } } },
  plugins: [],
};
