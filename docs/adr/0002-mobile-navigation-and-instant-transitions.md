# Adapt mobile navigation and keep window switches instant

The portfolio keeps Astro's `ClientRouter` solely for persistent terminal chrome and session state, while disabling all View Transition fade animations across every viewport so **Window** switches feel instantaneous like a terminal multiplexer. Below `640px`, **Windows**, appearance controls, and links move into a right-hand side drawer while the bottom dock stays slim (hiding keyboard-only **Mode** chrome) and hides completely behind full-screen overlays; below `1024px`, **Project tiles** open the full-screen README viewer directly with history-backed browser Back dismissal instead of scrolling to a stacked details pane.

## Considered Options

- **Bottom window bar on phones**: Rejected in favor of a top-right hamburger drawer so the bottom edge stays slim for path, scroll-to-top, and the on-demand **Command prompt**.
- **Keep View Transition cross-fades**: Rejected because fade animations make terminal **Window** switching feel sluggish compared to instant swaps.
- **Keep the stacked project details pane on mobile**: Rejected because jumping between the tile grid and a bottom pane adds unnecessary vertical scrolling and diverges from Home's direct overlay flow.
