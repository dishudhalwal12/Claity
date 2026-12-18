/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: { extend: { fontFamily: { sans: ['"Plus Jakarta Sans"', "Inter", "system-ui", "sans-serif"] },
    colors: { ink: "#07070A", coral: "#EF4444", mint: "#34D399", silver: "#E4E4E7" } } },
  plugins: [],
};
