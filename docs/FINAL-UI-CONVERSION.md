# Final UI conversion: a2a-lab-LAB
Date: 2026-11-30   Standard: docs/specs/2026-11-29-final-ui-standard.md @ AI-DEMO-Standalone 4f776293
Classification: agent run none · business story yes (AirGuard Airlines, already the default) · Story no · take no
State at the end: NOT COMPLETE: parked items below

- [x] 2 Palette and shared packages: standalone-ui.css, top-menu, mode-modal, diagram-kit, th-bridge, TalkTrackDialog copied byte for byte and re-pinned. tokens.css holds no colour; type is the shared rem scale, so Text size works.
- [x] 3 Header: shared one-row TopMenu, vertical in the header, tabs and verticals in the menu sheet, the View menu is the only theme control. 59px at 1600, 1280 and 900, 61px at 375, light and dark.
- [x] 4 Mode modal: the lines are unchanged and tested.
- [ ] 5 Agent run: N/A, this lab has no agent-run tab.
- [ ] 6 Story: N/A.
- [ ] 7 Ping names: no retired word in lab-owned text; nothing to change.
- [x] 8 Airline default: already done (#37); re-checked in the browser.
- [ ] 9 Take and e2e: N/A.
- [x] 10 README, CLAUDE.md, content-pack: no change needed.
- [x] 11 Tests and checks: in the PR.
- [x] Browser: 1600, 1280, 900 and 375, light and dark, screenshots read. No sideways scroll, no blank button, one red control per view.
- [ ] Independent review: PENDING

Parked:
- Cards, chips, verdict banner and key-value lists stay lab CSS until the W3 component CSS is on main.
- Text under 13px (11 and 12px) inside the vendored JsonPane and run-observability waits for wave 2 (W7).
- The vendored run-observability is behind shared main; the newer copy adds 12px capitals and italics, which the standard forbids, so it is not taken until shared fixes it.
- Json.jsx is a one-line re-export of JsonPane.jsx (lab-owned shim, not a divergence).
