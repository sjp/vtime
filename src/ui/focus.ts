// Where focus goes when an action removes the button it was on, so that it doesn't
// fall back to the page and leave keyboard and screen reader users at the top.

/** Set when the next results heading to render should take focus. */
let resultsRequested = false;

/**
 * Asks for focus to go to the results heading once it renders, for an action that
 * starts a search, such as picking a recent pair, so the next Tab reaches the trains.
 */
export function focusResultsNext(): void {
  resultsRequested = true;
}

/** Whether focus was asked to go to the results heading, clearing the request. */
export function takeResultsFocus(): boolean {
  const requested = resultsRequested;
  resultsRequested = false;
  return requested;
}

/** Focuses the From station's field. */
export function focusFrom(): void {
  document.getElementById("from")?.focus();
}
