import * as React from "react";

const paths = {
  copy: "M9 9h12v12H9zM15 6V3H3v12h3",
  help: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M9 9a3 3 0 1 1 4.5 2.6Q12 12.4 12 14m0 3h.01",
  zoom: "M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 6 6M7 10h6m-3-3v6",
  book: "M6 3h13v18H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM4 19a2 2 0 0 1 2-2h13M9 3v14m4-9h2",
  dashboard: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  calendar: "M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM7 3v4m10-4v4M3 10h18",
  plus: "M12 5v14M5 12h14",
  spark: "M10 3Q11 12 19 13Q11 14 10 22Q9 14 1 13Q9 12 10 3ZM19 2v6m-3-3h6",
  accounts: "M3 7l9-5 9 5v1H3zM6 11v6m6-6v6m6-6v6M3 21h18",
  check: "M21 12a9 9 0 1 1-9-9q2 0 4 1M8 11l4 4 9-10",
  template: "M4 3h16v18H4zM4 9h16M10 9v12",
  right: "M9 6l6 6-6 6",
  next: "M3 12h17m-6-6 6 6-6 6",
  income: "M19 5 5 19m0-11v11h11",
  expenses: "M5 19 19 5M8 5h11v11",
  profit: "M2 18l7-7 4 4 9-10m-7 0h7v7",
  wallet: "M20 8H5a2 2 0 0 1-.5-4L17 2v6M3 6v13a2 2 0 0 0 2 2h15V8m0 4h-5v5h5",
  transfer: "M3 8h17l-4-4m5 12H4l4 4",
  download: "M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5",
  upload: "M12 15V3M7 8l5-5 5 5M4 16v5h16v-5",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 6 6",
  reset: "M3 4v6h6M3 10a9 9 0 1 1 2 8",
  edit: "M4 15 17 2l5 5L9 20l-6 1zM14 5l5 5",
  delete: "M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15m-9 4v7m4-7v7",
  attach: "M9 13l7-7a2 2 0 0 1 3 3L9 19a4 4 0 0 1-6-6L14 2m7 9L11 21a6 6 0 0 1-9-8",
};

export function Icon({ name, size = 16 }: { name: keyof typeof paths; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={paths[name]} />
    </svg>
  );
}
