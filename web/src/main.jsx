import React from "react";
import { createRoot } from "react-dom/client";
import "./components/JsonPane.css";
import "./components/VerifyMark.css";
import App from "./App.jsx";
import "./standalone-ui.css";
import "./th-bridge.css";
import "./tokens.css";
import "./app.css";

// The theme is the viewer's (the header's View menu, kept in App.jsx); "System" follows the OS through the stylesheet, with no script.
createRoot(document.getElementById("root")).render(<App />);
