import { render } from "preact";
import { App } from "./ui/App.tsx";
import { loadTimetable } from "./ui/data/timetable.ts";
import { registerServiceWorker } from "./ui/serviceWorker.ts";
import { startState } from "./ui/state.ts";
import "./ui/app.css";

const root = document.getElementById("root");
if (root === null) {
  throw new Error("Missing #root element");
}
// The worker saves a copy of the timetable when it installs, so it's registered once the
// page's own request is done and that copy can come from the browser's cache rather than
// download a second time. The dev server has no worker to register.
const loaded = loadTimetable();
if (import.meta.env.PROD) {
  void loaded.then(registerServiceWorker);
}
startState();
render(<App />, root);
