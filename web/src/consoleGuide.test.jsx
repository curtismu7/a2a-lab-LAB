import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { A2A_CONSOLE_GUIDE, guideForConsole } from "./consoleGuide.jsx";

function Guide() { return <section>{guideForConsole(A2A_CONSOLE_GUIDE).steps.map(({ label, text }, i) => <div key={i}>{label}{text}</div>)}</section>; }

describe("compact Console guide", () => {
  it("keeps all four step titles and discloses their full copy only on demand", () => {
    window.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} });
    render(<Guide />);
    expect(screen.getAllByRole("button", { expanded: false })).toHaveLength(4);
    expect(document.querySelectorAll(".console-step-copy[hidden]")).toHaveLength(4);
    for (const step of A2A_CONSOLE_GUIDE.steps) {
      const button = screen.getByRole("button", { name: step.label });
      fireEvent.click(button);
      expect(document.getElementById(button.getAttribute("aria-controls"))).toHaveTextContent(step.text);
      expect(button).toHaveAttribute("aria-expanded", "true");
      expect(document.getElementById(button.getAttribute("aria-controls")).hidden).toBe(false);
      fireEvent.click(button);
      expect(document.getElementById(button.getAttribute("aria-controls")).hidden).toBe(true);
    }
  });

  it("leaves the complete desktop introduction unchanged and renders no extra controls", () => {
    window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
    function Desktop() { expect(guideForConsole(A2A_CONSOLE_GUIDE)).toBe(A2A_CONSOLE_GUIDE); return null; }
    render(<Desktop />);
    expect(screen.queryByRole("button")).toBeNull();
  });
});
