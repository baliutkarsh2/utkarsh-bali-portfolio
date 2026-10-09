import type { Achievement } from "./types";

export const achievements: Achievement[] = [
  {
    label: "Y Combinator Summer 2026, top 10% of applicants",
    detail:
      "Our Checkpoint application. We didn’t get an interview.",
    year: "2026",
    href: "/projects/checkpoint",
  },
  {
    label: "Accepted at NeurIPS 2026, the GenAI4Health workshop",
    detail:
      "CLIP-H, with Purdue and Harvard Business School faculty. In Sydney this December.",
    year: "2026",
    href: "/projects/clip-h",
  },
  {
    label: "Mary-Ann Neel Computer Science Scholar",
    detail: "A Purdue CS department award for academic and technical work.",
    year: "2025",
  },
  {
    label: "Discovery Park Research Scholar, 3 times",
    detail: "For research that crosses departments.",
    year: "2024 to 2026",
  },
  {
    label: "Dean’s List and Semester Honors, 6 times",
    detail: "At a 3.90 GPA in CS and AI.",
    year: "2023 to 2026",
  },
  {
    // "All India Rank" is one name; the no-break space keeps a phone from
    // setting "All" at the end of one line and "India Rank 1638" on the next.
    label: "KVPY 2021, All India Rank 1638",
    detail:
      "India’s national fellowship for students headed into research science, run by IISc.",
    year: "2021",
  },
  {
    label: "Teaching assistant and workshop lead",
    detail:
      "TA for CS 24300, CS 471 and TDM 101, and weekly Machine Learning @ Purdue workshops. About 500 students between them.",
    year: "2024 to 2026",
  },
];
