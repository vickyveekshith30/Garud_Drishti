/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,jsx,ts,tsx}"],
  theme: {
    extend: {
      colors: {
        maritime: {
          950: "#061324",
          900: "#0b223d",
          800: "#12345b",
          700: "#194a7a",
          600: "#1d639e",
        },
      },
    },
  },
  plugins: [],
};
