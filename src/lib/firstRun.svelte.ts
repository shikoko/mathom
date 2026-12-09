// Getting a new library going: a welcome, then three first steps that stay
// on Home until the first thing is added (or they're hidden).

const STARTED = "mathom.first-run";
const HIDDEN = "mathom.first-steps";

export interface Step {
  n: string;
  name: string;
  about: string;
}

export const STEPS: Step[] = [
  { n: "01", name: "Draw your rooms", about: "Rough shapes are fine. Nothing needs measuring." },
  {
    n: "02",
    name: "Place furniture and boxes",
    about: "The wardrobe, the shelves, the box under the bed: where things live.",
  },
  {
    n: "03",
    name: "Add the first few things",
    about: "Start with what you look for most: passport, chargers, the boiler's warranty.",
  },
];

class FirstRun {
  /** Past the welcome: an empty Home shows the steps instead. */
  started = $state(localStorage.getItem(STARTED) === "started");
  stepsHidden = $state(localStorage.getItem(HIDDEN) === "hidden");

  start() {
    this.started = true;
    localStorage.setItem(STARTED, "started");
  }

  hideSteps() {
    this.stepsHidden = true;
    localStorage.setItem(HIDDEN, "hidden");
  }
}

export const firstRun = new FirstRun();
