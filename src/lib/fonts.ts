import { Bodoni_Moda, Source_Serif_4 } from "next/font/google";

export const display = Bodoni_Moda({
  subsets: ["latin"],
  axes: ["opsz"],
  variable: "--font-display",
  display: "swap",
});

export const text = Source_Serif_4({
  subsets: ["latin"],
  axes: ["opsz"],
  variable: "--font-text",
  display: "swap",
});
