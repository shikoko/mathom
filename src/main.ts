import "@fontsource-variable/google-sans";
import "@fontsource-variable/jetbrains-mono";
import "./themes.css";
import "./app.css";
import "./transitions.css";
import { mount } from "svelte";
import App from "./App.svelte";
// Sets the saved theme on the page before anything draws.
import "./lib/theme.svelte";

mount(App, { target: document.getElementById("app")! });
