import { Component, type ReactNode } from "react";
import "./NoMap.css";

interface Props {
  children: ReactNode;
  onFail?: () => void;
}

/** A browser that can't draw the map loses only the map. */
export class NoMap extends Component<Props> {
  override state = { failed: false };
  static getDerivedStateFromError = () => ({ failed: true });
  override componentDidCatch() {
    this.props.onFail?.();
  }
  override render() {
    if (!this.state.failed) return this.props.children;
    return <p className="no-map">The map can't be shown in this browser.</p>;
  }
}
