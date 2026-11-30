import { render } from "preact";
import { App } from "./ui/App.tsx";
import { loadTimetable } from "./ui/data/timetable.ts";
import "./ui/app.css";

const root = document.getElementById("root");
if (root === null) {
  throw new Error("Missing #root element");
}
void loadTimetable();
render(<App />, root);
