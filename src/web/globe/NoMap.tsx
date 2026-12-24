import { Component, type ReactNode } from "react";

/** Everything else on the page works without the map, so a browser that can't draw it only loses that. */
export class NoMap extends Component<{ children: ReactNode }> {
  override state = { failed: false };
  static getDerivedStateFromError = () => ({ failed: true });
  override render() {
    if (!this.state.failed) return this.props.children;
    return <p className="globe-failed">The map can't be shown in this browser.</p>;
  }
}
