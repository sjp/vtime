import { render, screen } from "@testing-library/preact";
import { expect, test } from "vitest";
import { App } from "./App.tsx";

test("shows the heading and the timetable data attribution", () => {
  render(<App />);
  expect(screen.getByRole("heading", { level: 1, name: "vtime" })).toBeDefined();
  const footer = screen.getByRole("contentinfo");
  expect(footer.textContent).toContain(
    "Timetable data © State of Victoria (Department of Transport and Planning), CC BY 4.0",
  );
  expect(screen.getByRole("link", { name: "CC BY 4.0" }).getAttribute("href")).toBe(
    "https://opendata.transport.vic.gov.au/",
  );
});
