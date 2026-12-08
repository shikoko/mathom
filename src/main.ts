import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";
import "./themes.css";
import "./app.css";
import { mount } from "svelte";
import App from "./App.svelte";
// Sets the saved theme on the page before anything draws.
import "./lib/theme.svelte";

mount(App, { target: document.getElementById("app")! });
