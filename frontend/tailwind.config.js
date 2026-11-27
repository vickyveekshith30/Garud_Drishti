/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,jsx,ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        serif: ['"Playfair Display"', "Georgia", "Cambria", '"Times New Roman"', "Times", "serif"],
        sans: ['"Inter"', "system-ui", "-apple-system", "BlinkMacSystemFont", '"Segoe UI"', "Roboto", "sans-serif"],
      },
      colors: {
        accent: {
          DEFAULT: "#ff3232",
          hover: "#e02424",
          soft: "#fff5f5",
          border: "#ffbdbd",
        },
        ink: {
          DEFAULT: "#0a0a0a",
          muted: "#525252",
          soft: "#171717",
        },
        paper: {
          DEFAULT: "#ffffff",
          soft: "#fafafa",
          line: "#e5e5e5",
        },
      },
    },
  },
  plugins: [],
};
