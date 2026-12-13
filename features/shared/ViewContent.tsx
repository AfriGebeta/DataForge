"use client";

import { createElement } from "react";
import { getPageComponent } from "./page-registry";

type ViewContentProps = {
  activeView: string;
};

export default function ViewContent({ activeView }: ViewContentProps) {
  const Page = getPageComponent(activeView);

  if (!Page) {
    return (
      <div className="content">
        <div className="view active">
          <div className="page-hd">
            <h2>Page not found</h2>
            <p>No view registered for &ldquo;{activeView}&rdquo;.</p>
          </div>
        </div>
      </div>
    );
  }

  // The registry returns the same component for a view every time, so nothing remounts.
  return <div className="content">{createElement(Page)}</div>;
}
